using Erp.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Access;

public sealed class ErpUser
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public int StoreId { get; init; } = Store.DemoId;
    public required string Name { get; init; }
    public required string Email { get; init; }
    public required string NormalizedEmail { get; init; }
    public Guid ProfileId { get; set; }
    public ErpProfile Profile { get; set; } = null!;
    public string PasswordHash { get; set; } = string.Empty;
    public bool Active { get; set; } = true;
    public bool IsBootstrap { get; init; }
    public Guid SessionVersion { get; set; } = Guid.NewGuid();
}

public sealed class ErpUserConfiguration : IEntityTypeConfiguration<ErpUser>
{
    public void Configure(EntityTypeBuilder<ErpUser> builder)
    {
        builder.ToTable("erp_users", table => table.HasCheckConstraint("ck_erp_users_bootstrap",
            $"NOT \"IsBootstrap\" OR (\"Active\" AND \"ProfileId\" = '{ErpProfile.DefaultId(AccessRoles.Admin)}')"));
        builder.Property(user => user.Id).ValueGeneratedNever();
        builder.Property(user => user.Name).HasMaxLength(100);
        builder.Property(user => user.Email).HasMaxLength(254);
        builder.Property(user => user.NormalizedEmail).HasMaxLength(254);
        builder.Property(user => user.PasswordHash).HasMaxLength(512);
        builder.Property(user => user.SessionVersion).IsConcurrencyToken();
        builder.HasIndex(user => user.NormalizedEmail).IsUnique();
        builder.HasIndex(user => user.IsBootstrap).IsUnique().HasFilter("\"IsBootstrap\"");
        builder.HasOne<Store>().WithMany().HasForeignKey(user => user.StoreId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(user => user.Profile).WithMany().HasForeignKey(user => user.ProfileId).OnDelete(DeleteBehavior.Restrict);
    }
}
