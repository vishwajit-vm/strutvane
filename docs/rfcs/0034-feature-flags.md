# RFC-0034: `@strutvane/feature-flags` 0.1, typed flags per user, tenant or plan

- **Status:** Accepted (2026-12-28, delegated by the project lead). Accepted with the amendments of the architecture review folded in (decision #163); the implementation changes they need are listed in §16 and land in the package before 0.1.0 is released.
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/feature-flags` only. No framework change; the framework gaps it found are listed in §11. Its integration map (docs/17) rows were added with this RFC's acceptance (§10).
- **Blueprint:** hub package checklist item 31 ("typed flags per user, tenant or plan", phase 5, `docs/research/2026-11-14-package-checklist.md`); package catalogue `docs/research/2026-11-14-package-catalogue-v2.md` §31 (Laravel Pennant) and its F-table (F9 `FeatureFlags` capability token, F16 tenant-prefixed cache); `docs/18-v2-blueprint.md`. Deviations from the catalogue: RFC-0016 screens instead of an X5 panel; `make:feature` and the OpenFeature bridge deferred; two override tables instead of one `features` migration (§6).
- **Related:** ADR-0007 (tenancy and RLS), ADR-0008 (two-valued policy semantics), RFC-0003 (problem codes and message catalogs), RFC-0016 (admin screens from the manifest), RFC-0018 (settings: the two-table storage pattern this RFC reuses), RFC-0029 (framework extension points), integration map §2–6.

## 1. Summary

Laravel Pennant for Strutvane: "turn the new checkout on for 20% of users, for every team on the Enterprise plan, and for team Acme now; keep it off for everyone else." Flags are **declared in code** with a typed value (a boolean or one of a fixed list of variants) and a default. Operators **override** a flag per user, per tenant, per plan or globally; the overrides live in the database. A flag can also roll out to a **stable percentage** of users or tenants (the same user always gets the same answer, on every process and every platform), or be decided by a **resolver function** the app writes.

```ts
// app/features/index.ts (the installer writes an example)
import { defineFlag } from '@strutvane/feature-flags'

export const newCheckout = defineFlag('new-checkout', {
  description: 'The redesigned checkout',
  default: false,
  client: true,                              // the browser may read it
  rollout: { by: 'user', percent: 20 },      // stable 20% of users
})

export const checkoutTheme = defineFlag('checkout-theme', {
  variants: ['control', 'blue', 'green'],
  default: 'control',
  rollout: { by: 'tenant', weights: { blue: 25, green: 25 } },
})

export const betaReports = defineFlag('beta-reports', {
  default: false,
  resolve: ({ plan }) => (plan === 'enterprise' ? true : undefined),
})

export const flags = [newCheckout, checkoutTheme, betaReports]
```

```ts
import { Feature } from '@strutvane/feature-flags'

if (await Feature.active(newCheckout, { user: user.id, tenant })) { /* … */ }
const theme = await Feature.value(checkoutTheme, { tenant })        // 'control' | 'blue' | 'green'
const flagsForThisRequest = Feature.forRequest(ctx)                 // cached for the request
await Feature.activate(newCheckout, { scope: 'tenant', tenant })    // an override, from code
```

```text
GET    /api/_features                                → the caller's client-visible flags
GET    /api/_features/admin/flags                    → every flag (feature_flags.view)
PUT    /api/_features/admin/flags/new-checkout/overrides   {"scope":"tenant","value":true}  (feature_flags.update)
DELETE /api/_features/admin/flags/new-checkout/overrides?scope=tenant
node strut features:purge                            → remove overrides of flags no longer declared
```

Defaults that keep it safe: changing a flag is **denied by default** (no permission provider, no permission, no change); a tenant's admin can change **only flags declared `tenantOverridable: true`**, and only for its own tenant and its own users, never globally or per plan; a platform operator's **locked** global override beats every other source (the kill switch); the browser sees **only flags marked `client: true`**; every tenant override is stored in a tenant table with PostgreSQL **row-level security** (ADR-0007); every change emits a **domain event** so it can be audited.

## 2. Scope of 0.1

| In | How |
|---|---|
| typed flags: boolean, or one of 2–20 variants, with a default | `defineFlag(name, options)` (§3) |
| resolution scopes: user, tenant, plan, global | overrides in the database, most specific first (§4) |
| plans through a resolver function | `FeaturePlanResolverToken`, bound by the app (§4.2) |
| a resolver function per flag | `resolve(scope)` in the definition (§4) |
| deterministic percentage rollouts by user or tenant | SHA-256 buckets of 1/10,000 (§5) |
| a database store and an in-memory driver for tests | `store: 'database' \| 'memory'` (§6) |
| resolution cached per request | `Feature.forRequest(ctx)` / `Feature.for(scope)` views (§4.3) |
| `Feature.active(flag, scope)`, `Feature.value(flag, scope)` | the facade over the `FeatureFlagsToken` service (§3) |
| HTTP API for the browser: the caller's client-visible flags | `GET {path}` (§7.1) |
| admin HTTP API: list flags, list overrides, set and clear an override | under `{path}/admin`, permission-guarded (§7.2) |
| a policy-guarded admin screen through the ui manifest | two `table-timeline` screens (RFC-0016) (§8) |
| purge of stale flags | `node strut features:purge` and `purge()` (§9) |
| events when a flag changes | `feature_flags.changed`, `feature_flags.cleared`, `feature_flags.purged` on the event bus (§4.4) |
| installer | `node strut install:feature-flags` (§9) |

**Not in 0.1:** a toggle control in the ui (generic screens have no write actions yet, §11 gap 3: toggles go through the API); a flag-wide override history (the events carry it); an OpenFeature provider bridge (catalogue §31, later); `make:feature`; Pennant's "rich values" (arbitrary JSON per scope); per-scope rollouts by attributes other than user or tenant; listing tenant overrides from the platform context (§11 gap 6).

## 3. Flags in code

```ts
function defineFlag<const V extends readonly [string, string, ...string[]]>(
  name: string,
  options: VariantFlagOptions<V>,
): VariantFlag<V[number]>
function defineFlag(name: string, options: BooleanFlagOptions): BooleanFlag

interface BooleanFlagOptions {
  readonly default: boolean
  readonly description?: string        // ≤ 200 characters, plain text
  readonly client?: boolean            // default false: never served to the browser
  readonly tenantOverridable?: boolean // default false: no tenant or user overrides apply (§4)
  readonly rollout?: { readonly by: 'user' | 'tenant'; readonly percent: number; readonly salt?: string }
  readonly resolve?: (scope: ResolvedScope) => boolean | undefined | Promise<boolean | undefined>
}

interface VariantFlagOptions<V extends readonly string[]> {
  readonly variants: V                 // 2–20 names, ^[a-z][a-z0-9_-]{0,31}$, unique
  readonly default: V[number]
  readonly description?: string
  readonly client?: boolean
  readonly tenantOverridable?: boolean
  readonly rollout?: { readonly by: 'user' | 'tenant'; readonly weights: Partial<Record<V[number], number>>; readonly salt?: string }
  readonly resolve?: (scope: ResolvedScope) => V[number] | undefined | Promise<V[number] | undefined>
}

type FlagValueOf<F> = F extends Flag<infer V> ? V : never
```

- **Names** are `^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$`, at most 64 characters (they reach URLs, catalog keys and log fields; anything else is refused, never escaped). At most 500 flags per app.
- **Validation happens at definition time** (a wrong default, an unknown variant in `weights`, weights above 100%, a percent outside 0–100 or with more than two decimals throw `feature_flags_invalid_definition`) and again when the provider boots (two flags with one name stop the boot). A definition is deep-frozen.
- **Types follow the definition.** `Feature.value(checkoutTheme)` is `Promise<'control' | 'blue' | 'green'>`; `Feature.active()` accepts boolean flags only (a variant flag is a compile error: use `Feature.is(flag, 'blue', scope)`); `defineFlag('x', { default: 1 })` and a default outside the variants are compile errors (type-level tests).
- **By name:** `Feature.active('new-checkout', scope)` works for code that only has the name (templates, config). An undeclared name throws `feature_flags_unknown_flag`: a typo must surface in tests, not silently read "off". Its value type is `boolean | string`. (Typing by-name calls from the app's `flags` array, so a typo fails to compile, is a later improvement.)
- The service (`FeatureFlagsToken` → `FeatureFlags`) is what the facade calls: `value`, `active`, `is`, `for(scope)`, `forRequest(ctx)`, `set`, `forget`, `activate`, `deactivate`, `overrides`, `purge`, `definitions`. Like Pennant and like the ORM, **code is trusted**: the service checks input, not permissions. The HTTP API checks permissions.

## 4. Resolution

```ts
interface FeatureScope {
  readonly user?: string | number | null      // a user id (never an email)
  readonly tenant?: string | null             // a tenant id (UUID); default: currentTenant()
  readonly plan?: string | null               // default: the plan resolver's answer
}
```

The first source that gives a valid value wins:

| # | Source | Where it is stored |
|---|---|---|
| 0 | **locked** global override (platform only) | the global table (`locked = true`) |
| 1 | user override (only for `tenantOverridable` flags when tenancy is on) | tenancy on: the tenant table under the scope's tenant; off: the global table |
| 2 | tenant override (tenancy on, `tenantOverridable` flags only) | the tenant table |
| 3 | plan override | the global table |
| 4 | global override (not locked) | the global table |
| 5 | the definition's `resolve(scope)` | code |
| 6 | the rollout (§5) | code |
| 7 | the default | code |

- **Order and locks:** a `locked` global override (set only from a platform request, §7.2) wins over everything, so it is the kill switch. Otherwise the most specific override wins. With tenancy on, tenant and user overrides apply only to flags declared `tenantOverridable: true`; for any other flag, stored tenant-table rows are ignored (and shown as `stale` in the admin list), so a tenant admin can never lift a plan gate or a lock.
- **Why overrides beat the resolver:** a per-tenant override on an overridable flag is how support turns a beta on for one customer, and a global override is how an operator changes the default for everyone; both must win over code that decides from the plan.
- **A stored value that no longer fits** (a variant was removed, the flag became boolean) is ignored, logged by flag name only (`feature-flags: a stored override no longer fits its flag`), and resolution continues. The definition is the contract.
- **A resolver that throws, returns something else or takes longer than 250 ms** (the plan resolver's budget, §4.2) is skipped and logged by flag name and error name; it never decides.
- **Tenant guard (code too):** inside tenant A's context, a scope naming tenant B throws `feature_flags_tenant_mismatch` (crossing tenants is explicit: call inside `runWithTenant(B)`). Outside any tenant context, a scope's tenant is read inside `runWithTenant(scope.tenant)`.
- **Inputs are checked:** user ids `^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$`, tenant ids UUIDs (the framework's rule), plans `^[a-z][a-z0-9_-]{0,63}$` (and, when `config/feature-flags.ts` lists `plans`, one of them). An invalid scope value throws `feature_flags_validation_failed`.

### 4.1 Values and sources

`Feature.for(scope).explain(flag)` returns `{ value, source }` with `source` one of `user`, `tenant`, `plan`, `global`, `resolver`, `rollout`, `default`, so support can see why a user got a value (and the admin flag detail shows the definition, §7.2).

### 4.2 Plans

The plan is a fact of the app's billing, not of this package. The app binds a resolver:

```ts
// app/providers/features.provider.ts
app.container.value(FeaturePlanResolverToken, async ({ tenant }) => (await Team.find(tenant))?.plan)
```

It is called once per scope view (cached with it) when the scope has no `plan`. A resolver that throws, takes longer than 250 ms or answers anything but a valid plan name gives "no plan" (fail closed: plan overrides then don't apply) and is logged by error name.

### 4.3 Cached per request

A scope view (`Feature.for(scope)`) loads **every override that can apply to its scope in at most two queries** (one on the global table, one on the tenant table), resolves the plan once, and memoizes each flag's answer. `Feature.forRequest(ctx)` keeps one view per `HttpContext` (a `WeakMap`, gone with the request), built from `ctx.user`, the request's tenant and the plan resolver. Nothing is cached across requests in 0.1, so an override takes effect on the next request in every process (see §12 for the cost and the later cache). `Feature.active(flag, scope)` called without a view builds a fresh one each call (up to two queries per call): hot paths use `Feature.forRequest(ctx)` or one `Feature.for(scope)` view.

### 4.4 Events

After a write commits, the service emits on the framework's event bus (`EventBusToken`):

| Event | Payload (version 1) |
|---|---|
| `feature_flags.changed` | `{ eventId, flag, scope, scopeId, value, previous, locked, tenantId }` (`previous` is `null` when there was no override) |
| `feature_flags.cleared` | `{ eventId, flag, scope, scopeId, previous, tenantId }` |
| `feature_flags.purged` | `{ eventId, flags, removed, tenantId }` |

- One package namespace (`feature_flags.*`, like `comments.*` and `logs.*`), so the names never meet the framework's `<model>.*` events for an app model called `FeatureFlag`.
- `eventId` is a UUIDv7 so consumers can deduplicate once the outbox arrives. `tenantId` is always present (`null` for global-table writes). `actor` (id and type only) is added when the change came over HTTP. `scopeId` is `''` for global and tenant overrides, the plan name, or the user id (ids only, never names or emails).
- Setting the value an override already holds writes nothing new and emits nothing.
- A listener that throws is logged and never undoes the write. The bus is in-process and at-most-once today (the outbox is RFC-0006): a crash between commit and emit loses the event. So every change also writes one structured info log line through `LoggerToken` (flag, scope, scopeId, actor id, tenant id). An audit trail listens to these events (`@strutvane/activity-log` later).

## 5. Rollouts

```text
bucket = uint32( SHA-256( salt ‖ 0x00 ‖ by ‖ 0x00 ‖ key )[0..4] ) mod 10000
```

`salt` defaults to the flag name; `by` is `user` or `tenant`; `key` is the scope's user id or tenant id. A boolean flag is `true` when `bucket < percent × 100`; a variant flag walks its `weights` in the declared variant order and picks the first variant whose cumulative weight × 100 is above the bucket; the rest get the default.

- **Deterministic:** the same key gets the same bucket on every process, machine and Node version (SHA-256, no `Math.random`, no seeds from the clock).
- **Monotonic:** raising `percent` from 20 to 30 only adds users; nobody who had the feature loses it (property-tested). Thresholds are integer basis points (`Math.round(percent × 100)`). This holds for boolean percentages only: changing a variant flag's `weights` or its variant order moves users between variants.
- **Independent per flag:** the salt is the flag name, so the same 20% of users don't get every 20% flag. Changing the `salt` reshuffles a flag on purpose.
- **No key, no rollout:** a scope without the rollout's key (a guest for `by: 'user'`, no tenant for `by: 'tenant'`) gets the default.
- **Not secret:** anyone who knows a flag's salt and their own id can compute their bucket; rollouts are for gradual exposure, not for access control (documented).

## 6. Storage

Two internal tables, because the framework classifies every table as tenant-scoped or global (ADR-0007) and overrides have both kinds of owner (the RFC-0018 pattern):

- **`feature_flag_overrides`** (`{ internal: true }`, plus `global: true` with tenancy): `id` (a UUIDv7 string 36 from `IdGenerator`, as RFC-0018: it appears in URLs, and an auto-increment id would leak row volume across tenants), `flag` string 64, `scope_type` string 16 (`global` | `plan` | `user`), `scope_id` string 128 (`''` for global), `value` string 64 (`true` / `false` or a variant), `locked` boolean (default `false`; `true` only on a global row), timestamps; `flag` and `scope_id` compare exactly (binary collation on MySQL/MariaDB, so user ids `Ab1` and `ab1` never share an override); unique `(flag, scope_type, scope_id)`; index `(scope_type, scope_id)`. With tenancy on, it holds only global and plan overrides. Index names are explicit (`ff_overrides_*`, `tenant_ff_overrides_*`): the conventional names of the tenant table pass PostgreSQL's 63-character limit.
- **`tenant_feature_flag_overrides`** (with tenancy only; `t.tenant()` + `{ internal: true }`, so the framework adds the RESTRICTIVE, forced RLS policy on PostgreSQL and makes the unique index `(tenant, flag, scope_type, scope_id)`): the same columns (without `locked`), `scope_type` `tenant` | `user`.
- Both are written only through this package (never routed by the generated CRUD API, never in the manifest's resources).
- **Writes are upserts:** read the row, update it, or insert it in its own savepoint; a lost race on the unique index re-reads and updates (idempotent: setting the same value twice is one row and one `changed` event, §4.4).
- **The memory store** (`store: 'memory'`, for tests and `APP_ENV=testing`) keeps the same rows in a process-local map keyed by tenant, with the same uniqueness and the same tenant guard. It is refused unless `APP_ENV` is `testing`, `local` or `development` (boot error; each matched exactly against the framework's `APP_ENV` value): elsewhere a toggle would change one process only and vanish on restart.

## 7. HTTP API

Mounted with `app.addRoutes` under `path` (default `/api/_features`, last segment starting with `_` so it never meets a resource route) in the `api` group (CSRF on unsafe methods, the app's rate limit, the framework's body limit). Every answer is `Cache-Control: no-store` with defensive headers; errors are RFC 9457 problems with stable codes (§7.3). Query strings are parsed strictly: an unknown parameter, a repeated one or a malformed value is `400 feature_flags_invalid_query`.

### 7.1 For the browser

`GET {path}` → `{ "data": { "new-checkout": true, "checkout-theme": "blue" } }`, the caller's resolved values of the flags declared `client: true`, and nothing else. The scope comes from the request only: the signed-in user's id, the request's tenant, the plan resolver. No query parameters. Guests get `401` unless `clientGuests: true` (then they get the global scope: no user, no tenant, no plan, even on a tenant's host, so a signed-out visitor never sees a tenant's overrides or, through plan-based flags, its plan). A signed-in user whose id has a shape user overrides can't hold (§4) is answered without a user (logged at most once a minute, without the id itself) instead of failing every request. No permission is needed: these are the caller's own flags.

### 7.2 For operators

| Route | Needs | Answers |
|---|---|---|
| `GET {path}/admin/flags?q=&cursor=&limit=` | `feature_flags.view` | `ListResult` of flag rows: `{ name, kind, variants, default, description, client, tenantOverridable, rollout, resolver, updatedAt }` (`updatedAt`: the newest override of that flag in the caller's context, else the boot time, so RFC-0016's `timeField` always holds a time; sorted by name; `q` is a name prefix; `cursor` the last name) |
| `GET {path}/admin/flags/{flag}` | `feature_flags.view` | one flag row |
| `GET {path}/admin/overrides?flag=&scope=&cursor=&limit=` | `feature_flags.view` | `ListResult` of the overrides **in the caller's context**, newest first: `{ id, flag, scope, scopeId, value, stale, createdAt, updatedAt }` (`scopeId` is `null` for global and tenant overrides; `stale` marks an override whose flag is no longer declared or whose value no longer fits, shown as stored) |
| `GET {path}/admin/overrides/{id}` | `feature_flags.view` | one override |
| `PUT {path}/admin/flags/{flag}/overrides` `{ scope, id?, value, locked? }` | `feature_flags.update` | `200 { data: override }` (`locked` only with `scope: 'global'`) |
| `DELETE {path}/admin/flags/{flag}/overrides?scope=&id=` | `feature_flags.update` | `204` (also when there was nothing to clear: idempotent) |

**Who may do what (deny by default):**

1. No actor → `401`. No `PermissionProvider` bound → every admin check denies (one boot warning in every environment, `local` included).
2. The permission comes first, so a caller without it can't tell an existing flag from a missing one (`403`). `PUT` and `DELETE` check only the *shape* of the body or query first (so the check can see the scope; a malformed one is `422`/`400`, which reveals nothing about flags). A provider that throws, answers anything but `{ allowed: true }`, or takes longer than 2 s is a refusal. The check is `can(actor, 'feature_flags.view' | 'feature_flags.update', undefined, { flag, scope })` (on `GET /admin/overrides` the well-formed `flag` / `scope` filters), so a provider that reads the context can limit it per flag or scope. `@strutvane/auth` 0.5's provider ignores the context (gap 10). Grant both permissions by exact name: a platform role with a resource wildcard (`*.view`, `*.update`, `*`) would reach them, and a global override switches a feature for every tenant. So when auth is present the installer adds `feature_flags` to `wildcardExclude` in `config/auth.ts` and grants no role either permission; the app grants exact names (for example to `admin` with `scope: 'global'`), the pattern auth uses for `user.*`. The names are configurable (`permissions: { view, update }`); they are two-part `<resource>.<action>`, the only shape auth's role maps grant.
3. **Context decides the scopes:**
   - a **platform** request (no request tenant, and an actor not bound to a tenant) may set and clear `global` (locked or not) and `plan` overrides, and `user` overrides when tenancy is off;
   - a **tenant** request may set and clear only `tenant` (its own: an `id` is refused) and `user` overrides, stored under the request's tenant, and only on flags declared `tenantOverridable: true` (any other flag is `403 feature_flags_forbidden`);
   - anything else is `403 feature_flags_forbidden` (a tenant admin can never change a flag for every tenant or for a plan).
   - A request by an actor bound to a tenant that resolved no tenant is `403 feature_flags_tenant_required`; a tenant request whose actor is stamped with another tenant is `403 feature_flags_forbidden` (defence in depth: the app's request hook sets the tenant).
4. Lists and details show only the caller's context: a tenant request sees its own tenant's overrides (ORM scope + RLS), a platform request sees the global table. An override id from another tenant is the same `404` as a missing one.
5. A value must fit the flag (`true`/`false` for a boolean flag, one of its variants otherwise), a user id and plan must match their patterns (§4), the body may hold only `scope`, `id`, `value` and `locked` (a boolean, `global` scope only), and the flag must be declared; every issue is reported at once (`422 feature_flags_validation_failed`, RFC-0003).

### 7.3 Problem codes

| Code | Status | When |
|---|---|---|
| `feature_flags_invalid_query` | 400 | an unknown, repeated or malformed query parameter |
| `feature_flags_unauthenticated` | 401 | no actor (and, on `GET {path}`, `clientGuests` off) |
| `feature_flags_forbidden` | 403 | no permission, or a scope the context may not change |
| `feature_flags_tenant_required` | 403 | a tenant-bound actor without a request tenant (tenancy on) |
| `feature_flags_not_found` | 404 | an undeclared flag, a missing or foreign override |
| `feature_flags_validation_failed` | 422 | a body or value the flag refuses (every issue) |
| `feature_flags_unavailable` | 503 | the tables are missing (migration not run) or the store failed; logged by error name only |
| `feature_flags_invalid_config`, `feature_flags_invalid_definition`, `feature_flags_not_installed`, `feature_flags_unknown_flag`, `feature_flags_tenant_mismatch` | 500 | boot and code errors (never answered for a client's input; a client gets the framework's generic 500 problem, and the specific code is only logged) |

Titles, hints and issue messages come from a fixed catalog; they never echo input, SQL or stack traces.

## 8. Admin screens (through the ui manifest only)

The provider registers two RFC-0016 screens with `ScreenRegistryToken` in `boot()` (skipped with a debug line on a framework without the token), labels from the `feature-flags.*` message catalog:

- **`feature-flags`** (`table-timeline`, path `/feature-flags`, nav group "Settings", icon `flag`): the flags list (`GET {path}/admin/flags`), columns name, kind, default, client; a detail panel (`GET {path}/admin/flags/{name}`) with the description, variants and rollout; a row link "Overrides" to the second screen filtered by the flag.
- **`feature-flags.overrides`** (`table-timeline`, path `/feature-flags/overrides`): the overrides in the caller's context, newest first, tabs per scope, filters `flag` (text: an enum filter allows at most 100 options, and an app may declare 500 flags) and `scope` (enum).
- Both: `audience: 'any'`, `permission: feature_flags.view` (the framework checks it per actor through the `PermissionProvider`; a guest never sees them). The API checks every request itself; the screens only describe it.
- **Toggling** is the `PUT`/`DELETE` API in 0.1: the generic screen types are read-only (§11 gap 3).

## 9. Purge, provider and installer

- **Purge:** `node strut features:purge [--flag=<name>]…` removes overrides of flags that are no longer declared (or of the named flags, declared or not) from the global table, and, with tenancy on, from the tenant table of the tenant given with `--tenant=<id>`. With tenancy on, `--tenant` is required until `TenantDirectory` ships (§11 gap 6, the docs/17 `TenantDirectory` rule), so the command behaves the same on every engine: without it the command refuses and names the flag, instead of seeing no tenant on PostgreSQL (forced RLS) and every tenant elsewhere. It prints the counts and emits `feature_flags.purged`. Stale rows are harmless before a purge: resolution ignores overrides of undeclared flags.
- **Provider** (`@strutvane/feature-flags/provider`): reads `config/feature-flags.ts` (unknown keys and invalid values stop the boot, naming the setting), takes the flags from `FeatureDefinitionsToken` in `boot()` (bound by the app's provider, so provider order doesn't matter), binds `FeatureFlagsToken`, mounts the routes, registers the screens, the message catalog and the `features:purge` command. Missing tables: one warning per table at boot naming the fix; requests that need them answer `503`; the rest of the app is unaffected.
- **Installer** (`node strut install:feature-flags`): writes `config/feature-flags.ts`, `app/features/index.ts` (one example flag), `app/providers/features.provider.ts` (binds the flags, with a commented plan resolver), the migration (the tenant table only when the app has tenancy: `--tenancy` / `--no-tenancy`, else `config/tenancy.ts` saying `enabled: true`), `FEATURE_FLAGS_STORE=database` in `.env` and `.env.example`, and lists both providers in `bootstrap/providers.ts` and the config in `config/index.ts`. When auth is present it adds `feature_flags` to `wildcardExclude` in `config/auth.ts` (§7.2). It refuses, naming the table, when an app table already uses one of its table names (as RFC-0018 decided for settings). Every step is idempotent and order-independent; uninstall removes the provider and config entries and the env key, and keeps the files, migrations and tables.

Config (`config/feature-flags.ts`, every value has a safe default):

| Key | Default | Meaning |
|---|---|---|
| `store` | `env.string('FEATURE_FLAGS_STORE', 'database')` | `database` or `memory` |
| `path` | `/api/_features` | where the API is served |
| `routes` | `true` | serve the API |
| `screens` | `true` | register the admin screens |
| `clientGuests` | `false` | let guests read client flags (global scope) |
| `plans` | `null` | allowed plan names (`null`: any valid name) |
| `permissions` | `{ view: 'feature_flags.view', update: 'feature_flags.update' }` | the permission names |

## 10. Connections used (integration map §2; no new mechanism)

| # | Mechanism | Use |
|---|---|---|
| 1 | Contracts | `Actor`, `PermissionProvider`, `ListResult`, `ValidationIssue`, `ScreenRegistration`, `TableTimelineScreen` |
| 2 | Container tokens | consumed: `PermissionProviderToken`, `ScreenRegistryToken`, `EventBusToken`, `LoggerToken`, `ClockToken`, `IdGeneratorToken`; provided: `FeatureFlagsToken` (the service; the catalogue's F9 `FeatureFlags` capability, owned by this package until the framework defines the contract), `FeatureDefinitionsToken` and `FeaturePlanResolverToken` (bound by the app) |
| 4 | Domain events | `feature_flags.changed`, `feature_flags.cleared`, `feature_flags.purged` (§4.4) |
| 5 | package.json contributions | `strutvane.installer` (`install:feature-flags`) and `strutvane.commands` (`features:purge`). The migration is copied into the app by the installer, not shipped through `strutvane.migrations` |
| 6 | HTTP + manifest | the JSON API (`app.addRoutes`) and the two screens in the manifest's `screens` member |

**`FeatureFlagsToken` is for app code only.** Add-ons never import each other (ECOSYSTEM §4.1), and the token lives in this package, so no other add-on can consume it until it becomes a framework capability (a `FeatureFlags` interface in `/contracts` and a token in `/core`, catalogue F9, gap 1). Likewise a billing add-on can't bind `FeaturePlanResolverToken` until it is a framework token.

Docs/17 rows added with this RFC's acceptance: §3 `FeatureFlagsToken` (app code only), `FeatureDefinitionsToken` / `FeaturePlanResolverToken` (bound by the app), feature-flags as a user of `PermissionProvider` and `ScreenRegistry`; §5 the three events; §6 the installer rows (framework, auth, ui); §7 a scenario row.

## 11. Framework gaps found (0.5.8)

| # | Gap | Effect on 0.1 | Proposed seam |
|---|---|---|---|
| 1 | No `FeatureFlags` capability contract (catalogue F9 calls it "existing"; framework 0.5.8 has none) | the package owns `FeatureFlagsToken`; another package can only find it by importing this one (not allowed), so none can read flags yet | a `FeatureFlags` interface in `/contracts` and a token in `/core` (RFC-0029 follow-up) |
| 2 | No request-scoped context for add-ons (no request store a package can read outside a handler) | per-request caching needs `Feature.forRequest(ctx)` (a `WeakMap` on the context); `Feature.active(flag, scope)` without a view loads overrides each call | a request store (`ctx.store` / ALS) the framework enters per request |
| 3 | Generic screens are read-only (RFC-0016 `table-timeline` / `widget-grid` have no actions or forms) | no toggle in the ui; toggles go through the API | a screen action descriptor (method, endpoint, body template, permission) |
| 4 | `table-timeline` requires a `timeField`; a definitions list has no time | flag rows carry the newest override's time, else the boot time (§7.2) | a plain `table` screen type, or an optional `timeField` |
| 5 | The ORM builder has no bulk delete and the tables need the untyped `Model(table)` cast (as tags and settings) | purge deletes row by row in batches of 500; one audited cast in `src/orm.ts` | `Builder.delete()`; models for package tables (RFC-0029 §6, gap 5) |
| 6 | No `TenantDirectory` in 0.5.8 (RFC-0029 §8, accepted, not released) | a platform operator can't list or purge tenant overrides across tenants; `features:purge` needs `--tenant` on PostgreSQL | `TenantDirectory` from RFC-0029 |
| 7 | Two `TenantRequiredError` classes (RFC-0029 §3, not released) | matched by name and code | one exported error |
| 8 | The installer can't ask whether tenancy is on (RFC-0018 gap 3) | `config/tenancy.ts` is read as text | an `InstallContext.app` view |
| 9 | No tenant-prefixed, tagged cache (catalogue F16) | no cross-request cache in 0.1 (§4.3) | F16 |
| 10 | `@strutvane/auth`'s `PermissionProvider.can` drops the `context` argument | per-flag or per-scope grants work only with a custom provider | auth forwards `context` to policies / role rules |

## 12. Failure scenarios

| Scenario | Behaviour |
|---|---|
| Invalid `config/feature-flags.ts` | the boot fails, naming the setting |
| A flag defined twice, or an invalid definition | the boot fails naming the flag (`feature_flags_invalid_definition`) |
| `store: 'memory'` in production | the boot fails (overrides would vanish on restart) |
| No flags bound | one warning at boot; `GET {path}` answers `{ data: {} }` |
| Tables missing (migration not run) | one warning per table at boot; reads fall back to code (resolver, rollout, default) and log at most once a minute; admin requests answer `503` |
| The database fails during a read | the flag's declared `default` only (never a resolver, a rollout or a guessed override, so a flag killed by a global override can't come back for its rollout cohort), logged by error name at most once a minute |
| The database fails during a write | `503 feature_flags_unavailable`; nothing is emitted |
| Two writers set one override at once | the unique index decides; the loser re-reads and updates (last write wins; both emit `changed`) |
| The plan resolver throws or hangs | no plan for that view (250 ms budget), logged |
| A flag's resolver throws or takes longer than 250 ms | skipped, logged; resolution continues |
| A stored value no longer fits the flag | ignored, logged; resolution continues |
| An event listener throws | logged; the write stands |
| No `PermissionProvider` | every admin request is `403`; boot warning |

## 13. Threat model

| Threat | Mitigation | Tested by |
|---|---|---|
| **Cross-tenant override read or write** | tenant overrides live in a `t.tenant()` table: the ORM scope on every statement, RESTRICTIVE forced RLS on PostgreSQL, the tenant taken from the request or `currentTenant()` only, never from a body or URL; a foreign id is the same 404 | `test/http.test.ts` (tenancy), `test/rls.test.ts` (PGlite, non-owner role, a statement without its condition) |
| **A tenant admin changes a flag for everyone** (global or plan overrides) | platform scopes only from a platform request with an actor not bound to a tenant | `test/http.test.ts` ("context") |
| **A tenant admin lifts a plan gate or a platform kill switch for its own tenant** | tenant and user overrides apply only to flags declared `tenantOverridable: true` (writes refused, stored rows ignored otherwise); a `locked` global override wins over every source | `test/http.test.ts`, `test/service.test.ts` |
| **Role wildcards reach the admin permissions** | the installer adds `feature_flags` to auth's `wildcardExclude` and grants nothing | `test/installer.test.ts` |
| **Two user ids that differ only by case share an override** (MySQL/MariaDB collation) | exact comparison on `flag` and `scope_id` | the store contract on MySQL (§14) |
| **Toggling without permission** | `feature_flags.update` through the `PermissionProvider`; no provider, an error or any decision but `allowed: true` denies; permission checked before the flag is looked up | `test/http.test.ts` ("deny by default"), `test/access.test.ts` |
| **Server-only flags leak to the browser** | `GET {path}` serializes only `client: true` flags; the admin API needs `feature_flags.view`; screens need the same permission | `test/http.test.ts` ("client flags") |
| **Enumeration** (which flags exist, which overrides exist, which tenants or users have them) | permission before lookup (403 for every flag name), the same 404 for undeclared flags and missing or foreign overrides, lists show only the caller's context | `test/http.test.ts` |
| **Injection** (SQL in flag names, scope ids, variants; path traversal) | strict patterns for every name and id, refused never escaped; values reach SQL only as bound parameters through the ORM | `test/units.test.ts` (fuzzed parsers), `test/http.test.ts` ("attack-style") |
| **Mass assignment / prototype pollution** (`tenant_id`, `__proto__` in bodies) | exact key list per body (`scope`, `id`, `value`), the framework's safe JSON parser, outputs built fresh | `test/http.test.ts` |
| **Oversized input** | ids ≤ 128, plans ≤ 64, names ≤ 64, limit ≤ 100, the framework's body limit | `test/http.test.ts` |
| **Rollout manipulation** (a user picks an id to land in a rollout) | rollouts are not access control (§5); ids come from the identity layer, not from the client | documented |
| **Stale grants** (a revoked override still applied) | no cross-request cache in 0.1; the next request reads the database | `test/service.test.ts` |
| **Unaudited changes** | every change emits an event with the actor stamp (at-most-once until the RFC-0006 outbox) plus a structured info log line per change; logs carry flag names and ids only | `test/service.test.ts` ("events") |

## 14. Test plan

Unit and property tests for definitions, rollouts (determinism, monotonic percent, distribution within ±2% over 20,000 ids), scopes and resolution order; the store contract run against the memory store, SQLite (`node:sqlite`) and PGlite through the framework's real migration sandbox; RLS as a non-owner runtime role on PGlite; the HTTP API on a booted `Application` (deny by default, context rules, client flags, enumeration, attack-style bodies and queries); screens in the real manifest; the installer through the framework's installer kit (idempotence, tenancy detection, uninstall); `features:purge`; type-level tests (variant types, misuse fails to compile). Coverage 90/90/85/90. MySQL 8.4 is a tier-2 engine (D10): the store contract runs on it before 0.1.0 (exact-match `scope_id`, §6), or the 0.1 README marks MySQL unsupported until it does; server PostgreSQL runs are a follow-up (the ORM and migrations are the framework's).

## 15. Open questions (decided at acceptance, 2026-12-28)

1. **An undeclared flag name in code:** throw (`feature_flags_unknown_flag`) or read `false`? *Recommended: throw* (typos surface in tests; the HTTP API never takes names from code).
   - **Decision:** throw. **Why:** it fails closed and a typo surfaces in tests instead of silently reading "off"; typing by-name calls from the app's `flags` array is a later improvement.
2. **User overrides with tenancy on:** per tenant (a user's beta in workspace A only) or across tenants? *Recommended: per tenant* (stored with RLS; a cross-tenant user override would need a global table row that a tenant admin could not see or change).
   - **Decision:** per tenant, and only on `tenantOverridable` flags (§4). **Why:** the row stays under the tenant's RLS policy, and a cross-tenant row would be invisible to the tenant admin who is responsible for it.
3. **Should `GET {path}` work for guests by default?** *Recommended: no* (`clientGuests: false`); a public landing page that needs flags opts in.
   - **Decision:** no (`clientGuests: false`). **Why:** deny by default; a guest that opts in gets only the global scope, never a tenant's overrides or plan.
4. **Should a platform operator see tenant overrides?** *Recommended: not in 0.1* (needs `TenantDirectory`, gap 6, and an audit event for cross-tenant reads).
   - **Decision:** not in 0.1. **Why:** it needs `TenantDirectory` and an audited cross-tenant read. It is acceptable only because the platform keeps control without seeing them: tenant overrides apply only to `tenantOverridable` flags, and a `locked` global override beats them (§4).
5. **A cross-request cache:** add one now with a short TTL, or wait for F16? *Recommended: wait*: two indexed queries per request view are cheap, and a cache reintroduces stale revocations.
   - **Decision:** wait for F16. **Why:** two indexed queries per request view are cheap, and a cache would let a revoked override keep applying.
6. **Event names:** `feature_flag.changed` / `feature_flag.cleared` follow `resource.pastTenseVerb`. *Recommended: keep*, with payload version 1.
   - **Decision:** rename to `feature_flags.changed` / `feature_flags.cleared` / `feature_flags.purged`, payload version 1 with `eventId` and an always-present `tenantId` (§4.4). **Why:** one package namespace like `comments.*` and `logs.*`, clear of the framework's `<model>.*` events; the architecture review found the recommended default unsound.

## 16. Follow-ups

**Package (strutvane-feature-flags#1, before 0.1.0 is released).** The acceptance amended this RFC; the implementation adopts each amendment with its tests:

1. `tenantOverridable` per flag (default `false`): tenant-context writes of `tenant` / `user` scope on any other flag answer `403 feature_flags_forbidden`, and resolution ignores tenant-table rows for such flags (§4, §7.2).
2. `locked` global overrides: a `locked` column, set only from a platform request, resolved above every other source (§4, §6, §7.2).
3. A store read error resolves to the declared default only (§12).
4. The installer, when auth is present, adds `feature_flags` to `wildcardExclude` and grants nothing; it refuses a table-name clash (§9).
5. Exact comparison of `flag` and `scope_id` on MySQL/MariaDB, and the store contract run on MySQL, or the README marks MySQL unsupported for 0.1 (§6, §14).
6. Per-flag `resolve()` gets the 250 ms budget (§4, §12).
7. `features:purge` requires `--tenant` with tenancy on (§9).
8. Override ids are UUIDv7 from `IdGenerator` (string 36) instead of `t.id()` integers; `IdGeneratorToken` joins the consumed tokens (§6).
9. Events renamed to `feature_flags.*`, with `eventId`, `tenantId` always and on `purged`, no emit when the value is unchanged, and one info log line per change (§4.4).
10. Flag rows carry `updatedAt` from the newest override (or the boot time), so the `table-timeline` screen always has a time (§7.2, §8).
11. Rollout thresholds in integer basis points (§5); the invalid-user-id log line carries no id (§7.1).

**Framework and other packages:** the gaps in §11 (a `FeatureFlags` capability in `/contracts` + `/core`, a request store, screen actions, an optional `timeField`, `Builder.delete()`, `TenantDirectory`, one `TenantRequiredError`, an installer view of the app, F16, auth forwarding the permission `context`). Each needs its own issue or RFC; none blocks 0.1.

**Hub backlog:** docs/17 still lacks the own-token and event rows that the accepted settings, tags, comments and activity-log RFCs describe; add them in a docs/17 pass.
