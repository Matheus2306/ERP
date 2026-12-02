namespace Erp.Api.Domain;

public static class ErpTime
{
    private static readonly TimeZoneInfo StoreTimeZone = TimeZoneInfo.FindSystemTimeZoneById("America/Sao_Paulo");

    public static DateOnly StoreDate(DateTimeOffset instant) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(instant, StoreTimeZone).DateTime);

    public static DateOnly Today => StoreDate(UtcNow());

    public static DateTimeOffset StartOfStoreDay(DateOnly day)
    {
        var firstMinute = day.ToDateTime(TimeOnly.MinValue);
        while (StoreTimeZone.IsInvalidTime(firstMinute))
        {
            firstMinute = firstMinute.AddMinutes(1);
        }

        var offset = StoreTimeZone.IsAmbiguousTime(firstMinute)
            ? StoreTimeZone.GetAmbiguousTimeOffsets(firstMinute).Max()
            : StoreTimeZone.GetUtcOffset(firstMinute);
        return new DateTimeOffset(firstMinute, offset).ToUniversalTime();
    }

    public static DateTimeOffset UtcNow()
    {
        var now = DateTimeOffset.UtcNow;
        return new DateTimeOffset(now.Ticks - now.Ticks % TimeSpan.TicksPerMicrosecond, TimeSpan.Zero);
    }
}
