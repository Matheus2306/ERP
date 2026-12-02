using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Catalog;
using Erp.Api.Modules.Finance;
using Erp.Api.Modules.Opening;
using Erp.Api.Modules.Stock;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Purchasing;

public static class PurchaseEndpoints
{
    private const int MaximumItems = 100;

    public static void MapPurchases(this RouteGroupBuilder api)
    {
        var purchases = api.MapGroup("/purchases").RequireAuthorization(policy => policy.RequireRole(
            AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Stock, AccessRoles.Finance));
        purchases.MapGet("", ListAsync);
        purchases.MapGet("/{id:guid}", FindAsync);
        purchases.MapPut("/{id:guid}", CreateDraftAsync).RequireAuthorization(CanReceive);
        purchases.MapPut("/{id:guid}/draft", SaveReceiptDraftAsync).RequireAuthorization(CanReceive);
        purchases.MapPost("/{id:guid}/confirm", ConfirmAsync).RequireAuthorization(CanReceive);
        purchases.MapPost("/{id:guid}/correct", PurchaseCorrectionEndpoints.CorrectAsync).RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager));
    }

    private static void CanReceive(AuthorizationPolicyBuilder policy) =>
        policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Stock);

    private static async Task<IResult> ListAsync(
        Guid supplierId, int? page, int? pageSize, ErpDb db, CancellationToken ct)
    {
        var number = page ?? 1;
        var size = pageSize ?? 20;
        var offset = ((long)number - 1) * size;
        if (number < 1 || size is < 1 or > 100 || offset > int.MaxValue)
        {
            return Results.Problem("Informe uma página positiva e um tamanho entre 1 e 100.", statusCode: 400);
        }

        if (!await db.Set<Supplier>().AnyAsync(supplier => supplier.Id == supplierId, ct))
        {
            return SupplierEndpoints.NotFound();
        }

        var query = db.Set<Purchase>().AsNoTracking().Where(purchase => purchase.SupplierId == supplierId);
        var total = await query.CountAsync(ct);
        var items = await query.Include(purchase => purchase.Items)
            .OrderByDescending(purchase => purchase.CreatedAt).ThenBy(purchase => purchase.Id)
            .Skip((int)offset).Take(size).ToListAsync(ct);
        return Results.Ok(new { items = items.ConvertAll(PurchaseResponse.From), total, page = number, pageSize = size });
    }

    private static async Task<IResult> FindAsync(Guid id, ErpDb db, CancellationToken ct)
    {
        var purchase = await db.Set<Purchase>().AsNoTracking().Include(entry => entry.Items)
            .SingleOrDefaultAsync(entry => entry.Id == id, ct);
        return purchase is null
            ? PurchaseNotFound()
            : Results.Ok(PurchaseResponse.From(purchase));
    }

    private static async Task<IResult> CreateDraftAsync(
        Guid id, DraftRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var reference = request.Reference?.Trim();
        if (id == Guid.Empty || request.SupplierId is not Guid supplierId || supplierId == Guid.Empty ||
            reference is not { Length: > 0 and <= Purchase.ReferenceLimit } || reference.Contains('\0'))
        {
            return Results.Problem("Informe o fornecedor e uma referência de compra de até 100 caracteres.", statusCode: 400);
        }

        var actor = user.UserId();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var supplier = await Supplier.LockAsync(db, supplierId, ct);
        if (supplier is null)
        {
            return SupplierEndpoints.NotFound();
        }

        var previous = await db.Set<Purchase>().AsNoTracking().Include(entry => entry.Items)
            .SingleOrDefaultAsync(entry => entry.Id == id, ct);
        if (previous is not null)
        {
            return previous.SupplierId == supplierId && previous.CreatedById == actor && previous.Reference == reference
                ? Results.Ok(PurchaseResponse.From(previous))
                : DraftConflict();
        }

        if (supplier.InactivatedAt is not null)
        {
            return Results.Problem("Fornecedor inativo. Selecione um fornecedor ativo para uma nova compra.", statusCode: 409);
        }

        var draft = new Purchase
        {
            Id = id,
            SupplierId = supplierId,
            SupplierCode = supplier.Code,
            SupplierName = supplier.Name,
            Reference = reference,
            CreatedAt = ErpTime.UtcNow(),
            CreatedById = actor
        };
        db.Add(draft);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: PurchaseConfiguration.PrimaryKeyName
        })
        {
            return DraftConflict();
        }

        await transaction.CommitAsync(ct);
        return Results.Created($"/api/purchases/{id}", PurchaseResponse.From(draft));
    }

    private static async Task<IResult> SaveReceiptDraftAsync(
        Guid id, ReceiptDraftRequest request, ErpDb db, CancellationToken ct)
    {
        if (request.DueDate is not DateOnly dueDate || dueDate == DateOnly.MinValue || dueDate == DateOnly.MaxValue ||
            request.Items is not { Length: > 0 and <= MaximumItems } items)
        {
            return Results.Problem("Informe o vencimento e de 1 a 100 produtos.", statusCode: 400);
        }

        var proposed = new Dictionary<Guid, (int Quantity, decimal UnitCost)>(items.Length);
        foreach (var item in items)
        {
            if (item is null || item.ProductId == Guid.Empty || item.Quantity is < 1 or > PurchaseItem.MaximumQuantity ||
                item.UnitCost is not decimal cost || !Money.IsValid(cost) ||
                !proposed.TryAdd(item.ProductId, (item.Quantity, cost)))
            {
                return Results.Problem(
                    "Informe cada produto uma vez, com quantidade inteira positiva e custo com até duas casas decimais.",
                    statusCode: 400);
            }
        }

        var total = proposed.Values.Sum(item => item.Quantity * item.UnitCost);
        if (total is <= 0 or > Money.MaximumInput)
        {
            return Results.Problem("Informe um total maior que zero e de até R$ 9.999.999,99.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var purchase = await Purchase.LockAsync(db, id, ct);
        if (purchase is null)
        {
            return PurchaseNotFound();
        }

        if (purchase.Status != Purchase.Draft)
        {
            return Conflict("Somente rascunhos podem ser editados.");
        }

        var supplier = await Supplier.LockAsync(db, purchase.SupplierId, ct);
        if (supplier is null || supplier.InactivatedAt is not null)
        {
            return Conflict("O fornecedor da compra está inativo.");
        }

        var ids = proposed.Keys.ToArray();
        var products = await db.Set<Product>().AsNoTracking()
            .Where(product => ids.Contains(product.Id) && product.Active).ToListAsync(ct);
        if (products.Count != proposed.Count)
        {
            return Conflict("Um ou mais produtos estão indisponíveis no catálogo.");
        }

        await db.Entry(purchase).Collection(entry => entry.Items).LoadAsync(ct);
        UpdateItems(purchase, products, proposed, db);
        purchase.DueDate = dueDate;
        purchase.Total = total;
        purchase.UpdatedAt = ErpTime.UtcNow();
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(PurchaseResponse.From(purchase));
    }

    private static async Task<IResult> ConfirmAsync(
        Guid id, ConfirmRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        if (request.ExpectedUpdatedAt is not DateTimeOffset expected)
        {
            return Results.Problem("Informe a versão do rascunho conferido.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var purchase = await Purchase.LockAsync(db, id, ct);
        if (purchase is null)
        {
            return PurchaseNotFound();
        }

        if (purchase.UpdatedAt != expected)
        {
            return Conflict("O rascunho mudou. Confira a versão atual antes de confirmar.");
        }

        if (purchase.Status is Purchase.Received or Purchase.Corrected)
        {
            await db.Entry(purchase).Collection(entry => entry.Items).LoadAsync(ct);
            return Results.Ok(PurchaseResponse.From(purchase));
        }

        if (purchase.Status != Purchase.Draft || purchase.DueDate is not DateOnly dueDate || purchase.Total is not decimal total)
        {
            return Conflict("Salve os itens e o vencimento antes de confirmar o recebimento.");
        }

        var supplier = await Supplier.LockAsync(db, purchase.SupplierId, ct);
        if (supplier is null || supplier.InactivatedAt is not null)
        {
            return Conflict("O fornecedor da compra está inativo.");
        }

        if (await OpeningPayable.ExistsAsync(db, supplier.Id, purchase.Reference, ct))
        {
            return Conflict("A referência dessa compra já está conciliada em uma carga de abertura.");
        }

        await db.Entry(purchase).Collection(entry => entry.Items).LoadAsync(ct);
        var quantities = purchase.Items.ToDictionary(item => item.ProductId, item => item.Quantity);
        var products = await StockLocks.LockProductsAsync(db, quantities.Keys.ToArray(), ct);
        if (quantities.Count == 0 || products.Count != quantities.Count || products.Any(product => !product.Active))
        {
            return Conflict("Um ou mais produtos estão indisponíveis no catálogo.");
        }

        var overflowing = products.FirstOrDefault(product => product.OnHand > int.MaxValue - quantities[product.Id]);
        if (overflowing is not null)
        {
            return Conflict($"O recebimento excede o saldo máximo permitido para {overflowing.Sku}.");
        }

        var actor = user.UserId();
        var now = ErpTime.UtcNow();
        foreach (var product in products)
        {
            var quantity = quantities[product.Id];
            product.OnHand += quantity;
            db.Add(new StockMovement
            {
                ProductId = product.Id,
                Kind = StockMovementKinds.Purchase,
                Quantity = quantity,
                BalanceAfter = product.OnHand,
                OriginId = purchase.Id,
                PurchaseId = purchase.Id,
                CreatedAt = now,
                ActorId = actor
            });
        }

        db.Add(new Payable
        {
            PurchaseId = purchase.Id,
            SupplierId = purchase.SupplierId,
            Reference = purchase.Reference,
            Amount = total,
            DueDate = dueDate,
            CreatedAt = now,
            CreatedById = actor
        });
        purchase.Status = Purchase.Received;
        purchase.ReceivedAt = now;
        purchase.ReceivedById = actor;
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(PurchaseResponse.From(purchase));
    }

    private static void UpdateItems(
        Purchase purchase, List<Product> products, Dictionary<Guid, (int Quantity, decimal UnitCost)> proposed, ErpDb db)
    {
        var existing = purchase.Items.ToDictionary(item => item.ProductId);
        foreach (var removed in existing.Values.Where(item => !proposed.ContainsKey(item.ProductId)))
        {
            purchase.Items.Remove(removed);
            db.Remove(removed);
        }

        foreach (var product in products)
        {
            var input = proposed[product.Id];
            if (!existing.TryGetValue(product.Id, out var item))
            {
                item = new PurchaseItem
                {
                    PurchaseId = purchase.Id,
                    ProductId = product.Id,
                    ProductName = product.Name,
                    Sku = product.Sku
                };
                purchase.Items.Add(item);
                db.Add(item);
            }

            item.ProductName = product.Name;
            item.Sku = product.Sku;
            item.Quantity = input.Quantity;
            item.UnitCost = input.UnitCost;
            item.LineTotal = item.Quantity * item.UnitCost;
        }
    }

    private static IResult PurchaseNotFound() => Results.Problem("Compra não encontrada.", statusCode: 404);

    private static IResult Conflict(string detail) => Results.Problem(detail, statusCode: 409);

    private static IResult DraftConflict() =>
        Results.Problem("O identificador da compra já pertence a um rascunho diferente.", statusCode: 409);

    private sealed record DraftRequest(Guid? SupplierId, string? Reference);
    private sealed record ReceiptDraftRequest(DateOnly? DueDate, ReceiptItemRequest?[]? Items);
    private sealed record ReceiptItemRequest(Guid ProductId, int Quantity, decimal? UnitCost);
    private sealed record ConfirmRequest(DateTimeOffset? ExpectedUpdatedAt);

    internal sealed record PurchaseResponse(
        Guid Id, Guid SupplierId, string SupplierCode, string SupplierName, string Reference, string Status,
        Guid CreatedById, DateTimeOffset CreatedAt, DateOnly? DueDate, decimal? Total, DateTimeOffset? UpdatedAt,
        DateTimeOffset? ReceivedAt, Guid? ReceivedById, DateTimeOffset? CorrectedAt, Guid? CorrectedById,
        string? CorrectionReason, List<PurchaseItemResponse> Items)
    {
        public static PurchaseResponse From(Purchase purchase) =>
            new(purchase.Id, purchase.SupplierId, purchase.SupplierCode, purchase.SupplierName, purchase.Reference,
                purchase.Status, purchase.CreatedById, purchase.CreatedAt, purchase.DueDate, purchase.Total,
                purchase.UpdatedAt, purchase.ReceivedAt, purchase.ReceivedById,
                purchase.CorrectedAt, purchase.CorrectedById, purchase.CorrectionReason,
                purchase.Items.OrderBy(item => item.Sku, StringComparer.Ordinal).ThenBy(item => item.ProductId)
                    .Select(PurchaseItemResponse.From).ToList());
    }

    internal sealed record PurchaseItemResponse(
        Guid ProductId, string ProductName, string Sku, int Quantity, decimal UnitCost, decimal LineTotal)
    {
        public static PurchaseItemResponse From(PurchaseItem item) =>
            new(item.ProductId, item.ProductName, item.Sku, item.Quantity, item.UnitCost, item.LineTotal);
    }
}
