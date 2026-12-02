using Erp.Api.Modules.Access;
using Erp.Api.Modules.Finance;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Sales;

public sealed class SaleReturn
{
    internal const string PrimaryKeyName = "pk_sale_returns";

    public Guid Id { get; init; }
    public Guid SaleId { get; init; }
    public Sale Sale { get; init; } = null!;
    public required string Reason { get; init; }
    public decimal Amount { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public Guid ActorId { get; init; }
    public ErpUser Actor { get; init; } = null!;
    public Guid? RefundMovementId { get; set; }
    public FinancialMovement? RefundMovement { get; set; }
    public List<SaleReturnItem> Items { get; } = [];
}

public sealed class SaleReturnItem
{
    public const string Restock = "restock";
    public const string Damaged = "damaged";

    public Guid ReturnId { get; init; }
    public Guid SaleId { get; init; }
    public Guid ProductId { get; init; }
    public SaleItem OriginalItem { get; init; } = null!;
    public int Quantity { get; init; }
    public required string Destination { get; init; }
    public decimal Amount { get; init; }
}

public sealed class SaleReturnConfiguration : IEntityTypeConfiguration<SaleReturn>
{
    public void Configure(EntityTypeBuilder<SaleReturn> builder)
    {
        builder.ToTable("sale_returns", table => table.HasCheckConstraint("ck_sale_returns_amount",
            """ "Amount" >= 0 AND ("RefundMovementId" IS NULL OR "Amount" > 0) """));
        builder.HasKey(entry => entry.Id).HasName(SaleReturn.PrimaryKeyName);
        builder.Property(entry => entry.Id).ValueGeneratedNever();
        builder.Property(entry => entry.Reason).HasMaxLength(SaleEvent.MaxReasonLength);
        builder.Property(entry => entry.Amount).HasPrecision(18, 2);
        builder.HasOne(entry => entry.Sale).WithMany().HasForeignKey(entry => entry.SaleId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(entry => entry.Actor).WithMany().HasForeignKey(entry => entry.ActorId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(entry => entry.RefundMovement).WithOne().HasForeignKey<SaleReturn>(entry => entry.RefundMovementId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}

public sealed class SaleReturnItemConfiguration : IEntityTypeConfiguration<SaleReturnItem>
{
    public void Configure(EntityTypeBuilder<SaleReturnItem> builder)
    {
        builder.ToTable("sale_return_items", table => table.HasCheckConstraint("ck_sale_return_items_values", $"""
            "Quantity" > 0 AND "Amount" >= 0 AND "Destination" IN ('{SaleReturnItem.Restock}', '{SaleReturnItem.Damaged}')
            """));
        builder.HasKey(item => new { item.ReturnId, item.ProductId });
        builder.Property(item => item.Destination).HasMaxLength(12);
        builder.Property(item => item.Amount).HasPrecision(18, 2);
        builder.HasOne<SaleReturn>().WithMany(entry => entry.Items).HasForeignKey(item => item.ReturnId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(item => item.OriginalItem).WithMany().HasForeignKey(item => new { item.SaleId, item.ProductId })
            .OnDelete(DeleteBehavior.Restrict);
    }
}
