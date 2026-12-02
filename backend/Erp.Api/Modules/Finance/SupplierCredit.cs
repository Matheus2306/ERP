using Erp.Api.Modules.Access;
using Erp.Api.Modules.Purchasing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Finance;

public sealed class SupplierCredit
{
    public Guid PurchaseId { get; init; }
    public Purchase Purchase { get; init; } = null!;
    public decimal Amount { get; init; }
    public SupplierCreditSettlement? Settlement { get; set; }
}

public sealed class SupplierCreditSettlement
{
    public Guid PurchaseId { get; init; }
    public required string AccountId { get; init; }
    public FinancialAccount Account { get; init; } = null!;
    public Guid FinancialMovementId { get; init; }
    public required string Reference { get; init; }
    public DateOnly SettledOn { get; init; }
    public Guid ActorId { get; init; }
    public ErpUser Actor { get; init; } = null!;
    public DateTimeOffset CreatedAt { get; init; }
}

public sealed class SupplierCreditConfiguration : IEntityTypeConfiguration<SupplierCredit>
{
    public void Configure(EntityTypeBuilder<SupplierCredit> builder)
    {
        builder.ToTable("supplier_credits", table =>
            table.HasCheckConstraint("ck_supplier_credits_amount", """ "Amount" > 0 """));
        builder.HasKey(credit => credit.PurchaseId);
        builder.Property(credit => credit.PurchaseId).ValueGeneratedNever();
        builder.Property(credit => credit.Amount).HasPrecision(18, 2);
        builder.HasOne(credit => credit.Purchase).WithOne().HasForeignKey<SupplierCredit>(credit => credit.PurchaseId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}

public sealed class SupplierCreditSettlementConfiguration : IEntityTypeConfiguration<SupplierCreditSettlement>
{
    internal const string AccountReferenceIndex = "ux_supplier_credit_settlements_account_reference";

    public void Configure(EntityTypeBuilder<SupplierCreditSettlement> builder)
    {
        builder.ToTable("supplier_credit_settlements");
        builder.HasKey(settlement => settlement.PurchaseId);
        builder.Property(settlement => settlement.PurchaseId).ValueGeneratedNever();
        builder.Property(settlement => settlement.AccountId).HasMaxLength(20);
        builder.Property(settlement => settlement.Reference).HasMaxLength(80);
        builder.HasOne<SupplierCredit>().WithOne(credit => credit.Settlement)
            .HasForeignKey<SupplierCreditSettlement>(settlement => settlement.PurchaseId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(settlement => settlement.Account).WithMany()
            .HasForeignKey(settlement => settlement.AccountId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(settlement => settlement.Actor).WithMany()
            .HasForeignKey(settlement => settlement.ActorId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<FinancialMovement>().WithOne()
            .HasForeignKey<SupplierCreditSettlement>(settlement => settlement.FinancialMovementId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(settlement => new { settlement.AccountId, settlement.Reference })
            .IsUnique().HasDatabaseName(AccountReferenceIndex);
    }
}
