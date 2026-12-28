# RFC-0010: API versions side by side, an OpenAPI document per version, and `Deprecation`/`Sunset` headers
- Status: Accepted (2026-12-28, delegated by the project lead; decision #161). Phase A in 0.6; Phase B (OpenAPI on the v2 path) its own RFC and ADR before 1.0; Phase C in 0.6 if capacity allows, else 1.x (§13)
- Created: 2026-12-06
- Affects: framework (`withRouting`, the route compiler, a pre-routing stage in the HTTP kernel, CORS, the manifest, `route:list`, `node strut migrate` output, an `api:version` command, a new container token, a framework-owned `config/api.ts`), the manifest contract (`ResourceManifest.app`, RFC-0001), the problem codes (RFC-0003), auth (where it mounts), api-explorer and oauth-server (read the API base, §4), ui (where resource URLs point), skeleton and create-strutvane (`config/api.ts`, `API_DOCS` in `.env` and `.env.example`, one comment); the v2 OpenAPI generator is a prerequisite with its own RFC and ADR (§7)
- Source: decision **#138** (`spikes/CONSISTENCY-2026-11-15.md`), building on **#33**; plan `docs/21-delivery-plan.md` §3 "The road to 1.0", item **0.4-5** (placed at acceptance: Phase A in 0.6, §13)
- Reviewed: `architecture-reviewer` agent, 2026-12-06 (4 blocking, 12 should-fix, 8 nits; all addressed in this draft, see "Review log" at the end)

## Summary

Nothing changes for an app that does not ask for versions: its API stays at **`/api`**, like Laravel, with no version and no new headers. An app that needs a second, incompatible API contract declares **URL path versions** (`/api/v1`, `/api/v2`) side by side in `bootstrap/app.ts`, one routes file per version. Each version gets **its own OpenAPI 3.1 document** (`/openapi/v1.json`, and a `/docs/v1` page). A version marked deprecated sends **`Deprecation`** (RFC 9745) and, once a retirement date is set, **`Sunset`** (RFC 8594) on every response under its path, with a `Link` to the upgrade notes; from its sunset instant everything under its path answers **410 Gone**, decided before routing, and a retired version can stay declared as a tombstone with no code left. Auth stays at `/api/auth` (version-neutral) and learns the base from the framework instead of its own `config/api.ts`; the UI keeps `VITE_API_URL=/api` and finds the version its resources live under in the manifest.

Laravel stops at `apiPrefix` and `Route::prefix('v1')`. This RFC keeps those, then adds what Laravel leaves to each app: checked version names, per-version docs, standard deprecation headers, enforced retirement, and one place to change the base.

## Motivation

1. **Decision #138** asks for it: `/api` like Laravel, "but better than Laravel": opt-in versions side by side, OpenAPI per version, `Deprecation`/`Sunset` headers, with an RFC before building because it is public API.
2. **B2B APIs outlive their first contract.** Enterprise integrators (ERPs, partner portals, mobile apps on old builds) cannot all upgrade on the day a field is renamed. The API needs a way to run the old contract next to the new one for a stated period, tell callers that it is going, and then stop it on a known date.
3. **Old versions are attack surface.** OWASP API Security 2023 API9 "Improper Inventory Management" (already cited in doc 12) is about forgotten API versions still serving traffic. A version that stops by itself on its sunset date, and shows up in `route:list`, is what doc 12 promises ("versioning with `Deprecation`/`Sunset` headers").
4. **Today's opt-in path has gaps** (read from framework `origin/main` edbfe6b, 2026-12-06, read-only; re-checked on 2026-12-28 against framework 0.5.8 and auth 0.5.7 `main`: auth's `apiBase(undefined)` still answers `/api`, `#collectManifestResources` and `apiVersionOf()` are unchanged, and the hard-coded `/api/v1` of the last row is gone):

| Found in the code | Effect |
|---|---|
| The API base has three sources: `withRouting({ apiPrefix })` (framework), `config/api.ts` `prefix` + `version` (auth's `apiBase()`, `packages/auth/src/provider.ts`), and `VITE_API_URL` (UI). The skeleton's `bootstrap/app.ts` comment tells developers to change all three together, but the skeleton ships no `config/api.ts` (and its `config/index.ts` would not load one) | An app that sets `apiPrefix: '/api/v1'` gets its API at `/api/v1` and auth at `/api/auth`, while the UI looks for auth at `/api/v1/auth` |
| `Route.prefix('v1').group(…)` inside `routes/api.ts` (the #33 opt-in) works for routing, but `#collectManifestResources` drops every resource whose path below the base contains `/` | Resources served under `/api/v1/…` this way never reach the manifest, so the admin UI shows no screen for them |
| `apiVersionOf()` derives `app.apiVersion` from the end of `apiPrefix` only (`/api/v1` → `v1`) | One version per app, named by a string match |
| OpenAPI (`/openapi.json`, `/docs`) is built only by the older `createHttpApp` (`src/http/create-http-app.ts`, on `@hono/zod-openapi`). The v2 `Application` that generated apps use serves no OpenAPI document | "An OpenAPI document per version" first needs an OpenAPI document at all on the v2 path (§7) |
| *(fixed by 2026-12-28)* `/api/v1` was hard-coded in the registry-based `node strut routes` (`src/console/commands/inspect.ts`, `API_PREFIX`), in the feature-test template (`src/console/make/templates.ts`), and in a comment in `src/http/ui-paths.ts`; framework 0.5.8 no longer has it in those files | They printed or generated paths a default app does not serve |

## Background: how others do it (sources at the end, read 2026-12-06)

| Who | Where the version goes | Format | Deprecation and retirement |
|---|---|---|---|
| **Laravel 13** | No built-in versioning. `routes/api.php` gets the `/api` prefix; `withRouting(apiPrefix: 'api/admin')` changes it; versions are hand-written `Route::prefix('v1')` groups (community convention) | Free text | None built in *(the routing page has no versioning or `Sunset` section; a negative result, so treat as unverified beyond that page)* |
| **NestJS** | URI (default, `/v1/…`), a custom header, the `Accept` media type, or a custom extractor | `'1'`, prefixed `v` in URIs | No headers built in. A request for a version with no route is a 404; versions never fall back |
| **ASP.NET API Versioning** | Query, header, URL segment or media type | `1.0`, dates allowed | Per-version policies emit `Deprecation` (RFC 9745), `Sunset` (RFC 8594) and `Link` (`rel="deprecation"` / `"sunset"`) on the requested version's responses; discovery headers `api-supported-versions` / `api-deprecated-versions` |
| **Google (AIP-185)** | First segment of the REST path | Major only (`v1`); minor and patch never exposed, additive changes made in place | Old major versions run side by side for a communicated deprecation period (180 days recommended for beta features) |
| **GitHub REST** | `X-GitHub-Api-Version` header | Date (`2022-11-28`) | No header = `2022-11-28`; a version is supported 24 months after its successor; an unsupported version answers **410** |
| **Stripe** | `Stripe-Version` header; each account is pinned to a default version | Date + release name (`2026-11-18.endive`) | Monthly releases without breaking changes, two breaking "major" releases a year; old versions served by "version change modules" that transform responses backwards (Stripe blog, 2017) |
| **Azure (Microsoft REST guidelines)** | Required `api-version` query parameter on every operation | `YYYY-MM-DD`, `-preview` suffix | Per service |

What the standards say:
- **RFC 9745** (Standards Track, March 2025): `Deprecation` is a Structured Field *Item* holding a *Date*, e.g. `Deprecation: @1688169599`; it may be in the past or the future. `Link: <…>; rel="deprecation"` points to human-readable notes. When `Sunset` is also sent, its date must not be earlier than the deprecation date.
- **RFC 8594** (Informational, May 2019): `Sunset: <HTTP-date>`, e.g. `Sunset: Sat, 31 Dec 2018 23:59:59 GMT`, says a resource is *likely* to stop responding at that time; it is a hint, not a guarantee, and after it responses may be 4xx or 3xx. By default it scopes to the resource that returns it; a wider scope (a whole API version) has to be documented. `Link: <…>; rel="sunset"` points to the retirement policy.

## Design

### 0. Terms

- **API base:** `apiPrefix`, default `/api`. Unchanged meaning.
- **Version:** a path segment `v<N>` right below the base (`/api/v2`), `N` an integer 1–999 without leading zeros.
- **Version path:** `{base}/v<N>` and everything below it, compared on the router's normalised path (`routerPath()`).
- **Version-neutral routes:** routes served at the base but outside every version path: the app's `routes/api.ts` and every package's routes and hooks (auth's `/api/auth/*`). They never get version headers.
- **Modes:** *unversioned* (the default; no `apiVersions`), *versioned* (`apiVersions` declared), and *legacy prefix* (`apiPrefix: '/api/v1'` with no `apiVersions`, as 0.3–0.5 allow).
- **Deprecated / retired:** a version is *deprecated* from its `deprecated` instant and *retired* from its `sunset` instant (or when declared `retired: true`).

### 1. The default: no version, `/api`

An app without `apiVersions` behaves exactly as in 0.3: same route table, same names, the same manifest except its `generatedAt` timestamp (the new manifest field is left out when empty), no new headers, `app.apiVersion` from `apiVersionOf(apiPrefix)` as today. The installer asks no new question (doc 05's "API versioning" installer extra is dropped), and the skeleton keeps `apiPrefix: '/api'`. A compatibility test pins this (§12).

### 2. Opting in: path versions, declared in `bootstrap/app.ts`

```ts
// bootstrap/app.ts
import api from '../routes/api.ts'        // version-neutral routes at /api (may be empty)
import v1 from '../routes/api/v1.ts'
import v2 from '../routes/api/v2.ts'

export default Application.configure({ basePath: dirname(import.meta.dirname) })
  .withRouting({
    web,
    api,
    apiPrefix: '/api',
    apiVersions: {
      v1: {
        routes: v1,
        deprecated: '2027-01-31',                      // Deprecation: @1801353600
        sunset: '2027-07-31',                          // Sunset: Sat, 31 Jul 2027 00:00:00 GMT; then 410
        link: 'https://acme.example/docs/api/v1-to-v2', // Link: <…>; rel="deprecation", rel="sunset"
      },
      v2: { routes: v2 },
    },
    uiApiVersion: 'v2', // optional; default: the newest version without a `deprecated` date
    health: '/up',
  })
```

New `RoutingOptions` members (additive; every 0.5 call still type-checks):

```ts
/** `v1` … `v999`; checked again at boot, because `v${number}` also admits `v1.5` and `v-1`. */
export type ApiVersion = `v${number}`

/** A live version: its routes, and optionally its retirement plan. */
export interface ApiVersionOptions {
  /** The version's routes file: a routes list or a `(router) => { … }` callback. Gets the `api` group. */
  readonly routes: RoutesSource
  /**
   * When the version is (or will be) deprecated: `YYYY-MM-DD` (00:00 UTC that day) or an ISO 8601
   * date-time with `Z` or an explicit offset. A date-time without an offset is refused: JavaScript
   * would read it in the server's time zone, so servers in different zones would disagree.
   */
  readonly deprecated?: string
  /** When it stops answering (410 from then on). Same formats; not earlier than `deprecated`. */
  readonly sunset?: string
  /** Upgrade notes for humans: an `https:` URL or a root-relative path on this app. */
  readonly link?: string
}

/** A retired version kept as a tombstone: no routes are compiled; its path answers 410. */
export interface RetiredApiVersion {
  readonly retired: true
  readonly sunset: string
  readonly link?: string
}

export interface RoutingOptions {
  // … unchanged members …
  readonly apiVersions?: Readonly<Partial<Record<ApiVersion, ApiVersionOptions | RetiredApiVersion>>>
  /** The version the admin UI uses. Default: the newest version without a `deprecated` date. */
  readonly uiApiVersion?: ApiVersion
  /** Deprecate the unversioned routes of `routes/api.ts` (§5, §8). Never applies to package routes. */
  readonly apiDeprecation?: Omit<ApiVersionOptions, 'routes'>
}
```

The dates live in code, not in `.env`: they are part of the API contract, so they are reviewed in a pull request, and moving one needs a deploy. That is deliberate.

**Why URL path versions** (and not a header or a date; the full comparison is in §11):
- **It is how Laravel apps already do it** (`Route::prefix('v1')`, #33), so it matches "Laravel's defaults and naming, then improve" (#138).
- **It is visible everywhere a request is seen:** access logs, the browser, `curl`, proxy rules, `route:list`, CSRF and CORS path patterns (CONSISTENCY #18), and per-path rules.
- **Caches need nothing extra.** A header version needs `Vary: <header>` on every response; forgetting it lets a shared cache serve one version's body to another version's client. A path cannot be forgotten.
- **Retirement can be decided from the path alone,** before routing, authentication or any handler runs (§5).
- **OpenAPI maps onto it directly:** one document per path prefix.
- **Stripe-style date versions** solve a different problem (one public API, a huge integrator base, per-account pinning, a transform chain per change). A B2B app built on Strutvane usually has its own UI plus a handful of integrators; the transform machinery would be most of the cost and little of the value. The version resolver is one internal function, so a header strategy can be added later without changing route declarations (open question 4).

**Why majors only (`v2`, never `v2.1`):** additive changes (a new field, a new optional filter, a new route) are made in place in the current version, as Google's AIP-185 does. A new version is for a breaking change only. This keeps the number of live versions small, and every live version is attack surface.

### 3. How routes and resources declare their version

- **Routes declare a version by the file they live in.** `apiVersions.v2.routes` is compiled with prefix `{apiPrefix}/v2`, the `api` middleware group (so `csrf` and `throttle:api` exactly as today), and the route-name prefix `v2.` (Laravel's `->name('v2.')`). `route('v2.customers.index')` builds `/api/v2/customers`. `ResourceController.locationHeader` keeps working, because it derives the `show` route from the matched `store` route's name.
- **Version paths belong to their version alone.** At boot, the framework refuses (`api_route_shadows_versions`) any version-neutral route, package route prefix or `Route.fallback()` whose path could match inside a declared version path: a literal `/api/v1/legacy` in `routes/api.ts`, a package `addRoutes(…, { prefix: '/api/v1' })`, or a neutral route whose first segment is a parameter (`/api/{team}/…`). The neutral API fallback excludes every version path, the way the web fallback already excludes the API base. Versioned routes are matched before version-neutral ones.
- **Generated CRUD goes where its import goes.** `node strut migrate` keeps writing `routes/resources.gen.ts`. In unversioned mode it links it into `routes/api.ts` as today. In versioned mode it links it into the `uiApiVersion` file (`routes/api/v2.ts`), never into `routes/api.ts` (that would also serve the CRUD at the neutral base), and its "registered: API …" line prints `/api/v2/customers`. Today that line comes from `apiPrefixOf()`, a regex over `bootstrap/app.ts`; it learns to read `apiVersions` the same way, and when it cannot tell, it prints the path without guessing and says so. The same generated controller may be mounted in two versions; it then behaves identically in both (an additive change shows up in both, as intended).
- **Freezing an old version against schema changes is not automatic.** A generated controller follows the current schema. To keep `v1` stable after a breaking schema change, `v1` mounts its own controllers (`make:controller CustomerV1Controller --resource`, overriding what changed). An `api:version --freeze` that snapshots the generated metadata depends on API resources (doc 20 row "API resources", still 🆕) and comes later (§13), not in this RFC's build.
- **Packages mount at the base, never inside a version.** A package's routes and hooks are version-neutral. A package contract is versioned by the package's own semver, not by the app's API versions. auth refuses at boot a base that falls inside a declared version path.
- **No fallback, ever.** A request for `v1` is served by `v1` routes or not at all: never by `v2` handlers, whose validation and fields differ. NestJS does the same.
- **`ctx.apiVersion()`** returns the matched route's version (`'v2'`) or `undefined` for version-neutral routes, so shared code can branch when it must.
- **`route:list`** gains a `version` column (`neutral`, `v1 (deprecated 2027-01-31, sunset 2027-07-31)`, `v2`) and `--api-version=v1`. `route:list --security` is unchanged per route.
- **Per-field `since` / `deprecated`** (contracts `FieldDescriptor`, doc 04) are out of scope here. The OpenAPI RFC (§7) maps `deprecated` fields to OpenAPI's property-level `deprecated`.

### 4. One place for the API base: a container token and a framework-owned `config/api.ts`

The framework binds a frozen, read-only value before providers register (the same point in boot where `ConfigRepositoryToken` is bound). The **type** `ApiRouting` lives in `@strutvane/framework/contracts` (which exports no tokens and no runtime code); the **token** `ApiRoutingToken` is exported from the root entry `@strutvane/framework` only, like `ScreenRegistryToken` and `ModelCatalogToken` (RFC-0029 §6):

```ts
export const ApiRoutingToken: Token<ApiRouting>
export interface ApiRouting {
  /** The API base: `/api` (or a legacy `/api/v1`). Version-neutral routes live here. */
  readonly base: string
  /** Each declared version's path (`'/api/v2'`), live or retired; empty in the other modes. */
  readonly versionPaths: readonly string[]
}
```

The surface is kept minimal on purpose. Its consumers: **auth** needs the base (to mount) and the version paths (to refuse a base inside one); **api-explorer** ([RFC-0024](0024-api-explorer.md), its "limitations" item 3) needs the base for its `routes` source instead of its own `apiPrefix` setting; **oauth-server** ([RFC-0031](0031-oauth-server.md)) mounts at `${base}/oauth/*`. Every package endpoint is version-neutral (§3). Deprecation dates stay inside the framework until a package needs them. Outside an `Application` (unit tests of a package), a package uses `/api`.

Container tokens are one of the six allowed connections; doc 17 §3 gets the row ("Provided by: framework, bound before providers register; used by: auth, api-explorer, oauth-server; if none: always present inside an `Application`") and RFC-0001 lists the type, in the same PR as the code.

- **auth** mounts at `${ApiRouting.base}/auth`. A leftover `config/api.ts` `prefix`/`version` (the keys auth reads today) is handled so the bug of §Motivation 4 cannot survive: when it agrees with the token, boot warns that the keys are deprecated; when it disagrees, boot stops and names both values; in versioned mode a `version` key is refused. The keys are removed one minor release later (open question 7).
- **`config/api.ts` stays, owned by the framework,** for API settings that are not routing: `docs` (`API_DOCS`, §7). The skeleton and the installer add it to `config/index.ts`, and `API_DOCS` to `.env` and `.env.example` (#132: every key the framework reads).
- **ui** keeps `VITE_API_URL` as the API base (it must, because the UI may run on another origin or behind a path-rewriting proxy), and reads the version from the manifest (§6). So `VITE_API_URL=/api` stays correct when an app adds versions.
- The skeleton's `bootstrap/app.ts` comment changes to: change `apiPrefix` here and `VITE_API_URL` if the base moves; versions need nothing else.

### 5. `Deprecation`, `Sunset` and `Link`, then 410

Both behaviours are keyed on the **version path**, not on the matched route, so nothing under a version path escapes them: not an unmatched path, not an endpoint a package serves from a hook.

**Retirement, before routing.** A kernel stage placed like the maintenance stage (after the trusted-host check, before routing, CSRF, request hooks and handlers) answers **410 Gone** for every request under a retired version path, with a problem `api_version_retired` (RFC 9457; a well-known code in contracts `PROBLEM_CODES` with a catalog message, RFC-0003), `Sunset` and `Link` attached. It is decided per request against `ClockToken`, so retirement needs no deploy at midnight. No session or token is looked up and no CSRF check runs, so a stale client always learns the real reason. GitHub answers 410 for unsupported versions too.

**CORS preflight under a retired path.** A preflight (`OPTIONS` with `Access-Control-Request-Method`) from an **allowed** origin passes the 410 stage to the CORS middleware, which answers it as usual (its own headers, no body); the real request that follows gets the 410, decorated by `corsHeaders`, with `Sunset` and `Link` in `Access-Control-Expose-Headers`. Without this, a cross-origin browser client would see a CORS error instead of the 410. A preflight from an origin CORS does not allow gets the 410 (no CORS headers, so the browser blocks it, as for any refused origin). Framework 0.5.7's `OPTIONS` 204 fallback (RFC-0027 §3.7.7) never answers under a retired path.

**Headers, in the outer response layer.** Every response under a deprecated (not yet retired) version path, **errors and 404s included** (a 401, 403 or 422 from an old version must carry the warning too), gets:

```http
Deprecation: @1801353600
Sunset: Sat, 31 Jul 2027 00:00:00 GMT
Link: <https://acme.example/docs/api/v1-to-v2>; rel="deprecation"; type="text/html", <https://acme.example/docs/api/v1-to-v2>; rel="sunset"; type="text/html"
```

- `Deprecation` is sent once `deprecated` is set, whether that instant is past or future (RFC 9745 allows both; a future date announces the plan).
- `Sunset` is sent when `sunset` is set, as an IMF-fixdate (`Date.prototype.toUTCString()` produces that form). `sunset` without `deprecated` is refused at boot: retirement without a deprecation period is not a policy this framework helps express.
- `Link` values are **appended** to any `Link` the handler set, never replacing it.
- **CORS:** when `corsHeaders` decorates the response, `Access-Control-Expose-Headers` becomes the union of the app's configured `exposedHeaders` and `Deprecation, Sunset, Link`, without duplicates and without dropping either side. The version step runs before `corsHeaders`, which does the merge. A same-origin app needs nothing.
- The policy covers the **whole version path** (RFC 8594 allows a wider scope when it is documented); the version's OpenAPI document and the `link` page say so.
- **Tombstones.** Once a sunset has passed, boot warns in every environment (`api_version_past_sunset`): "delete routes/api/v1.ts and replace its entry with `v1: { retired: true, sunset, link }`". The tombstone keeps answering 410 with `Sunset` and `Link`, while no retired handler is even compiled. Deleting the entry too turns the 410 into a plain 404, and callers lose the signal.
- **The unversioned routes can be deprecated too**, for the migration in §8: `apiDeprecation` applies the same headers and 410 to routes from `routes/api.ts` only (matched-route scope here, because the neutral base also holds package endpoints that must keep working). Because it is matched-route scoped, its 410 comes **after** routing, so CSRF, the session lookup and request hooks have already run for that request; only the version-path stage above runs before them. A test pins this order.
- **Usage log.** The first call to a deprecated version per (version, route name, actor) per hour logs one `warning` (the dedupe set is a bounded per-process LRU, 10,000 keys by default, so it can't grow without limit; unmatched paths share one `(unmatched)` route name) with the version, the route name and `actor.type` / `actor.id` from the contracts `Actor` (no name, email or body). It goes to the app's default log channel, or the channel named in `config/api.ts` `deprecationLog`. Not the `deprecations` channel: the skeleton sets that to `null` by default, and Laravel uses it for deprecated code, not for client inventory. Redaction stays on.

### 6. The manifest and the UI

`ResourceManifest.app` gains one optional, relative field (an additive contract change, an amendment to RFC-0001; `MANIFEST_VERSION` stays):

```ts
readonly app: {
  readonly name: string
  readonly apiVersion: string
  /** Path between the API base and each resource path: `'v2'` in a versioned app; left out otherwise. */
  readonly resourceBase?: string
}
```

| Mode | `apiPrefix` | `app.apiVersion` | `app.resourceBase` | UI resource URL (`VITE_API_URL=…`) | Auth |
|---|---|---|---|---|---|
| unversioned (default) | `/api` | `''` | left out | `/api/customers` (`/api`) | `/api/auth` |
| legacy prefix (0.3–0.5) | `/api/v1` | `'v1'` | left out | `/api/v1/customers` (`/api/v1`) | `/api/v1/auth` from the token (§8: the old `/api/auth` answers 308 for one minor) |
| versioned | `/api` | `'v2'` (the UI's version) | `'v2'` | `/api/v2/customers` (`/api`) | `/api/auth` |

- **The UI builds URLs from `resourceBase` only, never from `apiVersion`**, whose meaning differs by mode (it names a version for display and diagnostics).
- `#collectManifestResources` collects resources under `{base}/{uiVersion}/` in versioned mode (today: `{base}/`), which also fixes the "`Route.prefix('v1')` resources vanish" gap for apps that move to `apiVersions`.
- **Why relative:** the UI already resolves `VITE_API_URL` against its own origin (`resolveEndpoints`). An absolute server-side path would break an API behind a proxy that rewrites `/backend/api` to `/api`.
- **`uiApiVersion` default:** the newest version without a `deprecated` date (a future date counts: the plan is already announced). If every version has one, the newest live version, with a boot warning. Naming an unknown or retired version is a boot error; naming a deprecated one is a boot warning.
- **Older UI, newer framework.** The UI ignores unknown manifest fields, so an older `@strutvane/ui` against a versioned app would call `/api/customers` and get 404s. Before 1.0, the `@strutvane/ui` release that reads `resourceBase` raises its framework range, and the upgrade guide says so. A peer range only protects in one direction, so after 1.0 this needs capability negotiation in the manifest (for example the UI declaring what it understands) or a framework boot warning; that is left to the 1.0 compatibility work (doc 17 §8).
- The UI surfaces `Deprecation` on its own API calls only as a console warning in development; end users never see it.
- **Add-on screens are version-neutral.** RFC-0016 screen endpoints are absolute paths that a package serves at the base (`/api/_dashboards/sales`); the UI uses them as given and **never** adds `resourceBase` to them. Rewriting screen endpoints behind a path-changing proxy is an RFC-0016 follow-up, not part of this RFC.

### 7. OpenAPI: first on the v2 path (its own RFC), then one document per version

**Prerequisite, its own RFC and ADR (not decided here).** The v2 `Application` serves no OpenAPI document today. ADR-0011 (accepted) decided that routes are generated per resource with `@hono/zod-openapi` and documented from the same registry; the v2 `Application` does not register routes in that registry, so a v2 generator (reading the compiled route table, `ResourceController.resourceMetadata()` and form requests' Zod schemas, and reusing the pure parts of `src/openapi/document.ts`: the problem schema, the list-query parameters with `x-strutvane-serialization`, the `x-strutvane-*` extensions) changes ADR-0011's generation point. That needs a new ADR superseding that point, and an RFC for the endpoint and its rules. This RFC states only what that work must satisfy for versions to build on it:
- **Who may see the docs.** Doc 06 §5.5 today makes docs visible to *any identified caller* outside `local` when `docs` is on, and `docs: true` is the default. On the v2 path, with no `config/api.ts` and no `API_DOCS` in today's generated apps, that would hand every signed-in user, including low-privilege tenant users, the map of every resource, field and filter the day an app upgrades. So: **off outside `local` unless the app sets `API_DOCS=true`, and then only for callers the `viewApiDocs` ability allows** (Gate, deny by default; admins pass through the usual `before()`). Doc 06 §5.5 and ADR-0019's note on the config source change with it.
- **Paths must not collide.** `/openapi.json`, `/openapi/*` and `/docs`, `/docs/v<N>` (literal routes, so doc 18's `/docs/errors/<code>` stays free) join the framework paths the web UI never answers (`FRAMEWORK_PATHS` in `src/http/ui-paths.ts`, which already lists `/openapi.json`). If an app already has a web route at `/docs`, the framework skips its own page with a boot warning instead of failing with `duplicate_route`; the path is configurable in `config/api.ts`.
- **Package endpoints served by hooks are not in the route table** (auth answers through `http.onRequest`, handler `auth.identity`). Either the documents leave them out and say so, or the framework adds an `openapi.build` hook (like `manifest.build`) with its payload and a doc 17 §4 row. That choice belongs to the OpenAPI RFC (open question 8).
- OpenAPI stays at **3.1** (ADR-0011). 3.2.0 (September 2025) is out; moving is a separate decision.

**Per version (this RFC):**

| URL | Unversioned / legacy mode | Versioned mode |
|---|---|---|
| `/openapi.json`, `/docs` | the whole API | the UI's version (`uiApiVersion`) + version-neutral routes |
| `/openapi/v1.json`, `/docs/v1` | 404 | `v1` + version-neutral routes |

- Each document: `info.version` = the version name (or the app version in unversioned mode); `servers: [{ url: '/api' }]` (the literal base; paths carry the version segment, so version-neutral routes fit in the same document).
- A deprecated version's document sets `deprecated: true` on **every** operation (an OpenAPI 3.x field), adds `x-strutvane-deprecation: { deprecated, sunset, link }` under `info`, opens `info.description` with a notice, and documents the `Deprecation`, `Sunset` and `Link` response headers in `components.headers`, referenced from every operation.
- A retired version's document answers 410 like its path.
- The `/docs` page lists the versions as plain links (no script, ADR-0019), the deprecated ones marked.
- **Committed documents and clients:** `node strut api:docs` writes `.strutvane/openapi/api.json` in unversioned and legacy mode, and `.strutvane/openapi/<version>.json` per live version in versioned mode (ADR-0011's committed spec + CI drift check). `api:client --api-version=v1` generates one typed client per version; the UI's own client comes from the `uiApiVersion` document. Any change to an old version's contract then shows up as a diff in review, which is the cheap half of "did we break v1?". A breaking-change classifier is open question 6.

### 8. Migration story for existing apps

| App today (0.5) | What changes on upgrade | To add a version |
|---|---|---|
| **Default `/api`** (every new app since 2026-12-02) | Nothing | `node strut api:version v1` creates `routes/api/v1.ts` and prints the `apiVersions` lines for `bootstrap/app.ts` (it never edits that file: it is yours). Move routes (and the `resources.gen.ts` import) into it. To keep the old `/api/customers` URLs for existing clients, leave them in `routes/api.ts` and set `apiDeprecation` with a sunset date; both URL sets are served by the same controllers until then |
| **Legacy `/api/v1` prefix** (the 2026-11-30 demo choice, reverted on 2026-12-02 by #138) | **Breaking for this mode, said so in the changeset and the upgrade guide:** auth now follows `apiPrefix` through the token. With a matching `config/api.ts`, nothing moves. Without one, auth moves from `/api/auth` to `/api/v1/auth`, where the UI already looks for it (the bug in §Motivation 4); for one minor release `/api/auth/*` keeps answering with a **308** to the new path (method and body kept) and a warning in the log, so mobile apps and token clients get a release to move | Set `apiPrefix: '/api'`, move the routes into `apiVersions.v1`; resource URLs do not change; auth moves to `/api/auth`, so add a 308 from `/api/v1/auth/*` for existing clients (`api:version` prints it). `apiPrefix` ending in `/v<N>` together with `apiVersions` is a boot error (`api_version_in_prefix`) |
| **`Route.prefix('v1')` inside `routes/api.ts`** (#33) | Nothing; the routes keep working; the manifest still leaves them out, and boot now warns once (`api_versions_by_prefix`) pointing at `apiVersions` | Move each group into its own `apiVersions` file |

Only the legacy-prefix mode without a `config/api.ts` sees a change on upgrade, and it moves auth to the URL the UI already uses, with a 308 bridge. Every other 0.5 app keeps its route table and URLs.

### 9. Failure modes (named, fail closed)

Boot errors are `BootError`s that stop the app with a fix line. Only `api_version_retired` is an HTTP problem code.

| Situation | Result |
|---|---|
| Version key not `v1`–`v999` (`v0`, `v01`, `v1.5`, `V2`) | Boot error `invalid_api_version` |
| `deprecated` / `sunset` not `YYYY-MM-DD` or an ISO 8601 date-time with `Z`/offset; `sunset` earlier than `deprecated`; `sunset` without `deprecated` on a live version | Boot error `invalid_api_deprecation` (names the key, shows a valid example) |
| `link` not `https:` or root-relative, or containing control characters, spaces, `<`, `>` or `,` after URL parsing | Boot error `invalid_api_deprecation_link`. The value goes into a header, so it is validated, never escaped on the fly. (RFC 8288 allows a comma inside `<…>`; refusing it is stricter than needed, and simpler to get right) |
| `apiPrefix` ends in `/v<N>` and `apiVersions` is set | Boot error `api_version_in_prefix` |
| A neutral route, package route prefix or fallback could match inside a version path | Boot error `api_route_shadows_versions` |
| auth's base falls inside a version path, or `config/api.ts` `prefix`/`version` disagrees with the token | auth boot error naming both values |
| `uiApiVersion` unknown or retired / deprecated; every version deprecated | Boot error / warning / warning |
| A sunset already passed at boot on a version that still has routes | Warning `api_version_past_sunset` in every environment; requests answer 410 |
| A sunset within 30 days | Warning at boot and in `node strut about` |
| Request to an undeclared version (`/api/v9/…`) | The normal 404 `not_found` problem, identical to any unknown path, so it reveals nothing about which versions exist |
| Request under a retired version path (any path, any method) | 410 `api_version_retired` with `Sunset` and `Link`, before routing |
| Route cache built before `apiVersions` changed | The route-manifest hash includes each version's name and policy, so `route:cache` is invalidated (existing mechanism) |
| A route cannot be described in OpenAPI | Boot never fails for docs; the operation is listed with `x-strutvane-undocumented: true`, and `node strut api:docs` exits non-zero naming the route |

New codes get catalog messages with a fix line (RFC-0003) and a docs page (`/docs/errors/<code>`, doc 18).

### 10. Security considerations

- **Same protection in every version.** Versions are compiled with the `api` group, so `csrf`, `throttle:api`, auth middleware, policies (deny by default), field read rules and tenancy (RLS, ADR-0007) apply per request exactly as for unversioned routes. An opt-out is per route and visible in `route:list --security`, as today.
- **No version hopping for quota.** The `api` limiter key must not include the version, so moving between `/api/v1` and `/api/v2` shares one budget. Tested.
- **No fallback** between versions (§3): an old request is never answered by new code with different validation.
- **Retirement fails closed and runs first.** The version-path 410 stage sits before routing, CSRF, request hooks and handlers, and is keyed on the version path, so no literal route, package hook, fallback or unmatched path under a retired version can answer, and no session or token is even looked up. The one thing it lets through is a CORS preflight from an allowed origin (§5), which reaches no handler. `apiDeprecation` on the unversioned routes is matched-route scoped and runs after routing (§5). Boot refuses routes that would put a neutral endpoint inside a version path.
- **Header injection:** every header value comes from boot-validated config (`link`), from a parsed date, or from fixed text; nothing from the request is reflected.
- **Path tricks:** version paths are compared on the router's normalised path, the same `routerPath()` that `ctx.wantsJson()` uses since framework 0.5.7 (RFC-0027 §3.7.6); `/api/v1/../v2/…`, `/api/v1//x`, an encoded base (`/%61pi/v1/…`), `%2F` and `%2E` variants are covered by attack-style tests, and none reaches a retired version's handlers or slips past the 410 stage.
- **Information exposure:** an undeclared version is a plain 404; the version list and dates appear only in the OpenAPI documents, which are off outside `local` by default and then gated by `viewApiDocs` (§7). `Sunset` dates are public by design (RFC 8594 notes they may reveal plans), and appear only on the retiring version's own responses.
- **Caching:** path versions need no `Vary`; the existing `Vary: Origin` / `Cookie, Authorization` rules are unchanged.
- **Time:** dates without an offset are refused, so every server retires a version at the same instant; tests run under a non-UTC `TZ`.
- **Inventory (OWASP API9):** `route:list`, the boot warnings and the usage log keep every live version visible; tombstones keep the 410 after the code is gone.
- **Logs:** `actor.type` and `actor.id` only; no names, emails or bodies.

### 11. Alternatives

| Alternative | For | Against | Verdict |
|---|---|---|---|
| **URL path major versions `/api/v2`** | Laravel convention; visible in logs, proxies, `route:list`; no `Vary`; retirement decided from the path before routing; one OpenAPI document per prefix | URLs change between versions; clients must edit a base URL | **Chosen** |
| Header with a major (`API-Version: 2`, NestJS "Header") | Stable URLs | Needs `Vary` on every response (cache mix-ups if missed); invisible in access logs and browsers; default-version ambiguity when the header is missing | Not now; can be added as a second resolver later (open question 4) |
| Media type (`Accept: application/vnd.acme.v2+json`) | REST purists' choice | Same `Vary` problem; awkward for file downloads, CSV export, multipart uploads; poor tooling support | Rejected |
| Date versions in a header, per-account pinning, transform chain (Stripe) | One URL forever; very fine-grained evolution | A transform module per change, for ever; pinning needs per-client state; built for a single public API with a huge integrator base | Rejected for the framework; an app can still build it on a version-neutral route |
| Query parameter (`?api-version=2026-12-01`, Azure) | Simple to send | Easy to drop on redirects, pagination links and `Location` headers (Azure requires it on follow-up URLs for this reason); inconsistent in cache keys and logs | Rejected |
| No built-in versioning (Laravel: `Route::prefix` by hand) | Nothing to build | Leaves the gaps of §Motivation 4 and no deprecation signal; fails #138 "better than Laravel" | Rejected (still works, §8) |
| A separate deployment per version | Total isolation | Doubles infrastructure; a shared database still couples them; not a framework feature | Out of scope |
| Never version, evolve additively only (GraphQL style) | Simplest | Cannot express a real breaking change; B2B integrators then get silent behaviour changes | Rejected as the only tool; additive changes in place stay the default (§2) |
| Version-scoped auth (`/api/v2/auth`) | Each version self-contained | Sessions and tokens are shared anyway; auth's contract follows auth's semver; every new version would move sign-in URLs | Rejected (open question 5) |
| 410 and headers per matched route (instead of per version path) | Simpler to wire into the dispatcher | Unmatched paths, fallbacks, literal neutral routes and hook-served endpoints under a retired version escape it; CSRF and auth run before the 410 | Rejected (architecture review B2) |

### 12. Test plan

- **Unit:** config validation, one test per failure row in §9; date parsing for each accepted form, refusal of a date-time without an offset, and the same retirement instant under `TZ=UTC`, `TZ=Asia/Kolkata` and `TZ=America/Los_Angeles`; `Deprecation` serialisation (`@<integer seconds>`; the RFC 9745 example `@1688169599` round-trips); `Sunset` as IMF-fixdate; `Link` appended to an existing `Link`; `Access-Control-Expose-Headers` merged with app-configured `exposedHeaders` (no duplicates, nothing dropped) and absent without CORS; headers on 2xx, 304, 404, 4xx and 5xx under a deprecated version path; no headers on version-neutral and package endpoints; 410 one millisecond after the sunset and not one millisecond before (fake clock), for a matched route, an unmatched path, a fallback and every method; 410 without session lookup or CSRF check; a CORS preflight from an allowed origin under a retired path answered by CORS, and the real request's 410 carrying CORS headers with `Sunset` and `Link` exposed; `apiDeprecation`'s 410 after CSRF and hooks; tombstone entries answer 410 and compile no routes; no fallback from `v1` to `v2`; route-name prefixes and `locationHeader`; `ctx.apiVersion()`; `apiDeprecation` covers `routes/api.ts` and not package routes; the usage log is rate-limited, bounded (LRU) and holds only `actor.type` / `actor.id`.
- **Type-level:** `apiVersions` keys reject `'2'`, `'version2'` and non-string keys at compile time; a live entry requires `routes`; a tombstone requires `retired: true` and `sunset` and forbids `routes`; 0.5 `RoutingOptions` objects still compile.
- **Compatibility:** a current 0.5 fixture app (no versions) produces an identical route table, route-manifest hash and manifest JSON (except `generatedAt`) before and after; the legacy `/api/v1` fixture keeps its resource URLs, and its old `/api/auth/*` answers 308 with a warning.
- **Manifest:** `apiVersion` / `resourceBase` in all three modes; the `uiApiVersion` default (including "all deprecated"); resources under `{base}/{uiVersion}/` are collected and others are not.
- **Generators and CLI:** `migrate` links `resources.gen.ts` into the right file and prints the right URL in each mode; `api:version` output; `route:list --api-version`; the Phase A fixes (no `/api/v1` left in `inspect.ts`, `templates.ts`, `ui-paths.ts`).
- **OpenAPI (per version):** one document per live version; `deprecated: true` on every operation of a deprecated version; documented headers; version-neutral routes in every document; `servers` is the literal base; the visibility matrix (version × `APP_ENV` × `API_DOCS` × anonymous / identified without `viewApiDocs` / allowed); 410 for a retired version's document; HTML escaping of version names and links on `/docs`; committed `.strutvane/openapi/*.json` drift check; a web route at `/docs` produces a warning, not a boot failure.
- **Attack-style (doc 13 §14):** CRLF and `>`-injection attempts in `link` refused at boot; version hopping shares one rate-limit budget; path-normalisation variants (including `/%61pi/v1/…`) cannot reach a retired version or skip the 410 stage; a shadowing literal route or package prefix under a version path is refused at boot; an undeclared version's 404 is indistinguishable from any unknown path; fuzz the version-segment parser and the date parser.
- **Cross-package:** auth mounts at `${base}/auth` from the token, warns on an agreeing `config/api.ts`, stops on a disagreeing one, and refuses a base inside a version path; ui builds `/api/v2/customers` from `resourceBase` against the reference API (`packages/ui/src/testing/reference-api.ts`); skeleton end-to-end with two versions on SQLite and PostgreSQL; installer default unchanged apart from `config/api.ts` and `API_DOCS`.
- **Gate:** each repo's usual `npm run ci`, three green runs, coverage 90/90/85/90.

### 13. Build plan (placed at acceptance, 2026-12-28)

| Phase | What | Size *(estimate)* | Changes behaviour of current (0.5) apps? |
|---|---|---|---|
| A | One source for the base: `ApiRoutingToken`; auth reads it (agree → warn, disagree → stop; 308 bridge for legacy-prefix apps); framework-owned `config/api.ts` + `API_DOCS` in skeleton and installer; (the hard-coded `/api/v1` in `inspect.ts`, `templates.ts` and `ui-paths.ts` is already gone in 0.5.8); boot warning for `Route.prefix('v1')` resources; skeleton comment | small | Only legacy-prefix apps without `config/api.ts` (auth moves, with a 308 bridge) |
| B | The v2 OpenAPI generator, `/openapi.json` and `/docs` on `Application`, `api:docs`: **its own RFC + an ADR superseding ADR-0011's generation point** (§7 lists what it must satisfy). Needed before 1.0 anyway: doc 05 and doc 17 §7 already promise OpenAPI from the framework | medium (largest part) | No (adds endpoints, off outside `local` by default) |
| C | `apiVersions` (live + tombstones), `uiApiVersion`, `apiDeprecation`, the 410 stage, headers, CORS merge, manifest `resourceBase` and the ui reading it, per-version OpenAPI, `route:list`, `migrate` linking, `api:version`, the usage log | medium | No (opt-in) |
| later | `api:version --freeze` snapshots of generated resources (needs API resources, doc 20) and a breaking-change classifier for committed documents | — | No |

Decided at acceptance (open question 1): **Phase A in 0.6** (a minor, because it is breaking for legacy-prefix apps; it removes a real surprise: auth and the UI disagreeing on where auth lives); **Phase B before 1.0**, as its own RFC and ADR; **Phase C in 0.6 if capacity allows, otherwise 1.x**. Phase C is not in doc 21's "What 1.0 needs"; Phase B effectively is.

## Compatibility & migration

Covered in §8. Contract changes: `ResourceManifest.app.resourceBase?` (optional, additive, RFC-0001 amendment), `ApiRouting` / `ApiRoutingToken` (new contract type and token, RFC-0001 and doc 17 §3), `api_version_retired` in `PROBLEM_CODES` (RFC-0003), `RoutingOptions.apiVersions` / `uiApiVersion` / `apiDeprecation` (new optional members), `ctx.apiVersion()` (new method), the `viewApiDocs` ability (with the OpenAPI RFC).

**Docs to update with the Phase A and C code** (most still show the old `/api/v1`; the doc 00 example and the #33 pointer were updated at acceptance, and RFC-0024's reference to this RFC was corrected):
- doc 00 line 25 (`/api/v1/products`);
- doc 04 §8 "API versioning" row (per-field `since`/`deprecated`, `sv api:version v2`);
- doc 05: line 42 (drop "API versioning" as an installer extra), lines 12, 175, 249, 314–341, 400 (`/api/v1` → `/api`), plus an "API versions" section;
- doc 06 §5.2 (`links.next` example) and §5.5 (docs default and `viewApiDocs`, per-version documents);
- doc 07 endpoint table (lines ~146–164) and lines ~473–475 (`/api/v1/auth/*`);
- doc 08 line ~149 (`apiUrl` example; the UI reads `resourceBase`);
- doc 09 §5: `api:version` (this RFC's name, matching doc 09), `api:docs --api-version`, `api:client --api-version`;
- doc 12 API9 row (points here);
- doc 13 lines ~211–213 and ~268–277;
- doc 17: §3 rows for `ApiRoutingToken` (and the missing `SessionCookieToken`), §4 payload example `/api/v1/invoices/:id`, §6 row "auth | framework | `/api/v1/auth/*`", and a §4 row if the OpenAPI RFC adds `openapi.build`;
- RFC-0001 (manifest field, `ApiRouting`, and the contracts comment on `ResourceDescriptor.path`, "full path: `/api/v1/invoices`"), RFC-0004 (`/api/v1` mentions);
- ADR-0019: a follow-up note (or superseding ADR, with the OpenAPI RFC) for the docs config source;
- `spikes/CONSISTENCY-2026-11-15.md`: amend #33 ("opt-in through `Route.prefix`") to point at `apiVersions` and the new boot warning;
- the skeleton README and the docs site.

## Open questions (answered 2026-12-28)

Answered on 2026-12-28 by the coordinator on the project lead's delegation ("wherever you need my permission … I approve"), taking the RFC's own proposal for each, with question 1 re-targeted to the current release line (decision #161).

1. **0.4 or 0.5?**
   - **Decision:** neither is current any more: **Phase A in 0.6** (a minor, because it is breaking for legacy-prefix apps); **Phase B** its own RFC + ADR, **before 1.0**; **Phase C in 0.6 if capacity allows, else 1.x**. Why: framework 0.5.8 is live and 0.5.9 is in flight; a breaking change waits for the next minor.
2. **Enforce 410 at the sunset instant automatically?**
   - **Decision:** yes, with tombstones keeping the 410 after the code is deleted. Why: fails closed (OWASP API9), as GitHub does.
3. **Version names.**
   - **Decision:** majors only, `v1`–`v999`. Why: simplest to validate; dated versions are a different model (Stripe), rejected in §11.
4. **A header resolver later?**
   - **Decision:** not in this RFC; revisit when an app asks. Why: it needs `Vary` on every response and hides versions from logs.
5. **Auth placement in versioned apps.**
   - **Decision:** version-neutral at `/api/auth`. Why: sessions and tokens are shared; auth's contract follows auth's semver.
6. **Breaking-change check for committed OpenAPI documents.**
   - **Decision:** later, with `api:version --freeze`; the committed-document drift check (§7) covers review until then. Why: it needs a classifier this RFC does not specify.
7. **`config/api.ts` `prefix`/`version` in auth.**
   - **Decision:** deprecate in the release that adds the token, remove one minor later. Why: a disagreeing value already stops boot, so keeping them a release is safe and spares upgrades.
8. **Package endpoints in OpenAPI.**
   - **Decision:** left to the OpenAPI RFC (Phase B), with a recommendation for an `openapi.build` hook modelled on `manifest.build` (as RFC-0029 §7.2 suggests), so packages describe their own endpoints. Why: hook-answered endpoints are invisible to the route table.
9. **API docs visibility on the v2 path.**
   - **Decision:** off outside `local` unless `API_DOCS=true`, then only for callers the `viewApiDocs` ability allows (deny by default). Why: secure by default; "any identified caller" would hand every tenant user the API map on upgrade.

## Review log

`architecture-reviewer`, 2026-12-28 (at acceptance): CORS preflight under a retired path now reaches CORS (§5); `apiDeprecation`'s order stated (§5, §10); `ApiRoutingToken` in the root entry, the type in `/contracts` (§4); api-explorer and oauth-server listed as consumers (§4); build plan and "0.3" references re-targeted to 0.5/0.6 (§8, §12, §13); evidence re-checked against framework 0.5.8 and auth 0.5.7 (§Motivation 4); screens are version-neutral (§6); the usage-log dedupe is bounded (§5); path tests reuse `routerPath()` and cover an encoded base (§10, §12).


`architecture-reviewer`, 2026-12-06 (the reviewer could not run `git show origin/main`; it checked the code claims against the published framework 0.3.1, auth 0.3.0 and a generated 0.3 app, and found all of §Motivation 4 correct):
- **Blocking:** B1 Part B silently replaced ADR-0011's generation point and the docs config source → Part B is now its own RFC + ADR; `config/api.ts` stays framework-owned for `docs` (§4, §7). B2 410 and headers were per matched route, so literal neutral routes, fallbacks, unmatched paths and hook-served endpoints escaped them → a pre-routing stage and an outer header layer keyed on the version path, plus boot refusal of shadowing routes (§3, §5). B3 hook-served package endpoints (auth) are not in the route table → removed the claim; open question 8. B4 the docs default would expose the API map to every signed-in user of an upgraded app → off outside `local` unless `API_DOCS=true`, then `viewApiDocs` (§7, open question 9).
- **Should fix:** S1 time-zone-dependent dates (§2, §10, §12); S2 auth precedence (§4); S3 the legacy-prefix break is now called breaking, with a 308 bridge (§8); S4 the docs list; S5 the usage log (§5); S6 `migrate` linking and printing, `templates.ts` (§3, §13); S7 tombstones (§2, §5); S8 CORS merge (§5); S9 OpenAPI details (§7); S10 a minimal, frozen token with its doc 17 row (§4); S11 scope against the roadmap (§13); S12 UI never builds URLs from `apiVersion`, and the post-1.0 compatibility note (§6).
- **Nits:** `generatedAt`; the `uiApiVersion` default when all are deprecated; the comma in `link`; boot errors vs problem codes; per-field `since`/`deprecated` scoped out; dates in code are deliberate; the RFC index will conflict with RFC-0009's row on hub#16 (whoever merges second resolves it).

## Sources (all read 2026-12-06)

- RFC 9745, *The Deprecation HTTP Response Header Field*, Standards Track, March 2025: https://www.rfc-editor.org/rfc/rfc9745.html
- RFC 8594, *The Sunset HTTP Header Field*, Informational, May 2019: https://www.rfc-editor.org/rfc/rfc8594.html
- Laravel 13.x, Routing, "API Routes" (`install:api`, the `/api` prefix, `apiPrefix: 'api/admin'`): https://laravel.com/docs/13.x/routing
- NestJS, Versioning (URI default, header, media type, custom; no fallback, 404): https://docs.nestjs.com/techniques/versioning
- ASP.NET API Versioning, Version Policies (`Deprecation`, `Sunset`, `Link`; `api-supported-versions`): https://dotnet.github.io/aspnet-api-versioning/aspnet-core/version-policies.html
- Google AIP-185, API Versioning (major in the path, no minor/patch): https://google.aip.dev/185
- GitHub REST API versions (`X-GitHub-Api-Version`, 24 months, 410): https://docs.github.com/en/rest/about-the-rest-api/api-versions
- Stripe, Versioning (`Stripe-Version`, monthly and twice-yearly releases, current `2026-11-18.endive`): https://docs.stripe.com/api/versioning
- Stripe blog, Brandur Leach, *APIs as infrastructure: future-proofing Stripe with versioning*, 2017-08-05: https://stripe.com/blog/api-versioning
- Microsoft Azure REST API guidelines (`api-version` query parameter, `YYYY-MM-DD`): https://github.com/microsoft/api-guidelines/blob/vNext/azure/Guidelines.md
- OpenAPI Specification 3.2.0, September 2025 (release day given as 19 or 23 September by different sources): https://spec.openapis.org/oas/v3.2
- Framework code read for §Motivation 4: `strutvane-framework` `origin/main` edbfe6b (`src/foundation/application.ts`, `src/routing/router.ts`, `src/http/app/manifest.ts`, `src/http/app/context.ts`, `src/security/cors.ts`, `src/http/create-http-app.ts`, `src/http/ui-paths.ts`, `src/console/commands/inspect.ts`, `src/console/make/templates.ts`, `src/runtime/resource-generation.ts`); `strutvane-auth` `origin/main` 346b1d2 (`src/provider.ts`); `strutvane-ui` `origin/main` 8655abb (`src/core/endpoints.ts`); `strutvane-skeleton` `origin/main` efc35f3 (`template/bootstrap/app.ts`)
