using Erp.Api.Modules.Access;
using Erp.Api.Modules.Catalog;
using Erp.Api.Modules.Sales;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Stock;

public static class StockMovementKinds
{
    public const string Opening = "opening";
    public const string Sale = "sale";
    public const string Reversal = "reversal";
    public const string Purchase = "purchase";
    public const string PurchaseCorrection = "purchase-fix";
    public const string Return = "return";
    public const string Adjustment = "adjustment";
}

public sealed class StockMovement
{
    public const int MaxReasonLength = 300;
    internal const string PrimaryKeyName = "pk_stock_movements";
    internal const string OpeningIndex = "ux_stock_movements_opening";

    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid ProductId { get; init; }
    public required string Kind { get; init; }
    public int Quantity { get; init; }
    public int BalanceAfter { get; init; }
    public Guid OriginId { get; init; }
    public Guid? SaleId { get; init; }
    public Guid? PurchaseId { get; init; }
    public Guid? ReturnId { get; init; }
    public Guid? CountId { get; init; }
    public Guid ActorId { get; init; }
    public ErpUser Actor { get; init; } = null!;
    public DateTimeOffset CreatedAt { get; init; }
    public string? Reason { get; init; }
}

public sealed class StockMovementConfiguration : IEntityTypeConfiguration<StockMovement>
{
    public void Configure(EntityTypeBuilder<StockMovement> builder)
    {
        builder.ToTable("stock_movements", table =>
        {
            table.HasCheckConstraint("ck_stock_movements_balance", """ "BalanceAfter" >= 0 """);
            table.HasCheckConstraint("ck_stock_movements_quantity", $"""
                ("Kind" = '{StockMovementKinds.Opening}' AND "Quantity" > 0 AND "Quantity" = "BalanceAfter")
                OR ("Kind" = '{StockMovementKinds.Sale}' AND "Quantity" < 0)
                OR ("Kind" = '{StockMovementKinds.Reversal}' AND "Quantity" > 0)
                OR ("Kind" = '{StockMovementKinds.Purchase}' AND "Quantity" > 0)
                OR ("Kind" = '{StockMovementKinds.PurchaseCorrection}' AND "Quantity" < 0)
                OR ("Kind" = '{StockMovementKinds.Return}' AND "Quantity" > 0)
                OR ("Kind" = '{StockMovementKinds.Adjustment}' AND "Quantity" <> 0)
                """);
            table.HasCheckConstraint("ck_stock_movements_origin", $"""
                ("Kind" = '{StockMovementKinds.Opening}' AND "SaleId" IS NULL AND "PurchaseId" IS NULL
                    AND "ReturnId" IS NULL AND "CountId" IS NULL)
                OR ("Kind" IN ('{StockMovementKinds.Sale}', '{StockMovementKinds.Reversal}') AND "SaleId" IS NOT NULL
                    AND "SaleId" = "OriginId" AND "PurchaseId" IS NULL AND "ReturnId" IS NULL AND "CountId" IS NULL)
                OR ("Kind" IN ('{StockMovementKinds.Purchase}', '{StockMovementKinds.PurchaseCorrection}')
                    AND "PurchaseId" IS NOT NULL AND "PurchaseId" = "OriginId" AND "SaleId" IS NULL
                    AND "ReturnId" IS NULL AND "CountId" IS NULL)
                OR ("Kind" = '{StockMovementKinds.Return}' AND "ReturnId" IS NOT NULL
                    AND "ReturnId" = "OriginId" AND "SaleId" IS NOT NULL AND "PurchaseId" IS NULL AND "CountId" IS NULL)
                OR ("Kind" = '{StockMovementKinds.Adjustment}' AND "CountId" IS NOT NULL AND "CountId" = "OriginId"
                    AND "SaleId" IS NULL AND "PurchaseId" IS NULL AND "ReturnId" IS NULL)
                """);
        });
        builder.HasKey(movement => movement.Id).HasName(StockMovement.PrimaryKeyName);
        builder.Property(movement => movement.Id).ValueGeneratedNever();
        builder.Property(movement => movement.Kind).HasMaxLength(12);
        builder.Property(movement => movement.Reason).HasMaxLength(StockMovement.MaxReasonLength);
        builder.HasOne<Product>().WithMany().HasForeignKey(movement => movement.ProductId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(movement => movement.Actor).WithMany().HasForeignKey(movement => movement.ActorId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<SaleReturn>().WithMany().HasForeignKey(movement => movement.ReturnId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<StockCount>().WithOne().HasForeignKey<StockMovement>(movement => movement.CountId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(movement => new { movement.ProductId, movement.Kind, movement.OriginId }).IsUnique();
        builder.HasIndex(movement => movement.ProductId, StockMovement.OpeningIndex)
            .HasDatabaseName(StockMovement.OpeningIndex)
            .IsUnique().HasFilter($""" "Kind" = '{StockMovementKinds.Opening}' """);
    }
}
