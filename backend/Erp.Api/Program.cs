using Erp.Api.Data;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Cash;
using Erp.Api.Modules.Catalog;
using Erp.Api.Modules.Finance;
using Erp.Api.Modules.Opening;
using Erp.Api.Modules.Purchasing;
using Erp.Api.Modules.Reports;
using Erp.Api.Modules.Sales;
using Erp.Api.Modules.Stock;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
var connection = builder.Configuration.GetConnectionString("Erp")
    ?? throw new InvalidOperationException("Configure ConnectionStrings__Erp.");
builder.Services.AddDbContext<ErpDb>(options => options.UseNpgsql(connection));
builder.Services.AddProblemDetails();
builder.Services.AddAccess();

var app = builder.Build();
app.UseExceptionHandler();
app.UseStatusCodePages();
app.Use(async (context, next) =>
{
    var request = context.Request;
    if (request.Path.StartsWithSegments("/api") &&
        !HttpMethods.IsGet(request.Method) &&
        !HttpMethods.IsHead(request.Method) &&
        request.Headers["X-ERP-Request"] != "1")
    {
        await Results.Problem("Cabeçalho X-ERP-Request obrigatório.", statusCode: 400)
            .ExecuteAsync(context);
        return;
    }

    await next(context);
});
app.UseAuthentication();
app.UseAuthorization();

await using (var scope = app.Services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<ErpDb>();
    await db.Database.MigrateAsync();
    await AccessRegistration.SeedAccessAsync(
        db, app.Configuration, scope.ServiceProvider.GetRequiredService<IPasswordHasher<ErpUser>>());
}

var api = app.MapGroup("/api").RequireAuthorization();
api.MapGet("/health", async (ErpDb db, CancellationToken ct) =>
    await db.Stores.AnyAsync(ct)
        ? Results.Ok(new { status = "ok" })
        : Results.Problem("Loja de demonstração indisponível.", statusCode: 503))
    .AllowAnonymous();
api.MapAccess();
api.MapCatalog();
api.MapCatalogSearch();
api.MapCatalogImports();
api.MapCash();
api.MapStock();
api.MapStockCounts();
api.MapSales();
api.MapCustomers();
api.MapCashSales();
api.MapSaleCancellation();
api.MapSaleReturns();
api.MapSuppliers();
api.MapPurchases();
api.MapFinancialAccounts();
api.MapPayables();
api.MapReceivables();
api.MapOpeningLoads();
api.MapOperationsReport();

await app.RunAsync();
