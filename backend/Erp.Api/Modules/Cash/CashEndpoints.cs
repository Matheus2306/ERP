using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Cash;

public static class CashEndpoints
{
    public static void MapCash(this RouteGroupBuilder api)
    {
        var sessions = api.MapGroup("/cash/sessions").RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Cashier));
        sessions.MapGet("", ListAsync);
        sessions.MapGet("/current", CurrentAsync);
        sessions.MapGet("/{id:guid}", DetailAsync);
        sessions.MapPost("", OpenAsync);
        sessions.MapPost("/{id:guid}/movements", AddMovementAsync);
        sessions.MapPost("/{id:guid}/close", CloseAsync);
    }

    private static async Task<IResult> ListAsync(ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var sessions = await SessionViews(ReadableSessions(db, user)
            .OrderByDescending(session => session.OpenedAt).ThenBy(session => session.Id)).ToListAsync(ct);
        return Results.Ok(sessions);
    }

    private static async Task<IResult> CurrentAsync(ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var actor = user.UserId();
        var session = await SessionViews(db.Set<CashSession>().Where(session =>
            session.OpenedById == actor && session.ClosedAt == null)).SingleOrDefaultAsync(ct);
        return session is null ? Results.NoContent() : Results.Ok(session);
    }

    private static async Task<IResult> DetailAsync(Guid id, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var session = await SessionViews(ReadableSessions(db, user).Where(session => session.Id == id))
            .SingleOrDefaultAsync(ct);
        return session is null ? NotFound() : Results.Ok(session);
    }

    private static async Task<IResult> OpenAsync(OpenRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var reason = request.Reason?.Trim();
        if (request.OperationId is not Guid operationId || operationId == Guid.Empty ||
            request.OpeningAmount is not decimal amount || !Money.IsValid(amount) ||
            reason is not { Length: > 0 and <= CashSession.MaxReasonLength })
        {
            return Results.Problem("Informe valor de abertura em reais, motivo e identificador da operação.", statusCode: 400);
        }

        var actor = user.UserId();
        var replay = await ReplayOpeningAsync(operationId, actor, amount, reason, db, ct);
        if (replay is not null)
        {
            return replay;
        }

        var session = new CashSession
        {
            Id = operationId,
            OpenedById = actor,
            OpeningAmount = amount,
            OpeningReason = reason,
            OpenedAt = ErpTime.UtcNow()
        };
        db.Add(session);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation
        })
        {
            db.Entry(session).State = EntityState.Detached;
            return await ReplayOpeningAsync(operationId, actor, amount, reason, db, ct)
                ?? Results.Problem("Você já tem uma sessão de caixa aberta.", statusCode: 409);
        }

        var response = await SessionViews(db.Set<CashSession>().Where(candidate => candidate.Id == session.Id))
            .SingleAsync(ct);
        return Results.Created($"/api/cash/sessions/{session.Id}", response);
    }

    private static async Task<IResult?> ReplayOpeningAsync(
        Guid operationId, Guid actor, decimal amount, string reason, ErpDb db, CancellationToken ct)
    {
        var existing = await SessionViews(db.Set<CashSession>().Where(session => session.Id == operationId))
            .SingleOrDefaultAsync(ct);
        if (existing is null)
        {
            return null;
        }

        return existing.OpenedById == actor && existing.OpeningAmount == amount && existing.OpeningReason == reason
            ? Results.Ok(existing)
            : OperationConflict();
    }

    private static async Task<IResult> AddMovementAsync(
        Guid id, MovementRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var reason = request.Reason?.Trim();
        if (request.OperationId is not Guid operationId || operationId == Guid.Empty ||
            request.Kind is not (CashMovementKinds.Supply or CashMovementKinds.Withdrawal) ||
            request.Amount is not decimal amount || amount <= 0 || !Money.IsValid(amount) ||
            reason is not { Length: > 0 and <= CashSession.MaxReasonLength })
        {
            return Results.Problem("Informe suprimento ou sangria, valor positivo em reais, motivo e identificador da operação.",
                statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await CashSession.LockAsync(db, id, ct);
        if (session is null)
        {
            return NotFound();
        }

        var actor = user.UserId();
        if (session.OpenedById != actor)
        {
            return Results.Forbid();
        }

        var existing = await db.Set<CashMovement>().AsNoTracking().Include(movement => movement.Actor)
            .SingleOrDefaultAsync(movement => movement.Id == operationId, ct);
        if (existing is not null)
        {
            return existing.CashSessionId == id && existing.ActorId == actor &&
                existing.Kind == request.Kind && existing.Amount == amount && existing.Reason == reason
                ? Results.Ok(ToMovementResponse(existing, existing.Actor.Name))
                : OperationConflict();
        }

        if (session.ClosedAt is not null)
        {
            return Results.Problem("Esta sessão de caixa já foi fechada.", statusCode: 409);
        }

        var movement = new CashMovement
        {
            Id = operationId,
            CashSessionId = session.Id,
            Kind = request.Kind,
            Amount = amount,
            Reason = reason,
            ActorId = actor,
            CreatedAt = ErpTime.UtcNow()
        };
        db.Add(movement);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation
        })
        {
            return OperationConflict();
        }

        var name = await db.Set<ErpUser>().Where(candidate => candidate.Id == actor)
            .Select(candidate => candidate.Name).SingleAsync(ct);
        await transaction.CommitAsync(ct);

        return Results.Json(ToMovementResponse(movement, name), statusCode: StatusCodes.Status201Created);
    }

    private static async Task<IResult> CloseAsync(
        Guid id, CloseRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        if (request.CountedAmount is not decimal countedAmount || !Money.IsValid(countedAmount))
        {
            return Results.Problem("Informe o valor contado em reais com até duas casas decimais.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var session = await CashSession.LockAsync(db, id, ct);
        if (session is null)
        {
            return NotFound();
        }

        var actor = user.UserId();
        if (session.OpenedById != actor && !CanManageSessions(user))
        {
            return Results.Forbid();
        }

        if (session.ClosedAt is null)
        {
            var movementTotal = await db.Set<CashMovement>()
                .Where(movement => movement.CashSessionId == id && !movement.PostClose)
                .SumAsync(movement => movement.Kind == CashMovementKinds.Supply || movement.Kind == CashMovementKinds.Receipt
                    ? movement.Amount
                    : -movement.Amount, ct);

            var expectedAmount = session.OpeningAmount + movementTotal;
            session.ExpectedAmount = expectedAmount;
            session.CountedAmount = countedAmount;
            session.Difference = countedAmount - expectedAmount;
            session.ClosedAt = ErpTime.UtcNow();
            session.ClosedById = actor;
            await db.SaveChangesAsync(ct);
        }
        else if (session.CountedAmount != countedAmount)
        {
            return Results.Problem("O caixa já foi fechado com outro valor contado.", statusCode: 409);
        }

        var result = await SessionViews(db.Set<CashSession>().Where(candidate => candidate.Id == id)).SingleAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(result);
    }

    private static IQueryable<CashSession> ReadableSessions(ErpDb db, ClaimsPrincipal user)
    {
        var sessions = db.Set<CashSession>().AsNoTracking();
        if (CanManageSessions(user))
        {
            return sessions;
        }

        var actor = user.UserId();
        return sessions.Where(session => session.OpenedById == actor);
    }

    private static bool CanManageSessions(ClaimsPrincipal user) =>
        user.IsInRole(AccessRoles.Admin) || user.IsInRole(AccessRoles.Manager);

    private static IQueryable<SessionResponse> SessionViews(IQueryable<CashSession> sessions) =>
        sessions.AsNoTracking().Select(session => new SessionResponse(
            session.Id, session.OpenedById, session.OpenedBy.Name, session.OpeningAmount, session.OpeningReason,
            session.OpenedAt, session.ClosedAt, session.ClosedById, session.ClosedBy == null ? null : session.ClosedBy.Name,
            session.ExpectedAmount, session.CountedAmount, session.Difference,
            session.Movements.OrderByDescending(movement => movement.CreatedAt).ThenBy(movement => movement.Id)
                .Select(movement => new MovementResponse(
                    movement.Id, movement.Kind, movement.Amount, movement.Reason, movement.ActorId, movement.Actor.Name,
                    movement.CreatedAt, movement.SaleId, movement.PostClose, movement.ReturnId)).ToList()));

    private static IResult NotFound() =>
        Results.Problem("Sessão de caixa não encontrada.", statusCode: 404);

    private static IResult OperationConflict() =>
        Results.Problem("O identificador já pertence a outra operação de caixa.", statusCode: 409);

    private static MovementResponse ToMovementResponse(CashMovement movement, string actorName) =>
        new(movement.Id, movement.Kind, movement.Amount, movement.Reason, movement.ActorId, actorName, movement.CreatedAt,
            movement.SaleId, movement.PostClose, movement.ReturnId);

    private sealed record OpenRequest(Guid? OperationId, decimal? OpeningAmount, string? Reason);
    private sealed record MovementRequest(Guid? OperationId, string? Kind, decimal? Amount, string? Reason);
    private sealed record CloseRequest(decimal? CountedAmount);
    private sealed record MovementResponse(
        Guid Id, string Kind, decimal Amount, string Reason, Guid ActorId, string ActorName, DateTimeOffset CreatedAt,
        Guid? SaleId, bool PostClose, Guid? ReturnId);
    private sealed record SessionResponse(
        Guid Id, Guid OpenedById, string OpenedByName, decimal OpeningAmount, string OpeningReason,
        DateTimeOffset OpenedAt, DateTimeOffset? ClosedAt, Guid? ClosedById, string? ClosedByName,
        decimal? ExpectedAmount, decimal? CountedAmount, decimal? Difference, IReadOnlyList<MovementResponse> Movements);
}
