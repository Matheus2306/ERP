using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Catalog;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Sales;

public static class SalesEndpoints
{
    private const int MaximumItems = 100;

    public static void MapSales(this RouteGroupBuilder api)
    {
        var routes = api.MapGroup("/sales").RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Cashier));

        routes.MapGet("", ListAsync);
        routes.MapGet("/{id:guid}", GetAsync);
        routes.MapPut("/{id:guid}", SaveDraftAsync);
        routes.MapPut("/{id:guid}/customer", LinkCustomerAsync);
    }

    private static async Task<IResult> ListAsync(ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var sales = await VisibleSales(user, db).Include(sale => sale.Items).Include(sale => sale.CancelledBy)
            .OrderByDescending(sale => sale.UpdatedAt).ThenBy(sale => sale.Id).ToListAsync(ct);
        return Results.Ok(sales.ConvertAll(SaleResponse.From));
    }

    private static async Task<IResult> GetAsync(Guid id, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var sale = await VisibleSales(user, db).Include(entry => entry.Items).Include(entry => entry.CancelledBy)
            .SingleOrDefaultAsync(entry => entry.Id == id, ct);
        return sale is null
            ? Results.Problem("Venda não encontrada.", statusCode: 404)
            : Results.Ok(SaleResponse.From(sale));
    }

    private static IQueryable<Sale> VisibleSales(ClaimsPrincipal user, ErpDb db)
    {
        var query = db.Set<Sale>().AsNoTracking();
        var owner = user.UserId();
        return CanDiscount(user) ? query : query.Where(sale => sale.CreatedById == owner);
    }

    private static async Task<IResult> SaveDraftAsync(
        Guid id, DraftRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        if (id == Guid.Empty || request.Items is not { Length: > 0 and <= MaximumItems } items)
        {
            return Results.Problem("Informe um identificador de venda e de 1 a 100 itens.", statusCode: 400);
        }

        var quantities = new Dictionary<Guid, int>(items.Length);
        foreach (var item in items)
        {
            if (item is null || item.ProductId == Guid.Empty ||
                item.Quantity is < 1 or > SaleItem.MaximumQuantity || !quantities.TryAdd(item.ProductId, item.Quantity))
            {
                return Results.Problem(
                    "Informe um produto por linha e uma quantidade inteira de 1 a 1.000.000.",
                    statusCode: 400);
            }
        }

        var discount = request.Discount ?? 0;
        if (!Money.IsValid(discount))
        {
            return Results.Problem("Informe um desconto não negativo com até duas casas decimais.", statusCode: 400);
        }

        if (discount > 0 && !CanDiscount(user))
        {
            return Results.Problem("Seu perfil não pode aplicar desconto.", statusCode: 403);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var actor = user.UserId();
        var sale = await Sale.LockAsync(db, id, ct);
        if (sale is not null && sale.CreatedById != actor)
        {
            return Results.Problem("Somente o responsável pelo rascunho pode alterá-lo.", statusCode: 403);
        }

        if (sale is { Status: not Sale.Draft })
        {
            return Results.Problem("A venda já saiu da etapa de rascunho.", statusCode: 409);
        }

        var ids = quantities.Keys.ToArray();
        var products = await db.Set<Product>().AsNoTracking()
            .Where(product => product.Active && ids.Contains(product.Id)).ToListAsync(ct);
        if (products.Count != quantities.Count)
        {
            return Results.Problem("Um ou mais produtos ficaram indisponíveis no catálogo.", statusCode: 409);
        }

        var subtotal = products.Sum(product => product.Price * quantities[product.Id]);
        if (subtotal > Money.MaximumInput)
        {
            return Results.Problem("O subtotal da venda deve ser de até R$ 9.999.999,99.", statusCode: 400);
        }

        if (discount > subtotal)
        {
            return Results.Problem("O desconto deve ser menor que o subtotal ou igual a ele.", statusCode: 400);
        }

        var now = ErpTime.UtcNow();
        if (sale is null)
        {
            sale = new Sale { Id = id, CreatedById = actor, CreatedAt = now };
            db.Add(sale);
        }
        else
        {
            await db.Entry(sale).Collection(entry => entry.Items).LoadAsync(ct);
        }

        UpdateItems(sale, products, quantities, db);
        sale.Subtotal = subtotal;
        sale.Discount = discount;
        sale.Total = subtotal - discount;
        sale.UpdatedAt = now;

        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: SaleConfiguration.PrimaryKeyName,
        })
        {
            return Results.Problem("Este rascunho acabou de ser criado. Atualize e tente novamente.", statusCode: 409);
        }

        await transaction.CommitAsync(ct);
        return Results.Ok(SaleResponse.From(sale));
    }

    private static void UpdateItems(
        Sale sale, List<Product> products, Dictionary<Guid, int> quantities, ErpDb db)
    {
        var existing = sale.Items.ToDictionary(item => item.ProductId);
        foreach (var item in existing.Values.Where(item => !quantities.ContainsKey(item.ProductId)))
        {
            sale.Items.Remove(item);
            db.Remove(item);
        }

        foreach (var product in products)
        {
            var quantity = quantities[product.Id];
            if (existing.TryGetValue(product.Id, out var item))
            {
                item.ProductName = product.Name;
                item.Sku = product.Sku;
                item.UnitPrice = product.Price;
                item.Quantity = quantity;
                item.LineTotal = product.Price * quantity;
            }
            else
            {
                var added = new SaleItem
                {
                    SaleId = sale.Id,
                    ProductId = product.Id,
                    ProductName = product.Name,
                    Sku = product.Sku,
                    UnitPrice = product.Price,
                    Quantity = quantity,
                    LineTotal = product.Price * quantity,
                };
                sale.Items.Add(added);
                db.Add(added);
            }
        }
    }

    private static bool CanDiscount(ClaimsPrincipal user) =>
        user.IsInRole(AccessRoles.Admin) || user.IsInRole(AccessRoles.Manager);

    private static async Task<IResult> LinkCustomerAsync(
        Guid id, LinkCustomerRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        if (request.CustomerId == Guid.Empty)
        {
            return Results.Problem("Informe um cliente válido.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var sale = await Sale.LockAsync(db, id, ct);
        if (sale is null)
        {
            return Results.Problem("Venda não encontrada.", statusCode: 404);
        }

        if (sale.CreatedById != user.UserId())
        {
            return Results.Problem("Somente o responsável pelo rascunho pode alterá-lo.", statusCode: 403);
        }

        if (sale.Status != Sale.Draft)
        {
            return Results.Problem("O vínculo só pode ser alterado em um rascunho.", statusCode: 409);
        }

        if (sale.CustomerId != request.CustomerId)
        {
            string? name = null;
            if (request.CustomerId is Guid customerId)
            {
                name = await db.Set<Customer>().Where(customer => customer.Id == customerId)
                    .Select(customer => customer.Name).SingleOrDefaultAsync(ct);
                if (name is null)
                {
                    return CustomerEndpoints.NotFound();
                }
            }

            sale.CustomerId = request.CustomerId;
            sale.CustomerName = name;
            sale.UpdatedAt = ErpTime.UtcNow();
            await db.SaveChangesAsync(ct);
        }

        await db.Entry(sale).Collection(entry => entry.Items).LoadAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(SaleResponse.From(sale));
    }

    private sealed record DraftRequest(DraftItemRequest?[]? Items, decimal? Discount);
    private sealed record DraftItemRequest(Guid ProductId, int Quantity);

    private sealed record LinkCustomerRequest
    {
        public required Guid? CustomerId { get; init; }
    }
}

public sealed record SaleResponse(
    Guid Id, Guid CreatedById, string Status, decimal Subtotal, decimal Discount, decimal Total,
    DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt, DateTimeOffset? ConfirmedAt, Guid? CashSessionId,
    List<SaleItemResponse> Items, DateTimeOffset? CancelledAt, Guid? CancelledById, string? CancelledByName,
    string? CancellationReason, Guid? CustomerId, string? CustomerName,
    string PaymentMethod, string? PaymentReference)
{
    public static SaleResponse From(Sale sale) => new(
        sale.Id, sale.CreatedById, sale.Status, sale.Subtotal, sale.Discount, sale.Total,
        sale.CreatedAt, sale.UpdatedAt, sale.ConfirmedAt, sale.CashSessionId,
        sale.Items.OrderBy(item => item.Sku, StringComparer.Ordinal).Select(SaleItemResponse.From).ToList(),
        sale.CancelledAt, sale.CancelledById, sale.CancelledBy?.Name, sale.CancellationReason,
        sale.CustomerId, sale.CustomerName, sale.PaymentMethod, sale.PaymentReference);
}

public sealed record SaleItemResponse(
    Guid ProductId, string ProductName, string Sku, decimal UnitPrice, int Quantity, decimal LineTotal)
{
    internal static SaleItemResponse From(SaleItem item) =>
        new(item.ProductId, item.ProductName, item.Sku, item.UnitPrice, item.Quantity, item.LineTotal);
}
