using Erp.Api.Modules.Catalog;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Purchasing;

public sealed class PurchaseItem
{
    public const int MaximumQuantity = 1_000_000;

    public Guid PurchaseId { get; init; }
    public Guid ProductId { get; init; }
    public required string ProductName { get; set; }
    public required string Sku { get; set; }
    public int Quantity { get; set; }
    public decimal UnitCost { get; set; }
    public decimal LineTotal { get; set; }
}

public sealed class PurchaseItemConfiguration : IEntityTypeConfiguration<PurchaseItem>
{
    public void Configure(EntityTypeBuilder<PurchaseItem> builder)
    {
        builder.ToTable("purchase_items", table =>
            table.HasCheckConstraint("ck_purchase_items_values", $"""
                "Quantity" BETWEEN 1 AND {PurchaseItem.MaximumQuantity}
                AND "UnitCost" >= 0 AND "LineTotal" = "Quantity" * "UnitCost"
                """));
        builder.HasKey(item => new { item.PurchaseId, item.ProductId });
        builder.Property(item => item.ProductName).HasMaxLength(Product.NameLimit);
        builder.Property(item => item.Sku).HasMaxLength(Product.SkuLimit);
        builder.Property(item => item.UnitCost).HasPrecision(18, 2);
        builder.Property(item => item.LineTotal).HasPrecision(18, 2);
        builder.HasOne<Purchase>().WithMany(purchase => purchase.Items)
            .HasForeignKey(item => item.PurchaseId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<Product>().WithMany()
            .HasForeignKey(item => item.ProductId).OnDelete(DeleteBehavior.Restrict);
    }
}
