using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Purchasing;

public static class SupplierEndpoints
{
    public static void MapSuppliers(this RouteGroupBuilder api)
    {
        var suppliers = api.MapGroup("/suppliers").RequireAuthorization(policy => policy.RequireRole(
            AccessRoles.Admin, AccessRoles.Manager, AccessRoles.Stock, AccessRoles.Finance));
        suppliers.MapGet("", ListAsync);
        suppliers.MapGet("/{id:guid}", FindAsync);
        suppliers.MapPost("", CreateAsync).RequireAuthorization(CanManage);
        suppliers.MapPut("/{id:guid}", UpdateAsync).RequireAuthorization(CanManage);
        suppliers.MapPost("/{id:guid}/inactivate", InactivateAsync).RequireAuthorization(CanManage);
    }

    private static void CanManage(AuthorizationPolicyBuilder policy) =>
        policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager);

    private static async Task<IResult> ListAsync(
        string? q, string? status, int? page, int? pageSize, ErpDb db, CancellationToken ct)
    {
        var term = q?.Trim();
        if (term is { Length: > Supplier.NameLimit } || term?.Contains('\0') is true)
        {
            return Results.Problem("Informe uma busca válida com até 120 caracteres.", statusCode: 400);
        }

        var state = status ?? "all";
        if (state is not ("all" or "active" or "inactive"))
        {
            return Results.Problem("Informe a situação all, active ou inactive.", statusCode: 400);
        }

        var number = page ?? 1;
        var size = pageSize ?? 20;
        var offset = ((long)number - 1) * size;
        if (number < 1 || size is < 1 or > 100 || offset > int.MaxValue)
        {
            return Results.Problem("Informe uma página positiva e um tamanho entre 1 e 100.", statusCode: 400);
        }

        var query = db.Set<Supplier>().AsNoTracking();
        query = state switch
        {
            "active" => query.Where(supplier => supplier.InactivatedAt == null),
            "inactive" => query.Where(supplier => supplier.InactivatedAt != null),
            _ => query
        };
        if (!string.IsNullOrEmpty(term))
        {
            var pattern = PostgresSearch.ContainsLiteral(term);
            query = query.Where(supplier =>
                EF.Functions.ILike(supplier.Code, pattern, "\\") || EF.Functions.ILike(supplier.Name, pattern, "\\"));
        }

        var total = await query.CountAsync(ct);
        var items = await query.OrderBy(supplier => supplier.Code).Skip((int)offset).Take(size).ToListAsync(ct);
        return Results.Ok(new { items = items.ConvertAll(SupplierResponse.From), total, page = number, pageSize = size });
    }

    private static async Task<IResult> FindAsync(Guid id, ErpDb db, CancellationToken ct)
    {
        var supplier = await db.Set<Supplier>().AsNoTracking().SingleOrDefaultAsync(entry => entry.Id == id, ct);
        return supplier is null ? NotFound() : Results.Ok(SupplierResponse.From(supplier));
    }

    private static async Task<IResult> CreateAsync(SupplierRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        if (request.Normalize() is not { } edit)
        {
            return InvalidSupplier();
        }

        var supplier = new Supplier
        {
            Code = edit.Code,
            Name = edit.Name,
            CreatedById = user.UserId(),
            CreatedAt = ErpTime.UtcNow()
        };
        db.Add(supplier);
        return await SaveAsync(db, ct)
            ? Results.Created($"/api/suppliers/{supplier.Id}", SupplierResponse.From(supplier))
            : DuplicateCode();
    }

    private static async Task<IResult> UpdateAsync(Guid id, SupplierRequest request, ErpDb db, CancellationToken ct)
    {
        if (request.Normalize() is not { } edit)
        {
            return InvalidSupplier();
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var supplier = await Supplier.LockAsync(db, id, ct);
        if (supplier is null)
        {
            return NotFound();
        }

        supplier.Code = edit.Code;
        supplier.Name = edit.Name;
        if (!await SaveAsync(db, ct))
        {
            return DuplicateCode();
        }

        await transaction.CommitAsync(ct);
        return Results.Ok(SupplierResponse.From(supplier));
    }

    private static async Task<IResult> InactivateAsync(Guid id, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var supplier = await Supplier.LockAsync(db, id, ct);
        if (supplier is null)
        {
            return NotFound();
        }

        if (supplier.InactivatedAt is null)
        {
            supplier.InactivatedAt = ErpTime.UtcNow();
            supplier.InactivatedById = user.UserId();
            await db.SaveChangesAsync(ct);
        }

        await transaction.CommitAsync(ct);
        return Results.Ok(SupplierResponse.From(supplier));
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
            ConstraintName: SupplierConfiguration.UniqueCodeIndex
        })
        {
            return false;
        }
    }

    internal static IResult NotFound() => Results.Problem("Fornecedor não encontrado.", statusCode: 404);

    private static IResult InvalidSupplier() =>
        Results.Problem("Informe um código de até 40 caracteres e um nome de até 120 caracteres.", statusCode: 400);

    private static IResult DuplicateCode() =>
        Results.Problem("Já existe um fornecedor com esse código.", statusCode: 409);

    private sealed record SupplierRequest(string? Code, string? Name)
    {
        public (string Code, string Name)? Normalize()
        {
            var code = Code?.Trim().ToUpperInvariant();
            var name = Name?.Trim();
            return code is { Length: > 0 and <= Supplier.CodeLimit } && !code.Contains('\0') &&
                name is { Length: > 0 and <= Supplier.NameLimit } && !name.Contains('\0')
                ? (code, name)
                : null;
        }
    }

    private sealed record SupplierResponse(
        Guid Id, string Code, string Name, bool Active, DateTimeOffset? InactivatedAt, Guid? InactivatedById)
    {
        public static SupplierResponse From(Supplier supplier) =>
            new(supplier.Id, supplier.Code, supplier.Name, supplier.InactivatedAt is null,
                supplier.InactivatedAt, supplier.InactivatedById);
    }
}
