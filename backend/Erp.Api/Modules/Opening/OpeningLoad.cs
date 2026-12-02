using Erp.Api.Data;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Finance;
using Erp.Api.Modules.Purchasing;
using Erp.Api.Modules.Sales;
using Erp.Api.Modules.Stock;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Opening;

public sealed class OpeningLoad
{
    public const int OriginLimit = 120;

    public Guid Id { get; init; }
    public required string Origin { get; init; }
    public required string OriginKey { get; init; }
    public DateOnly CutoffDate { get; init; }
    public required string ContentHash { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public Guid ActorId { get; init; }
    public ErpUser Actor { get; init; } = null!;
    public ICollection<OpeningStock> StockRows { get; } = new List<OpeningStock>();
    public ICollection<OpeningPayable> PayableRows { get; } = new List<OpeningPayable>();
    public ICollection<OpeningReceivable> Receivables { get; } = new List<OpeningReceivable>();

    internal static Task LockImportsAsync(ErpDb db, CancellationToken ct) =>
        db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(612342301, 1)", ct);
}

public sealed class OpeningStock
{
    public Guid LoadId { get; init; }
    public Guid MovementId { get; init; }
    public StockMovement Movement { get; init; } = null!;
    public required string ProductCode { get; init; }
    public bool Reused { get; init; }
}

public sealed class OpeningPayable
{
    public Guid LoadId { get; init; }
    public Guid PayableId { get; init; }
    public Payable Payable { get; init; } = null!;
    public required string SupplierCode { get; init; }

    // The caller holds the supplier row lock used by both purchase confirmation and opening import.
    internal static Task<bool> ExistsAsync(ErpDb db, Guid supplierId, string reference, CancellationToken ct)
    {
        var key = reference.Trim().ToUpperInvariant();
        return db.Set<OpeningPayable>().AnyAsync(
            entry => entry.Payable.SupplierId == supplierId && entry.Payable.Reference == key, ct);
    }
}

public sealed class OpeningReceivable
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid LoadId { get; init; }
    public OpeningLoad Load { get; init; } = null!;
    public Guid CustomerId { get; init; }
    public required string CustomerCode { get; init; }
    public required string Reference { get; init; }
    public decimal Amount { get; init; }
    public DateOnly DueDate { get; init; }

    // Take this lock before checking whether a reference is free or writing a sale or opening title.
    internal static Task LockReferencesAsync(ErpDb db, string[] references, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
        {
            throw new InvalidOperationException("Bloqueie as referências dentro de uma transação.");
        }

        var keys = references.Select(reference => reference.ToUpperInvariant()).ToArray();
        return db.Database.ExecuteSqlInterpolatedAsync($"""
            SELECT pg_advisory_xact_lock(612342302, keys.lock_key)
            FROM (
                SELECT DISTINCT hashtext(reference) AS lock_key
                FROM unnest({keys}) AS refs(reference)
                ORDER BY lock_key
            ) AS keys
            """, ct);
    }

    internal static Task<bool> ExistsAsync(ErpDb db, string reference, CancellationToken ct)
    {
        var key = reference.ToUpperInvariant();
        return db.Set<OpeningReceivable>().AnyAsync(entry => entry.Reference == key, ct);
    }
}

public sealed class OpeningLoadConfiguration : IEntityTypeConfiguration<OpeningLoad>
{
    internal const string PrimaryKeyName = "pk_opening_loads";
    internal const string OriginIndexName = "ux_opening_loads_origin_cutoff";

    public void Configure(EntityTypeBuilder<OpeningLoad> builder)
    {
        builder.ToTable("opening_loads");
        builder.HasKey(load => load.Id).HasName(PrimaryKeyName);
        builder.Property(load => load.Id).ValueGeneratedNever();
        builder.Property(load => load.Origin).HasMaxLength(OpeningLoad.OriginLimit);
        builder.Property(load => load.OriginKey).HasMaxLength(OpeningLoad.OriginLimit);
        builder.Property(load => load.ContentHash).HasMaxLength(64);
        builder.HasIndex(load => new { load.OriginKey, load.CutoffDate }).IsUnique().HasDatabaseName(OriginIndexName);
        builder.HasOne(load => load.Actor).WithMany().HasForeignKey(load => load.ActorId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}

public sealed class OpeningStockConfiguration : IEntityTypeConfiguration<OpeningStock>
{
    internal const string PrimaryKeyName = "pk_opening_stock_rows";

    public void Configure(EntityTypeBuilder<OpeningStock> builder)
    {
        builder.ToTable("opening_stock_rows");
        builder.HasKey(row => row.MovementId).HasName(PrimaryKeyName);
        builder.Property(row => row.MovementId).ValueGeneratedNever();
        builder.Property(row => row.ProductCode).HasMaxLength(Catalog.Product.SkuLimit);
        builder.HasOne<OpeningLoad>().WithMany(load => load.StockRows).HasForeignKey(row => row.LoadId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(row => row.Movement).WithOne().HasForeignKey<OpeningStock>(row => row.MovementId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}

public sealed class OpeningPayableConfiguration : IEntityTypeConfiguration<OpeningPayable>
{
    public void Configure(EntityTypeBuilder<OpeningPayable> builder)
    {
        builder.ToTable("opening_payable_rows");
        builder.HasKey(row => row.PayableId);
        builder.Property(row => row.PayableId).ValueGeneratedNever();
        builder.Property(row => row.SupplierCode).HasMaxLength(Supplier.CodeLimit);
        builder.HasOne<OpeningLoad>().WithMany(load => load.PayableRows).HasForeignKey(row => row.LoadId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(row => row.Payable).WithOne().HasForeignKey<OpeningPayable>(row => row.PayableId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}

public sealed class OpeningReceivableConfiguration : IEntityTypeConfiguration<OpeningReceivable>
{
    internal const string ReferenceIndexName = "ux_opening_receivables_reference";

    public void Configure(EntityTypeBuilder<OpeningReceivable> builder)
    {
        builder.ToTable("opening_receivables", table =>
            table.HasCheckConstraint("ck_opening_receivables_amount", """ "Amount" > 0 """));
        builder.Property(row => row.Id).ValueGeneratedNever();
        builder.Property(row => row.CustomerCode).HasMaxLength(Customer.CodeLimit);
        builder.Property(row => row.Reference).HasMaxLength(80);
        builder.Property(row => row.Amount).HasPrecision(18, 2);
        builder.HasIndex(row => row.Reference).IsUnique().HasDatabaseName(ReferenceIndexName);
        builder.HasOne(row => row.Load).WithMany(load => load.Receivables).HasForeignKey(row => row.LoadId)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<Customer>().WithMany().HasForeignKey(row => row.CustomerId).OnDelete(DeleteBehavior.Restrict);
    }
}
