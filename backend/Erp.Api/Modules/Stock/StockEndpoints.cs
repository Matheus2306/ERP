using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Catalog;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Stock;

public static class StockEndpoints
{
    private const int MaximumOpeningQuantity = 1_000_000;

    public static void MapStock(this RouteGroupBuilder api)
    {
        var stock = api.MapGroup("/products/{id:guid}/stock").RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Stock));
        stock.MapGet("", GetStockAsync);
        stock.MapPut("/opening", OpenStockAsync);
    }

    private static async Task<IResult> GetStockAsync(Guid id, ErpDb db, CancellationToken ct)
    {
        var snapshot = await db.Set<Product>().AsNoTracking().Where(product => product.Id == id)
            .Select(product => new StockResponse(
                product.Id, product.OnHand,
                db.Set<StockMovement>().Where(movement => movement.ProductId == product.Id)
                    .OrderByDescending(movement => movement.CreatedAt).ThenBy(movement => movement.Id)
                    .Select(movement => new MovementResponse(
                        movement.Id, movement.Kind, movement.Quantity, movement.BalanceAfter, movement.OriginId,
                        movement.ActorId, movement.Actor.Name, movement.CreatedAt, movement.Reason)).ToList()))
            .SingleOrDefaultAsync(ct);

        return snapshot is null ? ProductNotFound() : Results.Ok(snapshot);
    }

    private static async Task<IResult> OpenStockAsync(
        Guid id, OpeningRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        if (request.OperationId is not Guid operationId || operationId == Guid.Empty ||
            request.Quantity is not int quantity || quantity is <= 0 or > MaximumOpeningQuantity)
        {
            return Results.Problem(
                "Informe uma confirmação e uma quantidade inteira entre 1 e 1.000.000.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var product = (await StockLocks.LockProductsAsync(db, [id], ct)).SingleOrDefault();
        if (product is null)
        {
            return ProductNotFound();
        }

        var movements = db.Set<StockMovement>();
        var previous = await movements.AsNoTracking().Include(movement => movement.Actor)
            .SingleOrDefaultAsync(movement => movement.Id == operationId, ct);
        if (previous is not null)
        {
            return previous.ProductId == id && previous.Kind == StockMovementKinds.Opening &&
                previous.OriginId == operationId && previous.Quantity == quantity
                ? Results.Ok(MovementView(previous, previous.Actor.Name))
                : OperationConflict();
        }

        if (!product.Active)
        {
            return Results.Problem("Produto inativo não pode receber estoque de abertura.", statusCode: 409);
        }

        if (product.OnHand != 0 || await movements.AnyAsync(movement => movement.ProductId == id, ct))
        {
            return Results.Problem("O produto já tem movimentações de estoque.", statusCode: 409);
        }

        var movement = new StockMovement
        {
            Id = operationId,
            ProductId = id,
            Kind = StockMovementKinds.Opening,
            Quantity = quantity,
            BalanceAfter = quantity,
            OriginId = operationId,
            ActorId = user.UserId(),
            CreatedAt = ErpTime.UtcNow(),
        };
        product.OnHand = quantity;
        movements.Add(movement);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: StockMovement.PrimaryKeyName or StockMovement.OpeningIndex,
        })
        {
            return OperationConflict();
        }

        var actorName = await db.Set<ErpUser>().Where(actor => actor.Id == movement.ActorId)
            .Select(actor => actor.Name).SingleAsync(ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(MovementView(movement, actorName));
    }

    private static MovementResponse MovementView(StockMovement movement, string actorName) =>
        new(movement.Id, movement.Kind, movement.Quantity, movement.BalanceAfter, movement.OriginId,
            movement.ActorId, actorName, movement.CreatedAt, movement.Reason);

    private static IResult ProductNotFound() =>
        Results.Problem("Produto não encontrado.", statusCode: 404);

    private static IResult OperationConflict() =>
        Results.Problem("Essa confirmação de abertura já está associada a outro lançamento.", statusCode: 409);

    private sealed record OpeningRequest(Guid? OperationId, int? Quantity);
    private sealed record StockResponse(Guid ProductId, int OnHand, IReadOnlyList<MovementResponse> Movements);
    private sealed record MovementResponse(
        Guid Id, string Kind, int Quantity, int BalanceAfter, Guid OriginId, Guid ActorId, string ActorName,
        DateTimeOffset CreatedAt, string? Reason);
}
