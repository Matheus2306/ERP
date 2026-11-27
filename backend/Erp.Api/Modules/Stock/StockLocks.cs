using Erp.Api.Data;
using Erp.Api.Modules.Catalog;
using Microsoft.EntityFrameworkCore;

namespace Erp.Api.Modules.Stock;

public static class StockLocks
{
    public static Task<List<Product>> LockProductsAsync(ErpDb db, Guid[] ids, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
        {
            throw new InvalidOperationException("Bloqueie os produtos dentro de uma transação.");
        }

        // Load tracked products through this query so the balances come from the locked rows.
        return db.Set<Product>()
            .FromSqlInterpolated($"""SELECT * FROM products WHERE "Id" = ANY({ids}) ORDER BY "Id" FOR UPDATE""")
            .ToListAsync(ct);
    }
}
