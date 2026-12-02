using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;

namespace Erp.Api.Modules.Catalog;

public static class CatalogSearchEndpoints
{
    public static void MapCatalogSearch(this RouteGroupBuilder api) =>
        api.MapGet("/products/search", SearchAsync).RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Stock, AccessRoles.Cashier));

    private static async Task<IResult> SearchAsync(
        string? q, int? page, int? pageSize, bool? includeInactive, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var showInactive = includeInactive == true;
        if (showInactive && !user.IsInRole(AccessRoles.Admin) && !user.IsInRole(AccessRoles.Manager) &&
            !user.IsInRole(AccessRoles.Stock))
        {
            return Results.Forbid();
        }

        var term = q?.Trim();
        if (term is { Length: > Product.NameLimit })
        {
            return Results.Problem("Informe uma busca com até 120 caracteres.", statusCode: 400);
        }

        var number = page ?? 1;
        var size = pageSize ?? 20;
        var offset = ((long)number - 1) * size;
        if (number < 1 || size is < 1 or > 100 || offset > int.MaxValue)
        {
            return Results.Problem("Informe uma página positiva e um tamanho entre 1 e 100.", statusCode: 400);
        }

        var query = db.Set<Product>().AsNoTracking().Where(product => showInactive || product.Active);
        if (!string.IsNullOrEmpty(term))
        {
            var pattern = PostgresSearch.ContainsLiteral(term);
            query = query.Where(product =>
                EF.Functions.ILike(product.Name, pattern, "\\") ||
                EF.Functions.ILike(product.Sku, pattern, "\\") ||
                (product.Barcode != null && EF.Functions.ILike(product.Barcode, pattern, "\\")));
        }

        var total = await query.CountAsync(ct);
        var items = await query.OrderBy(product => product.Sku).Skip((int)offset).Take(size).ToListAsync(ct);
        return Results.Ok(new ProductPage(items.ConvertAll(ProductResponse.From), total, number, size));
    }
}
