using Erp.Api.Data;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Erp.Api.Modules.Access;

public static class AccessEndpoints
{
    public static void MapAccess(this RouteGroupBuilder api)
    {
        var auth = api.MapGroup("/auth");
        auth.MapPost("/login", SignInAsync).AllowAnonymous();
        auth.MapGet("/me", CurrentUserAsync);
        auth.MapPost("/logout", (Delegate)SignOutAsync);

        var admin = api.MapGroup("/admin").RequireAuthorization(policy => policy.RequireRole(AccessRoles.Admin));
        admin.MapGet("/store", GetStoreAsync);
        admin.MapPut("/store", UpdateStoreAsync);
        admin.MapGet("/profiles", GetProfilesAsync);
        admin.MapPost("/profiles", CreateProfileAsync);
        admin.MapGet("/users", GetUsersAsync);
        admin.MapPost("/users", CreateUserAsync);
        admin.MapPut("/users/{id:guid}/access", UpdateUserAccessAsync);
    }

    private static async Task<IResult> SignInAsync(
        LoginRequest request, HttpContext http, ErpDb db, IPasswordHasher<ErpUser> hasher, CancellationToken ct)
    {
        var email = request.Email?.Trim();
        if (email is null || !AccessRegistration.ValidEmail(email) ||
            request.Password is not { Length: > 0 and <= 128 } password)
        {
            return InvalidCredentials();
        }

        var normalizedEmail = email.ToUpperInvariant();
        var user = await db.Set<ErpUser>().Include(candidate => candidate.Profile).SingleOrDefaultAsync(candidate =>
            candidate.NormalizedEmail == normalizedEmail && candidate.Active, ct);
        if (user is null)
        {
            return InvalidCredentials();
        }

        var verified = hasher.VerifyHashedPassword(user, user.PasswordHash, password);
        if (verified == PasswordVerificationResult.Failed)
        {
            return InvalidCredentials();
        }

        if (verified == PasswordVerificationResult.SuccessRehashNeeded)
        {
            user.PasswordHash = hasher.HashPassword(user, password);
            try
            {
                await db.SaveChangesAsync(ct);
            }
            catch (DbUpdateConcurrencyException)
            {
                return InvalidCredentials();
            }
        }

        await http.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, AccessRegistration.PrincipalFor(user));
        return await SessionResponseAsync(http, db, user, ct);
    }

    private static async Task<IResult> CurrentUserAsync(HttpContext http, ErpDb db, CancellationToken ct)
    {
        var userId = http.User.UserId();
        var user = await db.Set<ErpUser>().AsNoTracking().Include(candidate => candidate.Profile).SingleOrDefaultAsync(candidate =>
            candidate.Id == userId && candidate.Active, ct);
        if (user is null)
        {
            return Results.Unauthorized();
        }

        return await SessionResponseAsync(http, db, user, ct);
    }

    private static async Task<IResult> SignOutAsync(HttpContext http)
    {
        await http.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Results.NoContent();
    }

    private static async Task<IResult> SessionResponseAsync(HttpContext http, ErpDb db, ErpUser user, CancellationToken ct)
    {
        var name = await db.Stores.Where(store => store.Id == user.StoreId).Select(store => store.Name).SingleAsync(ct);
        http.Response.Headers.CacheControl = "no-store";
        return Results.Ok(new SessionResponse(
            user.Id, user.Name, user.Email, user.Profile.Role, user.ProfileId, user.Profile.Name, user.StoreId, name));
    }

    private static async Task<IResult> GetStoreAsync(ErpDb db, CancellationToken ct)
    {
        var name = await db.Stores.Where(store => store.Id == Store.DemoId).Select(store => store.Name).SingleAsync(ct);
        return Results.Ok(new StoreResponse(name));
    }

    private static async Task<IResult> UpdateStoreAsync(StoreRequest request, ErpDb db, CancellationToken ct)
    {
        var name = request.Name?.Trim();
        if (name is not { Length: > 0 and <= 100 })
        {
            return Results.Problem("Informe o nome da loja com até 100 caracteres.", statusCode: 400);
        }

        var store = await db.Stores.SingleAsync(candidate => candidate.Id == Store.DemoId, ct);
        store.Name = name;
        await db.SaveChangesAsync(ct);
        return Results.Ok(new StoreResponse(store.Name));
    }

    private static async Task<IResult> GetUsersAsync(ErpDb db, CancellationToken ct)
    {
        var users = await db.Set<ErpUser>().OrderBy(user => user.Name).ThenBy(user => user.Id)
            .Select(user => new UserResponse(
                user.Id, user.Name, user.Email, user.Profile.Role, user.ProfileId, user.Profile.Name, user.Active))
            .ToListAsync(ct);
        return Results.Ok(users);
    }

    private static async Task<IResult> GetProfilesAsync(ErpDb db, CancellationToken ct)
    {
        var profiles = await db.Set<ErpProfile>().OrderBy(profile => profile.Name)
            .Select(profile => new ProfileResponse(profile.Id, profile.Name, profile.Role)).ToListAsync(ct);
        return Results.Ok(profiles);
    }

    private static async Task<IResult> CreateProfileAsync(CreateProfileRequest request, ErpDb db, CancellationToken ct)
    {
        var name = request.Name?.Trim();
        if (name is not { Length: > 0 and <= 100 } || request.Role is not { } role || !AccessRoles.IsValid(role))
        {
            return Results.Problem("Informe o nome do perfil com até 100 caracteres e uma permissão base válida.", statusCode: 400);
        }

        var profile = new ErpProfile { Name = name, NormalizedName = name.ToUpperInvariant(), Role = role };
        db.Add(profile);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (AccessRegistration.IsUniqueViolation(error))
        {
            return Results.Problem("Já existe um perfil com esse nome.", statusCode: 409);
        }

        return Results.Json(new ProfileResponse(profile.Id, profile.Name, profile.Role), statusCode: 201);
    }

    private static async Task<IResult> CreateUserAsync(
        CreateUserRequest request, ErpDb db, IPasswordHasher<ErpUser> hasher, CancellationToken ct)
    {
        var name = request.Name?.Trim();
        var email = request.Email?.Trim();
        if (name is not { Length: > 0 and <= 100 } || email is null || !AccessRegistration.ValidEmail(email) ||
            request.Password is not { } password || !AccessRegistration.ValidPassword(password))
        {
            return Results.Problem(
                "Informe nome, e-mail, perfil e senha de 8 a 128 caracteres.", statusCode: 400);
        }

        var profile = await FindProfileAsync(request.ProfileId, request.Role, db, ct);
        if (profile is null)
        {
            return Results.Problem("Selecione um perfil válido.", statusCode: 400);
        }

        var user = new ErpUser
        {
            Name = name,
            Email = email,
            NormalizedEmail = email.ToUpperInvariant(),
            Profile = profile,
            ProfileId = profile.Id
        };
        user.PasswordHash = hasher.HashPassword(user, password);
        db.Add(user);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException error) when (AccessRegistration.IsUniqueViolation(error))
        {
            return Results.Problem("Já existe um usuário com esse e-mail.", statusCode: 409);
        }

        return Results.Json(ToResponse(user), statusCode: StatusCodes.Status201Created);
    }

    private static async Task<IResult> UpdateUserAccessAsync(
        Guid id, UpdateAccessRequest request, ErpDb db, CancellationToken ct)
    {
        var profile = await FindProfileAsync(request.ProfileId, request.Role, db, ct);
        if (request.Active is not bool active || profile is null)
        {
            return Results.Problem("Informe um perfil válido e a situação do usuário.", statusCode: 400);
        }

        var user = await db.Set<ErpUser>().Include(candidate => candidate.Profile)
            .SingleOrDefaultAsync(candidate => candidate.Id == id, ct);
        if (user is null)
        {
            return Results.Problem("Usuário não encontrado.", statusCode: 404);
        }

        if (user.IsBootstrap && (!active || profile.Id != ErpProfile.DefaultId(AccessRoles.Admin)))
        {
            return Results.Problem("Mantenha a conta inicial da demonstração ativa como administradora.", statusCode: 409);
        }

        if (user.Active == active && user.ProfileId == profile.Id)
        {
            return Results.Ok(ToResponse(user));
        }

        user.Active = active;
        user.Profile = profile;
        user.ProfileId = profile.Id;
        user.SessionVersion = Guid.NewGuid();
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            return Results.Problem("O acesso mudou. Consulte a lista atualizada e tente novamente.", statusCode: 409);
        }

        return Results.Ok(ToResponse(user));
    }

    private static async Task<ErpProfile?> FindProfileAsync(Guid? profileId, string? role, ErpDb db, CancellationToken ct)
    {
        var id = profileId ?? ErpProfile.DefaultId(role);
        return id is Guid value
            ? await db.Set<ErpProfile>().SingleOrDefaultAsync(profile =>
                profile.Id == value && (role == null || role == profile.Role), ct)
            : null;
    }

    private static IResult InvalidCredentials() =>
        Results.Problem("E-mail ou senha inválidos, ou acesso bloqueado.", statusCode: 401);

    private static UserResponse ToResponse(ErpUser user) =>
        new(user.Id, user.Name, user.Email, user.Profile.Role, user.ProfileId, user.Profile.Name, user.Active);

    private sealed record LoginRequest(string? Email, string? Password);
    private sealed record StoreRequest(string? Name);
    private sealed record StoreResponse(string Name);
    private sealed record CreateProfileRequest(string? Name, string? Role);
    private sealed record CreateUserRequest(string? Name, string? Email, string? Password, string? Role, Guid? ProfileId);
    private sealed record UpdateAccessRequest(string? Role, Guid? ProfileId, bool? Active);
    private sealed record ProfileResponse(Guid Id, string Name, string Role);
    private sealed record UserResponse(Guid Id, string Name, string Email, string Role, Guid ProfileId, string ProfileName, bool Active);
    private sealed record SessionResponse(
        Guid Id, string Name, string Email, string Role, Guid ProfileId, string ProfileName, int StoreId, string StoreName);
}
