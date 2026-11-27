using Erp.Api.Data;
using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Erp.Api.Modules.Cash;

public sealed class CashSession
{
    public const int MaxReasonLength = 300;
    public const string OpenSessionIndex = "ux_cash_sessions_open_operator";

    public Guid Id { get; init; } = Guid.NewGuid();
    public Guid OpenedById { get; init; }
    public ErpUser OpenedBy { get; init; } = null!;
    public decimal OpeningAmount { get; init; }
    public required string OpeningReason { get; init; }
    public DateTimeOffset OpenedAt { get; init; }
    public DateTimeOffset? ClosedAt { get; set; }
    public Guid? ClosedById { get; set; }
    public ErpUser? ClosedBy { get; set; }
    public decimal? ExpectedAmount { get; set; }
    public decimal? CountedAmount { get; set; }
    public decimal? Difference { get; set; }
    public ICollection<CashMovement> Movements { get; } = new List<CashMovement>();

    public static async Task<CashSession?> LockAsync(ErpDb db, Guid id, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
        {
            throw new InvalidOperationException("Bloqueie a sessão de caixa dentro de uma transação.");
        }

        var rows = await db.Set<CashSession>()
            .FromSqlInterpolated($"SELECT * FROM cash_sessions WHERE \"Id\" = {id} FOR UPDATE")
            .ToListAsync(ct);
        return rows.SingleOrDefault();
    }
}

public sealed class CashSessionConfiguration : IEntityTypeConfiguration<CashSession>
{
    public void Configure(EntityTypeBuilder<CashSession> builder)
    {
        builder.ToTable("cash_sessions", table =>
        {
            table.HasCheckConstraint("ck_cash_sessions_open_amount", "\"OpeningAmount\" >= 0");
            table.HasCheckConstraint("ck_cash_sessions_closing", """
                ("ClosedAt" IS NULL AND "ClosedById" IS NULL
                 AND "ExpectedAmount" IS NULL AND "CountedAmount" IS NULL AND "Difference" IS NULL)
                OR ("ClosedAt" IS NOT NULL AND "ClosedById" IS NOT NULL
                    AND "ExpectedAmount" IS NOT NULL AND "CountedAmount" IS NOT NULL AND "Difference" IS NOT NULL
                    AND "CountedAmount" >= 0 AND "Difference" = "CountedAmount" - "ExpectedAmount")
                """);
        });
        builder.Property(session => session.Id).ValueGeneratedNever();
        builder.Property(session => session.OpeningAmount).HasPrecision(18, 2);
        builder.Property(session => session.ExpectedAmount).HasPrecision(18, 2);
        builder.Property(session => session.CountedAmount).HasPrecision(18, 2);
        builder.Property(session => session.Difference).HasPrecision(18, 2);
        builder.Property(session => session.OpeningReason).HasMaxLength(CashSession.MaxReasonLength);
        builder.HasOne(session => session.OpenedBy).WithMany().HasForeignKey(session => session.OpenedById)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasOne(session => session.ClosedBy).WithMany().HasForeignKey(session => session.ClosedById)
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(session => session.OpenedById, CashSession.OpenSessionIndex)
            .HasDatabaseName(CashSession.OpenSessionIndex).IsUnique().HasFilter("\"ClosedAt\" IS NULL");
    }
}
