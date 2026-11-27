namespace Erp.Api.Domain;

public static class Money
{
    public const decimal MaximumInput = 9_999_999.99m;

    public static bool IsValid(decimal value) =>
        value is >= 0 and <= MaximumInput && decimal.Round(value, 2) == value;
}
