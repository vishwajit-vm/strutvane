# Dashboards: High-Level Design

> **npm:** `@strutvane/dashboards` · **Version read:** 0.2.1 · **Code read from:** repo `strutvane-dashboards`, `main` snapshot · **Laravel equivalent:** Filament widgets / Nova metrics · **Status:** released as plain 0.x on npm (per its README) · **See also:** [LLD](LLD.md), [ecosystem overview](../README.md)

## 1. At a glance

You declare dashboards in TypeScript. The server computes their numbers from your models and serves them as JSON. `@strutvane/ui` draws them.

| Widget | What it answers | Example |
|---|---|---|
| `stat` | one number, optionally compared with the previous period | revenue in the last 30 days |
| `trend` | a value per hour, day, week or month (line or bar) | invoices per day |
| `table` | the top N groups of one column | invoices by status |

Aggregates are `count()`, `sum(col)`, `avg(col)`, `min(col)`, `max(col)`.

The key idea: **a widget never shows a number the user could not get through the model's own API.** It reads through your model, so tenant scope, soft deletes, the model's policy and the permission filter all apply.

## 2. Where it sits

```mermaid
flowchart LR
  %% Dashboards among its neighbours. Edges name the allowed mechanism.
  user(["Signed-in user"]):::actor
  app["App code<br/>app/dashboards, app/policies, app/models"]:::app
  fw["@strutvane/framework<br/>ORM, policies, cache, hooks"]:::pkg
  dash["@strutvane/dashboards"]:::pkg
  auth["@strutvane/auth<br/>(optional)"]:::pkg
  ui["@strutvane/ui<br/>(optional)"]:::pkg
  db[("App database")]:::ext
  cache[("Cache store")]:::ext
  app -- "installer and commands (package.json strutvane)" --> dash
  dash -- "container tokens, hooks, contracts" --> fw
  auth -- "container token PermissionProvider (through the framework)" --> dash
  dash -- "container token ScreenRegistryToken" --> fw
  ui -- "HTTP + manifest" --> dash
  dash -- "Model.query()" --> db
  dash -- "framework cache store" --> cache
  user --> ui
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The app lists its dashboards and passes them to the provider.
2. The package uses only public framework seams and never imports another add-on.
3. Permissions come from whoever binds `PermissionProviderToken` (usually auth).
4. The UI reads the screens from the manifest and calls the JSON endpoints.

### Framework subpaths it imports

| Subpath | What is imported |
|---|---|
| `@strutvane/framework` | `CacheManagerToken`, `DatabaseManagerToken`, `PolicyRegistryToken`, `denyAllPermissions`, `allows`, `hasAdminRole`, `Policy`, `defineConfig` (generated config) |
| `@strutvane/framework/contracts` | hook payloads and `HTTP_HOOKS`, `Actor`, `PermissionProvider`, `QueryFilter`, `Problem`, `ValidationIssue`, screen types, `Logger` |
| `@strutvane/framework/core` | `defineProvider`, `defineMessages`, `HooksToken`, `LoggerToken`, `PermissionProviderToken`, `ScreenRegistryToken`, `token` |
| `@strutvane/framework/database` | `ModelBase`, column types, `runWithTenant`, `TenantRequiredError`, `TenantScopeMissingError` |
| `@strutvane/framework/console` | `defineCommand`, `EXIT` (for `make:dashboard`) |
| `@strutvane/framework/devkit` | `defineInstaller` and types |

### Which of the six mechanisms it uses

| Mechanism ([integration map](../../17-integration-map.md)) | Used? | How |
|---|---|---|
| Contracts (types) | yes | actor, permissions, query filter, problem, screen descriptors |
| Container tokens | yes | consumes framework tokens; `DashboardsToken` for an app that prefers to bind |
| Hooks | yes | `http.onRequest`, handler `dashboards.serve` |
| Domain events | no | dashboards are read on demand |
| Installer and package.json `strutvane` | yes | installer and the `make:dashboard` command |
| HTTP + manifest | yes | three JSON endpoints and one `widget-grid` screen per dashboard |

## 3. Responsibilities and non-goals

**It does:** validate definitions, check columns against the schema, authorise per dashboard and per widget, compute in the tenant scope, cache, rate limit, time-limit, and register screens.

**It does not:**

| Not done | Note |
|---|---|
| Let the client choose model, column or function | the only parameter is `period` |
| Write data | GET only |
| Use time zones other than UTC | UTC only; weeks start on Monday |
| Use SQL `SUM` or `GROUP BY` yet | the framework has them now (RFC-0014); dashboards still aggregates rows in JavaScript |
| Offer per-user layouts, saved filters, digests | *(planned, RFC-0013 "Later")* |

## 4. Building blocks

```mermaid
flowchart TB
  %% Inside the package. A request goes down: handler, access, limiter, engine.
  prov["Provider<br/>src/provider.ts"]:::pkg
  def["Definitions<br/>server/define.ts"]:::pkg
  cols["Column rules<br/>server/columns.ts"]:::pkg
  h["HTTP handler<br/>server/handler.ts"]:::pkg
  pol["Policy access<br/>server/policy.ts"]:::pkg
  lim["Limiter<br/>server/limiter.ts"]:::pkg
  eng["Engine<br/>server/engine.ts"]:::pkg
  num["Exact numbers<br/>server/numbers.ts"]:::pkg
  per["Period math<br/>shared/period.ts"]:::pkg
  scr["Screens<br/>src/screens.ts"]:::pkg
  cmd["make:dashboard<br/>src/commands.ts"]:::pkg
  app["App: app/dashboards"]:::app
  app --> def
  def --> cols
  prov --> h
  prov --> scr
  h --> def
  h --> pol
  h --> lim
  lim --> eng
  eng --> num
  eng --> per
  cmd --> app
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Definitions are plain frozen objects made by `defineDashboard` and `stat` / `trend` / `table`.
2. The provider checks every widget against the schema at boot and builds one handler.
3. The handler authorises, then hands the computation to the limiter and the engine.
4. The engine only reads through the model's query builder.

## 5. Key flows

### 5.1 Boot: one bad widget never stops the app

```mermaid
flowchart TD
  %% provider.ts boot. Broken widgets are switched off one by one.
  a["read config/dashboards.ts (unknown key: boot fails)"]:::pkg
  b{"enabled?"}:::pkg
  c["collect dashboards: factory option or DashboardsToken"]:::pkg
  d["duplicate names: switch all of them off"]:::pkg
  e["resolve each widget against the schema"]:::pkg
  f["invalid widget: log widget_invalid, leave it out"]:::pkg
  g["build handler, add messages, register screens"]:::pkg
  h["hook http.onRequest after auth.identity"]:::pkg
  z["nothing served"]:::pkg
  a --> b
  b -- "no" --> z
  b -- "yes" --> c
  c --> d
  d --> e
  e --> f
  e --> g
  f --> g
  g --> h
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A typo in the config file stops the boot (a setting that silently does nothing is a bug).
2. A widget whose column is missing, hidden or unsuitable is switched off and reported with the file and line where it was defined.
3. In `APP_ENV=local` the report is also printed in a frame.
4. Shape mistakes (a bad name, `limit: 500`) throw at import time, like a type error.

### 5.2 Listing and layout

```mermaid
sequenceDiagram
  %% The UI asks what this user may see.
  autonumber
  participant UI as AdminUI
  participant H as DashboardsHandler
  participant P as PermissionProvider
  participant Po as PolicyRegistry
  UI->>H: GET /api/_dashboards
  H->>H: actor required, count against rate limit
  H->>P: can(actor, dashboard permission)
  H-->>UI: dashboards the user may open
  UI->>H: GET /api/_dashboards/sales
  H->>P: can(actor, dashboard permission)
  H->>Po: policy of each widget model
  H->>P: viewAny and row filter for the model
  H-->>UI: layout with only the visible widgets
```

1. The UI asks for the list.
2. No actor means 401 before anything else.
3. Each dashboard's permission is asked.
4. Only allowed dashboards are listed, sorted by `order`, then label.
5. The UI asks for one dashboard's layout.
6. No permission answers 404, the same as an unknown name.
7. The model's policy is consulted per widget model.
8. The permission provider adds its own rule.
9. A widget the user may not see is simply absent.

### 5.3 Widget data

```mermaid
sequenceDiagram
  %% One widget, one request.
  autonumber
  participant UI as AdminUI
  participant H as Handler
  participant C as CacheStore
  participant L as Limiter
  participant E as Engine
  participant M as ModelQuery
  UI->>H: GET widgets/revenue?period=30d
  H->>H: access check (hidden widget gives 404)
  H->>H: validate period against the declared list
  H->>C: read by hashed key, inside tenant scope
  alt cache hit
    C-->>H: stored result
  else miss
    H->>L: compute(actor, key, work)
    L->>E: computeWidget
    E->>M: scoped query with policy filter
    M-->>E: rows or count
    E-->>L: stat, trend or table data
    L-->>H: result
    H->>C: write with cacheTtl
  end
  H-->>UI: JSON, private no-store
```

1. The UI asks for one widget.
2. Access is decided before the query string is read.
3. Only a declared period is accepted.
4. The key includes tenant, actor, roles, attributes, row filter, widget and period.
5. A hit returns at once.
6. The limiter caps parallel work and joins identical requests.
7. The engine picks a strategy per widget kind.
8. Every query goes through the model's builder with `wherePolicy`.
9. The database returns.
10. Numbers are aggregated exactly (decimals as scaled integers).
11. The result goes back.
12. It is cached per user and filter.
13. The response is not cached by browsers or proxies.

## 6. Data it owns

None: the package creates no table and no migration. It reads your models. The only stored thing is short-lived cache entries (key prefix `dashboards:v1:g2:`).

```mermaid
stateDiagram-v2
  %% A widget's state in a running process.
  [*] --> Usable : columns fit the schema
  [*] --> SwitchedOff : invalid column or table
  SwitchedOff --> Usable : schema changes and it now fits
  Usable --> SwitchedOff : check fails for a new schema
```

1. A widget is checked at boot and again when the schema is registered again.
2. A switched-off widget is left out of the layout and answers 404.

## 7. Configuration

| Env key | Default | Effect |
|---|---|---|
| `DASHBOARDS_CACHE_TTL` | `60` | seconds to cache each widget result (0 = off), read by the generated config |

Also read: `APP_ENV` (for the framed boot report).

`config/dashboards.ts`:

| Key | Default | Range or rule |
|---|---|---|
| `enabled` | `true` | boolean |
| `path` | `/api/_dashboards` | last segment starts with `_`, not a reserved prefix, apart from `uiPath` |
| `uiPath` | `/dashboards` | screen path prefix |
| `navigation` / `navigationGroup` | `true` / `Dashboards` | sidebar |
| `cacheTtl` | `60` | 0 to 86400 |
| `cacheStore` | app default | framework cache store name |
| `maxRows` | `20000` | 1 to 5000000 |
| `rateLimit` | `120` | requests per actor per minute, or `false` |
| `maxConcurrent` | `4` | 1 to 1000 |
| `timeoutMs` | `10000` | 100 to 600000 |

## 8. Security

| Threat | Protection |
|---|---|
| Anonymous access | 401 on every endpoint |
| Guessing names | no permission and unknown name both give 404 |
| Counting rows you cannot list | class policy and `PermissionProvider` both apply; row filters are ANDed into every query |
| Reading hidden fields through `sum` or grouping | hidden, secret, id, tenant and long-text columns are never usable; readable fields must cover each column |
| Listing every email through a table | a unique `groupBy` column is refused |
| Cross-tenant leaks | queries run in the tenant scope; a shared `users` table is off under tenancy; cache keys include tenant and actor |
| Injection | only `period`, matched exactly; path segments matched by pattern and looked up in a map |
| Expensive queries | `maxRows`, rate limit, concurrency limit, per-actor limit, time budget, result cache |
| Information leaks | catalog messages only; unexpected errors logged by name |
| Missing permission provider | everything answers as forbidden or not found (deny) |

## 9. Failure handling

| Failure | Result |
|---|---|
| One widget invalid | that widget off; app and others work |
| A widget's policy throws | left out of the layout (logged); its data answers 500 |
| No `PermissionProvider` | dashboards closed, boot warning |
| No policy registry | every widget hidden, boot warning |
| Cache read or write fails | logged, computed without cache |
| Over `maxRows` | 422 `payload_too_large` |
| Too slow or too busy | 503 `service_unavailable` with `retry-after` |
| Rate limit | 429 with `retry-after` |
| No tenant for a tenant table | 403 |

## 10. Install and enable

```bash
node strut add dashboards
node strut make:dashboard content
```

The installer writes (never overwriting): `config/dashboards.ts`, `app/dashboards/index.ts` (empty list with a commented guide), `app/providers/dashboards.provider.ts`; adds `DASHBOARDS_CACHE_TTL` to `.env` and `.env.example`; registers the provider and config. It never edits your policies. `node strut remove dashboards` undoes the registrations and env keys and deletes only files that are still as written.

## 11. Decisions and references

| Reference | Subject |
|---|---|
| [RFC-0013](../../rfcs/0013-dashboards.md) | scope, access, limits, threat model |
| [RFC-0014](../../rfcs/0014-query-aggregates.md) | SQL aggregates (accepted; not used by dashboards yet) |
| [RFC-0016](../../rfcs/0016-admin-screens-from-manifest.md) | admin screens |
| [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md), [ADR-0008](../../adr/0008-policy-predicates-two-valued-semantics.md) | tenancy and policy semantics |

**Where code and docs differ:**

- RFC-0013 says an empty `filterableFields` set means "no field rules". The code is strict: an empty set hides any widget that reads a column.
- RFC-0013 says the installer writes an example dashboard on `User`. The code writes an empty list.
- RFC-0013 names the peer `^0.4.0`. The code requires `^0.5.0`.
- The repo's `NEXT.md` calls 0.2.1 "not merged"; the snapshot of `main` already contains 0.2.1.
