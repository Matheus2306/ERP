using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Cash;
using Erp.Api.Modules.Finance;
using Erp.Api.Modules.Stock;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Sales;

public static class SaleReturnEndpoints
{
    public static void MapSaleReturns(this RouteGroupBuilder api)
    {
        var returns = api.MapGroup("/sales/{id:guid}/returns");
        returns.MapGet("", ListAsync).RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Cashier));
        returns.MapPut("/{returnId:guid}", RegisterAsync).RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager));
        returns.MapPut("/{returnId:guid}/refund", RefundAsync).RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager));
    }

    private static async Task<IResult> ListAsync(Guid id, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var actor = user.UserId();
        var seesAll = !user.IsInRole(AccessRoles.Cashier);
        if (!await db.Set<Sale>().AnyAsync(sale => sale.Id == id && (seesAll || sale.CreatedById == actor), ct))
        {
            return Results.Problem("Venda não encontrada.", statusCode: 404);
        }

        var entries = await Entries(db).Where(entry => entry.SaleId == id)
            .OrderBy(entry => entry.CreatedAt).ThenBy(entry => entry.Id).ToListAsync(ct);
        return Results.Ok(entries.ConvertAll(Response));
    }

    private static async Task<IResult> RegisterAsync(
        Guid id, Guid returnId, ReturnRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var reason = request.Reason?.Trim();
        if (returnId == Guid.Empty || reason is not { Length: > 0 and <= SaleEvent.MaxReasonLength } ||
            reason.Contains('\0') || request.Items is not { Length: > 0 and <= 100 } items)
        {
            return BadRequest("Informe o motivo e de 1 a 100 itens para devolver.");
        }

        var requested = new Dictionary<Guid, ItemRequest>(items.Length);
        foreach (var item in items)
        {
            if (item is null || item.ProductId == Guid.Empty || item.Quantity is < 1 or > SaleItem.MaximumQuantity ||
                item.Destination is not (SaleReturnItem.Restock or SaleReturnItem.Damaged) ||
                !requested.TryAdd(item.ProductId, item))
            {
                return BadRequest("Informe um destino e uma quantidade positiva para cada produto, sem repetir produtos.");
            }
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var sale = await Sale.LockAsync(db, id, ct);
        if (sale is null)
        {
            return Results.Problem("Venda não encontrada.", statusCode: 404);
        }

        var existing = await Entries(db).SingleOrDefaultAsync(entry => entry.Id == returnId, ct);
        if (existing is not null)
        {
            return existing.SaleId == id && existing.Reason == reason && existing.Items.Count == requested.Count &&
                existing.Items.All(item => requested.TryGetValue(item.ProductId, out var input) &&
                    item.Quantity == input.Quantity && item.Destination == input.Destination)
                ? Results.Ok(Response(existing))
                : Conflict("O identificador já pertence a outra devolução.");
        }

        if (sale.Status != Sale.Confirmed)
        {
            return Conflict("Selecione uma venda confirmada para devolver itens.");
        }

        await db.Entry(sale).Collection(entry => entry.Items).LoadAsync(ct);
        var returned = await db.Set<SaleReturnItem>().Where(item => item.SaleId == id)
            .GroupBy(item => item.ProductId)
            .ToDictionaryAsync(group => group.Key, group => group.Sum(item => item.Quantity), ct);
        var lines = AllocateItems(sale, returnId, requested, returned);
        if (lines is null)
        {
            return Conflict("Um ou mais itens excedem a quantidade disponível para devolver.");
        }

        CashSession? session = null;
        if (sale.PaymentMethod == SalePayment.Cash)
        {
            session = sale.CashSessionId is Guid cashId ? await CashSession.LockAsync(db, cashId, ct) : null;
            if (session is null)
            {
                return Conflict("Sessão de caixa original indisponível.");
            }
        }

        var restock = lines.Where(line => line.Destination == SaleReturnItem.Restock)
            .ToDictionary(line => line.ProductId, line => line.Quantity);
        var products = await StockLocks.LockProductsAsync(db, restock.Keys.ToArray(), ct);
        if (products.Count != restock.Count ||
            products.Any(product => product.OnHand > int.MaxValue - restock[product.Id]))
        {
            return Conflict("Um ou mais itens excedem o limite de saldo disponível para reposição.");
        }

        var entry = new SaleReturn
        {
            Id = returnId,
            SaleId = id,
            Reason = reason,
            Amount = lines.Sum(line => line.Amount),
            ActorId = user.UserId(),
            CreatedAt = ErpTime.UtcNow(),
        };
        entry.Items.AddRange(lines);
        db.Add(entry);
        foreach (var product in products)
        {
            var quantity = restock[product.Id];
            product.OnHand += quantity;
            db.Add(new StockMovement
            {
                ProductId = product.Id,
                Kind = StockMovementKinds.Return,
                Quantity = quantity,
                BalanceAfter = product.OnHand,
                OriginId = entry.Id,
                ReturnId = entry.Id,
                SaleId = id,
                ActorId = entry.ActorId,
                CreatedAt = entry.CreatedAt,
                Reason = reason,
            });
        }

        if (session is not null && entry.Amount > 0)
        {
            db.Add(new CashMovement
            {
                CashSessionId = session.Id,
                Kind = CashMovementKinds.Refund,
                Amount = entry.Amount,
                Reason = reason,
                ActorId = entry.ActorId,
                CreatedAt = entry.CreatedAt,
                SaleId = id,
                ReturnId = entry.Id,
                PostClose = session.ClosedAt is not null,
            });
        }

        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: SaleReturn.PrimaryKeyName,
        })
        {
            return Conflict("O identificador já pertence a outra devolução.");
        }

        var result = await Entries(db).SingleAsync(candidate => candidate.Id == returnId, ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(Response(result));
    }

    private static List<SaleReturnItem>? AllocateItems(
        Sale sale, Guid returnId, Dictionary<Guid, ItemRequest> requested, Dictionary<Guid, int> returned)
    {
        var lines = new List<SaleReturnItem>(requested.Count);
        decimal runningGross = 0, runningNet = 0;
        foreach (var item in sale.Items.OrderBy(item => item.ProductId))
        {
            // Allocate the original discount by cumulative item value, then allocate cents over returned units.
            runningGross += item.LineTotal;
            var adjustedTotal = sale.Subtotal == 0 ? 0 : Round(runningGross * sale.Total / sale.Subtotal);
            var lineNet = adjustedTotal - runningNet;
            runningNet = adjustedTotal;
            if (!requested.TryGetValue(item.ProductId, out var input))
            {
                continue;
            }

            var alreadyReturned = returned.GetValueOrDefault(item.ProductId);
            var cumulativeQuantity = alreadyReturned + input.Quantity;
            if (cumulativeQuantity > item.Quantity)
            {
                return null;
            }

            lines.Add(new SaleReturnItem
            {
                ReturnId = returnId,
                SaleId = sale.Id,
                ProductId = item.ProductId,
                Destination = input.Destination!,
                Quantity = input.Quantity,
                Amount = Round(lineNet * cumulativeQuantity / item.Quantity) -
                    Round(lineNet * alreadyReturned / item.Quantity),
            });
        }

        return lines.Count == requested.Count ? lines : null;
    }

    private static async Task<IResult> RefundAsync(
        Guid id, Guid returnId, RefundRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var reference = FinancialReference.Normalize(request.Reference)?.ToUpperInvariant();
        var accountId = request.AccountId?.Trim();
        if (reference is null || request.RefundedOn is not DateOnly refundedOn || refundedOn > ErpTime.Today ||
            accountId is not { Length: > 0 and <= 20 } || accountId.Contains('\0'))
        {
            return BadRequest("Informe a conta, a referência operacional e a data em que a restituição foi efetivada.");
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var sale = await Sale.LockAsync(db, id, ct);
        var entry = sale is null ? null : await db.Set<SaleReturn>().Include(candidate => candidate.RefundMovement)
            .SingleOrDefaultAsync(candidate => candidate.SaleId == id && candidate.Id == returnId, ct);
        if (sale is null || entry is null)
        {
            return Results.Problem("Devolução não encontrada.", statusCode: 404);
        }

        if (entry.RefundMovement is { } previous)
        {
            if (previous.AccountId != accountId || previous.OccurredOn != refundedOn || previous.Reference != reference)
            {
                return Conflict("A restituição já foi confirmada com outros dados.");
            }
        }
        else
        {
            if (sale.PaymentMethod == SalePayment.Cash || entry.Amount == 0)
            {
                return Conflict("Esta devolução não tem valor a restituir externamente.");
            }

            if (refundedOn < ErpTime.StoreDate(entry.CreatedAt) ||
                !await db.Set<FinancialAccount>().AnyAsync(account => account.Id == accountId, ct))
            {
                return BadRequest("Use uma conta cadastrada e uma data a partir da devolução.");
            }

            entry.RefundMovement = new FinancialMovement
            {
                AccountId = accountId,
                Kind = FinancialMovement.CustomerRefund,
                OriginId = entry.Id,
                Amount = -entry.Amount,
                Reference = reference,
                OccurredOn = refundedOn,
                CreatedAt = ErpTime.UtcNow(),
                ActorId = user.UserId(),
            };
            db.Add(entry.RefundMovement);
            try
            {
                await db.SaveChangesAsync(ct);
            }
            catch (DbUpdateException error) when (error.InnerException is PostgresException
            {
                SqlState: PostgresErrorCodes.UniqueViolation,
                ConstraintName: FinancialMovement.CustomerRefundReferenceIndex,
            })
            {
                return Conflict("A referência já foi usada para confirmar outra restituição.");
            }
        }

        var result = await Entries(db).SingleAsync(candidate => candidate.Id == returnId, ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(Response(result));
    }

    private static IQueryable<SaleReturn> Entries(ErpDb db) =>
        db.Set<SaleReturn>().AsNoTracking().Include(entry => entry.Sale).Include(entry => entry.Actor)
            .Include(entry => entry.RefundMovement).Include(entry => entry.Items).ThenInclude(item => item.OriginalItem);

    private static ReturnResponse Response(SaleReturn entry)
    {
        var movement = entry.RefundMovement;
        var status = entry.Amount == 0 ? "not-required" : movement is not null || entry.Sale.PaymentMethod == SalePayment.Cash
            ? "confirmed" : "pending";
        var refund = movement is null ? null : new RefundResponse(
            movement.Id, movement.AccountId, movement.Reference, movement.OccurredOn, movement.ActorId);
        return new(entry.Id, entry.SaleId, entry.Reason, entry.Amount, entry.CreatedAt, entry.ActorId, entry.Actor.Name,
            entry.Sale.PaymentMethod, status, refund, entry.Items.OrderBy(item => item.OriginalItem.Sku)
                .Select(item => new ItemResponse(item.ProductId, item.OriginalItem.Sku, item.OriginalItem.ProductName,
                    item.Quantity, item.Destination, item.Amount)).ToList());
    }

    private static decimal Round(decimal value) => decimal.Round(value, 2, MidpointRounding.AwayFromZero);

    private static IResult BadRequest(string detail) => Results.Problem(detail, statusCode: 400);

    private static IResult Conflict(string detail) => Results.Problem(detail, statusCode: 409);

    private sealed record ReturnRequest(string? Reason, ItemRequest?[]? Items);
    private sealed record ItemRequest(Guid ProductId, int Quantity, string? Destination);
    private sealed record RefundRequest(string? AccountId, string? Reference, DateOnly? RefundedOn);
    private sealed record ItemResponse(Guid ProductId, string Sku, string ProductName, int Quantity, string Destination, decimal Amount);
    private sealed record RefundResponse(Guid Id, string AccountId, string Reference, DateOnly RefundedOn, Guid ActorId);
    private sealed record ReturnResponse(
        Guid Id, Guid SaleId, string Reason, decimal Amount, DateTimeOffset CreatedAt, Guid ActorId, string ActorName,
        string PaymentMethod, string RefundStatus, RefundResponse? Refund, List<ItemResponse> Items);
}
