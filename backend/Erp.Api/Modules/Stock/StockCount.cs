using Erp.Api.Data;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Catalog;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Stock;

public sealed class StockCount
{
    public const string Draft = "draft";
    public const string Review = "review";
    public const string Matched = "matched";
    public const string Approved = "approved";
    public const string Abandoned = "abandoned";
    internal const string PrimaryKeyName = "pk_stock_counts";

    public Guid Id { get; init; }
    public Guid ProductId { get; init; }
    public required string Sku { get; init; }
    public required string ProductName { get; init; }
    public string Status { get; set; } = Draft;
    public int ExpectedOnHand { get; init; }
    public long MovementVersion { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public Guid CreatedById { get; init; }
    public ErpUser CreatedBy { get; init; } = null!;
    public int? CountedOnHand { get; set; }
    public string? Reason { get; set; }
    public DateTimeOffset? CountedAt { get; set; }
    public Guid? CountedById { get; set; }
    public ErpUser? CountedBy { get; set; }
    public DateTimeOffset? ApprovedAt { get; set; }
    public Guid? ApprovedById { get; set; }
    public ErpUser? ApprovedBy { get; set; }
    public DateTimeOffset? AbandonedAt { get; set; }
    public Guid? AbandonedById { get; set; }
    public ErpUser? AbandonedBy { get; set; }

    internal static async Task<StockCount?> LockAsync(ErpDb db, Guid id, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
        {
            throw new InvalidOperationException("Bloqueie a contagem dentro de uma transação.");
        }

        var rows = await db.Set<StockCount>().FromSqlInterpolated($"""
            SELECT * FROM stock_counts WHERE "Id" = {id} FOR UPDATE
            """).ToListAsync(ct);
        return rows.SingleOrDefault();
    }
}

public sealed class StockCountConfiguration : IEntityTypeConfiguration<StockCount>
{
    public void Configure(EntityTypeBuilder<StockCount> builder)
    {
        builder.ToTable("stock_counts", table =>
        {
            table.HasCheckConstraint("ck_stock_counts_snapshot", """ "ExpectedOnHand" >= 0 AND "MovementVersion" >= 0 """);
            table.HasCheckConstraint("ck_stock_counts_count", """
                ("CountedOnHand" IS NULL AND "CountedAt" IS NULL AND "CountedById" IS NULL AND "Reason" IS NULL)
                OR ("CountedOnHand" IS NOT NULL AND "CountedOnHand" >= 0 AND "CountedAt" IS NOT NULL
                    AND "CountedById" IS NOT NULL AND ("Reason" IS NULL OR length(btrim("Reason")) > 0)
                    AND ("CountedOnHand" = "ExpectedOnHand" OR "Reason" IS NOT NULL))
                """);
            table.HasCheckConstraint("ck_stock_counts_status", $"""
                ("Status" = '{StockCount.Draft}' AND "CountedOnHand" IS NULL)
                OR ("Status" IN ('{StockCount.Review}', '{StockCount.Approved}') AND "CountedOnHand" IS NOT NULL
                    AND "CountedOnHand" <> "ExpectedOnHand")
                OR ("Status" = '{StockCount.Matched}' AND "CountedOnHand" IS NOT NULL AND "CountedOnHand" = "ExpectedOnHand")
                OR "Status" = '{StockCount.Abandoned}'
                """);
            table.HasCheckConstraint("ck_stock_counts_approval", $"""
                ("Status" = '{StockCount.Approved}' AND "ApprovedAt" IS NOT NULL AND "ApprovedById" IS NOT NULL)
                OR ("Status" <> '{StockCount.Approved}' AND "ApprovedAt" IS NULL AND "ApprovedById" IS NULL)
                """);
            table.HasCheckConstraint("ck_stock_counts_abandonment", $"""
                ("Status" = '{StockCount.Abandoned}' AND "AbandonedAt" IS NOT NULL AND "AbandonedById" IS NOT NULL)
                OR ("Status" <> '{StockCount.Abandoned}' AND "AbandonedAt" IS NULL AND "AbandonedById" IS NULL)
                """);
        });
        builder.HasKey(count => count.Id).HasName(StockCount.PrimaryKeyName);
        builder.Property(count => count.Id).ValueGeneratedNever();
        builder.Property(count => count.Status).HasMaxLength(12);
        builder.Property(count => count.Sku).HasMaxLength(Product.SkuLimit);
        builder.Property(count => count.ProductName).HasMaxLength(Product.NameLimit);
        builder.Property(count => count.Reason).HasMaxLength(StockMovement.MaxReasonLength);
        builder.HasOne<Product>().WithMany().HasForeignKey(count => count.ProductId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(count => count.CreatedBy).WithMany().HasForeignKey(count => count.CreatedById)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(count => count.CountedBy).WithMany().HasForeignKey(count => count.CountedById)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(count => count.ApprovedBy).WithMany().HasForeignKey(count => count.ApprovedById)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(count => count.AbandonedBy).WithMany().HasForeignKey(count => count.AbandonedById)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(count => new { count.CreatedAt, count.Id });
    }
}
