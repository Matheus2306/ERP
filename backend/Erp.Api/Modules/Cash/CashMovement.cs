using Erp.Api.Modules.Access;
using Erp.Api.Modules.Sales;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Cash;

public static class CashMovementKinds
{
    public const string Supply = "supply";
    public const string Withdrawal = "withdrawal";
    public const string Receipt = "receipt";
    public const string Reversal = "reversal";
    public const string Refund = "refund";
}

public sealed class CashMovement
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid CashSessionId { get; init; }
    public CashSession CashSession { get; init; } = null!;
    public required string Kind { get; init; }
    public decimal Amount { get; init; }
    public required string Reason { get; init; }
    public Guid ActorId { get; init; }
    public ErpUser Actor { get; init; } = null!;
    public DateTimeOffset CreatedAt { get; init; }
    public Guid? SaleId { get; init; }
    public Guid? ReturnId { get; init; }
    public bool PostClose { get; init; }
}

public sealed class CashMovementConfiguration : IEntityTypeConfiguration<CashMovement>
{
    public void Configure(EntityTypeBuilder<CashMovement> builder)
    {
        builder.ToTable("cash_movements", table => table.HasCheckConstraint("ck_cash_movements_origin", $"""
            ("Kind" IN ('{CashMovementKinds.Supply}', '{CashMovementKinds.Withdrawal}')
             AND "Amount" > 0 AND "SaleId" IS NULL AND "ReturnId" IS NULL AND NOT "PostClose")
            OR ("Kind" = '{CashMovementKinds.Receipt}' AND "Amount" >= 0 AND "SaleId" IS NOT NULL
                AND "ReturnId" IS NULL AND NOT "PostClose")
            OR ("Kind" = '{CashMovementKinds.Reversal}' AND "Amount" >= 0 AND "SaleId" IS NOT NULL AND "ReturnId" IS NULL)
            OR ("Kind" = '{CashMovementKinds.Refund}' AND "Amount" > 0 AND "SaleId" IS NOT NULL AND "ReturnId" IS NOT NULL)
            """));
        builder.Property(movement => movement.Id).ValueGeneratedNever();
        builder.Property(movement => movement.Kind).HasMaxLength(12);
        builder.Property(movement => movement.Amount).HasPrecision(18, 2);
        builder.Property(movement => movement.Reason).HasMaxLength(CashSession.MaxReasonLength);
        builder.HasOne(movement => movement.CashSession).WithMany(session => session.Movements)
            .HasForeignKey(movement => movement.CashSessionId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(movement => movement.Actor).WithMany().HasForeignKey(movement => movement.ActorId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<SaleReturn>().WithOne().HasForeignKey<CashMovement>(movement => movement.ReturnId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(movement => new { movement.SaleId, movement.Kind })
            .IsUnique().HasFilter(""" "SaleId" IS NOT NULL AND "ReturnId" IS NULL """);
    }
}
