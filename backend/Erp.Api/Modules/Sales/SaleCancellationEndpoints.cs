using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Cash;
using Erp.Api.Modules.Stock;
using Microsoft.EntityFrameworkCore;

namespace Erp.Api.Modules.Sales;

public static class SaleCancellationEndpoints
{
    public static void MapSaleCancellation(this RouteGroupBuilder api)
    {
        api.MapPost("/sales/{id:guid}/cancel", CancelAsync).RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager));
    }

    private static async Task<IResult> CancelAsync(
        Guid id, CancelRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var reason = request.Reason?.Trim();
        if (reason is not { Length: > 0 and <= SaleEvent.MaxReasonLength } || reason.Contains('\0'))
        {
            return Results.Problem("Informe um motivo de estorno com até 300 caracteres.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var sale = await Sale.LockAsync(db, id, ct);
        if (sale is null)
        {
            return Results.Problem("Venda não encontrada.", statusCode: 404);
        }

        if (sale.Status == Sale.Cancelled)
        {
            if (!string.Equals(sale.CancellationReason, reason, StringComparison.Ordinal))
            {
                return Conflict("A venda já foi estornada com outro motivo.");
            }

            await db.Entry(sale).Collection(entry => entry.Items).LoadAsync(ct);
            await db.Entry(sale).Reference(entry => entry.CancelledBy).LoadAsync(ct);
            return Results.Ok(SaleResponse.From(sale));
        }

        if (sale.Status != Sale.Confirmed)
        {
            return Conflict("Somente vendas confirmadas podem ser estornadas.");
        }

        if (sale.CashSessionId is not Guid cashSessionId ||
            await db.Set<SaleReturn>().AnyAsync(entry => entry.SaleId == id, ct))
        {
            return Conflict("Use uma devolução para corrigir os itens dessa venda.");
        }

        var cashSession = await CashSession.LockAsync(db, cashSessionId, ct);
        if (cashSession is null)
        {
            return Conflict("Sessão de caixa original indisponível.");
        }

        await db.Entry(sale).Collection(entry => entry.Items).LoadAsync(ct);
        var quantities = sale.Items.ToDictionary(item => item.ProductId, item => item.Quantity);
        var products = await StockLocks.LockProductsAsync(db, quantities.Keys.ToArray(), ct);
        if (quantities.Count == 0 || products.Count != quantities.Count)
        {
            return Conflict("Um ou mais itens da venda original estão indisponíveis.");
        }

        if (products.Any(product => product.OnHand > int.MaxValue - quantities[product.Id]))
        {
            return Conflict("A quantidade devolvida ultrapassa o limite de saldo do produto.");
        }

        var actor = user.UserId();
        var cancelledBy = await db.Set<ErpUser>().SingleAsync(candidate => candidate.Id == actor, ct);
        var now = ErpTime.UtcNow();
        foreach (var product in products)
        {
            var quantity = quantities[product.Id];
            product.OnHand += quantity;
            db.Add(new StockMovement
            {
                ProductId = product.Id,
                Kind = StockMovementKinds.Reversal,
                Quantity = quantity,
                BalanceAfter = product.OnHand,
                OriginId = sale.Id,
                SaleId = sale.Id,
                ActorId = actor,
                CreatedAt = now,
                Reason = reason
            });
        }

        db.Add(new CashMovement
        {
            CashSessionId = cashSession.Id,
            Kind = CashMovementKinds.Reversal,
            Amount = sale.Total,
            Reason = reason,
            ActorId = actor,
            CreatedAt = now,
            SaleId = sale.Id,
            PostClose = cashSession.ClosedAt is not null
        });
        db.Add(new SaleEvent
        {
            SaleId = sale.Id,
            Kind = SaleEventKinds.Cancellation,
            ActorId = actor,
            CreatedAt = now,
            Reason = reason
        });
        sale.Status = Sale.Cancelled;
        sale.CancelledAt = now;
        sale.CancelledById = actor;
        sale.CancelledBy = cancelledBy;
        sale.CancellationReason = reason;
        sale.UpdatedAt = now;

        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(SaleResponse.From(sale));
    }

    private static IResult Conflict(string detail) => Results.Problem(detail, statusCode: 409);

    private sealed record CancelRequest(string? Reason);
}
