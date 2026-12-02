using Erp.Api.Data;
using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;

namespace Erp.Api.Modules.Finance;

public static class FinancialAccountsEndpoints
{
    public static void MapFinancialAccounts(this RouteGroupBuilder api)
    {
        api.MapGet("/finance/accounts", async (ErpDb db, CancellationToken ct) =>
            await db.Set<FinancialAccount>().AsNoTracking().OrderBy(account => account.Name).ToListAsync(ct))
            .RequireAuthorization(policy => policy.RequireRole(
                AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Finance, AccessRoles.Cashier));

        api.MapGet("/finance/movements", ListMovementsAsync).RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Finance));
    }

    private static async Task<IResult> ListMovementsAsync(DateOnly? from, DateOnly? to, ErpDb db, CancellationToken ct)
    {
        if (from > to)
        {
            return Results.Problem("Confira o período informado.", statusCode: 400);
        }

        var query = db.Set<FinancialMovement>().AsNoTracking();
        if (from is { } first) query = query.Where(movement => movement.OccurredOn >= first);
        if (to is { } last) query = query.Where(movement => movement.OccurredOn <= last);
        return Results.Ok(await query.OrderByDescending(movement => movement.OccurredOn)
            .ThenByDescending(movement => movement.CreatedAt).ThenBy(movement => movement.Id).ToListAsync(ct));
    }
}
