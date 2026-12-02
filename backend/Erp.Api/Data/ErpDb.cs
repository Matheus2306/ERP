using Erp.Api.Modules.Cash;
using Erp.Api.Modules.Purchasing;
using Erp.Api.Modules.Sales;
using Erp.Api.Modules.Stock;
using Microsoft.EntityFrameworkCore;

namespace Erp.Api.Data;

public sealed class ErpDb(DbContextOptions<ErpDb> options) : DbContext(options)
{
    public DbSet<Store> Stores => Set<Store>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(ErpDb).Assembly);

        modelBuilder.Entity<Sale>().HasOne<CashSession>().WithMany()
            .HasForeignKey(sale => sale.CashSessionId).OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<CashMovement>().HasOne<Sale>().WithMany()
            .HasForeignKey(movement => movement.SaleId).OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<StockMovement>().HasOne<Sale>().WithMany()
            .HasForeignKey(movement => movement.SaleId).OnDelete(DeleteBehavior.Restrict);
        modelBuilder.Entity<StockMovement>().HasOne<Purchase>().WithMany()
            .HasForeignKey(movement => movement.PurchaseId).OnDelete(DeleteBehavior.Restrict);
    }
}
