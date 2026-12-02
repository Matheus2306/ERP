using System.Globalization;
using System.Text;
using Microsoft.VisualBasic.FileIO;

namespace Erp.Api.Modules.Catalog;

internal static class CatalogImportCsv
{
    public const int MaximumRows = 1000;
    public const int MaximumBytes = 256 * 1024;

    private static readonly string[] Header = ["sku", "nome", "categoria", "unidade", "preco", "codigo_barras"];
    private static readonly CultureInfo BrazilianCulture = CultureInfo.GetCultureInfo("pt-BR");

    public static bool IsTooLarge(string csv) => csv.Length > MaximumBytes || Encoding.UTF8.GetByteCount(csv) > MaximumBytes;

    public static CatalogImportFile Read(string csv)
    {
        csv = csv.TrimStart('\uFEFF');
        using var parser = new TextFieldParser(new StringReader(csv))
        {
            TextFieldType = FieldType.Delimited,
            HasFieldsEnclosedInQuotes = true,
            TrimWhiteSpace = true,
        };
        parser.SetDelimiters(";");

        string[]? header;
        try
        {
            header = parser.ReadFields();
        }
        catch (MalformedLineException)
        {
            return FileError("O cabeçalho tem aspas ou separadores inválidos.");
        }

        if (header is not { Length: 5 or 6 } || !header.SequenceEqual(
            Header.Take(header.Length), StringComparer.OrdinalIgnoreCase))
        {
            return FileError("Use o cabeçalho sku;nome;categoria;unidade;preco;codigo_barras.");
        }

        var physicalLines = csv.Replace("\r\n", "\n", StringComparison.Ordinal).Replace('\r', '\n').Split('\n');
        var rows = new List<CatalogImportInputRow>();
        while (!parser.EndOfData)
        {
            if (rows.Count >= MaximumRows)
            {
                return new CatalogImportFile(rows, [$"O limite é de {MaximumRows} produtos por arquivo."]);
            }

            var line = (int)parser.LineNumber;
            while (line <= physicalLines.Length && string.IsNullOrWhiteSpace(physicalLines[line - 1]))
            {
                line++;
            }

            try
            {
                if (parser.ReadFields() is { } fields)
                {
                    rows.Add(ReadRow(line, fields, header.Length));
                }
            }
            catch (MalformedLineException error)
            {
                rows.Add(new CatalogImportInputRow((int)error.LineNumber, null, null, null,
                    "Confira as aspas e os separadores desta linha."));
            }
        }

        return rows.Count == 0
            ? FileError("O CSV precisa conter ao menos um produto.")
            : new CatalogImportFile(rows, []);
    }

    private static CatalogImportInputRow ReadRow(int line, string[] fields, int columns)
    {
        var sku = fields.FirstOrDefault()?.Trim().ToUpperInvariant();
        var name = fields.ElementAtOrDefault(1)?.Trim();
        if (fields.Length < 5 || fields.Length > columns)
        {
            return new CatalogImportInputRow(line, sku, name, null, "Confira o número de colunas.");
        }

        var amount = fields[4].Trim();
        var separator = amount.IndexOfAny([',', '.']);
        var culture = amount.Contains(',') ? BrazilianCulture : CultureInfo.InvariantCulture;
        if (amount.Contains('\0') || (separator >= 0 && amount.Length - separator - 1 is not (1 or 2)) ||
            !decimal.TryParse(amount, NumberStyles.AllowDecimalPoint, culture, out var price))
        {
            return new CatalogImportInputRow(line, sku, name, null,
                "Informe o preço com até duas casas decimais e sem separador de milhar.");
        }

        var unit = string.IsNullOrWhiteSpace(fields[3]) ? null : fields[3];
        var (product, error) = new ProductRequest(sku, name, fields[2], unit, price, fields.ElementAtOrDefault(5))
            .Validate();
        return new CatalogImportInputRow(line, sku, name, product, error);
    }

    private static CatalogImportFile FileError(string message) => new([], [message]);
}

internal sealed record CatalogImportFile(
    IReadOnlyList<CatalogImportInputRow> Rows, IReadOnlyList<string> Errors);

internal sealed record CatalogImportInputRow(
    int Line, string? Sku, string? Name, ProductEdit? Product, string? Error);
