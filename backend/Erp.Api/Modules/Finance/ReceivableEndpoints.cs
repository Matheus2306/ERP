using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Sales;
using Microsoft.EntityFrameworkCore;

namespace Erp.Api.Modules.Finance;

public static class ReceivableEndpoints
{
    public static void MapReceivables(this RouteGroupBuilder api)
    {
        var routes = api.MapGroup("/finance/receivables").RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Finance));
        routes.MapGet("", ListAsync);
        routes.MapGet("/{saleId:guid}", FindAsync);
        routes.MapPut("/{saleId:guid}/settlement", SettleAsync);
    }

    private static async Task<IResult> ListAsync(ErpDb db, CancellationToken ct)
    {
        var receivables = WithDetails(db).AsNoTracking()
            .OrderBy(entry => entry.DueDate).ThenBy(entry => entry.SaleId);
        return Results.Ok((await receivables.ToListAsync(ct)).ConvertAll(ReceivableResponse.From));
    }

    private static async Task<IResult> FindAsync(Guid saleId, ErpDb db, CancellationToken ct)
    {
        var receivable = await WithDetails(db).AsNoTracking().SingleOrDefaultAsync(entry => entry.SaleId == saleId, ct);
        return receivable is null ? NotFound() : Results.Ok(ReceivableResponse.From(receivable));
    }

    private static async Task<IResult> SettleAsync(
        Guid saleId, SettlementRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var accountId = request.AccountId?.Trim();
        var reference = FinancialReference.Normalize(request.Reference);
        if (request.Fee is not decimal fee || !Money.IsValid(fee) ||
            accountId is not { Length: > 0 and <= 20 } || accountId.Contains('\0') ||
            reference is null || request.SettledOn is not DateOnly settledOn)
        {
            return Results.Problem("Informe taxa, conta de destino, referência operacional e data válidas.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var sale = await Sale.LockAsync(db, saleId, ct);
        if (sale is null)
        {
            return NotFound();
        }

        var receivable = await WithDetails(db).SingleOrDefaultAsync(entry => entry.SaleId == saleId, ct);
        if (receivable is null)
        {
            return NotFound();
        }

        if (receivable.Settlement is { } previous)
        {
            return previous.Fee == fee && previous.AccountId == accountId &&
                previous.Reference == reference && previous.SettledOn == settledOn
                ? Results.Ok(ReceivableResponse.From(receivable))
                : Results.Problem("O recebível já foi liquidado com outros dados.", statusCode: 409);
        }

        if (fee > receivable.GrossAmount)
        {
            return Results.Problem("A taxa deve ser menor que o bruto ou igual a ele.", statusCode: 400);
        }

        if (sale.ConfirmedAt is not DateTimeOffset confirmedAt || sale.Status != Sale.Confirmed)
        {
            return Results.Problem("A venda precisa estar confirmada para liquidar o recebível.", statusCode: 409);
        }

        if (settledOn < ErpTime.StoreDate(confirmedAt) || settledOn > ErpTime.Today)
        {
            return Results.Problem("A data da liquidação deve estar entre a data da venda e hoje.", statusCode: 400);
        }

        var account = await db.Set<FinancialAccount>().SingleOrDefaultAsync(entry => entry.Id == accountId, ct);
        if (account is null)
        {
            return Results.Problem("Conta financeira não encontrada.", statusCode: 400);
        }

        var actorId = user.UserId();
        var actor = await db.Set<ErpUser>().SingleAsync(entry => entry.Id == actorId, ct);
        var createdAt = ErpTime.UtcNow();
        var netAmount = receivable.GrossAmount - fee;
        var movement = new FinancialMovement
        {
            AccountId = account.Id,
            Kind = FinancialMovement.CardSettlement,
            OriginId = receivable.SaleId,
            Amount = netAmount,
            Reference = reference,
            OccurredOn = settledOn,
            CreatedAt = createdAt,
            ActorId = actor.Id
        };
        var settlement = new CardSettlement
        {
            SaleId = receivable.SaleId,
            GrossAmount = receivable.GrossAmount,
            Fee = fee,
            NetAmount = netAmount,
            AccountId = account.Id,
            Account = account,
            FinancialMovementId = movement.Id,
            Reference = reference,
            SettledOn = settledOn,
            CreatedAt = createdAt,
            ActorId = actor.Id,
            Actor = actor
        };

        receivable.Settlement = settlement;
        db.Add(movement);
        db.Add(settlement);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(ReceivableResponse.From(receivable));
    }

    private static IQueryable<CardReceivable> WithDetails(ErpDb db) =>
        db.Set<CardReceivable>()
            .Include(entry => entry.Sale)
            .Include(entry => entry.Settlement).ThenInclude(settlement => settlement!.Account)
            .Include(entry => entry.Settlement).ThenInclude(settlement => settlement!.Actor);

    private static IResult NotFound() =>
        Results.Problem("Recebível de cartão não encontrado.", statusCode: 404);

    private sealed record SettlementRequest(decimal? Fee, string? AccountId, string? Reference, DateOnly? SettledOn);

    private sealed record ReceivableResponse(
        Guid SaleId, decimal GrossAmount, DateOnly DueDate, string? PaymentReference, DateTimeOffset? ConfirmedAt,
        string Status, SettlementResponse? Settlement)
    {
        public static ReceivableResponse From(CardReceivable receivable) =>
            new(receivable.SaleId, receivable.GrossAmount, receivable.DueDate, receivable.Sale.PaymentReference,
                receivable.Sale.ConfirmedAt, receivable.Settlement is null ? "pending" : "settled",
                receivable.Settlement is { } settlement ? SettlementResponse.From(settlement) : null);
    }

    private sealed record SettlementResponse(
        decimal GrossAmount, decimal Fee, decimal NetAmount, string AccountId, string AccountName, string Reference,
        DateOnly SettledOn, Guid ActorId, string ActorName, Guid FinancialMovementId, DateTimeOffset CreatedAt)
    {
        public static SettlementResponse From(CardSettlement settlement) =>
            new(settlement.GrossAmount, settlement.Fee, settlement.NetAmount, settlement.AccountId, settlement.Account.Name,
                settlement.Reference, settlement.SettledOn, settlement.ActorId, settlement.Actor.Name,
                settlement.FinancialMovementId, settlement.CreatedAt);
    }
}
