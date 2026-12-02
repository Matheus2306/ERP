using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Finance;

public sealed class CardSettlement
{
    public Guid SaleId { get; init; }
    public decimal GrossAmount { get; init; }
    public decimal Fee { get; init; }
    public decimal NetAmount { get; init; }
    public required string AccountId { get; init; }
    public FinancialAccount Account { get; init; } = null!;
    public Guid FinancialMovementId { get; init; }
    public required string Reference { get; init; }
    public DateOnly SettledOn { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public Guid ActorId { get; init; }
    public ErpUser Actor { get; init; } = null!;
}

public sealed class CardSettlementConfiguration : IEntityTypeConfiguration<CardSettlement>
{
    public void Configure(EntityTypeBuilder<CardSettlement> builder)
    {
        builder.ToTable("card_settlements", table => table.HasCheckConstraint("ck_card_settlements_amounts",
            """
            "GrossAmount" >= 0 AND "Fee" >= 0 AND "NetAmount" >= 0 AND "NetAmount" = "GrossAmount" - "Fee"
            """));
        builder.HasKey(settlement => settlement.SaleId);
        builder.Property(settlement => settlement.SaleId).ValueGeneratedNever();
        builder.Property(settlement => settlement.GrossAmount).HasPrecision(18, 2);
        builder.Property(settlement => settlement.Fee).HasPrecision(18, 2);
        builder.Property(settlement => settlement.NetAmount).HasPrecision(18, 2);
        builder.Property(settlement => settlement.AccountId).HasMaxLength(20);
        builder.Property(settlement => settlement.Reference).HasMaxLength(80);
        builder.HasOne<CardReceivable>().WithOne(receivable => receivable.Settlement)
            .HasForeignKey<CardSettlement>(settlement => settlement.SaleId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<FinancialMovement>().WithOne()
            .HasForeignKey<CardSettlement>(settlement => settlement.FinancialMovementId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(settlement => settlement.Account).WithMany()
            .HasForeignKey(settlement => settlement.AccountId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(settlement => settlement.Actor).WithMany()
            .HasForeignKey(settlement => settlement.ActorId).OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(settlement => settlement.SettledOn);
    }
}
