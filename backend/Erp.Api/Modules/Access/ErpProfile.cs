using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Access;

public sealed class ErpProfile
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public required string Name { get; init; }
    public required string NormalizedName { get; init; }
    public required string Role { get; init; }

    internal static Guid? DefaultId(string? role) => role switch
    {
        AccessRoles.Admin => new("8a26a384-aa78-49e8-8881-003ca0000001"),
        AccessRoles.Manager => new("8a26a384-aa78-49e8-8881-003ca0000002"),
        AccessRoles.Cashier => new("8a26a384-aa78-49e8-8881-003ca0000003"),
        AccessRoles.Stock => new("8a26a384-aa78-49e8-8881-003ca0000004"),
        AccessRoles.Finance => new("8a26a384-aa78-49e8-8881-003ca0000005"),
        _ => null
    };

    internal static ErpProfile Default(string name, string role) =>
        new() { Id = DefaultId(role)!.Value, Name = name, NormalizedName = name.ToUpperInvariant(), Role = role };
}

public sealed class ErpProfileConfiguration : IEntityTypeConfiguration<ErpProfile>
{
    public void Configure(EntityTypeBuilder<ErpProfile> builder)
    {
        builder.ToTable("erp_profiles", table => table.HasCheckConstraint("ck_erp_profiles_role",
            $"\"Role\" IN ('{AccessRoles.Admin}', '{AccessRoles.Manager}', '{AccessRoles.Cashier}', '{AccessRoles.Stock}', '{AccessRoles.Finance}')"));
        builder.Property(profile => profile.Id).ValueGeneratedNever();
        builder.Property(profile => profile.Name).HasMaxLength(100);
        builder.Property(profile => profile.NormalizedName).HasMaxLength(100);
        builder.Property(profile => profile.Role).HasMaxLength(20);
        builder.HasIndex(profile => profile.NormalizedName).IsUnique();
        builder.HasData(
            ErpProfile.Default("Administrador", AccessRoles.Admin),
            ErpProfile.Default("Gerente", AccessRoles.Manager),
            ErpProfile.Default("Caixa", AccessRoles.Cashier),
            ErpProfile.Default("Estoque", AccessRoles.Stock),
            ErpProfile.Default("Financeiro", AccessRoles.Finance));
    }
}
