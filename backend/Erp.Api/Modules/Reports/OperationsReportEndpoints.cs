using System.Data;
using Erp.Api.Data;
using Erp.Api.Domain;
using Erp.Api.Modules.Access;
using Erp.Api.Modules.Cash;
using Erp.Api.Modules.Catalog;
using Erp.Api.Modules.Finance;
using Erp.Api.Modules.Opening;
using Erp.Api.Modules.Sales;
using Erp.Api.Modules.Stock;
using Microsoft.EntityFrameworkCore;

namespace Erp.Api.Modules.Reports;

public static class OperationsReportEndpoints
{
    public static void MapOperationsReport(this RouteGroupBuilder api) =>
        api.MapGet("/reports/operations", GetAsync)
            .RequireAuthorization(policy => policy.RequireRole(AccessRoles.Admin, AccessRoles.Manager));

    private static async Task<IResult> GetAsync(DateOnly? from, DateOnly? to, ErpDb db, CancellationToken ct)
    {
        var today = ErpTime.Today;
        var lastDay = to ?? today;
        var firstDay = from ?? lastDay;
        if (firstDay == DateOnly.MinValue || lastDay > today || firstDay > lastDay || lastDay.DayNumber - firstDay.DayNumber >= 366)
        {
            return Results.Problem("Informe um período de até 366 dias, com data final até hoje.", statusCode: 400);
        }

        var period = new Period(firstDay, lastDay, ErpTime.StartOfStoreDay(firstDay),
            ErpTime.StartOfStoreDay(lastDay.AddDays(1)));
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var sales = await ReadSalesAsync(db, period, ct);
        var (receipts, supplier) = await ReadMoneyAsync(db, period, ct);
        var pending = await ReadPendingAsync(db, period, ct);
        var stock = await ReadStockAsync(db, period, ct);
        var cashSessions = await ReadClosingAsync(db, period, ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(new ShowReport(firstDay, lastDay, sales, receipts, supplier, pending, stock, cashSessions));
    }

    private static async Task<SalesReport> ReadSalesAsync(ErpDb db, Period period, CancellationToken ct)
    {
        var source = db.Set<Sale>().AsNoTracking();
        var confirmed = await source.Where(sale => sale.ConfirmedAt >= period.Since && sale.ConfirmedAt < period.Until)
            .Select(sale => new { sale.Id, sale.Total, sale.PaymentReference, At = sale.ConfirmedAt!.Value }).ToListAsync(ct);
        var cancelled = await source.Where(sale => sale.CancelledAt >= period.Since && sale.CancelledAt < period.Until)
            .Select(sale => new { sale.Id, sale.Total, sale.CancellationReason, At = sale.CancelledAt!.Value }).ToListAsync(ct);
        var returns = await db.Set<SaleReturn>().AsNoTracking()
            .Where(entry => entry.CreatedAt >= period.Since && entry.CreatedAt < period.Until)
            .Select(entry => new { entry.Id, entry.SaleId, entry.Amount, entry.Reason, entry.CreatedAt }).ToListAsync(ct);
        var entries = confirmed.Select(sale => new ReportEntry(sale.Id, "sale", ErpTime.StoreDate(sale.At), sale.Total,
                sale.PaymentReference ?? ShortCode(sale.Id), new Origin("sale", sale.Id), sale.At))
            .Concat(cancelled.Select(sale => new ReportEntry(sale.Id, "cancellation", ErpTime.StoreDate(sale.At), -sale.Total,
                sale.CancellationReason ?? ShortCode(sale.Id), new Origin("sale", sale.Id), sale.At)))
            .Concat(returns.Select(entry => new ReportEntry(entry.Id, "return", ErpTime.StoreDate(entry.CreatedAt), -entry.Amount,
                entry.Reason, new Origin("return", entry.Id, entry.SaleId), entry.CreatedAt)));
        var gross = confirmed.Sum(sale => sale.Total);
        var reversals = cancelled.Sum(sale => sale.Total);
        var returned = returns.Sum(entry => entry.Amount);
        return new SalesReport(gross, reversals, returned, gross - reversals - returned, Order(entries));
    }

    private static async Task<(ReceiptsReport Receipts, SupplierReport Supplier)> ReadMoneyAsync(
        ErpDb db, Period period, CancellationToken ct)
    {
        var cash = await db.Set<CashMovement>().AsNoTracking()
            .Where(entry => entry.CreatedAt >= period.Since && entry.CreatedAt < period.Until &&
                (entry.Kind == CashMovementKinds.Receipt || entry.Kind == CashMovementKinds.Reversal ||
                    entry.Kind == CashMovementKinds.Refund))
            .Select(entry => new
            {
                entry.Id,
                entry.Kind,
                entry.Amount,
                entry.Reason,
                entry.CreatedAt,
                entry.CashSessionId,
                entry.SaleId,
                entry.ReturnId,
                entry.PostClose,
            }).ToListAsync(ct);

        var movements = await (from movement in db.Set<FinancialMovement>().AsNoTracking()
                               join account in db.Set<FinancialAccount>().AsNoTracking() on movement.AccountId equals account.Id
                               where movement.OccurredOn >= period.FirstDay && movement.OccurredOn <= period.LastDay
                               select new
                               {
                                   movement.Id,
                                   movement.Kind,
                                   movement.OriginId,
                                   movement.OccurredOn,
                                   movement.Amount,
                                   movement.Reference,
                                   movement.CreatedAt,
                                   Account = account.Name,
                                   Fee = movement.Kind == FinancialMovement.CardSettlement
                                       ? db.Set<CardSettlement>().Where(card => card.SaleId == movement.OriginId)
                                           .Select(card => (decimal?)card.Fee).FirstOrDefault()
                                       : null,
                                   PayableId = movement.Kind == FinancialMovement.SupplierPayment
                                       ? db.Set<PayablePayment>().Where(payment => payment.Id == movement.OriginId)
                                           .Select(payment => (Guid?)payment.PayableId).FirstOrDefault()
                                       : null,
                                   ReturnedSaleId = movement.Kind == FinancialMovement.CustomerRefund
                                       ? db.Set<SaleReturn>().Where(entry => entry.Id == movement.OriginId)
                                           .Select(entry => (Guid?)entry.SaleId).FirstOrDefault()
                                       : null,
                               }).ToListAsync(ct);

        var receipts = cash.Select(entry =>
        {
            var entryKind = entry.Kind == CashMovementKinds.Receipt ? "cash-receipt" :
                entry.Kind == CashMovementKinds.Reversal ? "cash-reversal" : "cash-refund";
            var amount = entry.Kind == CashMovementKinds.Receipt ? entry.Amount : -entry.Amount;
            var origin = entry.ReturnId is Guid returnId ? new Origin("return", returnId, entry.SaleId) :
                entry.SaleId is Guid saleId ? new Origin("sale", saleId) : new Origin("cash", entry.CashSessionId);
            return new ReportEntry(entry.Id, entryKind, ErpTime.StoreDate(entry.CreatedAt), amount, entry.Reason,
                origin, entry.CreatedAt, entry.PostClose ? "Caixa · após fechamento" : "Caixa");
        }).ToList();
        var supplier = new List<ReportEntry>();
        foreach (var movement in movements)
        {
            var origin = movement.Kind switch
            {
                FinancialMovement.SupplierPayment => new Origin("payable", movement.PayableId ?? movement.OriginId),
                FinancialMovement.SupplierRefund => new Origin("supplier-credit", movement.OriginId),
                FinancialMovement.PixReceipt => new Origin("sale", movement.OriginId),
                FinancialMovement.CardSettlement => new Origin("card", movement.OriginId),
                FinancialMovement.CustomerRefund => new Origin("return", movement.OriginId, movement.ReturnedSaleId),
                _ => throw new InvalidOperationException("O lançamento financeiro tem um tipo desconhecido."),
            };
            var line = new ReportEntry(movement.Id, movement.Kind, movement.OccurredOn, movement.Amount, movement.Reference,
                origin, movement.CreatedAt, movement.Account, movement.Fee);
            if (movement.Kind is FinancialMovement.SupplierPayment or FinancialMovement.SupplierRefund)
            {
                supplier.Add(line);
            }
            else
            {
                receipts.Add(line);
            }
        }

        var cashTotal = receipts.Where(row => row.Kind == "cash-receipt").Sum(row => row.Amount);
        var pixTotal = receipts.Where(row => row.Kind == FinancialMovement.PixReceipt).Sum(row => row.Amount);
        var card = receipts.Where(row => row.Kind == FinancialMovement.CardSettlement).ToArray();
        var cardNet = card.Sum(row => row.Amount);
        var cardFee = card.Sum(row => row.Fee ?? 0);
        var refunds = -receipts.Where(row => row.Kind is "cash-reversal" or "cash-refund" or FinancialMovement.CustomerRefund)
            .Sum(row => row.Amount);
        return (
            new ReceiptsReport(cashTotal, pixTotal, cardNet + cardFee, cardFee, cardNet, refunds,
                cashTotal + pixTotal + cardNet - refunds, Order(receipts)),
            new SupplierReport(-supplier.Where(row => row.Kind == FinancialMovement.SupplierPayment).Sum(row => row.Amount),
                supplier.Where(row => row.Kind == FinancialMovement.SupplierRefund).Sum(row => row.Amount), Order(supplier)));
    }

    private static async Task<PendingReport> ReadPendingAsync(ErpDb db, Period period, CancellationToken ct)
    {
        var openings = from opening in db.Set<OpeningPayable>().AsNoTracking()
                       join load in db.Set<OpeningLoad>().AsNoTracking() on opening.LoadId equals load.Id
                       select new { opening.PayableId, CutoffDate = (DateOnly?)load.CutoffDate };
        var payables = await (from payable in db.Set<Payable>().AsNoTracking()
                              join opening in openings on payable.Id equals opening.PayableId into initial
                              from opening in initial.DefaultIfEmpty()
                              where (opening.CutoffDate != null ? opening.CutoffDate <= period.LastDay : payable.CreatedAt < period.Until)
                                 && (payable.VoidedAt == null || payable.VoidedAt >= period.Until)
                              select new
                              {
                                  payable.Id,
                                  payable.DueDate,
                                  payable.Reference,
                                  Supplier = payable.Supplier.Name,
                                  Balance = payable.Amount - db.Set<PayablePayment>()
                                      .Where(payment => payment.PayableId == payable.Id && payment.PaidOn <= period.LastDay)
                                      .Sum(payment => payment.Amount),
                              }).ToListAsync(ct);
        var pending = payables.Where(entry => entry.Balance > 0)
            .Select(entry => new PendingEntry(entry.Id, "payable", entry.Balance, entry.DueDate,
                $"{entry.Supplier} · {entry.Reference}", new Origin("payable", entry.Id))).ToList();

        var cards = await db.Set<CardReceivable>().AsNoTracking()
            .Where(card => card.Sale.ConfirmedAt < period.Until && card.GrossAmount > 0 &&
                (card.Settlement == null || card.Settlement.SettledOn > period.LastDay))
            .Select(card => new { card.SaleId, card.GrossAmount, card.DueDate, card.Sale.PaymentReference }).ToListAsync(ct);
        pending.AddRange(cards.Select(card => new PendingEntry(card.SaleId, "card-receivable", card.GrossAmount,
            card.DueDate, card.PaymentReference ?? ShortCode(card.SaleId), new Origin("card", card.SaleId))));

        var initialReceivables = await db.Set<OpeningReceivable>().AsNoTracking()
            .Where(entry => entry.Load.CutoffDate <= period.LastDay)
            .Select(entry => new { entry.Id, entry.Reference, entry.Amount, entry.DueDate, entry.LoadId, entry.Load.Origin })
            .ToListAsync(ct);
        pending.AddRange(initialReceivables.Select(entry => new PendingEntry(entry.Id, "opening-receivable", entry.Amount,
            entry.DueDate, $"{entry.Origin} · {entry.Reference}", new Origin("opening", entry.LoadId))));

        var supplierCredits = await db.Set<SupplierCredit>().AsNoTracking()
            .Where(credit => credit.Purchase.CorrectedAt < period.Until &&
                (credit.Settlement == null || credit.Settlement.SettledOn > period.LastDay))
            .Select(entry => new { entry.PurchaseId, entry.Amount, entry.Purchase.SupplierName, entry.Purchase.Reference })
            .ToListAsync(ct);
        pending.AddRange(supplierCredits.Select(credit => new PendingEntry(credit.PurchaseId, "supplier-credit", credit.Amount,
            null, $"{credit.SupplierName} · {credit.Reference}", new Origin("supplier-credit", credit.PurchaseId))));

        var refunds = await db.Set<SaleReturn>().AsNoTracking()
            .Where(entry => entry.CreatedAt < period.Until && entry.Amount > 0 && entry.Sale.PaymentMethod != SalePayment.Cash &&
                (entry.RefundMovement == null || entry.RefundMovement.OccurredOn > period.LastDay))
            .Select(entry => new { entry.Id, entry.SaleId, entry.Amount, entry.Reason }).ToListAsync(ct);
        pending.AddRange(refunds.Select(entry => new PendingEntry(entry.Id, "customer-refund", entry.Amount, null,
            entry.Reason, new Origin("return", entry.Id, entry.SaleId))));

        return new PendingReport(pending.Where(entry => entry.Kind == "payable").Sum(entry => entry.Amount),
            cards.Sum(entry => entry.GrossAmount), initialReceivables.Sum(entry => entry.Amount),
            supplierCredits.Sum(entry => entry.Amount), refunds.Sum(entry => entry.Amount),
            pending.OrderBy(entry => entry.DueDate ?? DateOnly.MaxValue).ThenBy(entry => entry.Kind).ThenBy(entry => entry.Id).ToArray());
    }

    private static async Task<StockReport> ReadStockAsync(ErpDb db, Period period, CancellationToken ct)
    {
        var products = db.Set<Product>().AsNoTracking();
        var items = await products.OrderBy(product => product.Sku)
            .Select(product => new StockItem(product.Id, product.Sku, product.Name, product.Active, product.OnHand, product.Unit))
            .ToListAsync(ct);
        var movements = await (from movement in db.Set<StockMovement>().AsNoTracking()
                               join product in products on movement.ProductId equals product.Id
                               where movement.CreatedAt >= period.Since && movement.CreatedAt < period.Until
                               orderby movement.CreatedAt descending, movement.Id
                               select new
                               {
                                   movement.Id,
                                   movement.ProductId,
                                   product.Sku,
                                   product.Name,
                                   movement.Kind,
                                   movement.Quantity,
                                   movement.BalanceAfter,
                                   movement.CreatedAt,
                                   movement.Reason,
                                   movement.SaleId,
                                   movement.PurchaseId,
                                   movement.ReturnId,
                                   movement.CountId,
                                   OpeningId = movement.Kind == StockMovementKinds.Opening
                                       ? db.Set<OpeningStock>().Where(row => row.MovementId == movement.Id)
                                           .Select(row => (Guid?)row.LoadId).FirstOrDefault()
                                       : null,
                               }).ToListAsync(ct);

        return new StockReport(items, movements.ConvertAll(movement =>
        {
            var origin = movement switch
            {
                { PurchaseId: Guid purchase } => new Origin("purchase", purchase),
                { ReturnId: Guid returned } => new Origin("return", returned, movement.SaleId),
                { SaleId: Guid sale } => new Origin("sale", sale),
                { CountId: Guid count } => new Origin("stock-count", count),
                { OpeningId: Guid opening } => new Origin("opening", opening),
                _ => new Origin("stock", movement.ProductId),
            };
            return new StockEntry(movement.Id, movement.ProductId, movement.Sku, movement.Name, movement.Kind,
                movement.Quantity, movement.BalanceAfter, movement.CreatedAt, movement.Reason, origin);
        }));
    }

    private static async Task<List<CashClosing>> ReadClosingAsync(ErpDb db, Period period, CancellationToken ct)
    {
        var sessions = await db.Set<CashSession>().AsNoTracking()
            .Where(session => session.ClosedAt >= period.Since && session.ClosedAt < period.Until)
            .OrderByDescending(session => session.ClosedAt).ThenBy(session => session.Id)
            .Select(session => new
            {
                session.Id,
                session.ClosedAt,
                session.OpenedBy.Name,
                session.ExpectedAmount,
                session.CountedAmount,
                session.Difference,
            }).ToListAsync(ct);
        return sessions.ConvertAll(session => new CashClosing(session.Id, session.ClosedAt!.Value, session.Name,
            session.ExpectedAmount!.Value, session.CountedAmount!.Value, session.Difference!.Value, new Origin("cash", session.Id)));
    }

    private static ReportEntry[] Order(IEnumerable<ReportEntry> entries) =>
        entries.OrderByDescending(entry => entry.Date).ThenByDescending(entry => entry.RecordedAt)
            .ThenBy(entry => entry.Id).ToArray();

    private static string ShortCode(Guid id) => id.ToString("N")[..8].ToUpperInvariant();

    private sealed record Period(DateOnly FirstDay, DateOnly LastDay, DateTimeOffset Since, DateTimeOffset Until);
    private sealed record Origin(string Kind, Guid Id, Guid? ParentId = null);
    private sealed record ReportEntry(
        Guid Id, string Kind, DateOnly Date, decimal Amount, string Label, Origin Origin, DateTimeOffset RecordedAt,
        string? Account = null, decimal? Fee = null);
    private sealed record PendingEntry(Guid Id, string Kind, decimal Amount, DateOnly? DueDate, string Label, Origin Origin);
    private sealed record SalesReport(decimal Gross, decimal Cancellations, decimal Returns, decimal Net, ReportEntry[] Entries);
    private sealed record ReceiptsReport(
        decimal Cash, decimal Pix, decimal CardGross, decimal CardFee, decimal CardNet, decimal Refunds, decimal Net, ReportEntry[] Entries);
    private sealed record SupplierReport(decimal Paid, decimal Recovered, ReportEntry[] Entries);
    private sealed record PendingReport(
        decimal Payables, decimal CardReceivables, decimal OpeningReceivables, decimal SupplierCredits, decimal CustomerRefunds,
        PendingEntry[] Entries);
    private sealed record StockItem(Guid Id, string Sku, string Name, bool Active, int OnHand, string Unit);
    private sealed record StockEntry(
        Guid Id, Guid ProductId, string Sku, string ProductName, string Kind, int Quantity, int BalanceAfter,
        DateTimeOffset At, string? Reason, Origin Origin);
    private sealed record StockReport(List<StockItem> Items, List<StockEntry> Movements);
    private sealed record CashClosing(
        Guid Id, DateTimeOffset ClosedAt, string OpenedByName, decimal ExpectedAmount, decimal CountedAmount,
        decimal Difference, Origin Origin);
    private sealed record ShowReport(
        DateOnly From, DateOnly To, SalesReport Sales, ReceiptsReport Receipts, SupplierReport Supplier, PendingReport Pending,
        StockReport Stock, List<CashClosing> CashSessions);
}
