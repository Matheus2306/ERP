using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Catalog;

public static class CatalogImportEndpoints
{
    private const string Valid = "valid";
    private const string Existing = "existing";
    private const string Error = "error";

    public static void MapCatalogImports(this RouteGroupBuilder api)
    {
        var routes = api.MapGroup("/catalog-imports").RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager));
        routes.MapPost("/preview", PreviewAsync);
        routes.MapPut("/{id:guid}", ConfirmAsync);
    }

    private static async Task<IResult> PreviewAsync(ImportRequest request, ErpDb db, CancellationToken ct)
    {
        if (request.Csv is not string csv || CatalogImportCsv.IsTooLarge(csv))
        {
            return InvalidFile();
        }

        var preview = await AnalyzeAsync(CatalogImportCsv.Read(csv), db, lockProducts: false, ct);
        return Results.Ok(preview.Response);
    }

    private static async Task<IResult> ConfirmAsync(
        Guid id, ImportRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        if (id == Guid.Empty)
        {
            return Results.Problem("Informe um identificador de importação válido.", statusCode: 400);
        }

        if (request.Csv is not string csv || CatalogImportCsv.IsTooLarge(csv))
        {
            return InvalidFile();
        }

        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(csv)));
        var file = CatalogImportCsv.Read(csv);
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlRawAsync("LOCK TABLE catalog_imports IN SHARE ROW EXCLUSIVE MODE", ct);
        var previous = await db.Set<CatalogImportBatch>().AsNoTracking()
            .SingleOrDefaultAsync(batch => batch.Id == id, ct);
        if (previous is not null)
        {
            return previous.ContentHash == hash
                ? Results.Ok(ImportReceipt.From(previous))
                : Results.Problem("Este identificador já foi usado para outro arquivo.", statusCode: 409);
        }

        var analysis = await AnalyzeAsync(file, db, lockProducts: true, ct);
        if (!analysis.Response.CanConfirm)
        {
            var message = analysis.Response.Errors.FirstOrDefault()
                ?? "Confira os erros por linha em uma nova prévia.";
            return Results.Problem(message, statusCode: 400,
                extensions: new Dictionary<string, object?> { ["preview"] = analysis.Response });
        }

        var batch = new CatalogImportBatch
        {
            Id = id,
            ContentHash = hash,
            CreatedCount = analysis.ProductsToCreate.Count,
            ExistingCount = analysis.Response.ExistingCount,
            ActorId = user.UserId(),
            ConfirmedAt = ErpTime.UtcNow(),
        };
        db.Add(batch);
        db.AddRange(analysis.ProductsToCreate.Select(product => product.Create()));
        try
        {
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: ProductConfiguration.UniqueSkuIndex,
        })
        {
            return Results.Problem("O catálogo mudou durante a importação. Gere uma nova prévia.", statusCode: 409);
        }

        return Results.Ok(ImportReceipt.From(batch));
    }

    private static async Task<ImportAnalysis> AnalyzeAsync(
        CatalogImportFile file, ErpDb db, bool lockProducts, CancellationToken ct)
    {
        var repeated = file.Rows
            .Where(row => !string.IsNullOrEmpty(row.Sku))
            .GroupBy(row => row.Sku, StringComparer.Ordinal)
            .Where(group => group.Skip(1).Any())
            .Select(group => group.Key)
            .ToHashSet(StringComparer.Ordinal);
        var skus = file.Rows.Select(row => row.Product?.Sku).OfType<string>()
            .Distinct(StringComparer.Ordinal).ToArray();
        IQueryable<Product> query = lockProducts
            ? db.Set<Product>().FromSqlInterpolated(
                $"""SELECT * FROM products WHERE "Sku" = ANY ({skus}) ORDER BY "Id" FOR UPDATE""")
            : db.Set<Product>().Where(product => skus.Contains(product.Sku));
        var current = skus.Length == 0
            ? new Dictionary<string, Product>(StringComparer.Ordinal)
            : await query.AsNoTracking().ToDictionaryAsync(product => product.Sku, StringComparer.Ordinal, ct);

        var rows = new List<PreviewRow>(file.Rows.Count);
        var products = new List<ProductEdit>();
        var existingCount = 0;
        foreach (var row in file.Rows)
        {
            if (repeated.Contains(row.Sku))
            {
                rows.Add(new PreviewRow(row.Line, row.Sku, row.Name, Error, "SKU repetido neste arquivo."));
                continue;
            }

            if (row.Product is not { } product)
            {
                rows.Add(new PreviewRow(row.Line, row.Sku, row.Name, Error, row.Error));
                continue;
            }

            if (!current.TryGetValue(product.Sku, out var registered))
            {
                products.Add(product);
                rows.Add(new PreviewRow(row.Line, row.Sku, row.Name, Valid, null));
                continue;
            }

            if (registered.Active && registered.Name == product.Name && registered.Category == product.Category &&
                registered.Price == product.Price && registered.Barcode == product.Barcode)
            {
                existingCount++;
                rows.Add(new PreviewRow(row.Line, row.Sku, row.Name, Existing, "Produto já cadastrado."));
                continue;
            }

            var message = registered.Active
                ? "SKU cadastrado com dados diferentes."
                : "SKU cadastrado para um produto inativo.";
            rows.Add(new PreviewRow(row.Line, row.Sku, row.Name, Error, message));
        }

        var errorCount = rows.Count - products.Count - existingCount;
        var response = new ImportPreview(rows, products.Count, existingCount, errorCount,
            rows.Count > 0 && errorCount == 0 && file.Errors.Count == 0, file.Errors);
        return new ImportAnalysis(response, products);
    }

    private static IResult InvalidFile() => Results.Problem(
        "Envie um CSV de até 256 KiB.", statusCode: 400);

    private sealed record ImportRequest(string? Csv);
    private sealed record ImportAnalysis(ImportPreview Response, List<ProductEdit> ProductsToCreate);
    private sealed record ImportPreview(
        IReadOnlyList<PreviewRow> Rows, int ValidCount, int ExistingCount, int ErrorCount, bool CanConfirm,
        IReadOnlyList<string> Errors);
    private sealed record PreviewRow(int Line, string? Sku, string? Name, string Status, string? Message);
    private sealed record ImportReceipt(Guid Id, int CreatedCount, int ExistingCount, DateTimeOffset ConfirmedAt)
    {
        public static ImportReceipt From(CatalogImportBatch batch) =>
            new(batch.Id, batch.CreatedCount, batch.ExistingCount, batch.ConfirmedAt);
    }
}
