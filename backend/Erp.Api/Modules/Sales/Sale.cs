using Erp.Api.Data;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Finance;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Sales;

public static class SalePayment
{
    public const string Cash = "cash";
    public const string Pix = "pix";
    public const string Card = "card";
}

public sealed class Sale
{
    public const string Draft = "draft";
    public const string Confirmed = "confirmed";
    public const string Cancelled = "cancelled";

    public Guid Id { get; init; }
    public Guid CreatedById { get; init; }
    public string Status { get; set; } = Draft;
    public decimal Subtotal { get; set; }
    public decimal Discount { get; set; }
    public decimal Total { get; set; }
    public DateTimeOffset CreatedAt { get; init; }
    public DateTimeOffset UpdatedAt { get; set; }
    public DateTimeOffset? ConfirmedAt { get; set; }
    public DateTimeOffset? ConfirmedDraftUpdatedAt { get; set; }
    public Guid? CashSessionId { get; set; }
    public string PaymentMethod { get; set; } = SalePayment.Cash;
    public string? PaymentReference { get; set; }
    public string? PaymentAccountId { get; set; }
    public DateTimeOffset? CancelledAt { get; set; }
    public Guid? CancelledById { get; set; }
    public ErpUser? CancelledBy { get; set; }
    public string? CancellationReason { get; set; }
    public Guid? CustomerId { get; set; }
    public string? CustomerName { get; set; }
    public ICollection<SaleItem> Items { get; } = new List<SaleItem>();

    public static async Task<Sale?> LockAsync(ErpDb db, Guid id, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
        {
            throw new InvalidOperationException("Bloqueie a venda dentro de uma transação.");
        }

        var rows = await db.Set<Sale>()
            .FromSqlInterpolated($"SELECT * FROM sales WHERE \"Id\" = {id} FOR UPDATE")
            .ToListAsync(ct);
        return rows.SingleOrDefault();
    }
}

public sealed class SaleConfiguration : IEntityTypeConfiguration<Sale>
{
    internal const string PrimaryKeyName = "pk_sales";
    internal const string PaymentReferenceIndex = "ux_sales_payment_reference";

    public void Configure(EntityTypeBuilder<Sale> builder)
    {
        builder.ToTable("sales", table =>
        {
            table.HasCheckConstraint("ck_sales_amounts",
                """
                "Subtotal" >= 0 AND "Discount" >= 0 AND "Discount" <= "Subtotal" AND "Total" = "Subtotal" - "Discount"
                """);
            table.HasCheckConstraint("ck_sales_status",
                """
                ("Status" = 'draft' AND "ConfirmedAt" IS NULL AND "CashSessionId" IS NULL AND "PaymentMethod" = 'cash') OR
                ("Status" IN ('confirmed', 'cancelled') AND "ConfirmedAt" IS NOT NULL AND
                 (("PaymentMethod" = 'cash' AND "CashSessionId" IS NOT NULL) OR
                  ("PaymentMethod" IN ('pix', 'card') AND "CashSessionId" IS NULL)))
                """);
            table.HasCheckConstraint("ck_sales_payment",
                """
                ("PaymentMethod" = 'cash' AND "PaymentReference" IS NULL AND "PaymentAccountId" IS NULL)
                OR ("PaymentMethod" = 'pix' AND "PaymentReference" IS NOT NULL AND "PaymentAccountId" IS NOT NULL)
                OR ("PaymentMethod" = 'card' AND "PaymentReference" IS NOT NULL AND "PaymentAccountId" IS NULL)
                """);
            table.HasCheckConstraint("ck_sales_confirmation_revision",
                """ ("ConfirmedAt" IS NULL) = ("ConfirmedDraftUpdatedAt" IS NULL) """);
            table.HasCheckConstraint("ck_sales_cancellation",
                """
                ("Status" <> 'cancelled' AND "CancelledAt" IS NULL AND "CancelledById" IS NULL AND "CancellationReason" IS NULL)
                OR ("Status" = 'cancelled' AND "CancelledAt" IS NOT NULL AND "CancelledById" IS NOT NULL
                    AND "CancellationReason" IS NOT NULL AND btrim("CancellationReason") <> '')
                """);
            table.HasCheckConstraint("ck_sales_customer",
                """
                ("CustomerId" IS NULL AND "CustomerName" IS NULL) OR
                ("CustomerId" IS NOT NULL AND "CustomerName" IS NOT NULL AND btrim("CustomerName") <> '')
                """);
        });
        builder.HasKey(sale => sale.Id).HasName(PrimaryKeyName);
        builder.Property(sale => sale.Id).ValueGeneratedNever();
        builder.Property(sale => sale.Status).HasMaxLength(12);
        builder.Property(sale => sale.PaymentMethod).HasMaxLength(8).HasDefaultValue(SalePayment.Cash);
        builder.Property(sale => sale.PaymentAccountId).HasMaxLength(20);
        builder.Property(sale => sale.PaymentReference).HasMaxLength(80);
        builder.HasIndex(sale => new { sale.PaymentMethod, sale.PaymentReference })
            .IsUnique().HasDatabaseName(PaymentReferenceIndex).HasFilter(""" "PaymentReference" IS NOT NULL """);
        builder.HasOne<FinancialAccount>().WithMany().HasForeignKey(sale => sale.PaymentAccountId).OnDelete(DeleteBehavior.Restrict);
        builder.Property(sale => sale.Subtotal).HasPrecision(18, 2);
        builder.Property(sale => sale.Discount).HasPrecision(18, 2);
        builder.Property(sale => sale.Total).HasPrecision(18, 2);
        builder.Property(sale => sale.CancellationReason).HasMaxLength(SaleEvent.MaxReasonLength);
        builder.Property(sale => sale.CustomerName).HasMaxLength(Customer.NameLimit);
        builder.HasOne<Customer>().WithMany().HasForeignKey(sale => sale.CustomerId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<ErpUser>().WithMany().HasForeignKey(sale => sale.CreatedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(sale => sale.CancelledBy).WithMany().HasForeignKey(sale => sale.CancelledById)
            .OnDelete(DeleteBehavior.Restrict);
    }
}
