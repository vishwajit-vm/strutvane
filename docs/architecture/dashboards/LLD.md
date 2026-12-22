# Dashboards: Low-Level Design

> **npm:** `@strutvane/dashboards` · **Version read:** 0.2.1 · **Code read from:** repo `strutvane-dashboards`, `main` snapshot · **Laravel equivalent:** Filament widgets / Nova metrics · **Status:** released as plain 0.x on npm (per its README) · **See also:** [HLD](HLD.md), [ecosystem overview](../README.md)

## 1. Source layout

```text
src/
  index.ts                 # browser-safe exports: wire types, messages, period math (entry ".")
  provider.ts              # createDashboardsProvider, config reading, boot checks (entry "./provider")
  screens.ts               # widget-grid screen per dashboard (RFC-0016)
  installer.ts             # devkit installer and file templates (entry "./installer")
  commands.ts              # node strut make:dashboard (entry "./commands")
  install/patch.ts         # edits of providers.ts and config/index.ts
  server/
    index.ts               # entry "./server"
    define.ts              # defineDashboard, stat, trend, table, resolveWidget
    columns.ts             # which columns a widget may use
    engine.ts              # computes widget data
    numbers.ts             # exact sums for decimals and bigints
    policy.ts              # the model policy as filter, readable fields, per-row view
    handler.ts             # the three endpoints, access, cache, logging
    limiter.ts             # rate limit, concurrency, time limit, coalescing
    problems.ts            # DashboardsProblem and RFC 9457 responses
    report.ts              # framed boot report (the one allowed console use)
  shared/
    contract.ts            # wire format (version 1)
    messages.ts            # dashboards.* catalog
    period.ts              # periods, buckets, windows (UTC)
test/
  define, commands, provider, installer, screens, users, shared, example, content-stub
  server/                  # engine, handler, hardening, isolation, policy, security, problems, posts
  integration/posts.test.ts   # real database servers
  support/                 # fixtures
  types.test-d.ts
```

## 2. Public API

### 2.1 `@strutvane/dashboards` (safe for the browser)

| Export | Meaning |
|---|---|
| `WIRE_VERSION` (1), `DEFAULT_BASE_PATH` (`/api/_dashboards`) | wire constants |
| `parsePeriod`, `statWindow`, `previousWindow`, `trendWindow`, `startOfBucket`, `bucketStarts`, `MAX_BUCKETS` | period math |
| `DASHBOARDS_MESSAGES_EN`, `formatMessage` | catalog |
| types `DashboardList`, `DashboardView`, `DashboardSummary`, `WidgetSummary`, `WidgetData`, `StatData`, `TrendData`, `TrendPoint`, `TableData`, `TableRow`, `WindowInfo`, `ValueFormat`, `WidgetKind`, `WidgetDisplay`, `TrendChart`, `AggregateFn`, `BucketInterval`, `PeriodSpec`, `Period`, `TimeWindow`, `MessageCatalog` | wire and helper types |

### 2.2 `@strutvane/dashboards/server`

| Export | Signature |
|---|---|
| `defineDashboard(def)` | `Dashboard` (frozen) |
| `stat(def)`, `trend(def)`, `table(def)` | `Widget` |
| `count()`, `sum(c)`, `avg(c)`, `min(c)`, `max(c)` | `Aggregate` |
| `checkDashboards(list)` | throws on duplicate names |
| `resolveWidget(widget, { tenancy })` | `ResolvedWidget` or throws `DashboardsDefinitionError` |
| `widgetColumns(model)` | map of usable columns |
| `computeWidget(dashboard, resolved, period, scope)` | `Promise<WidgetData>` |
| `createDashboardsHandler(options)` | `DashboardsHandler { basePath, matches, fetch }` |
| `DashboardsDefinitionError`, `DashboardsProblem`, `DASHBOARDS_PROBLEM_CODES` | errors |
| `DEFAULT_MAX_ROWS` 20000, `PER_BUCKET_COUNT_LIMIT` 62, `DEFAULT_CACHE_TTL` 60, `DEFAULT_RATE_LIMIT` 120, `DEFAULT_MAX_CONCURRENT` 4, `DEFAULT_TIMEOUT_MS` 10000 | limits |

### 2.3 `/provider`, `/installer`, `/commands`

| Export | Meaning |
|---|---|
| `createDashboardsProvider({ dashboards? })`, default provider | `Provider` named `@strutvane/dashboards` |
| `DashboardsToken` | `token('strutvane.dashboards.dashboards')` |
| `CONFIG_KEY` `'dashboards'`, `HOOK_NAME` `'dashboards.serve'`, `readConfig(app)` | config and hook |
| `installer` (default) | devkit installer |
| `dashboardsCommands()`, default array | the `make:dashboard` command |

## 3. Module by module

### 3.1 Definitions

```mermaid
classDiagram
  %% Frozen data objects. No behaviour, only checked values.
  class Dashboard {
    +name string
    +label string
    +permission Permission
    +icon string
    +order int
    +widgets List~Widget~
  }
  class Widget {
    +kind string
    +display string
    +name string
    +model DashboardModel
    +resource string
    +fn string
    +field string
    +dateField string
    +groupBy string
    +interval string
    +periods List~string~
    +limit int
    +span int
  }
  class ResolvedWidget {
    +field WidgetColumn
    +dateField WidgetColumn
    +groupBy WidgetColumn
    +columns List~string~
  }
  class WidgetColumn {
    +name string
    +role string
    +kind string
    +scale int
  }
  Dashboard *-- Widget
  ResolvedWidget --> Widget
  ResolvedWidget --> WidgetColumn
```

1. `Dashboard` holds up to 50 widgets; names unique inside a dashboard.
2. `ResolvedWidget` adds the real column facts. Fields that can be absent are marked so in TypeScript.

Checks in `baseOf` and the builders:

| Item | Rule |
|---|---|
| dashboard name | `^[a-z][a-z0-9_-]{0,63}$` |
| widget name | `^[a-z][a-z0-9_]{0,63}$` |
| permission | looks like `dashboards.sales` (or `*`) |
| label / description | non-empty, at most 200 / 500 |
| periods | 1 to 12 unique values `<n><h|d|w|m|y>`, at most ten years |
| trend | interval hour/day/week/month; each period covers one bucket and draws at most 400 |
| table `limit` | 1 to 100 (default 10) |
| `span` | 1 to 12 (default 3 for stat, 6 otherwise) |
| `compare`, `periods` on stat or table | need `dateField` |

`permissionNameOf(model)` turns class `InvoiceLine` into resource `invoiceLine`; an anonymous model is refused. `callerLocation` records `file:line:column` of each widget (relative to the app), for the reports.

### 3.2 Column rules (`columns.ts`)

| Role | Column kinds |
|---|---|
| numeric | integer, bigInteger, decimal, double |
| date | date, timestamp |
| category | enum, boolean |
| relation | foreignId |
| label | string |

Excluded always: primary keys, tenant columns (`tenant`, `tenant_id`, `team_id`), `deleted_at`, hidden or secret columns (schema, model `hidden`, metadata), secret-looking names, auth bookkeeping (`two_factor_*`, `current_team_id`). `isInternalModel` refuses internal tables except `users`. `sharedTableProblem` refuses `users` without a tenant column when tenancy is on or unknown. `pick()` also refuses a **unique** or **double** column as `groupBy`.

### 3.3 Policy access (`policy.ts`)

```mermaid
classDiagram
  %% The class policy turned into what an aggregate needs.
  class DashboardsPolicies {
    <<interface>>
    +discover(model) Promise~Policy~
  }
  class PolicyAccess {
    +filter QueryFilter
    +readable Set~string~
    +view(row) Promise~bool~
  }
  DashboardsPolicies ..> PolicyAccess : input to policyAccess
```

1. `policyAccess` returns nothing when `viewAny` is refused.
2. A model with no policy uses `ADMIN_ONLY_POLICY`.
3. The list filter comes from `before`, then `viewScope` (`true`, `false` or constraints, with `anyOf`), then a record-less `view`. A `view` that reads the record **without** `viewScope` throws a `TypeError` naming the fix, because an aggregate could not be limited.
4. `readable` comes from `readableFields`.
5. `view` per row is set only when `view` takes the record and `before` did not decide.

A probe `Proxy` detects a `view` that reads the record by throwing on any access.

### 3.4 Engine (`engine.ts`)

| Widget | Strategy |
|---|---|
| `stat` count, no per-row view | one `COUNT(*)` per window |
| other `stat` | read rows (up to `maxRows`) and accumulate |
| `trend` count, no view, up to 62 buckets | one `COUNT(*)` per bucket |
| other `trend` | read rows and bucket in JavaScript |
| `table` | read rows, group by string form of the value, sort by value desc then key, take `limit` |

`scopedQuery` = `Model.query()` + `wherePolicy(filter, { actor })` + `filter(dateField, 'gte'/'lt', bound)`. It checks the abort signal first. `bound` rounds a `date` column up to whole days. `boundedRows` asks for `maxRows + 1` rows and fails with `payload_too_large` instead of truncating, then applies the per-row `view`.

`computeStat` also computes `previous` over the window of equal length before, and `change = (value - previous) / abs(previous)` (null when undefined). `hasOpenKeys` marks `openKeys: true` when table keys are stored text.

`Accumulator` sums decimals as scaled `bigint` so money is exact, `double` as float, and tracks min and max. `resultOf` maps the function: `count` is rows, `sum` of nothing is `0`, `avg`, `min`, `max` of nothing are `null`.

### 3.5 Period math (`period.ts`)

`parsePeriod` accepts `^([1-9]\d{0,3})([hdwmy])$` up to ten years. Months and years subtract calendar months and clamp the day. `trendWindow` ends at the end of the current bucket. Weeks start on Monday. All UTC.

### 3.6 Limiter (`limiter.ts`)

```mermaid
classDiagram
  %% Three independent guards.
  class Limiter {
    <<interface>>
    +hit(actorKey)
    +within(signal, work) Promise
    +compute(task) Promise
  }
```

1. The handler uses one limiter for all dashboards.
2. Its three methods are independent guards, described below.

| Guard | Behaviour |
|---|---|
| `hit` | fixed one-minute window per actor; at most 10000 tracked actors (oldest dropped) |
| `within` | whole-request time budget; aborts on timeout or client disconnect |
| `compute` | at most `MAX_IN_FLIGHT_PER_ACTOR` (2) per actor; at most `maxConcurrent` running; queue length `maxConcurrent * 8`; identical keys share one promise; a slot is freed at the time limit |

`raceSignal` rejects the waiting caller without cancelling the query already sent.

### 3.7 Handler (`handler.ts`)

Path grammar under `basePath`:

| Path | Result |
|---|---|
| (empty) | list |
| `/{dashboard}` | layout |
| `/{dashboard}/widgets/{widget}` | data (`?period=`) |
| anything else | 404 |

Helpers: `decisions(actor)` memoises permission and policy answers for one request; `openable`, `access`, `resolve` (switches off and remembers failing widgets per schema), `guardShared` (shared `users` in a tenant request: 404), `toProblem` (tenant errors to 403, others 500 with log throttling), `cacheKey`, `widgetFingerprint`, `andFilters`, `readCache`, `writeCache`, `createLogThrottle` (one line per key per minute, max 1000 keys).

Success headers: `cache-control: private, no-store`, `nosniff`.

`access()` returns nothing (hidden) when: the policy refuses; a used column is not in the policy's readable set; neither `can(<resource>.viewAny)` nor a non-false filter; or `filterableFields` exists and misses a used column. Otherwise the policy filter is ANDed with the provider filter.

### 3.8 Provider

`boot` order: read config; stop if disabled; logger child; `tenancyOf(app)`; collect dashboards; `usableDashboards`; build the handler with `permissionsFor`, `policiesFor`, `cacheFor`; `addCatalog`; `registerDashboardScreens` (or `addNavigation` on older frameworks when `navigation` is not `false`); subscribe `http.onRequest` after `auth.identity`, calling `control.stop()` and answering for matched paths.

### 3.9 Screens and command

`dashboardScreen(dashboard, settings)` builds `{ id: 'dashboards.<name>', type: 'widget-grid', typeVersion: 1, path, title, description?, nav?, layout: { endpoint }, refresh }`. Ids longer than 64 throw. Text is clipped to 80 / 200 / 40 characters. An icon that is not `^[a-z0-9-]{1,40}$` is dropped with a warning. `refreshSeconds` is `max(30, cacheTtl)`, or 60 when caching is off. The registration has `audience: 'any'` and `permission: dashboard.permission`.

`make:dashboard <name>`: validates the name (`invalid` or `reserved`, exit `USAGE`), refuses a camel-case collision or an existing file (exit `CONFLICT`), supports `--dry-run`, writes the file with flag `wx`, and lists it in `app/dashboards/index.ts` (or tells you the two lines to add).

## 4. Flows in detail

### 4.1 Provider boot

```mermaid
sequenceDiagram
  %% provider.ts boot.
  autonumber
  participant App as Application
  participant P as provider.ts
  participant D as define.ts
  participant H as handler.ts
  participant S as screens.ts
  App->>P: boot(app)
  P->>P: readConfig(app)
  P->>P: tenancyOf(app)
  P->>D: resolveWidget for every widget
  D-->>P: ok or DashboardsDefinitionError
  P->>H: createDashboardsHandler(options)
  P->>S: registerDashboardScreens(app, dashboards)
  S->>App: ScreenRegistryToken for package add
  P->>App: hooks on http.onRequest
```

1. The framework boots the provider.
2. Config is validated strictly.
3. Tenancy comes from the database manager or the settings.
4. Each widget is checked.
5. A definition error switches the widget off; any other error is deferred to the first request.
6. One handler serves all dashboards.
7. Screens are registered when the framework has a screen registry.
8. Each screen is added.
9. The hook answers requests under `basePath`.

### 4.2 Data request

```mermaid
sequenceDiagram
  %% handler.ts data path with file and function names.
  autonumber
  participant Hook as dashboards.serve
  participant H as handler.fetch
  participant L as limiter
  participant A as access
  participant E as engine.computeWidget
  Hook->>H: fetch(request, actor, tenantId)
  H->>H: route: GET only, actor required
  H->>L: hit(actorKey)
  H->>L: within(signal, work)
  L->>H: openable(dashboard)
  H->>H: resolve(widget) and guardShared
  H->>A: access(decisions, resolved)
  A-->>H: filter and view, or hidden
  H->>H: readPeriod and cacheKey
  H->>L: compute(actorKey, key)
  L->>E: computeWidget(scope)
  E-->>H: WidgetData
  H-->>Hook: Response 200 or problem
```

1. The hook passes the actor and tenant id.
2. Method other than GET is 405; no actor is 401.
3. The rate limit is counted for every endpoint.
4. The time budget starts.
5. The dashboard must exist and be permitted.
6. A broken widget is 404.
7. Access is decided.
8. Hidden means 404, before the query is read.
9. Unknown or repeated parameters are 422.
10. The computation is queued and coalesced.
11. The engine runs inside `runWithTenant` when there is a tenant.
12. The result returns.
13. The handler turns errors into problems.

### 4.3 Layout

```mermaid
flowchart TD
  %% handler.ts layout: each widget is checked alone.
  a["openable(dashboard)"]:::pkg
  b["for each widget"]:::pkg
  c{"resolve and guardShared ok?"}:::pkg
  d{"tenant table without a tenant?"}:::pkg
  e{"access() allows?"}:::pkg
  add["add widgetSummary"]:::pkg
  skip["leave it out"]:::pkg
  r["return DashboardView"]:::pkg
  a --> b
  b --> c
  c -- "no" --> skip
  c -- "yes" --> d
  d -- "yes" --> skip
  d -- "no" --> e
  e -- "no or error" --> skip
  e -- "yes" --> add
  add --> r
  skip --> r
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. One widget failing never fails the layout.
2. Unexpected errors are logged at most once a minute per widget and error name.

### 4.4 Screens in the UI

```mermaid
sequenceDiagram
  %% How the manifest and the endpoints meet (RFC-0016).
  autonumber
  participant UI as AdminUI
  participant F as Framework
  participant H as Handler
  UI->>F: manifest
  F-->>UI: widget-grid screens the actor has permission for
  UI->>H: GET layout.endpoint
  H-->>UI: widgets visible to this actor
  UI->>H: GET each widget href
  H-->>UI: data per widget
```

1. The UI reads the manifest.
2. The framework returns only screens whose `permission` the permission provider allows.
3. The UI asks the screen's layout endpoint.
4. The layout is computed per actor, so widgets are not in the manifest.
5. The UI asks each widget's `href`.
6. Each widget loads and fails on its own.

## 5. Types and schemas

No tables. Wire format (`version: 1`):

```ts
StatData  { kind: 'stat', value, previous, previousWindow, change, window, period, fn, computedAt }
TrendData { kind: 'trend', interval, points: [{ start, value }], ... }
TableData { kind: 'table', groupBy, rows: [{ key, value }], truncated, openKeys?: true }
```

Cache key: `dashboards:v1:g2:<sha256>` over tenant id, actor type and id, actor tenant, sorted roles, actor `attrs`, the exact filter, dashboard, widget, a fingerprint of the widget and the model schema, and period.

## 6. State machines

```mermaid
stateDiagram-v2
  %% One computation inside the limiter.
  [*] --> Queued : slots full
  [*] --> Running : slot free
  Queued --> Running : slot released
  Queued --> Refused : queue full, timeout or abort
  Running --> Done : result
  Running --> TimedOut : timeoutMs passes
  Done --> [*]
  TimedOut --> [*]
  Refused --> [*]
```

1. `Refused` and `TimedOut` answer 503.
2. A timed-out query keeps running in the database, but its slot is free and no new query starts.

## 7. Errors

| Code | HTTP | When |
|---|---|---|
| `unauthenticated` | 401 | no actor |
| `forbidden` | 403 | tenant errors from the ORM |
| `not_found` | 404 | unknown or hidden dashboard or widget, bad path |
| `method_not_allowed` | 405 | not GET (`allow: GET`) |
| `validation_failed` | 422 | bad parameter; issues `unknown_parameter`, `repeated_parameter`, `period_not_allowed` (at most 10) |
| `payload_too_large` | 422 | more than `maxRows` |
| `rate_limited` | 429 | rate or per-actor in-flight limit, with `retry-after` |
| `service_unavailable` | 503 | time budget, full queue, client gone |
| `internal_error` | 500 | unexpected |

Body: RFC 9457 with `title`, `status`, `code`, `detail` from the `dashboards.problem.*` catalog, and `issues` / `fieldErrors`.

Log events: `dashboards.widget_invalid`, `dashboards.dashboard_invalid`, `dashboards.widget_failed`, `dashboards.widget_check_deferred`, `dashboards.tenancy_refused`, `dashboards.cache_read_failed`, `dashboards.cache_write_failed`, `dashboards.no_permission_provider`, `dashboards.no_policy_registry`, `dashboards.no_screen_registry`, `dashboards.icon_dropped`.

Boot errors: `config/dashboards.ts` errors are `TypeError`; screen problems are `DashboardsDefinitionError` or the framework's `screen_path_conflict`.

## 8. Configuration resolution

1. `readConfig` reads `app.settings.dashboards`; absent means all defaults.
2. Unknown keys, wrong types and out-of-range numbers throw.
3. `path` must match `^/[A-Za-z0-9/_-]{0,100}$`, have no trailing `/`, and a last segment starting `_`; reserved: `/api`, `/api/v1`, `/api/auth`, `/auth`, `/admin`, `/assets`, `/storage`, `/.well-known`, `/up`, `/health`, `/login`, `/logout`.
4. Cache is used only when `cacheTtl > 0` and `CacheManagerToken` exists.
5. The generated config reads `DASHBOARDS_CACHE_TTL` with `env.integer`.

## 9. Extension points

| Point | Use |
|---|---|
| `createDashboardsProvider({ dashboards })` or `DashboardsToken` | supply dashboards |
| `PermissionProviderToken`, model policies | who sees what |
| `createDashboardsHandler` | mount without the provider (pass `tenancy` explicitly) |
| `messages` option and app catalog keys `dashboards.dashboard.<name>.title` | translation |
| `cacheStore`, custom `DashboardsCache` | cache backend |

## 10. Tests

| Area | Files |
|---|---|
| definitions and columns | `define.test.ts`, `server/hardening.test.ts` |
| engine and numbers | `server/engine.test.ts`, `shared.test.ts` |
| handler and problems | `server/handler.test.ts`, `server/problems.test.ts` |
| security and tenancy | `server/security.test.ts`, `server/policy.test.ts`, `server/isolation.test.ts`, `users.test.ts` |
| provider, screens, installer, command | `provider.test.ts`, `screens.test.ts`, `installer.test.ts`, `commands.test.ts` |
| real servers | `integration/posts.test.ts` with `vitest.integration.config.ts` |
| types | `types.test-d.ts` |

## 11. Limits and open items

- Sums, averages, min, max, tables and long trends read up to `maxRows` rows and aggregate in JavaScript; moving to RFC-0014 SQL aggregates is a later change.
- Rows are fetched whole (no column list used).
- The rate limiter is per process.
- A query already sent is not cancelled when time runs out.
- UTC only.
- Column rules and two installer patches are copies of ones in other add-ons (no shared helper yet).
