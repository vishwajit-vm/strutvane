# @strutvane/charts: High-Level Design

> - **npm:** `@strutvane/charts` 0.1.2 (released)
> - **Read from:** the `main` snapshot of `strutvane-charts`
> - **Laravel equivalent:** Nova metrics, Filament chart widgets
> - **Other file:** [LLD](LLD.md). Index: [../README.md](../README.md)

## 1. At a glance

Dashboards need numbers such as "revenue per month" or "posts per author". `@strutvane/charts` computes them **on the server** from **named metrics**.

```ts
export const metrics = [
  defineMetric({ name: 'invoices.revenue', model: Invoice,
    aggregate: { fn: 'sum', field: 'total' },
    groupBy: { field: 'issued_on', interval: 'month' } }),
]
```

The browser only **names** a metric and picks among options the metric allows. It can narrow a request, never widen it.

| Part | State |
|---|---|
| Server: metrics, engine, endpoints, provider, installer | released |
| Widget and dashboard definitions (`defineWidget`, `defineDashboard`) | released as plain data |
| React widgets (`@strutvane/charts/react`) | *(planned)*: no such subpath exists |

## 2. Where it sits

```mermaid
flowchart LR
  %% Charts among its neighbours. Labels name the integration-map mechanism.
  browser(["Browser dashboard"]):::actor
  app["The app: app/charts/metrics.ts, config/charts.ts"]:::app
  charts["@strutvane/charts"]:::pkg
  fw["@strutvane/framework<br/>ORM, hooks, cache, logger"]:::pkg
  auth["PermissionProvider<br/>(from @strutvane/auth)"]:::pkg
  db[("Database")]:::ext

  browser -. "HTTP + manifest: GET /api/_charts/..." .-> charts
  app -- "binds ChartsMetricsToken (container token)" --> charts
  charts -- "hook: http.onRequest (charts.serve, after auth.identity)" --> fw
  charts -- "container tokens: PermissionProvider,<br/>CacheManager, Logger, Hooks" --> fw
  auth -- "container token: binds PermissionProvider" --> fw
  charts -- "contracts (types): Actor, QueryFilter,<br/>PermissionProvider" --> fw
  charts -- "Model.query()" --> db

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Metrics are **code**, so they travel through a container token, not a config file.
2. The package does not register routes. It answers its path inside the `http.onRequest` hook, after auth has resolved the actor and tenant.
3. It talks to permissions only through the `PermissionProvider` contract.

**Framework subpaths imported:**

| Subpath | Used for |
|---|---|
| `@strutvane/framework` | `allowAllPermissions`, `denyAllPermissions`, `CacheManagerToken`, `defineConfig` (in templates) |
| `@strutvane/framework/contracts` | `HTTP_HOOKS`, `HttpRequestHookPayload`, `Logger`, `PermissionProvider`, `Actor`, `QueryFilter`, `Problem`, `ValidationIssue` |
| `@strutvane/framework/core` | `defineProvider`, `token`, `HooksToken`, `LoggerToken`, `PermissionProviderToken`, `Application` |
| `@strutvane/framework/database` | `ModelBase`, `currentTenant`, `runWithTenant`, `TenantRequiredError` |
| `@strutvane/framework/devkit` | installer types and `defineInstaller` |

**Mechanisms used:** 1 contracts, 2 container tokens, 3 hooks, 5 `package.json` contributions (`installer`), 6 HTTP + its own manifest. **Not used:** domain events.

## 3. Responsibilities and non-goals

**Does:** validate metric definitions, authorize each request, compute aggregates in JavaScript, cache and rate-limit, hide small groups.

**Does not:** draw charts *(planned)*, accept free-form queries, run `GROUP BY` in SQL (the query builder has none), share limits between processes.

## 4. Building blocks

```mermaid
flowchart TB
  %% Inside the package.
  subgraph shared ["Browser safe, root entry"]
    contract["contract.ts, query.ts"]:::pkg
    calendar["calendar.ts"]:::pkg
    widgets["widgets.ts"]:::pkg
  end
  subgraph server ["Server"]
    provider["provider.ts"]:::pkg
    handler["handler.ts"]:::pkg
    metric["metric.ts, columns.ts"]:::pkg
    request["request.ts"]:::pkg
    engine["engine.ts, numbers.ts, suppress.ts"]:::pkg
    guard["limiter.ts, cache.ts, fields.ts, loopback.ts"]:::pkg
  end
  provider --> handler
  handler --> metric
  handler --> guard
  handler --> request
  request --> engine
  engine --> calendar
  handler --> contract

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. **Shared** code has no Node imports, so a browser can use it.
2. **Server** code is split so each safety rule has its own module.

## 5. Key flows

### 5.1 Boot

```mermaid
sequenceDiagram
  %% The provider checks every metric and subscribes to the request hook.
  autonumber
  participant A as Application
  participant P as ChartsProvider
  participant M as Metrics
  participant H as Hooks
  A->>P: boot(app)
  P->>P: read and check config charts
  P->>M: check each metric against the schema
  P->>A: find PermissionProvider and cache
  P->>H: on http.onRequest, after auth.identity
```

1. Booting runs the provider.
2. An invalid setting stops the boot, naming it.
3. A metric that does not fit its columns is **switched off** and logged; the app still boots.
4. Without a permission provider: in `APP_ENV=local` only requests from this computer see charts; anywhere else nothing does.
5. The handler is registered.

### 5.2 One metric request

```mermaid
sequenceDiagram
  %% GET /api/_charts/metrics/name
  autonumber
  participant B as Browser
  participant H as Handler
  participant P as PermissionProvider
  participant C as Cache
  participant E as Engine
  participant DB as Database
  B->>H: GET metric with query
  H->>H: find metric, run in tenant
  H->>P: can viewAny, filterFor, filterableFields
  H->>H: rate limit, then validate parameters
  H->>C: get by hash of everything that decides rows
  alt miss
    H->>E: computeMetric (at most 4 at once)
    E->>DB: query with row filter and date range
    E-->>H: result, small groups hidden
    H->>C: put
  end
  H-->>B: JSON, no-store
```

1. A request arrives after auth ran.
2. An unknown or switched-off metric looks like "not found" (401 if signed out).
3. The actor needs `<resource>.viewAny`, and the metric is narrowed to readable fields.
4. The per-actor budget is spent, then parameters are checked. Unknown parameters are rejected.
5. The cache key covers tenant, actor, roles, filter, fields and parameters.
6. A computation slot is taken.
7. The ORM applies tenancy, soft deletes and the row filter.
8. Values are summed exactly and privacy rules applied.
9. The result is cached.
10. The client gets JSON that must not be shared.

### 5.3 The manifest

`GET /api/_charts/manifest` lists, for **this actor**, the metrics it may view with their groupings, intervals and filters. It counts against the same request budget. It is charts' own manifest, not the framework's admin manifest.

### 5.4 Metric state

```mermaid
stateDiagram-v2
  %% A metric as the app runs.
  [*] --> Defined : defineMetric
  Defined --> Usable : columns fit
  Defined --> Off : columns do not fit or duplicate name
  Off --> Usable : schema registered again
  Usable --> Off : table or column disappears
```

1. A shape mistake (a bad name) throws at import instead.
2. A switched-off metric answers like an unknown one.

## 6. Data it owns

No tables. It reads app models and keeps cache entries (`strutvane:charts:<sha256>` and `strutvane:charts:generation`).

## 7. Configuration

`config/charts.ts` (key `charts`):

| Setting | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Serve the endpoints |
| `path` | `/api/_charts` | URL prefix |
| `cacheTtl` | 60 | Seconds; 0 turns caching off (`CHARTS_CACHE_TTL`) |
| `cacheStore` | app default | Cache store name |
| `maxRows` | 20000 | Rows a grouped metric may read |
| `rateLimit` | 60 | Requests per actor per minute, or `false` |
| `maxConcurrent` | 4 | Computations at once per process |

Unknown keys stop the boot.

## 8. Security

| Risk | Protection |
|---|---|
| Client chooses what to aggregate | Only named, declared metrics and options |
| Seeing rows you cannot list | `viewAny` check and row filter in the query |
| Seeing fields you cannot read | Every field of a metric is checked per actor |
| Secrets in a chart | Hidden, secret-named, id, tenant and long-text columns are unusable |
| Probing metric names | Unknown and forbidden look the same |
| Singling out a person | `privacy.minGroupSize` with primary and complementary suppression and a fixed window |
| Cache leaking across users | Key includes tenant, actor, roles, filter and fields |
| Unauthenticated local development | Open only to loopback requests from a loopback peer |
| Stored text as keys | Marked `openKeys`; render as text |

## 9. Failure handling

| Failure | Result |
|---|---|
| Invalid metric | Switched off, logged `charts.metric_invalid` |
| Too many rows | 422 `payload_too_large`, never truncated |
| Cache broken | Computed anyway, warning logged |
| Too many requests or computations | 429 with `Retry-After` |
| Tenant missing for a tenant model | 403 |
| Any other error | 500 `internal_error`, details only in the log |

## 10. Install and enable

`node strut add charts` (or `npm install` then `node strut install:charts` on framework 0.5+):

1. `config/charts.ts`, registered in `config/index.ts`.
2. `CHARTS_CACHE_TTL=60` in `.env` and `.env.example`.
3. `app/charts/metrics.ts` with an example on `User` if the app has that model.
4. `app/providers/charts.provider.ts`.
5. The provider in `bootstrap/providers.ts`.

Removing keeps your metrics, provider and config files.

## 11. Decisions and references

- [Integration map](../../17-integration-map.md): hooks and tokens.
- [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md), [ADR-0008](../../adr/0008-policy-predicates-two-valued-semantics.md).
- [RFC-0003](../../rfcs/0003-errors-and-messages.md): problem responses.
- The package's README says React widgets are not built. The `react` peer dependency is reserved for them.
