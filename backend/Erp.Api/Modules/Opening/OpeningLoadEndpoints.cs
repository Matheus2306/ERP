using System.Security.Claims;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Catalog;
using Erp.Api.Modules.Finance;
using Erp.Api.Modules.Purchasing;
using Erp.Api.Modules.Sales;
using Erp.Api.Modules.Stock;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Opening;

public static class OpeningLoadEndpoints
{
    public static void MapOpeningLoads(this RouteGroupBuilder api)
    {
        var routes = api.MapGroup("/opening-loads").RequireAuthorization(policy =>
            policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager));
        routes.MapGet("", ListAsync);
        routes.MapGet("/{id:guid}", ReadAsync);
        routes.MapPut("/{id:guid}", ApplyAsync);
    }

    private static async Task<IResult> ListAsync(ErpDb db, CancellationToken ct)
    {
        var loads = await db.Set<OpeningLoad>().AsNoTracking()
            .OrderByDescending(load => load.CreatedAt).ThenBy(load => load.Id)
            .Select(load => new OpeningLoadSummary(
                load.Id, load.Origin, load.CutoffDate, load.CreatedAt, load.ActorId, load.Actor.Name,
                load.StockRows.Sum(row => (long)row.Movement.Quantity), load.PayableRows.Sum(row => row.Payable.Amount),
                load.Receivables.Sum(row => row.Amount)))
            .ToListAsync(ct);
        return Results.Ok(loads);
    }

    private static IQueryable<OpeningLoad> WithRows(ErpDb db) =>
        db.Set<OpeningLoad>().AsNoTracking().Include(load => load.Actor)
            .Include(load => load.StockRows).ThenInclude(row => row.Movement)
            .Include(load => load.PayableRows).ThenInclude(row => row.Payable)
            .Include(load => load.Receivables).AsSplitQuery();

    private static async Task<IResult> ReadAsync(Guid id, ErpDb db, CancellationToken ct)
    {
        var load = await WithRows(db).SingleOrDefaultAsync(entry => entry.Id == id, ct);
        return load is null
            ? Results.Problem("Carga de abertura não encontrada.", statusCode: 404)
            : Results.Ok(OpeningLoadResponse.From(load, load.Actor.Name));
    }

    private static async Task<IResult> ApplyAsync(
        Guid id, OpeningLoadRequest request, ClaimsPrincipal user, ErpDb db, CancellationToken ct)
    {
        var (input, error) = request.Validate(ErpTime.Today);
        if (id == Guid.Empty || input is null)
        {
            return Results.Problem(error ?? "Informe um identificador para a carga.", statusCode: 400);
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await OpeningLoad.LockImportsAsync(db, ct);
        var previous = await WithRows(db).SingleOrDefaultAsync(entry => entry.Id == id, ct) ??
            await WithRows(db).SingleOrDefaultAsync(
                entry => entry.OriginKey == input.OriginKey && entry.CutoffDate == input.CutoffDate, ct);
        if (previous is not null)
        {
            return previous.OriginKey == input.OriginKey && previous.CutoffDate == input.CutoffDate &&
                previous.ContentHash == input.ContentHash
                ? Results.Ok(OpeningLoadResponse.From(previous, previous.Actor.Name))
                : Conflict("A carga com este identificador ou com a mesma origem e data de corte já foi confirmada com outros dados.");
        }

        var load = new OpeningLoad
        {
            Id = id,
            Origin = input.Origin,
            OriginKey = input.OriginKey,
            CutoffDate = input.CutoffDate,
            ContentHash = input.ContentHash,
            CreatedAt = ErpTime.UtcNow(),
            ActorId = user.UserId()
        };

        // Match the supplier and product lock order in purchasing, and reference and product order in sales.
        error = await AddPayableRowsAsync(db, load, Rows(OpeningRow.Payable), ct) ??
            await AddReceivableRowsAsync(db, load, Rows(OpeningRow.Receivable), ct) ??
            await AddStockRowsAsync(db, load, Rows(OpeningRow.Stock), ct);
        if (error is not null)
        {
            return Conflict(error);
        }

        var actorName = await db.Set<ErpUser>().Where(actor => actor.Id == load.ActorId)
            .Select(actor => actor.Name).SingleAsync(ct);
        db.Add(load);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException failure) when (failure.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: OpeningLoadConfiguration.PrimaryKeyName or OpeningLoadConfiguration.OriginIndexName or
                OpeningStockConfiguration.PrimaryKeyName or OpeningReceivableConfiguration.ReferenceIndexName or
                StockMovement.OpeningIndex,
        })
        {
            return Conflict("A origem, o estoque ou o título foi conciliado em outra operação. Confira a carga e os lançamentos.");
        }

        await transaction.CommitAsync(ct);
        return Results.Created($"/api/opening-loads/{load.Id}", OpeningLoadResponse.From(load, actorName));

        OpeningRow[] Rows(string kind) => input.Rows.Where(row => row.Kind == kind).ToArray();
    }

    private static async Task<string?> AddPayableRowsAsync(
        ErpDb db, OpeningLoad load, OpeningRow[] rows, CancellationToken ct)
    {
        if (rows.Length == 0)
        {
            return null;
        }

        var codes = rows.Select(row => row.Code).Distinct().ToArray();
        var suppliers = await db.Set<Supplier>().FromSqlInterpolated($"""
            SELECT * FROM suppliers WHERE "Code" = ANY({codes}) ORDER BY "Id" FOR UPDATE
            """).ToDictionaryAsync(supplier => supplier.Code, ct);
        var ids = suppliers.Values.Select(supplier => supplier.Id).ToArray();
        var titles = await db.Set<Payable>().AsNoTracking().Where(title => ids.Contains(title.SupplierId))
            .Select(title => new { title.SupplierId, title.Reference }).ToListAsync(ct);
        var purchases = await db.Set<Purchase>().AsNoTracking().Where(purchase => ids.Contains(purchase.SupplierId))
            .Select(purchase => new { purchase.SupplierId, purchase.Reference }).ToListAsync(ct);
        var occupied = titles.Concat(purchases)
            .Select(entry => (entry.SupplierId, entry.Reference.ToUpperInvariant())).ToHashSet();

        foreach (var row in rows)
        {
            if (!suppliers.TryGetValue(row.Code, out var supplier))
            {
                return row.Message("Fornecedor não cadastrado.");
            }

            if (occupied.Contains((supplier.Id, row.Reference!)))
            {
                return row.Message($"A referência {row.Reference} já consta em uma compra ou obrigação.");
            }

            var title = new Payable
            {
                SupplierId = supplier.Id,
                Reference = row.Reference!,
                Amount = row.Amount!.Value,
                DueDate = row.DueDate!.Value,
                CreatedAt = load.CreatedAt,
                CreatedById = load.ActorId
            };
            load.PayableRows.Add(new OpeningPayable
            {
                LoadId = load.Id,
                PayableId = title.Id,
                Payable = title,
                SupplierCode = row.Code
            });
        }

        return null;
    }

    private static async Task<string?> AddReceivableRowsAsync(
        ErpDb db, OpeningLoad load, OpeningRow[] rows, CancellationToken ct)
    {
        if (rows.Length == 0)
        {
            return null;
        }

        var references = rows.Select(row => row.Reference!).ToArray();
        await OpeningReceivable.LockReferencesAsync(db, references, ct);
        var existingTitles = await db.Set<OpeningReceivable>().AsNoTracking()
            .Where(title => references.Contains(title.Reference)).Select(title => title.Reference).ToListAsync(ct);
        var existingSales = await db.Set<Sale>().AsNoTracking()
            .Where(sale => sale.PaymentReference != null && references.Contains(EF.Functions.Collate(sale.PaymentReference, "C").ToUpper()))
            .Select(sale => sale.PaymentReference!).ToListAsync(ct);
        var occupied = existingTitles.Concat(existingSales).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var codes = rows.Select(row => row.Code).Distinct().ToArray();
        var customers = await db.Set<Customer>().FromSqlInterpolated($"""
            SELECT * FROM customers WHERE "Code" = ANY({codes}) ORDER BY "Id" FOR SHARE
            """).AsNoTracking().ToDictionaryAsync(customer => customer.Code, customer => customer.Id, ct);

        foreach (var row in rows)
        {
            if (!customers.TryGetValue(row.Code, out var customerId))
            {
                return row.Message("Cliente não cadastrado.");
            }

            if (occupied.Contains(row.Reference!))
            {
                return row.Message($"A referência {row.Reference} já consta em uma venda ou título a receber.");
            }

            load.Receivables.Add(new OpeningReceivable
            {
                LoadId = load.Id,
                CustomerId = customerId,
                CustomerCode = row.Code,
                Reference = row.Reference!,
                Amount = row.Amount!.Value,
                DueDate = row.DueDate!.Value
            });
        }

        return null;
    }

    private static async Task<string?> AddStockRowsAsync(
        ErpDb db, OpeningLoad load, OpeningRow[] rows, CancellationToken ct)
    {
        if (rows.Length == 0)
        {
            return null;
        }

        var codes = rows.Select(row => row.Code).ToArray();
        var ids = await db.Set<Product>().Where(product => codes.Contains(product.Sku))
            .Select(product => product.Id).ToArrayAsync(ct);
        var products = (await StockLocks.LockProductsAsync(db, ids, ct)).ToDictionary(product => product.Sku);
        var openings = await db.Set<StockMovement>().Where(movement =>
            ids.Contains(movement.ProductId) && movement.Kind == StockMovementKinds.Opening)
            .ToDictionaryAsync(movement => movement.ProductId, ct);
        var withMovements = (await db.Set<StockMovement>().Where(movement => ids.Contains(movement.ProductId))
            .Select(movement => movement.ProductId).Distinct().ToListAsync(ct)).ToHashSet();
        var openingIds = openings.Values.Select(movement => movement.Id).ToArray();
        var linkedOpenings = (await db.Set<OpeningStock>().Where(row => openingIds.Contains(row.MovementId))
            .Select(row => row.MovementId).ToListAsync(ct)).ToHashSet();

        foreach (var row in rows)
        {
            if (!products.TryGetValue(row.Code, out var product))
            {
                return row.Message("Produto não cadastrado.");
            }

            var quantity = row.Quantity!.Value;
            var reused = openings.TryGetValue(product.Id, out var movement);
            if (reused && (linkedOpenings.Contains(movement!.Id) || movement.Quantity != quantity))
            {
                return row.Message("A abertura existente já foi conciliada ou tem outra quantidade.");
            }

            if (!reused && (!product.Active || product.OnHand != 0 || withMovements.Contains(product.Id)))
            {
                return row.Message("O produto está inativo ou já tem estoque ou movimentos a conciliar.");
            }

            if (movement is null)
            {
                movement = new StockMovement
                {
                    ProductId = product.Id,
                    Kind = StockMovementKinds.Opening,
                    Quantity = quantity,
                    BalanceAfter = quantity,
                    OriginId = load.Id,
                    ActorId = load.ActorId,
                    CreatedAt = load.CreatedAt,
                    Reason = $"Carga de abertura {load.Origin} em {load.CutoffDate:dd/MM/yyyy}."
                };
                product.OnHand = quantity;
            }

            load.StockRows.Add(new OpeningStock
            {
                LoadId = load.Id,
                MovementId = movement.Id,
                Movement = movement,
                ProductCode = row.Code,
                Reused = reused
            });
        }

        return null;
    }

    private static IResult Conflict(string detail) => Results.Problem(detail, statusCode: 409);

    private sealed record OpeningLoadSummary(
        Guid Id, string Origin, DateOnly CutoffDate, DateTimeOffset CreatedAt, Guid ActorId, string ActorName,
        long StockUnits, decimal PayableTotal, decimal ReceivableTotal);

    private sealed record OpeningLoadResponse(
        Guid Id, string Origin, DateOnly CutoffDate, DateTimeOffset CreatedAt, Guid ActorId, string ActorName,
        long StockUnits, decimal PayableTotal, decimal ReceivableTotal, OpeningRowResponse[] Rows)
    {
        public static OpeningLoadResponse From(OpeningLoad load, string actorName)
        {
            var stock = load.StockRows.OrderBy(row => row.ProductCode, StringComparer.Ordinal).Select(row =>
                new OpeningRowResponse(OpeningRow.Stock, row.ProductCode, row.MovementId, row.Movement.Quantity,
                    null, null, null, row.Reused ? "reused" : "created"));
            var payables = load.PayableRows.OrderBy(row => row.SupplierCode, StringComparer.Ordinal)
                .ThenBy(row => row.Payable.Reference, StringComparer.Ordinal).Select(row =>
                new OpeningRowResponse(OpeningRow.Payable, row.SupplierCode, row.PayableId, null,
                    row.Payable.Reference, row.Payable.Amount, row.Payable.DueDate, "created"));
            var receivables = load.Receivables.OrderBy(row => row.CustomerCode, StringComparer.Ordinal)
                .ThenBy(row => row.Reference, StringComparer.Ordinal).Select(row =>
                new OpeningRowResponse(OpeningRow.Receivable, row.CustomerCode, row.Id, null,
                    row.Reference, row.Amount, row.DueDate, "created"));
            return new OpeningLoadResponse(load.Id, load.Origin, load.CutoffDate, load.CreatedAt,
                load.ActorId, actorName, load.StockRows.Sum(row => (long)row.Movement.Quantity),
                load.PayableRows.Sum(row => row.Payable.Amount), load.Receivables.Sum(row => row.Amount),
                stock.Concat(payables).Concat(receivables).ToArray());
        }
    }

    private sealed record OpeningRowResponse(
        string Kind, string Code, Guid RecordId, int? Quantity, string? Reference, decimal? Amount, DateOnly? DueDate,
        string Status);
}
