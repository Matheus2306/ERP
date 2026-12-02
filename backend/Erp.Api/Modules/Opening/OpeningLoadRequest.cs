using System.Security.Cryptography;
using System.Text.Json;
using Erp.Api.Domain;
using Erp.Api.Modules.Catalog;
using Erp.Api.Modules.Finance;
using Erp.Api.Modules.Purchasing;
using Erp.Api.Modules.Sales;

namespace Erp.Api.Modules.Opening;

internal sealed record OpeningLoadRequest(string? Origin, DateOnly? CutoffDate, OpeningRowRequest?[]? Rows)
{
    public const int MaximumRows = 1000;
    public const int MaximumOpeningQuantity = 1_000_000;

    public (OpeningInput? Input, string? Error) Validate(DateOnly today)
    {
        var origin = Origin?.Trim();
        if (origin is not { Length: > 0 and <= OpeningLoad.OriginLimit } || origin.Any(char.IsControl) ||
            CutoffDate is not DateOnly cutoff || cutoff == DateOnly.MinValue || cutoff > today)
        {
            return (null, "Informe uma origem com até 120 caracteres e uma data de corte igual ou anterior à data da loja.");
        }

        if (Rows is not { Length: > 0 and <= MaximumRows } rows)
        {
            return (null, $"Informe de 1 a {MaximumRows} linhas na carga.");
        }

        var normalized = new List<OpeningRow>(rows.Length);
        var identities = new HashSet<(string Kind, string Code, string? Reference)>();
        for (var index = 0; index < rows.Length; index++)
        {
            var (row, error) = NormalizeRow(index + 1, rows[index]);
            if (row is null)
            {
                return (null, $"Linha {index + 1}. {error}");
            }

            var identity = (row.Kind, row.Kind == OpeningRow.Receivable ? "" : row.Code, row.Reference);
            if (!identities.Add(identity))
            {
                return (null, $"Linha {row.Line}. O produto ou título aparece mais de uma vez na carga.");
            }

            normalized.Add(row);
        }

        // Reordering rows, normalizing codes and writing equivalent decimals do not change a batch.
        var canonical = normalized.OrderBy(row => row.Kind, StringComparer.Ordinal)
            .ThenBy(row => row.Code, StringComparer.Ordinal).ThenBy(row => row.Reference, StringComparer.Ordinal)
            .Select(row => new
            {
                row.Kind,
                row.Code,
                row.Quantity,
                row.Reference,
                row.DueDate,
                Cents = row.Amount is decimal amount ? (long?)(amount * 100) : null
            });
        var hash = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(canonical)));
        return (new OpeningInput(origin, origin.ToUpperInvariant(), cutoff, normalized, hash), null);
    }

    private static (OpeningRow? Row, string? Error) NormalizeRow(int line, OpeningRowRequest? request)
    {
        var kind = request?.Kind?.Trim().ToLowerInvariant();
        var code = request?.Code?.Trim().ToUpperInvariant();
        var limit = kind switch
        {
            OpeningRow.Stock => Product.SkuLimit,
            OpeningRow.Payable => Supplier.CodeLimit,
            OpeningRow.Receivable => Customer.CodeLimit,
            _ => 0
        };
        if (request is null || kind is null || limit == 0 || code is null || code.Length == 0 ||
            code.Length > limit || code.Any(char.IsControl))
        {
            return (null, "Informe o tipo e um SKU ou código de cadastro válido.");
        }

        if (kind == OpeningRow.Stock)
        {
            return request.Quantity is > 0 and <= MaximumOpeningQuantity && request.Reference is null &&
                request.Amount is null && request.DueDate is null
                ? (new OpeningRow(line, kind, code, request.Quantity, null, null, null), null)
                : (null, "Informe uma quantidade inteira entre 1 e 1.000.000 para o estoque.");
        }

        var reference = kind == OpeningRow.Receivable
            ? FinancialReference.Normalize(request.Reference)?.ToUpperInvariant()
            : request.Reference?.Trim().ToUpperInvariant();
        if (reference is not { Length: > 0 and <= Purchase.ReferenceLimit } || reference.Any(char.IsControl) ||
            request.Quantity is not null || request.Amount is not decimal amount || amount <= 0 ||
            !Money.IsValid(amount) || request.DueDate is not DateOnly dueDate || dueDate == DateOnly.MinValue)
        {
            return (null, "Informe uma referência operacional válida, um valor positivo com até duas casas e o vencimento.");
        }

        return (new OpeningRow(line, kind, code, null, reference, amount, dueDate), null);
    }
}

internal sealed record OpeningRowRequest(
    string? Kind, string? Code, int? Quantity, string? Reference, decimal? Amount, DateOnly? DueDate);

internal sealed record OpeningInput(
    string Origin, string OriginKey, DateOnly CutoffDate, List<OpeningRow> Rows, string ContentHash);

internal sealed record OpeningRow(
    int Line, string Kind, string Code, int? Quantity, string? Reference, decimal? Amount, DateOnly? DueDate)
{
    public const string Stock = "stock";
    public const string Payable = "payable";
    public const string Receivable = "receivable";

    public string Message(string detail) => $"Linha {Line} ({Code}). {detail}";
}
