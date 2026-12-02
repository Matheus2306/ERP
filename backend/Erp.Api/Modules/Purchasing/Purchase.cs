using Erp.Api.Data;
using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Purchasing;

public sealed class Purchase
{
    public const string Draft = "draft";
    public const string Received = "received";
    public const string Corrected = "corrected";
    public const int MaxCorrectionReasonLength = 300;
    public const int ReferenceLimit = 100;

    public Guid Id { get; init; }
    public Guid SupplierId { get; init; }
    public required string SupplierCode { get; init; }
    public required string SupplierName { get; init; }
    public required string Reference { get; init; }
    public string Status { get; set; } = Draft;
    public Guid CreatedById { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public DateOnly? DueDate { get; set; }
    public decimal? Total { get; set; }
    public DateTimeOffset? UpdatedAt { get; set; }
    public DateTimeOffset? ReceivedAt { get; set; }
    public Guid? ReceivedById { get; set; }
    public DateTimeOffset? CorrectedAt { get; set; }
    public Guid? CorrectedById { get; set; }
    public string? CorrectionReason { get; set; }
    public ICollection<PurchaseItem> Items { get; } = new List<PurchaseItem>();

    internal static async Task<Purchase?> LockAsync(ErpDb db, Guid id, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
        {
            throw new InvalidOperationException("Bloqueie a compra dentro de uma transação.");
        }

        var rows = await db.Set<Purchase>()
            .FromSqlInterpolated($"SELECT * FROM purchases WHERE \"Id\" = {id} FOR UPDATE")
            .ToListAsync(ct);
        return rows.SingleOrDefault();
    }
}

public sealed class PurchaseConfiguration : IEntityTypeConfiguration<Purchase>
{
    internal const string PrimaryKeyName = "pk_purchases";

    public void Configure(EntityTypeBuilder<Purchase> builder)
    {
        builder.ToTable("purchases", table =>
        {
            table.HasCheckConstraint("ck_purchases_status", $"""
                ("Status" = '{Purchase.Draft}' AND "ReceivedAt" IS NULL AND "ReceivedById" IS NULL)
                OR ("Status" IN ('{Purchase.Received}', '{Purchase.Corrected}')
                    AND "ReceivedAt" IS NOT NULL AND "ReceivedById" IS NOT NULL
                    AND "UpdatedAt" IS NOT NULL)
                """);
            table.HasCheckConstraint("ck_purchases_correction", $"""
                ("Status" = '{Purchase.Corrected}' AND "CorrectedAt" IS NOT NULL AND "CorrectedAt" >= "ReceivedAt"
                    AND "CorrectedById" IS NOT NULL AND "CorrectionReason" IS NOT NULL
                    AND length(btrim("CorrectionReason")) > 0)
                OR ("Status" <> '{Purchase.Corrected}' AND "CorrectedAt" IS NULL AND "CorrectedById" IS NULL
                    AND "CorrectionReason" IS NULL)
                """);
            table.HasCheckConstraint("ck_purchases_draft_values", """
                ("UpdatedAt" IS NULL AND "DueDate" IS NULL AND "Total" IS NULL)
                OR ("UpdatedAt" IS NOT NULL AND "DueDate" IS NOT NULL AND "Total" IS NOT NULL AND "Total" > 0)
                """);
        });
        builder.HasKey(purchase => purchase.Id).HasName(PrimaryKeyName);
        builder.Property(purchase => purchase.Id).ValueGeneratedNever();
        builder.Property(purchase => purchase.SupplierCode).HasMaxLength(Supplier.CodeLimit);
        builder.Property(purchase => purchase.SupplierName).HasMaxLength(Supplier.NameLimit);
        builder.Property(purchase => purchase.Reference).HasMaxLength(Purchase.ReferenceLimit);
        builder.Property(purchase => purchase.Status).HasMaxLength(12);
        builder.Property(purchase => purchase.Total).HasPrecision(18, 2);
        builder.Property(purchase => purchase.CorrectionReason).HasMaxLength(Purchase.MaxCorrectionReasonLength);
        builder.HasOne<Supplier>().WithMany().HasForeignKey(purchase => purchase.SupplierId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<ErpUser>().WithMany().HasForeignKey(purchase => purchase.CreatedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<ErpUser>().WithMany().HasForeignKey(purchase => purchase.ReceivedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<ErpUser>().WithMany().HasForeignKey(purchase => purchase.CorrectedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(purchase => new { purchase.SupplierId, purchase.CreatedAt, purchase.Id });
    }
}
