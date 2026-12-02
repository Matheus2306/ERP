using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Catalog;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Stock;

public static class StockCountEndpoints
{
    public static void MapStockCounts(this RouteGroupBuilder api)
    {
        var counts = api.MapGroup("/stock-counts").RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Stock));
        counts.MapGet("", ListAsync);
        counts.MapGet("/{id:guid}", GetAsync);
        counts.MapPut("/{id:guid}", OpenAsync);
        counts.MapPut("/{id:guid}/count", SubmitAsync);
        counts.MapPut("/{id:guid}/approval", ApproveAsync).RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager));
        counts.MapPut("/{id:guid}/abandonment", AbandonAsync);
    }

    private static async Task<IResult> ListAsync(ErpDb db, CancellationToken ct) =>
        Results.Ok(await Views(db.Set<StockCount>().AsNoTracking()
            .OrderByDescending(entry => entry.CreatedAt).ThenBy(entry => entry.Id))
            .ToListAsync(ct));

    private static async Task<IResult> GetAsync(Guid id, ErpDb db, CancellationToken ct) =>
        await ReadAsync(id, db, ct) is { } count ? Results.Ok(count) : CountNotFound();

    private static async Task<IResult> OpenAsync(Guid id, OpenRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        if (id == Guid.Empty || request.ProductId is not Guid productId || productId == Guid.Empty)
        {
            return Results.Problem("Informe o produto e o identificador da contagem.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var product = (await StockLocks.LockProductsAsync(db, [productId], ct)).SingleOrDefault();
        if (product is null)
        {
            return Results.Problem("Produto não encontrado.", statusCode: 404);
        }

        var existing = await ReadAsync(id, db, ct);
        if (existing is not null)
        {
            return existing.ProductId == productId ? Results.Ok(existing) : OperationConflict();
        }

        db.Add(new StockCount
        {
            Id = id,
            ProductId = productId,
            Sku = product.Sku,
            ProductName = product.Name,
            ExpectedOnHand = product.OnHand,
            MovementVersion = await MovementVersionAsync(db, productId, ct),
            CreatedAt = ErpTime.UtcNow(),
            CreatedById = user.UserId(),
        });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: StockCount.PrimaryKeyName,
        })
        {
            return OperationConflict();
        }

        var count = await ReadAsync(id, db, ct);
        await transaction.CommitAsync(ct);
        return Results.Created($"/api/stock-counts/{id}", count);
    }

    private static async Task<IResult> SubmitAsync(
        Guid id, CountRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var reason = request.Reason?.Trim();
        if (request.Quantity is not int quantity || quantity < 0 ||
            reason is { Length: > StockMovement.MaxReasonLength } || reason?.Contains('\0') == true)
        {
            return Results.Problem("Informe uma quantidade inteira não negativa e um motivo com até 300 caracteres.", statusCode: 400);
        }

        if (reason == "")
        {
            reason = null;
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var count = await StockCount.LockAsync(db, id, ct);
        if (count is null)
        {
            return CountNotFound();
        }

        if (count.Status != StockCount.Draft)
        {
            return count.CountedOnHand == quantity && count.Reason == reason
                ? Results.Ok(await ReadAsync(id, db, ct))
                : Conflict("A contagem já foi registrada ou encerrada.");
        }

        var product = (await StockLocks.LockProductsAsync(db, [count.ProductId], ct)).Single();
        if (!await SnapshotMatchesAsync(count, product, db, ct))
        {
            return StaleSnapshot();
        }

        var differs = quantity != count.ExpectedOnHand;
        if (differs && reason is null)
        {
            return Results.Problem("Informe o motivo da divergência para enviar a contagem à aprovação.", statusCode: 400);
        }

        count.CountedOnHand = quantity;
        count.Reason = reason;
        count.CountedAt = ErpTime.UtcNow();
        count.CountedById = user.UserId();
        count.Status = differs ? StockCount.Review : StockCount.Matched;
        await db.SaveChangesAsync(ct);
        var result = await ReadAsync(id, db, ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(result);
    }

    private static async Task<IResult> ApproveAsync(Guid id, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var count = await StockCount.LockAsync(db, id, ct);
        if (count is null)
        {
            return CountNotFound();
        }

        if (count.Status == StockCount.Approved)
        {
            return Results.Ok(await ReadAsync(id, db, ct));
        }

        if (count.Status != StockCount.Review || count.CountedOnHand is not int quantity)
        {
            return Conflict("Somente contagens divergentes aguardando aprovação podem ajustar o saldo.");
        }

        var product = (await StockLocks.LockProductsAsync(db, [count.ProductId], ct)).Single();
        if (!await SnapshotMatchesAsync(count, product, db, ct))
        {
            return StaleSnapshot();
        }

        var difference = quantity - product.OnHand;
        var now = ErpTime.UtcNow();
        var actor = user.UserId();
        product.OnHand = quantity;
        db.Add(new StockMovement
        {
            ProductId = product.Id,
            Kind = StockMovementKinds.Adjustment,
            Quantity = difference,
            BalanceAfter = quantity,
            OriginId = count.Id,
            CountId = count.Id,
            ActorId = actor,
            CreatedAt = now,
            Reason = count.Reason,
        });
        count.Status = StockCount.Approved;
        count.ApprovedAt = now;
        count.ApprovedById = actor;
        await db.SaveChangesAsync(ct);
        var result = await ReadAsync(id, db, ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(result);
    }

    private static async Task<IResult> AbandonAsync(Guid id, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var count = await StockCount.LockAsync(db, id, ct);
        if (count is null)
        {
            return CountNotFound();
        }

        if (count.Status == StockCount.Abandoned)
        {
            return Results.Ok(await ReadAsync(id, db, ct));
        }

        if (count.Status is not (StockCount.Draft or StockCount.Review))
        {
            return Conflict("Uma contagem finalizada não pode ser descartada.");
        }

        count.Status = StockCount.Abandoned;
        count.AbandonedAt = ErpTime.UtcNow();
        count.AbandonedById = user.UserId();
        await db.SaveChangesAsync(ct);
        var result = await ReadAsync(id, db, ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(result);
    }

    private static async Task<bool> SnapshotMatchesAsync(StockCount count, Product product, ErpDb db, CancellationToken ct) =>
        count.ExpectedOnHand == product.OnHand && count.MovementVersion == await MovementVersionAsync(db, product.Id, ct);

    // Stock writers lock the product first and append to its movement history in the same transaction.
    private static Task<long> MovementVersionAsync(ErpDb db, Guid productId, CancellationToken ct) =>
        db.Set<StockMovement>().LongCountAsync(movement => movement.ProductId == productId, ct);

    private static Task<StockCountResponse?> ReadAsync(Guid id, ErpDb db, CancellationToken ct) =>
        Views(db.Set<StockCount>().AsNoTracking().Where(entry => entry.Id == id)).SingleOrDefaultAsync(ct);

    private static IQueryable<StockCountResponse> Views(IQueryable<StockCount> query) =>
        query.Select(entry => new StockCountResponse(
            entry.Id, entry.ProductId, entry.Sku, entry.ProductName, entry.Status, entry.ExpectedOnHand, entry.MovementVersion,
            entry.CountedOnHand, entry.CountedOnHand - entry.ExpectedOnHand, entry.Reason,
            entry.CreatedAt, entry.CreatedById, entry.CreatedBy.Name,
            entry.CountedAt, entry.CountedById, entry.CountedBy == null ? null : entry.CountedBy.Name,
            entry.ApprovedAt, entry.ApprovedById, entry.ApprovedBy == null ? null : entry.ApprovedBy.Name,
            entry.AbandonedAt, entry.AbandonedById, entry.AbandonedBy == null ? null : entry.AbandonedBy.Name));

    private static IResult CountNotFound() => Results.Problem("Contagem não encontrada.", statusCode: 404);

    private static IResult Conflict(string detail) => Results.Problem(detail, statusCode: 409);

    private static IResult OperationConflict() => Conflict("O identificador da contagem já está associado a outro produto.");

    private static IResult StaleSnapshot() =>
        Conflict("O estoque teve movimentações desde a abertura. Descarte o documento e inicie uma nova contagem.");

    private sealed record OpenRequest(Guid? ProductId);
    private sealed record CountRequest(int? Quantity, string? Reason);

    private sealed record StockCountResponse(
        Guid Id, Guid ProductId, string Sku, string ProductName, string Status, int ExpectedOnHand, long MovementVersion,
        int? CountedOnHand, int? Variance, string? Reason,
        DateTimeOffset CreatedAt, Guid CreatedById, string CreatedByName,
        DateTimeOffset? CountedAt, Guid? CountedById, string? CountedByName,
        DateTimeOffset? ApprovedAt, Guid? ApprovedById, string? ApprovedByName,
        DateTimeOffset? AbandonedAt, Guid? AbandonedById, string? AbandonedByName);
}
