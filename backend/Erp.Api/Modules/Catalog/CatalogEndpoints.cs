using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Catalog;

public static class CatalogEndpoints
{
    public static void MapCatalog(this RouteGroupBuilder api)
    {
        var products = api.MapGroup("/products").RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Stock));

        products.MapGet("", ListAsync);
        products.MapGet("/{id:guid}", FindAsync);
        products.MapPost("", CreateAsync);
        products.MapPut("/{id:guid}", UpdateAsync);
        products.MapPost("/{id:guid}/inactivate", InactivateAsync);
    }

    private static async Task<IResult> ListAsync(int? page, int? pageSize, ErpDb db, CancellationToken ct)
    {
        var number = page ?? 1;
        var size = pageSize ?? 20;
        var offset = ((long)number - 1) * size;
        if (number < 1 || size is < 1 or > 100 || offset > int.MaxValue)
        {
            return Results.Problem("Informe uma página positiva e um tamanho entre 1 e 100.", statusCode: 400);
        }

        var query = db.Set<Product>().AsNoTracking();
        var total = await query.CountAsync(ct);
        var products = await query.OrderBy(product => product.Sku).Skip((int)offset).Take(size).ToListAsync(ct);
        return Results.Ok(new ProductPage(products.ConvertAll(ProductResponse.From), total, number, size));
    }

    private static async Task<IResult> FindAsync(Guid id, ErpDb db, CancellationToken ct)
    {
        var product = await db.Set<Product>().AsNoTracking().SingleOrDefaultAsync(entry => entry.Id == id, ct);
        return product is null ? ProductNotFound() : Results.Ok(ProductResponse.From(product));
    }

    private static async Task<IResult> CreateAsync(ProductRequest request, ErpDb db, CancellationToken ct)
    {
        if (request.Normalize() is not { } edit)
        {
            return InvalidProduct();
        }

        var product = new Product
        {
            Sku = edit.Sku,
            Name = edit.Name,
            Category = edit.Category,
            Price = edit.Price,
            Barcode = edit.Barcode,
        };
        db.Add(product);

        return await SaveProductAsync(db, product, created: true, ct);
    }

    private static async Task<IResult> UpdateAsync(Guid id, ProductRequest request, ErpDb db, CancellationToken ct)
    {
        if (request.Normalize() is not { } edit)
        {
            return InvalidProduct();
        }

        var product = await db.Set<Product>().SingleOrDefaultAsync(entry => entry.Id == id, ct);
        if (product is null)
        {
            return ProductNotFound();
        }

        product.Sku = edit.Sku;
        product.Name = edit.Name;
        product.Category = edit.Category;
        product.Price = edit.Price;
        product.Barcode = edit.Barcode;
        return await SaveProductAsync(db, product, created: false, ct);
    }

    private static async Task<IResult> InactivateAsync(Guid id, ErpDb db, CancellationToken ct)
    {
        var product = await db.Set<Product>().SingleOrDefaultAsync(entry => entry.Id == id, ct);
        if (product is null)
        {
            return ProductNotFound();
        }

        product.Active = false;
        await db.SaveChangesAsync(ct);
        return Results.Ok(ProductResponse.From(product));
    }

    private static async Task<IResult> SaveProductAsync(ErpDb db, Product product, bool created, CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: ProductConfiguration.UniqueSkuIndex,
        })
        {
            return Results.Problem("Já existe um produto com esse SKU.", statusCode: 409);
        }

        var response = ProductResponse.From(product);
        return created ? Results.Created($"/api/products/{product.Id}", response) : Results.Ok(response);
    }

    private static IResult ProductNotFound() =>
        Results.Problem("Produto não encontrado.", statusCode: 404);

    private static IResult InvalidProduct() =>
        Results.Problem(
            "Confira SKU, nome, categoria, unidade UN, preço de até R$ 9.999.999,99 com duas casas decimais e código de barras.",
            statusCode: 400);

    private sealed record ProductRequest(
        string? Sku, string? Name, string? Category, string? Unit, decimal? Price, string? Barcode)
    {
        public ProductEdit? Normalize()
        {
            var sku = Sku?.Trim().ToUpperInvariant();
            var name = Name?.Trim();
            var category = Category?.Trim();
            var unit = Unit?.Trim().ToUpperInvariant() ?? Product.UnitCode;
            var barcode = Barcode?.Trim();

            if (sku is not { Length: > 0 and <= Product.SkuLimit } ||
                name is not { Length: > 0 and <= Product.NameLimit } ||
                category is not { Length: > 0 and <= Product.CategoryLimit } ||
                unit != Product.UnitCode ||
                Price is not decimal price || !Money.IsValid(price) ||
                barcode is { Length: > Product.BarcodeLimit })
            {
                return null;
            }

            return new ProductEdit(sku, name, category, price, string.IsNullOrEmpty(barcode) ? null : barcode);
        }
    }

    private sealed record ProductEdit(string Sku, string Name, string Category, decimal Price, string? Barcode);
}

internal sealed record ProductResponse(
    Guid Id, string Sku, string Name, string Category, string Unit, decimal Price, string? Barcode, bool Active, int OnHand)
{
    public static ProductResponse From(Product product) => new(
        product.Id, product.Sku, product.Name, product.Category, product.Unit, product.Price,
        product.Barcode, product.Active, product.OnHand);
}

internal sealed record ProductPage(List<ProductResponse> Items, int Total, int Page, int PageSize);
