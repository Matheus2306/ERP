using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Sales;

public static class SaleEventKinds
{
    public const string Confirmation = "confirmation";
    public const string Cancellation = "cancellation";
}

public sealed class SaleEvent
{
    public const int MaxReasonLength = 300;

    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid SaleId { get; init; }
    public required string Kind { get; init; }
    public Guid ActorId { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public string? Reason { get; init; }
}

public sealed class SaleEventConfiguration : IEntityTypeConfiguration<SaleEvent>
{
    public void Configure(EntityTypeBuilder<SaleEvent> builder)
    {
        builder.ToTable("sale_events", table => table.HasCheckConstraint("ck_sale_events_kind",
            $"\"Kind\" IN ('{SaleEventKinds.Confirmation}', '{SaleEventKinds.Cancellation}')"));
        builder.Property(entry => entry.Id).ValueGeneratedNever();
        builder.Property(entry => entry.Kind).HasMaxLength(12);
        builder.Property(entry => entry.Reason).HasMaxLength(SaleEvent.MaxReasonLength);
        builder.HasOne<Sale>().WithMany().HasForeignKey(entry => entry.SaleId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<ErpUser>().WithMany().HasForeignKey(entry => entry.ActorId).OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(entry => new { entry.SaleId, entry.Kind }).IsUnique();
    }
}
