using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Purchasing;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Finance;

internal static class SupplierCreditEndpoints
{
    internal static void MapSupplierCredits(this RouteGroupBuilder api)
    {
        var routes = api.MapGroup("/finance/supplier-credits").RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Finance));
        routes.MapGet("", ListAsync);
        routes.MapPut("/{id:guid}/settlement", SettleAsync);
    }

    private static async Task<IResult> ListAsync(Guid? purchaseId, ErpDb db, CancellationToken ct)
    {
        var query = WithDetails(db).AsNoTracking();
        if (purchaseId is Guid id)
        {
            query = query.Where(credit => credit.PurchaseId == id);
        }

        var credits = await query.OrderByDescending(credit => credit.Purchase.CorrectedAt)
            .ThenBy(credit => credit.PurchaseId).ToListAsync(ct);
        return Results.Ok(credits.ConvertAll(CreditResponse.From));
    }

    private static async Task<IResult> SettleAsync(
        Guid id, SettlementRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var accountId = request.AccountId?.Trim();
        var reference = FinancialReference.Normalize(request.Reference);
        if (accountId is not { Length: > 0 and <= 20 } || accountId.Contains('\0') || reference is null ||
            request.SettledOn is not DateOnly settledOn)
        {
            return Results.Problem("Informe conta de destino, referência operacional e data válidas.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var purchase = await Purchase.LockAsync(db, id, ct);
        if (purchase?.CorrectedAt is not DateTimeOffset correctedAt)
        {
            return NotFound();
        }

        var credit = await WithDetails(db).SingleOrDefaultAsync(entry => entry.PurchaseId == id, ct);
        if (credit is null)
        {
            return NotFound();
        }

        if (credit.Settlement is { } previous)
        {
            return previous.AccountId == accountId && previous.Reference == reference && previous.SettledOn == settledOn
                ? Results.Ok(CreditResponse.From(credit))
                : Results.Problem("O crédito já foi liquidado com outros dados.", statusCode: 409);
        }

        if (settledOn < ErpTime.StoreDate(correctedAt) || settledOn > ErpTime.Today)
        {
            return Results.Problem("Informe uma data entre a correção da compra e hoje.", statusCode: 400);
        }

        var account = await db.Set<FinancialAccount>().SingleOrDefaultAsync(entry => entry.Id == accountId, ct);
        if (account is null)
        {
            return Results.Problem("Selecione uma conta de destino válida.", statusCode: 400);
        }

        var actorId = user.UserId();
        var actor = await db.Set<ErpUser>().SingleAsync(entry => entry.Id == actorId, ct);
        var now = ErpTime.UtcNow();
        var movement = new FinancialMovement
        {
            AccountId = account.Id,
            Kind = FinancialMovement.SupplierRefund,
            OriginId = credit.PurchaseId,
            Amount = credit.Amount,
            Reference = reference,
            OccurredOn = settledOn,
            CreatedAt = now,
            ActorId = actor.Id
        };
        var settlement = new SupplierCreditSettlement
        {
            PurchaseId = credit.PurchaseId,
            AccountId = account.Id,
            Account = account,
            FinancialMovementId = movement.Id,
            Reference = reference,
            SettledOn = settledOn,
            ActorId = actor.Id,
            Actor = actor,
            CreatedAt = now
        };
        credit.Settlement = settlement;
        db.Add(movement);
        db.Add(settlement);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: SupplierCreditSettlementConfiguration.AccountReferenceIndex,
        })
        {
            return Results.Problem("Essa referência já liquidou outro crédito nessa conta.", statusCode: 409);
        }

        await transaction.CommitAsync(ct);
        return Results.Ok(CreditResponse.From(credit));
    }

    private static IQueryable<SupplierCredit> WithDetails(ErpDb db) =>
        db.Set<SupplierCredit>().Include(credit => credit.Purchase)
            .Include(credit => credit.Settlement).ThenInclude(settlement => settlement!.Account)
            .Include(credit => credit.Settlement).ThenInclude(settlement => settlement!.Actor);

    private static IResult NotFound() => Results.Problem("Crédito com fornecedor não encontrado.", statusCode: 404);

    private sealed record SettlementRequest(string? AccountId, string? Reference, DateOnly? SettledOn);

    private sealed record CreditResponse(
        Guid Id, Guid PurchaseId, Guid SupplierId, string SupplierName, string PurchaseReference, decimal Amount,
        DateTimeOffset? CreatedAt, Guid? CreatedById, string Status, SettlementResponse? Settlement)
    {
        public static CreditResponse From(SupplierCredit credit) =>
            new(credit.PurchaseId, credit.PurchaseId, credit.Purchase.SupplierId, credit.Purchase.SupplierName,
                credit.Purchase.Reference, credit.Amount, credit.Purchase.CorrectedAt, credit.Purchase.CorrectedById,
                credit.Settlement is null ? "pending" : "settled",
                credit.Settlement is { } settlement ? SettlementResponse.From(settlement) : null);
    }

    private sealed record SettlementResponse(
        string AccountId, string AccountName, string Reference, DateOnly SettledOn, Guid ActorId, string ActorName,
        Guid FinancialMovementId, DateTimeOffset CreatedAt)
    {
        public static SettlementResponse From(SupplierCreditSettlement settlement) =>
            new(settlement.AccountId, settlement.Account.Name, settlement.Reference, settlement.SettledOn,
                settlement.ActorId, settlement.Actor.Name, settlement.FinancialMovementId, settlement.CreatedAt);
    }
}
