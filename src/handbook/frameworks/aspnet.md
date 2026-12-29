---
title: ASP.NET Core and EF Core
about: ASP.NET Core and Entity Framework Core from .NET 8 to 11: order of the middleware, closed endpoints, queries that stay in the database.
language: csharp, fsharp, vbnet
uses: Microsoft.AspNetCore, Microsoft.EntityFrameworkCore, Microsoft.NET.Sdk.Web, WebApplication.CreateBuilder, DbContext, ControllerBase, MapGet, Blazor, dotnet ef, Microsoft.EntityFrameworkCore.SqlServer, Microsoft.EntityFrameworkCore.Design, Npgsql.EntityFrameworkCore.PostgreSQL, Microsoft.AspNetCore.OpenApi, Microsoft.AspNetCore.Authentication.JwtBearer, Swashbuckle.AspNetCore
checked: 2026-12
versions: .NET 11 is the newest (November 2026), .NET 10 is the LTS; 8 and 9 left support in November 2026. EF Core 11 needs .NET 11, EF Core 10 at least .NET 10.
---
The program is a chain of middleware followed by endpoints: a piece in the wrong place is not an error, it simply does not act. With EF Core the faults
are queries that nobody sees: one for each row, a whole table in memory, changes saved by an object that has lived too long.

## The start and the chain
kind: idiom
when: Program.cs, app.Use, UseRouting, UseAuthentication, UseAuthorization, UseCors, UseExceptionHandler, UseStaticFiles, MapControllers, UseForwardedHeaders, MapGroup, Startup, UseRateLimiter
- Order: forwarded headers, exception handler, HSTS and HTTPS, static files, routing, CORS, authentication, authorisation, limits for each user, endpoints. What is above the authorisation is public, static files included.
- Behind a proxy `UseForwardedHeaders` with `KnownProxies` or `KnownNetworks` (`KnownIPNetworks` from 10) filled in. Without it the address of the client is the one of the proxy; with an open list anybody can invent it.
- In a project with controllers do not add minimal APIs, and the other way round. Groups: `app.MapGroup("/orders").RequireAuthorization()`.
- Settings: `AddOptions<T>().BindConfiguration("…").ValidateDataAnnotations().ValidateOnStart()`: a missing one stops the start and not the third request.
- Calls to others with `AddHttpClient<OrdersClient>()` and `AddStandardResilienceHandler()` of `Microsoft.Extensions.Http.Resilience`; it also repeats a POST, unless `DisableForUnsafeHttpMethods()`.
- Work that goes on after the answer: a queue and a `BackgroundService` with its own scope. The services of the request are already disposed in a `Task.Run`.

## Input and answers
kind: web
when: [ApiController], [FromBody], [FromForm], IActionResult, TypedResults, Results.Ok, ProblemDetails, ModelState, IFormFile, AddValidation, IExceptionHandler, AddOpenApi, HttpContext, JsonSerializerOptions, IAsyncEnumerable
- Never an entity of EF as a parameter: the sender can fill `IsAdmin` too. A `record` with only the fields that are accepted, and one for the answer.
- Validation: controllers with `[ApiController]` answer 400 by themselves. Minimal APIs do nothing before .NET 10; from there `builder.Services.AddValidation()` with the attributes. On older ones a filter, or FluentValidation called by hand.
- A `bool` or an `int` that is missing arrives as `false` or 0: `required`, or the nullable type with `[Required]`.
- `AddProblemDetails()` with `UseExceptionHandler()`, and an `IExceptionHandler` (.NET 8+) that translates the exceptions of the domain. No `ex.Message` in the answers.
- Every action takes a `CancellationToken`: when the client goes away the query stops.
- Uploads: `[RequestSizeLimit]`, a name chosen by you and not `file.FileName`, a folder outside `wwwroot`.

## Who may do what
kind: security
when: [Authorize], [AllowAnonymous], RequireAuthorization, FallbackPolicy, AddJwtBearer, AddCookie, antiforgery, UseAntiforgery, AllowAnyOrigin, IAuthorizationHandler, ClaimsPrincipal, Html.Raw, AddCors, DataProtection
- Close by default: `AddAuthorizationBuilder().SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build())`, and `[AllowAnonymous]` where it is wanted.
- `[Authorize]` says who one is, not whose the order is: filter by the owner in the query, or `IAuthorizationService.AuthorizeAsync(User, order, "Owner")`.
- JWT: keep `ValidateIssuer`, `ValidateAudience`, `ValidateLifetime` on, and set `Audience`. `MapInboundClaims = false`, or `sub` changes name.
- Forms with a cookie: antiforgery token. From .NET 11 cross-site form posts are refused on their own by looking at `Sec-Fetch-Site` and `Origin`; JSON endpoints are not covered, and there `SameSite` and CORS decide.
- `SetIsOriginAllowed(_ => true)` with `AllowCredentials` gives the session to any site.
- Cookies: `HttpOnly`, `CookieSecurePolicy.Always`, `SameSite`. Keys of `DataProtection` saved outside the container, or everybody is signed out at every release.
- `Html.Raw` and `MarkupString` on text of a user are XSS. `Redirect(returnUrl)`: `LocalRedirect`.
- Limits: `AddRateLimiter` (.NET 7+), stricter on sign-in. The developer page, Swagger and `/health` with its details are not for the public.

## Reading with EF Core
kind: performance
when: Include, ThenInclude, AsNoTracking, ToListAsync, AsSplitQuery, Select(, FirstOrDefaultAsync, Skip(, Take(, IQueryable, AsEnumerable, LazyLoadingProxies, Contains(, CountAsync
- `Select` into a DTO: only the columns that are needed, no tracking, no `Include`. For entities that are not changed `AsNoTracking()`.
- A query inside a `foreach` is one trip for each row. Lazy loading does it without being seen: do not turn it on.
- Two `Include` of collections multiply the rows: `AsSplitQuery()`. Its statements see different moments: from EF 11 it throws `DbQueryConcurrencyException` where before it gave empty collections.
- The whole condition before `ToListAsync()`. `AsEnumerable()`, or a parameter of type `IEnumerable`, brings the table over.
- `Skip` and `Take` want an `OrderBy` with a unique key. Far pages are slow: `Where(o => o.Id > last).Take(50)`.
- `AnyAsync` and not `CountAsync() > 0`. `x.Email.ToLower() == e` does not use the index: a collation, or a normalised column.
- Look at the SQL: `query.ToQueryString()`, `LogTo`, and the plan on real quantities.

## Writing with EF Core
kind: data
when: SaveChanges, SaveChangesAsync, DbContext, AddDbContext, ExecuteUpdate, ExecuteDelete, BeginTransaction, DbUpdateConcurrencyException, RowVersion, Attach, Update(, FromSqlRaw, EnableRetryOnFailure, HasPrecision, IDbContextFactory
- One `DbContext` for one request or one job, never in a singleton and never by two tasks together (`Task.WhenAll` on the same one throws). In Blazor Server and in services `IDbContextFactory`.
- `SaveChangesAsync` is already a transaction: once at the end, not in the loop.
- `ExecuteUpdateAsync` and `ExecuteDeleteAsync` (7+) act at once: they go past the objects already loaded, the interceptors and the check of concurrency.
- `Update(entity)` on an object that came from outside writes all the columns, with the nulls. Load, change, save.
- Two people on the same row: `[Timestamp] byte[] RowVersion`, or `IsConcurrencyToken()`, and `DbUpdateConcurrencyException` answered with 409.
- With `EnableRetryOnFailure` your own transactions go inside `db.Database.CreateExecutionStrategy().ExecuteAsync(…)`.
- `decimal` needs `HasPrecision(18, 2)`: otherwise SQL Server cuts what exceeds, with only a warning.
- `FromSql($"…{id}")` makes parameters, `FromSqlRaw($"…{id}")` does not.
- A filter for tenant or deleted rows with `HasQueryFilter` does not cover raw commands, and `IgnoreQueryFilters()` takes all of them off (from 10, by name).

## Changes of the schema
kind: tooling
when: dotnet ef, migrations, Migrate(, MigrateAsync, EnsureCreated, OnModelCreating, ModelSnapshot, HasData, MigrationBuilder, PendingModelChangesWarning
- Read every migration that is generated: a renamed property becomes a column dropped and one added, with the data lost. Put `RenameColumn`.
- Do not change a migration already applied elsewhere: add another one. Conflicts in the `ModelSnapshot` are solved by removing yours and generating it again.
- In production not `Migrate()` at the start of every instance: `dotnet ef migrations script --idempotent`, or `migrations bundle`, as a step of the release.
- A column that is not nullable on a full table: first nullable, then filled, then closed, in more than one release. A large index with `CONCURRENTLY` in PostgreSQL, `ONLINE = ON` in SQL Server Enterprise.
- From EF 9 `Migrate` throws if the model has changes without a migration, often because of `HasData` with `DateTime.Now` or `Guid.NewGuid()`.

## Tests
kind: testing
when: WebApplicationFactory, UseInMemoryDatabase, ConfigureTestServices, Testcontainers, HttpClient, IClassFixture, TestServer, UseSqlite, Respawn
- `WebApplicationFactory<Program>` runs the real chain: `ConfigureTestServices` changes only the edges (mail, clock, payments).
- Not `UseInMemoryDatabase`: it has no transactions, no constraints, no SQL. The same engine as production, with Testcontainers.
- A fresh `DbContext` for the check: the one that wrote answers from memory.
- For every closed endpoint one test without a user (401) and one with the user of another customer (403 or 404).

## What changed between versions
kind: versions
when: net8.0, net9.0, net10.0, net11.0, Swashbuckle, WebHost, OpenApi, Newtonsoft, UseCompatibilityLevel, upgrade, SqlClient
- 9: the templates no longer have Swashbuckle, but `AddOpenApi()` and `MapOpenApi()`. 10: OpenAPI 3.1, `AddValidation`, and on API endpoints cookies answer 401 instead of redirecting to the sign-in page.
- 11: OpenAPI 3.2 by default (`o.OpenApiVersion` to go back); filters of endpoints run also when reading the parameters has failed; asynchronous validation.
- EF 11: SQL Server is taken for a 2022 (`UseCompatibilityLevel(150)` for 2019); sign-in with Entra wants the package `Microsoft.Data.SqlClient.Extensions.Azure`; `Migrate` without any migration throws.
- Change the packages `Microsoft.AspNetCore.*`, `Microsoft.EntityFrameworkCore.*` and the tool `dotnet-ef` together, to the same version.
