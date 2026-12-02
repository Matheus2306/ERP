using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Finance;
using Erp.Api.Modules.Stock;
using Microsoft.EntityFrameworkCore;

namespace Erp.Api.Modules.Purchasing;

internal static class PurchaseCorrectionEndpoints
{
    internal static async Task<IResult> CorrectAsync(
        Guid id, CorrectionRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var reason = request.Reason?.Trim();
        if (reason is not { Length: > 0 and <= Purchase.MaxCorrectionReasonLength } || reason.Contains('\0'))
        {
            return Results.Problem("Informe um motivo de correção com até 300 caracteres.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var purchase = await Purchase.LockAsync(db, id, ct);
        if (purchase is null)
        {
            return Results.Problem("Compra não encontrada.", statusCode: 404);
        }

        if (purchase.Status == Purchase.Corrected)
        {
            if (purchase.CorrectionReason != reason)
            {
                return Conflict("O recebimento já foi corrigido com outro motivo.");
            }

            await db.Entry(purchase).Collection(entry => entry.Items).LoadAsync(ct);
            return Results.Ok(PurchaseEndpoints.PurchaseResponse.From(purchase));
        }

        if (purchase.Status != Purchase.Received || purchase.ReceivedAt is not DateTimeOffset receivedAt)
        {
            return Conflict("Somente compras recebidas podem ser corrigidas.");
        }

        var payable = await Payable.LockByPurchaseAsync(db, id, ct);
        if (payable is null || payable.VoidedAt is not null)
        {
            return Conflict("A obrigação original da compra está indisponível.");
        }

        await db.Entry(purchase).Collection(entry => entry.Items).LoadAsync(ct);
        var quantities = purchase.Items.ToDictionary(item => item.ProductId, item => item.Quantity);
        var products = await StockLocks.LockProductsAsync(db, quantities.Keys.ToArray(), ct);
        if (quantities.Count == 0 || products.Count != quantities.Count)
        {
            return Conflict("Um ou mais produtos do recebimento estão indisponíveis.");
        }

        var insufficient = products.FirstOrDefault(product => product.OnHand < quantities[product.Id]);
        if (insufficient is not null)
        {
            return Conflict($"Estoque insuficiente para corrigir o recebimento de {insufficient.Sku}.");
        }

        var paid = await Payable.PaidAmountAsync(db, payable.Id, ct);
        var actor = user.UserId();
        var now = ErpTime.UtcNow();
        if (now < receivedAt)
        {
            return Conflict("O relógio da loja está anterior ao recebimento. Confira a data e tente novamente.");
        }

        foreach (var product in products)
        {
            var quantity = quantities[product.Id];
            product.OnHand -= quantity;
            db.Add(new StockMovement
            {
                ProductId = product.Id,
                Kind = StockMovementKinds.PurchaseCorrection,
                Quantity = -quantity,
                BalanceAfter = product.OnHand,
                OriginId = purchase.Id,
                PurchaseId = purchase.Id,
                CreatedAt = now,
                ActorId = actor,
                Reason = reason
            });
        }

        payable.VoidedAt = now;
        if (paid > 0)
        {
            db.Add(new SupplierCredit
            {
                PurchaseId = purchase.Id,
                Amount = paid
            });
        }

        purchase.Status = Purchase.Corrected;
        purchase.CorrectedAt = now;
        purchase.CorrectedById = actor;
        purchase.CorrectionReason = reason;
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(PurchaseEndpoints.PurchaseResponse.From(purchase));
    }

    private static IResult Conflict(string detail) => Results.Problem(detail, statusCode: 409);

    internal sealed record CorrectionRequest(string? Reason);
}
