using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Sales;

public sealed class Customer
{
    public const int CodeLimit = 40;
    public const int NameLimit = 120;

    public Guid Id { get; init; } = Guid.NewGuid();
    public required string Code { get; set; }
    public required string Name { get; set; }
}

public sealed class CustomerConfiguration : IEntityTypeConfiguration<Customer>
{
    internal const string UniqueCodeIndex = "ux_customers_code";

    public void Configure(EntityTypeBuilder<Customer> builder)
    {
        builder.ToTable("customers");
        builder.Property(customer => customer.Id).ValueGeneratedNever();
        builder.Property(customer => customer.Code).HasMaxLength(Customer.CodeLimit);
        builder.Property(customer => customer.Name).HasMaxLength(Customer.NameLimit);
        builder.HasIndex(customer => customer.Code).IsUnique().HasDatabaseName(UniqueCodeIndex);
    }
}
