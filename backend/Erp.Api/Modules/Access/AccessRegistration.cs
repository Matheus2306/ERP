using System.Net.Mail;
using System.Security.Claims;
using Erp.Api.Data;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Erp.Api.Modules.Access;

public static class AccessRoles
{
    public const string Admin = "admin";
    public const string Manager = "gerente";
    public const string Cashier = "caixa";
    public const string Stock = "estoque";
    public const string Finance = "financeiro";

    public static bool IsValid(string? role) => role is Admin or Manager or Cashier or Stock or Finance;
}

public static class AccessRegistration
{
    private const string SessionVersionClaim = "erp:session-version";

    public static IServiceCollection AddAccess(this IServiceCollection services)
    {
        services.AddScoped<IPasswordHasher<ErpUser>, PasswordHasher<ErpUser>>();
        services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
            .AddCookie(options =>
            {
                options.Cookie.Name = "erp.session";
                options.Cookie.Path = "/api";
                options.Cookie.HttpOnly = true;
                options.Cookie.SameSite = SameSiteMode.Strict;
                options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
                options.ExpireTimeSpan = TimeSpan.FromHours(8);
                options.SlidingExpiration = false;
                options.Events.OnRedirectToLogin = context =>
                {
                    context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                    return Task.CompletedTask;
                };
                options.Events.OnRedirectToAccessDenied = context =>
                {
                    context.Response.StatusCode = StatusCodes.Status403Forbidden;
                    return Task.CompletedTask;
                };
                options.Events.OnValidatePrincipal = ValidateSessionAsync;
            });
        return services.AddAuthorization();
    }

    public static async Task SeedAccessAsync(ErpDb db, IConfiguration config, IPasswordHasher<ErpUser> hasher)
    {
        if (await db.Set<ErpUser>().AnyAsync(user => user.IsBootstrap))
        {
            return;
        }

        var email = config["Demo:AdminEmail"]?.Trim();
        var password = config["Demo:AdminPassword"];
        if (email is null || !ValidEmail(email) || password is null || !ValidPassword(password))
        {
            throw new InvalidOperationException(
                "Configure Demo__AdminEmail e Demo__AdminPassword com senha de 8 a 128 caracteres.");
        }

        var admin = new ErpUser
        {
            Name = "Administrador da Loja",
            Email = email,
            NormalizedEmail = email.ToUpperInvariant(),
            ProfileId = ErpProfile.DefaultId(AccessRoles.Admin)!.Value,
            IsBootstrap = true
        };
        admin.PasswordHash = hasher.HashPassword(admin, password);
        db.Add(admin);
        try
        {
            await db.SaveChangesAsync();
        }
        catch (DbUpdateException error) when (IsUniqueViolation(error))
        {
            db.Entry(admin).State = EntityState.Detached;
            if (!await db.Set<ErpUser>().AnyAsync(user => user.IsBootstrap))
            {
                throw;
            }
        }
    }

    public static Guid UserId(this ClaimsPrincipal user) =>
        Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);

    internal static bool ValidEmail(string email) =>
        email.Length is > 0 and <= 254 &&
        MailAddress.TryCreate(email, out var address) &&
        string.Equals(address.Address, email, StringComparison.OrdinalIgnoreCase);

    internal static bool ValidPassword(string password) => password.Length is >= 8 and <= 128;

    internal static bool IsUniqueViolation(DbUpdateException error) =>
        error.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation };

    internal static ClaimsPrincipal PrincipalFor(ErpUser user) => new(new ClaimsIdentity(
        [
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Name, user.Name),
            new Claim(ClaimTypes.Role, user.Profile.Role),
            new Claim(SessionVersionClaim, user.SessionVersion.ToString())
        ],
        CookieAuthenticationDefaults.AuthenticationScheme));

    private static async Task ValidateSessionAsync(CookieValidatePrincipalContext context)
    {
        var principal = context.Principal;
        var db = context.HttpContext.RequestServices.GetRequiredService<ErpDb>();
        var role = principal?.FindFirstValue(ClaimTypes.Role);
        if (principal is not null &&
            Guid.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var userId) &&
            Guid.TryParse(principal.FindFirstValue(SessionVersionClaim), out var sessionVersion) &&
            await db.Set<ErpUser>().AnyAsync(user => user.Id == userId && user.Active &&
                user.SessionVersion == sessionVersion &&
                user.Profile.Role == role, context.HttpContext.RequestAborted))
        {
            return;
        }

        context.RejectPrincipal();
        await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
    }
}
