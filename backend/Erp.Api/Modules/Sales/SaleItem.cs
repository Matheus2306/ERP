using Erp.Api.Modules.Catalog;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Sales;

public sealed class SaleItem
{
    public const int MaximumQuantity = 1_000_000;

    public Guid SaleId { get; init; }
    public Guid ProductId { get; init; }
    public required string ProductName { get; set; }
    public required string Sku { get; set; }
    public decimal UnitPrice { get; set; }
    public int Quantity { get; set; }
    public decimal LineTotal { get; set; }
}

public sealed class SaleItemConfiguration : IEntityTypeConfiguration<SaleItem>
{
    public void Configure(EntityTypeBuilder<SaleItem> builder)
    {
        builder.ToTable("sale_items", table =>
        {
            table.HasCheckConstraint("ck_sale_items_amounts",
                """
                "Quantity" > 0 AND "UnitPrice" >= 0 AND "LineTotal" = "UnitPrice" * "Quantity"
                """);
        });
        builder.HasKey(item => new { item.SaleId, item.ProductId });
        builder.Property(item => item.ProductName).HasMaxLength(Product.NameLimit);
        builder.Property(item => item.Sku).HasMaxLength(Product.SkuLimit);
        builder.Property(item => item.UnitPrice).HasPrecision(18, 2);
        builder.Property(item => item.LineTotal).HasPrecision(18, 2);
        builder.HasOne<Sale>().WithMany(sale => sale.Items).HasForeignKey(item => item.SaleId);
        builder.HasOne<Product>().WithMany().HasForeignKey(item => item.ProductId).OnDelete(DeleteBehavior.Restrict);
    }
}
