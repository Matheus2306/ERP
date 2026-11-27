using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Erp.Api.Data;

public sealed class DesignTimeErpDbFactory : IDesignTimeDbContextFactory<ErpDb>
{
    public ErpDb CreateDbContext(string[] args)
    {
        var connection = Environment.GetEnvironmentVariable("ConnectionStrings__Erp") ??
            "Host=127.0.0.1;Database=erp_design";
        return new ErpDb(new DbContextOptionsBuilder<ErpDb>().UseNpgsql(connection).Options);
    }
}
