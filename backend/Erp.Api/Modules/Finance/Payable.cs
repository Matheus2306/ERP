using Erp.Api.Data;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Purchasing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Finance;

public sealed class Payable
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid? PurchaseId { get; init; }
    public Guid SupplierId { get; init; }
    public Supplier Supplier { get; init; } = null!;
    public required string Reference { get; init; }
    public decimal Amount { get; init; }
    public DateOnly DueDate { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public Guid CreatedById { get; init; }
    public DateTimeOffset? VoidedAt { get; set; }

    internal static Task<Payable?> LockAsync(ErpDb db, Guid id, CancellationToken ct) =>
        LockAsync(db, $"SELECT * FROM payables WHERE \"Id\" = {id} FOR UPDATE", ct);

    internal static Task<Payable?> LockByPurchaseAsync(ErpDb db, Guid purchaseId, CancellationToken ct) =>
        LockAsync(db, $"SELECT * FROM payables WHERE \"PurchaseId\" = {purchaseId} FOR UPDATE", ct);

    internal static Task<decimal> PaidAmountAsync(ErpDb db, Guid id, CancellationToken ct) =>
        db.Set<PayablePayment>().Where(payment => payment.PayableId == id).SumAsync(payment => payment.Amount, ct);

    private static async Task<Payable?> LockAsync(ErpDb db, FormattableString query, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
        {
            throw new InvalidOperationException("Bloqueie a obrigação dentro de uma transação.");
        }

        var rows = await db.Set<Payable>().FromSqlInterpolated(query).ToListAsync(ct);
        return rows.SingleOrDefault();
    }
}

public sealed class PayableConfiguration : IEntityTypeConfiguration<Payable>
{
    public void Configure(EntityTypeBuilder<Payable> builder)
    {
        builder.ToTable("payables", table =>
        {
            table.HasCheckConstraint("ck_payables_amount", """ "Amount" > 0 """);
            table.HasCheckConstraint("ck_payables_void", """
                "VoidedAt" IS NULL OR ("PurchaseId" IS NOT NULL AND "VoidedAt" >= "CreatedAt")
                """);
        });
        builder.Property(payable => payable.Id).ValueGeneratedNever();
        builder.Property(payable => payable.Amount).HasPrecision(18, 2);
        builder.Property(payable => payable.Reference).HasMaxLength(Purchase.ReferenceLimit);
        builder.HasIndex(payable => payable.PurchaseId).IsUnique().HasFilter(""" "PurchaseId" IS NOT NULL """);
        builder.HasOne<Purchase>().WithMany().HasForeignKey(payable => payable.PurchaseId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(payable => payable.Supplier).WithMany().HasForeignKey(payable => payable.SupplierId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<ErpUser>().WithMany().HasForeignKey(payable => payable.CreatedById).OnDelete(DeleteBehavior.Restrict);
    }
}
