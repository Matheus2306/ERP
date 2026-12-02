using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Catalog;

public sealed class CatalogImportBatch
{
    public Guid Id { get; init; }
    public required string ContentHash { get; init; }
    public int CreatedCount { get; init; }
    public int ExistingCount { get; init; }
    public Guid ActorId { get; init; }
    public DateTimeOffset ConfirmedAt { get; init; }
}

public sealed class CatalogImportBatchConfiguration : IEntityTypeConfiguration<CatalogImportBatch>
{
    public void Configure(EntityTypeBuilder<CatalogImportBatch> builder)
    {
        builder.ToTable("catalog_imports", table => table.HasCheckConstraint(
            "ck_catalog_imports_counts",
            $"""
             "CreatedCount" >= 0 AND "ExistingCount" >= 0 AND
             "CreatedCount" + "ExistingCount" BETWEEN 1 AND {CatalogImportCsv.MaximumRows}
             """));
        builder.Property(batch => batch.Id).ValueGeneratedNever();
        builder.Property(batch => batch.ContentHash).HasMaxLength(64);
        builder.HasOne<ErpUser>().WithMany().HasForeignKey(batch => batch.ActorId).OnDelete(DeleteBehavior.Restrict);
    }
}
