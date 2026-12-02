using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Opening;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Finance;

public static class PayableEndpoints
{
    public static void MapPayables(this RouteGroupBuilder api)
    {
        var routes = api.MapGroup("/finance/payables").RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Finance));
        routes.MapGet("", ListAsync);
        routes.MapGet("/{id:guid}", FindAsync);
        routes.MapPut("/{id:guid}/payments/{operationId:guid}", PayAsync);
        api.MapSupplierCredits();
    }

    private static async Task<IResult> ListAsync(Guid? purchaseId, ErpDb db, CancellationToken ct)
    {
        var query = db.Set<Payable>().AsNoTracking();
        if (purchaseId is { } id) query = query.Where(payable => payable.PurchaseId == id);

        return Results.Ok(await Project(query.OrderBy(payable => payable.DueDate).ThenBy(payable => payable.Id), db)
            .ToListAsync(ct));
    }

    private static async Task<IResult> FindAsync(Guid id, ErpDb db, CancellationToken ct)
    {
        var payable = await ReadAsync(db, id, ct);
        return payable is null ? NotFound() : Results.Ok(payable);
    }

    private static async Task<IResult> PayAsync(
        Guid id, Guid operationId, PaymentRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var reference = FinancialReference.Normalize(request.Reference);
        var accountId = request.AccountId?.Trim();
        var today = ErpTime.Today;
        if (operationId == Guid.Empty || request.Amount is not decimal amount || amount <= 0 || !Money.IsValid(amount) ||
            accountId is not { Length: > 0 and <= 20 } || accountId.Contains('\0') || reference is null ||
            request.PaidOn is not DateOnly paidOn || paidOn == DateOnly.MinValue || paidOn > today)
        {
            return Results.Problem(
                "Informe conta, valor positivo com até duas casas decimais, referência e data de pagamento válida.",
                statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var payable = await Payable.LockAsync(db, id, ct);
        if (payable is null)
        {
            return NotFound();
        }

        var previous = await db.Set<PayablePayment>().AsNoTracking()
            .SingleOrDefaultAsync(payment => payment.Id == operationId, ct);
        if (previous is not null)
        {
            if (previous.PayableId != id || previous.Amount != amount || previous.AccountId != accountId ||
                previous.PaidOn != paidOn || previous.Reference != reference)
            {
                return OperationConflict();
            }

            return Results.Ok(await ReadAsync(db, id, ct));
        }

        if (payable.VoidedAt is not null)
        {
            return Results.Problem("A obrigação foi encerrada por uma correção de recebimento.", statusCode: 409);
        }

        var cutoff = await (from row in db.Set<OpeningPayable>()
                            join load in db.Set<OpeningLoad>() on row.LoadId equals load.Id
                            where row.PayableId == id
                            select (DateOnly?)load.CutoffDate).SingleOrDefaultAsync(ct);
        if (cutoff is DateOnly openingDate && paidOn < openingDate)
        {
            return Results.Problem("A baixa de abertura deve ocorrer na data de corte ou depois dela.", statusCode: 400);
        }

        var paidAmount = await Payable.PaidAmountAsync(db, id, ct);
        if (amount > payable.Amount - paidAmount)
        {
            return Results.Problem("O valor excede o saldo em aberto da obrigação.", statusCode: 409);
        }

        if (!await db.Set<FinancialAccount>().AnyAsync(account => account.Id == accountId, ct))
        {
            return Results.Problem("Selecione uma conta de saída válida.", statusCode: 400);
        }

        var actor = user.UserId();
        var now = ErpTime.UtcNow();
        db.Add(new PayablePayment
        {
            Id = operationId,
            PayableId = id,
            AccountId = accountId,
            Amount = amount,
            PaidOn = paidOn,
            Reference = reference,
            ActorId = actor,
            CreatedAt = now
        });
        db.Add(new FinancialMovement
        {
            AccountId = accountId,
            Kind = FinancialMovement.SupplierPayment,
            OriginId = operationId,
            Amount = -amount,
            Reference = reference,
            OccurredOn = paidOn,
            CreatedAt = now,
            ActorId = actor
        });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: PayablePaymentConfiguration.PrimaryKeyName or "IX_financial_movements_Kind_OriginId"
        })
        {
            return OperationConflict();
        }

        var view = await ReadAsync(db, id, ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(view);
    }

    internal static Task<PayableResponse?> ReadAsync(ErpDb db, Guid id, CancellationToken ct) =>
        Project(db.Set<Payable>().AsNoTracking().Where(payable => payable.Id == id), db).SingleOrDefaultAsync(ct);

    private static IQueryable<PayableResponse> Project(IQueryable<Payable> query, ErpDb db)
    {
        return query.Select(payable => new PayableResponse(
            payable.Id, payable.PurchaseId, payable.SupplierId, payable.Supplier.Name, payable.Reference,
            payable.Amount, payable.DueDate, payable.CreatedAt, payable.VoidedAt, db.Set<PayablePayment>()
                .Where(payment => payment.PayableId == payable.Id)
                .OrderByDescending(payment => payment.PaidOn).ThenByDescending(payment => payment.CreatedAt)
                .ThenBy(payment => payment.Id)
                .Select(payment => new PaymentResponse(
                    payment.Id, payment.AccountId, payment.Account.Name, payment.Amount, payment.PaidOn,
                    payment.Reference, payment.ActorId, payment.Actor.Name, payment.CreatedAt))
                .ToList()));
    }

    private static IResult NotFound() => Results.Problem("Obrigação a pagar não encontrada.", statusCode: 404);

    private static IResult OperationConflict() =>
        Results.Problem("O identificador da baixa já pertence a um pagamento diferente.", statusCode: 409);

    private sealed record PaymentRequest(decimal? Amount, string? AccountId, string? Reference, DateOnly? PaidOn);

    internal sealed record PayableResponse(
        Guid Id, Guid? PurchaseId, Guid SupplierId, string SupplierName, string Reference, decimal Amount,
        DateOnly DueDate, DateTimeOffset CreatedAt, DateTimeOffset? VoidedAt, List<PaymentResponse> Payments)
    {
        public decimal PaidAmount => Payments.Sum(payment => payment.Amount);
        public decimal Outstanding => VoidedAt is null ? Amount - PaidAmount : 0;
        public decimal VoidedAmount => VoidedAt is not null ? Amount - PaidAmount : 0;
        public bool IsOverdue => Outstanding > 0 && DueDate < ErpTime.Today;
    }

    internal sealed record PaymentResponse(
        Guid Id, string AccountId, string AccountName, decimal Amount, DateOnly PaidOn, string Reference,
        Guid ActorId, string ActorName, DateTimeOffset CreatedAt);
}
