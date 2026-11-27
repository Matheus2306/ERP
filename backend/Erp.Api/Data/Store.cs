using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Data;

public sealed class Store
{
    public const int DemoId = 1;

    public int Id { get; init; }
    public required string Name { get; set; }
}

public sealed class StoreConfiguration : IEntityTypeConfiguration<Store>
{
    public void Configure(EntityTypeBuilder<Store> builder)
    {
        builder.ToTable("stores", table => table.HasCheckConstraint("ck_stores_single", "\"Id\" = 1"));
        builder.Property(store => store.Id).ValueGeneratedNever();
        builder.Property(store => store.Name).HasMaxLength(100);
        builder.HasData(new Store { Id = Store.DemoId, Name = "Loja Aurora" });
    }
}
