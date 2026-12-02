namespace Erp.Api.Modules.Finance;

public static class FinancialReference
{
    public static string? Normalize(string? value)
    {
        var reference = value?.Trim();
        if (reference is not { Length: > 0 and <= 80 } ||
            reference.Any(character => !char.IsAsciiLetterOrDigit(character) && character is not ('-' or '_' or '.')))
        {
            return null;
        }

        return !reference.Any(char.IsAsciiLetter) && reference.Count(char.IsAsciiDigit) >= 13 ? null : reference;
    }
}
