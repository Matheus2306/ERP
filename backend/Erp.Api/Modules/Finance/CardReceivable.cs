using Erp.Api.Modules.Sales;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Finance;

public sealed class CardReceivable
{
    public Guid SaleId { get; init; }
    public Sale Sale { get; init; } = null!;
    public decimal GrossAmount { get; init; }
    public DateOnly DueDate { get; init; }
    public CardSettlement? Settlement { get; set; }
}

public sealed class CardReceivableConfiguration : IEntityTypeConfiguration<CardReceivable>
{
    public void Configure(EntityTypeBuilder<CardReceivable> builder)
    {
        builder.ToTable("card_receivables", table => table.HasCheckConstraint("ck_card_receivables_gross", """ "GrossAmount" >= 0 """));
        builder.HasKey(receivable => receivable.SaleId);
        builder.Property(receivable => receivable.SaleId).ValueGeneratedNever();
        builder.Property(receivable => receivable.GrossAmount).HasPrecision(18, 2);
        builder.HasOne(receivable => receivable.Sale).WithMany().HasForeignKey(receivable => receivable.SaleId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(receivable => receivable.DueDate);
    }
}
