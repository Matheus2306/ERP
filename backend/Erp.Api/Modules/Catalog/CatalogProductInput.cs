using System.Diagnostics.CodeAnalysis;
using Erp.Api.Domain;

namespace Erp.Api.Modules.Catalog;

internal sealed record ProductRequest(
    string? Sku, string? Name, string? Category, string? Unit, decimal? Price, string? Barcode)
{
    public (ProductEdit? Product, string? Error) Validate()
    {
        var sku = Sku?.Trim().ToUpperInvariant();
        var name = Name?.Trim();
        var category = Category?.Trim();
        var unit = Unit?.Trim().ToUpperInvariant() ?? Product.UnitCode;
        var barcode = Barcode?.Trim();

        if (!IsText(sku, Product.SkuLimit))
        {
            return (null, $"Informe um SKU com até {Product.SkuLimit} caracteres.");
        }

        if (!IsText(name, Product.NameLimit))
        {
            return (null, $"Informe um nome com até {Product.NameLimit} caracteres.");
        }

        if (!IsText(category, Product.CategoryLimit))
        {
            return (null, $"Informe uma categoria com até {Product.CategoryLimit} caracteres.");
        }

        if (unit != Product.UnitCode)
        {
            return (null, $"A unidade aceita é {Product.UnitCode}.");
        }

        if (Price is not decimal price || !Money.IsValid(price))
        {
            return (null, "Informe um preço de 0 a 9.999.999,99, com até duas casas decimais.");
        }

        if (!string.IsNullOrEmpty(barcode) && !IsText(barcode, Product.BarcodeLimit))
        {
            return (null, $"Informe um código de barras com até {Product.BarcodeLimit} caracteres.");
        }

        return (new ProductEdit(sku, name, category, price, string.IsNullOrEmpty(barcode) ? null : barcode), null);
    }

    private static bool IsText([NotNullWhen(true)] string? value, int limit) =>
        !string.IsNullOrEmpty(value) && value.Length <= limit && !value.Contains('\0');
}

internal sealed record ProductEdit(string Sku, string Name, string Category, decimal Price, string? Barcode)
{
    public Product Create() => new()
    {
        Sku = Sku,
        Name = Name,
        Category = Category,
        Price = Price,
        Barcode = Barcode,
    };
}
