using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Cash;
using Erp.Api.Modules.Stock;
using Microsoft.EntityFrameworkCore;

namespace Erp.Api.Modules.Sales;

public static class CashSaleEndpoints
{
    public static void MapCashSales(this RouteGroupBuilder api)
    {
        api.MapPost("/sales/{id:guid}/confirm", ConfirmAsync).RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Cashier));
    }

    private static async Task<IResult> ConfirmAsync(
        Guid id, ConfirmRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        if (request.CashSessionId is not Guid cashSessionId || cashSessionId == Guid.Empty ||
            request.ExpectedUpdatedAt is not DateTimeOffset expected)
        {
            return Results.Problem("Informe a sessão de caixa e a versão do rascunho conferido.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var sale = await Sale.LockAsync(db, id, ct);
        if (sale is null)
        {
            return Results.Problem("Venda não encontrada.", statusCode: 404);
        }

        var actor = user.UserId();
        if (sale.CreatedById != actor)
        {
            return Results.Problem("Somente o responsável pela venda pode confirmá-la.", statusCode: 403);
        }

        if (sale.Status == Sale.Confirmed)
        {
            if (sale.CashSessionId != cashSessionId || sale.ConfirmedDraftUpdatedAt != expected)
            {
                return Conflict("A venda já foi confirmada com outra versão do rascunho ou sessão de caixa.");
            }

            await db.Entry(sale).Collection(entry => entry.Items).LoadAsync(ct);
            return Results.Ok(SaleResponse.From(sale));
        }

        if (sale.Status != Sale.Draft)
        {
            return Conflict("A venda já foi estornada.");
        }

        if (sale.UpdatedAt != expected)
        {
            return Conflict("O rascunho mudou. Recarregue a venda e confira os itens e o total.");
        }

        if (sale.Discount > 0 && !user.IsInRole(AccessRoles.Admin) && !user.IsInRole(AccessRoles.Manager))
        {
            return Results.Problem("Seu perfil não pode confirmar uma venda com desconto.", statusCode: 403);
        }

        var cashSession = await CashSession.LockAsync(db, cashSessionId, ct);
        if (cashSession is not null && cashSession.OpenedById != actor)
        {
            return Results.Problem("A confirmação exige uma sessão de caixa do próprio operador.", statusCode: 403);
        }

        if (cashSession is null || cashSession.ClosedAt is not null)
        {
            return Conflict("Abra uma sessão de caixa para confirmar a venda.");
        }

        await db.Entry(sale).Collection(entry => entry.Items).LoadAsync(ct);
        var quantities = sale.Items.ToDictionary(item => item.ProductId, item => item.Quantity);
        if (quantities.Count == 0)
        {
            return Conflict("A venda precisa ter ao menos um item.");
        }

        var products = await StockLocks.LockProductsAsync(db, quantities.Keys.ToArray(), ct);
        if (products.Count != quantities.Count || products.Any(product => !product.Active))
        {
            return Conflict("Um ou mais produtos ficaram indisponíveis no catálogo.");
        }

        var insufficient = products.FirstOrDefault(product => product.OnHand < quantities[product.Id]);
        if (insufficient is not null)
        {
            return Conflict($"Estoque insuficiente para {insufficient.Name}. Saldo disponível: {insufficient.OnHand}.");
        }

        var now = ErpTime.UtcNow();
        foreach (var product in products)
        {
            var quantity = quantities[product.Id];
            product.OnHand -= quantity;
            db.Add(new StockMovement
            {
                ProductId = product.Id,
                Kind = StockMovementKinds.Sale,
                Quantity = -quantity,
                BalanceAfter = product.OnHand,
                OriginId = sale.Id,
                SaleId = sale.Id,
                ActorId = actor,
                CreatedAt = now
            });
        }

        sale.Status = Sale.Confirmed;
        sale.CashSessionId = cashSession.Id;
        sale.ConfirmedDraftUpdatedAt = expected.ToUniversalTime();
        sale.ConfirmedAt = now;
        sale.UpdatedAt = now;

        db.Add(new CashMovement
        {
            CashSessionId = cashSession.Id,
            Kind = CashMovementKinds.Receipt,
            Amount = sale.Total,
            Reason = $"Venda em dinheiro · {sale.Id.ToString()[..8].ToUpperInvariant()}",
            ActorId = actor,
            CreatedAt = now,
            SaleId = sale.Id
        });
        db.Add(new SaleEvent
        {
            SaleId = sale.Id,
            Kind = SaleEventKinds.Confirmation,
            ActorId = actor,
            CreatedAt = now
        });

        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(SaleResponse.From(sale));
    }

    private static IResult Conflict(string detail) => Results.Problem(detail, statusCode: 409);

    private sealed record ConfirmRequest(Guid? CashSessionId, DateTimeOffset? ExpectedUpdatedAt);
}
