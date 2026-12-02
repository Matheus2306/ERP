using Erp.Api.Data;
using Erp.Api.Modules.Access;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Sales;

public static class CustomerEndpoints
{
    public static void MapCustomers(this RouteGroupBuilder api)
    {
        var customers = api.MapGroup("/customers").RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Cashier));
        customers.MapGet("", ListAsync);
        customers.MapGet("/{id:guid}", FindAsync);
        customers.MapPost("", CreateAsync);
        customers.MapPut("/{id:guid}", UpdateAsync).RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager));
    }

    private static async Task<IResult> ListAsync(string? q, int? page, int? pageSize, ErpDb db, CancellationToken ct)
    {
        var term = q?.Trim();
        if (term is { Length: > Customer.NameLimit } || term?.Contains('\0') is true)
        {
            return Results.Problem("Informe uma busca válida com até 120 caracteres.", statusCode: 400);
        }

        var number = page ?? 1;
        var size = pageSize ?? 20;
        var offset = ((long)number - 1) * size;
        if (number < 1 || size is < 1 or > 100 || offset > int.MaxValue)
        {
            return Results.Problem("Informe uma página positiva e um tamanho entre 1 e 100.", statusCode: 400);
        }

        var query = db.Set<Customer>().AsNoTracking();
        if (!string.IsNullOrEmpty(term))
        {
            var pattern = PostgresSearch.ContainsLiteral(term);
            query = query.Where(customer =>
                EF.Functions.ILike(customer.Code, pattern, "\\") ||
                EF.Functions.ILike(customer.Name, pattern, "\\"));
        }

        var total = await query.CountAsync(ct);
        var items = await query.OrderBy(customer => customer.Code).Skip((int)offset).Take(size)
            .Select(customer => new CustomerResponse(customer.Id, customer.Code, customer.Name)).ToListAsync(ct);
        return Results.Ok(new { items, total, page = number, pageSize = size });
    }

    private static async Task<IResult> FindAsync(Guid id, ErpDb db, CancellationToken ct)
    {
        var customer = await db.Set<Customer>().AsNoTracking().SingleOrDefaultAsync(entry => entry.Id == id, ct);
        return customer is null ? NotFound() : Results.Ok(CustomerResponse.From(customer));
    }

    private static async Task<IResult> CreateAsync(CustomerRequest request, ErpDb db, CancellationToken ct)
    {
        if (request.Normalize() is not { } input)
        {
            return InvalidCustomer();
        }

        var customer = new Customer { Code = input.Code, Name = input.Name };
        db.Add(customer);
        return await SaveAsync(db, ct)
            ? Results.Created($"/api/customers/{customer.Id}", CustomerResponse.From(customer))
            : DuplicateCode();
    }

    private static async Task<IResult> UpdateAsync(Guid id, CustomerRequest request, ErpDb db, CancellationToken ct)
    {
        if (request.Normalize() is not { } input)
        {
            return InvalidCustomer();
        }

        var customer = await db.Set<Customer>().SingleOrDefaultAsync(entry => entry.Id == id, ct);
        if (customer is null)
        {
            return NotFound();
        }

        customer.Code = input.Code;
        customer.Name = input.Name;
        return await SaveAsync(db, ct) ? Results.Ok(CustomerResponse.From(customer)) : DuplicateCode();
    }

    private static async Task<bool> SaveAsync(ErpDb db, CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: CustomerConfiguration.UniqueCodeIndex
        })
        {
            return false;
        }
    }

    private static IResult InvalidCustomer() =>
        Results.Problem("Informe um código de até 40 caracteres e um nome de até 120 caracteres.", statusCode: 400);

    private static IResult DuplicateCode() =>
        Results.Problem("Já existe um cliente com esse código.", statusCode: 409);

    internal static IResult NotFound() => Results.Problem("Cliente não encontrado.", statusCode: 404);

    private sealed record CustomerRequest(string? Code, string? Name)
    {
        public (string Code, string Name)? Normalize()
        {
            var code = Code?.Trim().ToUpperInvariant();
            var name = Name?.Trim();
            return code is { Length: > 0 and <= Customer.CodeLimit } && !code.Contains('\0') &&
                name is { Length: > 0 and <= Customer.NameLimit } && !name.Contains('\0')
                ? (code, name)
                : null;
        }
    }

    private sealed record CustomerResponse(Guid Id, string Code, string Name)
    {
        public static CustomerResponse From(Customer customer) => new(customer.Id, customer.Code, customer.Name);
    }
}
