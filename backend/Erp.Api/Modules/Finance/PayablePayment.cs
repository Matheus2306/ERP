using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Finance;

public sealed class PayablePayment
{
    public Guid Id { get; init; }
    public Guid PayableId { get; init; }
    public required string AccountId { get; init; }
    public FinancialAccount Account { get; init; } = null!;
    public decimal Amount { get; init; }
    public DateOnly PaidOn { get; init; }
    public required string Reference { get; init; }
    public Guid ActorId { get; init; }
    public ErpUser Actor { get; init; } = null!;
    public DateTimeOffset CreatedAt { get; init; }
}

public sealed class PayablePaymentConfiguration : IEntityTypeConfiguration<PayablePayment>
{
    internal const string PrimaryKeyName = "pk_payable_payments";

    public void Configure(EntityTypeBuilder<PayablePayment> builder)
    {
        builder.ToTable("payable_payments", table =>
            table.HasCheckConstraint("ck_payable_payments_amount", """ "Amount" > 0 """));
        builder.HasKey(payment => payment.Id).HasName(PrimaryKeyName);
        builder.Property(payment => payment.Id).ValueGeneratedNever();
        builder.Property(payment => payment.AccountId).HasMaxLength(20);
        builder.Property(payment => payment.Reference).HasMaxLength(80);
        builder.Property(payment => payment.Amount).HasPrecision(18, 2);
        builder.HasOne<Payable>().WithMany().HasForeignKey(payment => payment.PayableId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(payment => payment.Account).WithMany()
            .HasForeignKey(payment => payment.AccountId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(payment => payment.Actor).WithMany()
            .HasForeignKey(payment => payment.ActorId).OnDelete(DeleteBehavior.Restrict);
    }
}
