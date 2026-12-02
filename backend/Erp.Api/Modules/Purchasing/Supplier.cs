using Erp.Api.Data;
using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Purchasing;

public sealed class Supplier
{
    public const int CodeLimit = 40;
    public const int NameLimit = 120;

    public Guid Id { get; init; } = Guid.NewGuid();
    public required string Code { get; set; }
    public required string Name { get; set; }
    public Guid CreatedById { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public Guid? InactivatedById { get; set; }
    public DateTimeOffset? InactivatedAt { get; set; }

    internal static async Task<Supplier?> LockAsync(ErpDb db, Guid id, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
        {
            throw new InvalidOperationException("Bloqueie o fornecedor dentro de uma transação.");
        }

        var rows = await db.Set<Supplier>()
            .FromSqlInterpolated($"SELECT * FROM suppliers WHERE \"Id\" = {id} FOR UPDATE")
            .ToListAsync(ct);
        return rows.SingleOrDefault();
    }
}

public sealed class SupplierConfiguration : IEntityTypeConfiguration<Supplier>
{
    internal const string UniqueCodeIndex = "ux_suppliers_code";

    public void Configure(EntityTypeBuilder<Supplier> builder)
    {
        builder.ToTable("suppliers", table =>
            table.HasCheckConstraint("ck_suppliers_inactivation",
                """ ("InactivatedAt" IS NULL) = ("InactivatedById" IS NULL) """));
        builder.Property(supplier => supplier.Id).ValueGeneratedNever();
        builder.Property(supplier => supplier.Code).HasMaxLength(Supplier.CodeLimit);
        builder.Property(supplier => supplier.Name).HasMaxLength(Supplier.NameLimit);
        builder.HasIndex(supplier => supplier.Code).IsUnique().HasDatabaseName(UniqueCodeIndex);
        builder.HasOne<ErpUser>().WithMany().HasForeignKey(supplier => supplier.CreatedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<ErpUser>().WithMany().HasForeignKey(supplier => supplier.InactivatedById).OnDelete(DeleteBehavior.Restrict);
    }
}
