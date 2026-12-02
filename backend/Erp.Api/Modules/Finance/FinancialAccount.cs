using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Finance;

public sealed record FinancialAccount(string Id, string Name)
{
    public const string Bank = "bank";
    public const string Treasury = "treasury";
}

public sealed class FinancialAccountConfiguration : IEntityTypeConfiguration<FinancialAccount>
{
    public void Configure(EntityTypeBuilder<FinancialAccount> builder)
    {
        builder.ToTable("financial_accounts");
        builder.Property(account => account.Id).HasMaxLength(20).ValueGeneratedNever();
        builder.Property(account => account.Name).HasMaxLength(100);
        builder.HasData(new FinancialAccount(FinancialAccount.Bank, "Conta bancária"),
            new FinancialAccount(FinancialAccount.Treasury, "Tesouraria"));
    }
}

public sealed class FinancialMovement
{
    public const string SupplierPayment = "supplier-payment";
    public const string SupplierRefund = "supplier-refund";
    public const string PixReceipt = "pix-receipt";
    public const string CardSettlement = "card-settlement";
    public const string CustomerRefund = "customer-refund";
    internal const string CustomerRefundReferenceIndex = "ux_customer_refund_reference";

    public Guid Id { get; init; } = Guid.NewGuid();
    public required string AccountId { get; init; }
    public required string Kind { get; init; }
    public Guid OriginId { get; init; }
    public decimal Amount { get; init; }
    public required string Reference { get; init; }
    public DateOnly OccurredOn { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public Guid ActorId { get; init; }
}

public sealed class FinancialMovementConfiguration : IEntityTypeConfiguration<FinancialMovement>
{
    public void Configure(EntityTypeBuilder<FinancialMovement> builder)
    {
        builder.ToTable("financial_movements", table => table.HasCheckConstraint("ck_financial_movements_sign", $"""
            ("Kind" IN ('{FinancialMovement.SupplierPayment}', '{FinancialMovement.CustomerRefund}') AND "Amount" <= 0)
            OR ("Kind" IN ('{FinancialMovement.PixReceipt}', '{FinancialMovement.CardSettlement}', '{FinancialMovement.SupplierRefund}')
                AND "Amount" >= 0)
            """));
        builder.Property(movement => movement.Id).ValueGeneratedNever();
        builder.Property(movement => movement.Kind).HasMaxLength(24);
        builder.Property(movement => movement.AccountId).HasMaxLength(20);
        builder.Property(movement => movement.Reference).HasMaxLength(100);
        builder.Property(movement => movement.Amount).HasPrecision(18, 2);
        builder.HasIndex(movement => new { movement.Kind, movement.OriginId }).IsUnique();
        builder.HasIndex(movement => movement.Reference, FinancialMovement.CustomerRefundReferenceIndex)
            .IsUnique().HasFilter($""" "Kind" = '{FinancialMovement.CustomerRefund}' """);
        builder.HasIndex(movement => movement.OccurredOn);
        builder.HasOne<FinancialAccount>().WithMany().HasForeignKey(movement => movement.AccountId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<ErpUser>().WithMany().HasForeignKey(movement => movement.ActorId).OnDelete(DeleteBehavior.Restrict);
    }
}
