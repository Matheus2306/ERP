using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Catalog;

public sealed class Product
{
    public const string UnitCode = "UN";
    public const int SkuLimit = 50;
    public const int NameLimit = 120;
    public const int CategoryLimit = 80;
    public const int BarcodeLimit = 64;

    public Guid Id { get; init; } = Guid.NewGuid();
    public required string Sku { get; set; }
    public required string Name { get; set; }
    public required string Category { get; set; }
    public string Unit { get; init; } = UnitCode;
    public decimal Price { get; set; }
    public string? Barcode { get; set; }
    public bool Active { get; set; } = true;
    public int OnHand { get; set; }
}

public sealed class ProductConfiguration : IEntityTypeConfiguration<Product>
{
    internal const string UniqueSkuIndex = "ux_products_sku";

    public void Configure(EntityTypeBuilder<Product> builder)
    {
        builder.ToTable("products", table =>
        {
            table.HasCheckConstraint("ck_products_on_hand", "\"OnHand\" >= 0");
            table.HasCheckConstraint("ck_products_unit", "\"Unit\" = 'UN'");
            table.HasCheckConstraint("ck_products_price", "\"Price\" >= 0");
        });
        builder.Property(product => product.Id).ValueGeneratedNever();
        builder.Property(product => product.Sku).HasMaxLength(Product.SkuLimit);
        builder.Property(product => product.Name).HasMaxLength(Product.NameLimit);
        builder.Property(product => product.Category).HasMaxLength(Product.CategoryLimit);
        builder.Property(product => product.Unit).HasMaxLength(Product.UnitCode.Length);
        builder.Property(product => product.Price).HasPrecision(18, 2);
        builder.Property(product => product.Barcode).HasMaxLength(Product.BarcodeLimit);
        builder.HasIndex(product => product.Sku).IsUnique().HasDatabaseName(UniqueSkuIndex);
    }
}
