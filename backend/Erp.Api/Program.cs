using Erp.Api.Data;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
var connection = builder.Configuration.GetConnectionString("Erp")
    ?? throw new InvalidOperationException("Configure ConnectionStrings__Erp.");
builder.Services.AddDbContext<ErpDb>(options => options.UseNpgsql(connection));
builder.Services.AddProblemDetails();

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

await using (var scope = app.Services.CreateAsyncScope())
{
    await scope.ServiceProvider.GetRequiredService<ErpDb>().Database.MigrateAsync();
}

app.MapGet("/api/health", async (ErpDb db, CancellationToken ct) =>
    await db.Stores.AnyAsync(ct)
        ? Results.Ok(new { status = "ok" })
        : Results.Problem("Loja de demonstração indisponível.", statusCode: 503));

await app.RunAsync();
