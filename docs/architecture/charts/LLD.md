# @strutvane/charts: Low-Level Design

> - **npm:** `@strutvane/charts` 0.1.2 (released)
> - **Read from:** the `main` snapshot of `strutvane-charts`
> - **Laravel equivalent:** Nova metrics, Filament chart widgets
> - **Other file:** [HLD](HLD.md). Index: [../README.md](../README.md)

## 1. Source layout

```text
src/
  index.ts              # browser-safe entry: contract, calendar, widgets, URL helpers
  provider.ts           # createChartsProvider(), ChartsMetricsToken, config check
  installer.ts          # node strut install:charts
  install/patch.ts      # idempotent edits of providers.ts and config/index.ts
  shared/
    contract.ts         # wire types, reserved keys, name pattern, base path
    calendar.ts         # UTC buckets, Monday weeks, windows
    query.ts            # build the request URL
    widgets.ts          # defineWidget(), defineDashboard(), ChartsDefinitionError
    messages.ts         # English catalog
  server/
    index.ts            # the ./server entry
    metric.ts           # defineMetric() and resolveMetric()
    columns.ts          # which columns may be aggregated, grouped or filtered
    fields.ts           # per-actor field rules
    request.ts          # planRequest(): parse and validate the query string
    engine.ts           # computeMetric(): query, group, order, suppress
    numbers.ts          # exact sums with scaled bigint
    suppress.ts         # small-group suppression
    cache.ts            # cache key and generation
    limiter.ts          # rate limiter and concurrency gate
    loopback.ts         # is this request from this computer?
    handler.ts          # createChartsHandler(): the HTTP endpoints
    problems.ts         # RFC 9457 problems
    report.ts           # the only console output: invalid metric report in local
```

## 2. Public API

| Subpath | Main exports |
|---|---|
| `@strutvane/charts` | Calendar (`addBuckets`, `bucketKeys`, `parseUtcDate`, `relativeWindow`, `INTERVALS`, ...), wire types, `metricUrl`, `manifestUrl`, `toSearchParams`, `defineWidget`, `defineDashboard`, `ChartsDefinitionError`, `CHARTS_MESSAGES_EN` |
| `@strutvane/charts/server` | `defineMetric`, `resolveMetric`, `createChartsHandler`, `computeMetric`, `planRequest`, `chartColumns`, `asModel`, `suppressSmallGroups`, `cacheKey`, `clearChartsCache`, `Accumulator`, `ChartsProblem`, limits constants |
| `@strutvane/charts/provider` | default provider, `createChartsProvider`, `ChartsMetricsToken`, `CONFIG_KEY`, `HOOK_NAME`, `readConfig` |
| `@strutvane/charts/installer` | `installer`, templates, `INSTALL_PATHS`, `ENV_KEYS` |

Token name: `strutvane.charts.metrics`. Hook handler name: `charts.serve`.

## 3. Module by module

### 3.1 Metric definition and resolution

```mermaid
classDiagram
  %% The metric as written and as checked against the schema.
  class MetricDefinition {
    +string name
    +string label
    +ChartModel model
    +string permission
    +MetricAggregate aggregate
    +GroupOption groupBy
    +string splitBy
    +string dateField
    +RelativeRange range
    +List~Interval~ intervals
    +List~string~ filterable
    +number limit
    +MetricPrivacy privacy
    +number cacheTtl
  }
  class Metric {
    +MetricDefinition definition
    +string name
  }
  class ResolvedMetric {
    +string permission
    +string fn
    +ChartColumn field
    +List~ResolvedGroup~ groups
    +ChartColumn splitBy
    +ChartColumn dateField
    +number limit
    +number minGroupSize
  }
  Metric *-- MetricDefinition
  Metric ..> ResolvedMetric : resolveMetric
```

1. `defineMetric` checks the **shape** and records where it was called (for error reports).
2. `resolveMetric` checks against the schema and caches per schema object, so a migration re-checks.
3. `permission` defaults to the table name, `dateField` to `created_at` if it is a date (or none with `false`).
4. With `privacy`: `minGroupSize` 2 to 1000, no `min` or `max`, no `filterable`, one `groupBy`.
5. Default intervals `day week month`; default top-N `limit` 10, maximum 50; `cacheTtl` at most 86400.

**Column roles** (`columns.ts`):

| Column kind | Role | Use |
|---|---|---|
| `integer`, `bigInteger`, `decimal`, `double` | numeric | aggregate, filter |
| `date`, `timestamp` | date | buckets, range, filter |
| `enum`, `boolean` | category | group, split, filter |
| `string` | open category | group only |
| `foreignId` | relation | group, filter |

Never usable: primary key, tenant (`tenant` flag, `tenant_id`, `team_id`), `deleted_at`, hidden, secret, names matching a secret pattern, long text, JSON, slugs, UUIDs. A unique string column cannot group. Internal tables are refused.

### 3.2 Request parsing (`request.ts`)

```mermaid
flowchart TB
  %% planRequest() turns a query string into a safe plan.
  q["URL parameters"]:::app --> a{"at most 24, no repeats,<br/>values up to 1000"}:::pkg
  a --> p{"privacy metric?"}:::pkg
  p -- "yes" --> f["refuse every parameter,<br/>use the fixed window"]:::pkg
  p -- "no" --> g["groupBy, interval, from, to, limit"]:::pkg
  g --> fl["filter(field)(op) checked and typed"]:::pkg
  f --> plan["AggregatePlan"]:::pkg
  fl --> plan

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. All problems are collected and returned together as `validation_failed`.
2. Parameters are `from`, `to`, `interval`, `groupBy`, `limit` and `filter[field][op]`.
3. Filter operators: `eq ne in gt gte lt lte null`; ordering only on numbers and dates; `in` takes 1 to 50 comma values.
4. Ranges are half-open UTC `[from, to)` aligned to whole buckets, at most 400 buckets. Default windows: 30 days, 12 weeks, 12 months.

### 3.3 Engine

```mermaid
classDiagram
  %% The plan the engine runs and its result.
  class AggregatePlan {
    +ResolvedMetric metric
    +ResolvedGroup group
    +string interval
    +object range
    +number limit
    +List~PlannedFilter~ filters
  }
  class EngineScope {
    +Actor actor
    +QueryFilter filter
    +number maxRows
  }
  class Accumulator {
    +add(value unknown) void
    +merge(other Accumulator) void
    +sum() number
    +avg() number
    +min() number
    +max() number
  }
  class MetricResult {
    +List data
    +List series
    +object meta
  }
  AggregatePlan ..> Accumulator
  EngineScope ..> MetricResult
```

1. `scopedQuery` calls `model.query()`, `wherePolicy(filter)`, the range with `filter()`, then request filters.
2. An ungrouped count uses `count()`. Everything else reads at most `maxRows + 1` rows.
3. Decimals and integers are summed as scaled `bigint`, doubles as floats.
4. Reserved keys: `__total__`, `__other__`, `__none__`; the single series is `value`.

## 4. Flows in detail

### 4.1 `provider.ts` → `boot()`

1. `readConfig(app)` validates `charts`; `enabled: false` stops here.
2. `usableMetrics` removes duplicated names (all of them) and invalid definitions, logs `charts.metric_invalid`, and in `APP_ENV=local` prints a framed report. A metric whose schema is not registered yet is kept and checked on first use.
3. `permissionsFor` picks the bound provider, or allow-all for loopback only in `local`, or deny-all.
4. `cacheFor` uses `CacheManagerToken` if `cacheTtl` is above 0.
5. It registers `HTTP_HOOKS.request` named `charts.serve`, after `auth.identity`, which calls `control.stop()` and returns a response for its path.

### 4.2 `handler.ts` → `fetch()`

```mermaid
sequenceDiagram
  %% Function-level metric request.
  autonumber
  participant F as fetch
  participant M as metricResponse
  participant A as authorize
  participant L as limiter
  participant R as planRequest
  participant C as cached
  participant E as computeMetric
  F->>F: method GET or HEAD
  F->>M: name
  M->>M: resolve metric (or hidden)
  M->>A: actor
  A-->>M: filter, narrowed view, fields key
  M->>L: spend budget
  M->>R: plan
  M->>C: cache key then lookup
  C->>E: miss, inside concurrency gate
  E-->>M: MetricResult
```

1. The method is checked before the name, so nothing can be probed with other methods.
2. The name must match the name pattern.
3. A metric that fails resolution is remembered per schema and answers as hidden.
4. `can(actor, '<res>.viewAny')` and `filterFor`.
5. `filterFor` result `false` or a signed-out denial hides the metric; with a different `permission` resource a field must be readable under both.
6. The budget key is tenant plus actor.
7. Parsing errors give 422.
8. The key is SHA-256 over generation, metric, parameters and range start, tenant, actor identity and roles, filter and readable fields.
9. `gate.tryEnter()` refuses when 4 computations run.
10. JSON goes back with `cache-control: private, no-store`.

### 4.3 Small-group suppression (`suppress.ts`)

Cells backed by 1 to k-1 rows become `null` and are listed in `suppressed`. Complementary suppression then hides the smallest other non-empty cell in the same series (and group, with a split) until no line has exactly one hidden value. Zero is shown. On a ranked privacy grouping, small values are folded into `__other__` (which is always hidden) and named groups are ordered by key, not by value.

### 4.4 Installer

`writeOnce` for config, metrics and provider; `addConfigKey`; `env.add('CHARTS_CACHE_TTL')`; `addProvider` in `bootstrap/providers.ts`, or `ctx.config.registerProvider` for an old `strutvane.config.ts`. Unknown file shapes print the manual step.

### 4.5 Boot, function by function

```mermaid
sequenceDiagram
  %% provider.ts boot().
  autonumber
  participant B as boot
  participant C as readConfig
  participant U as usableMetrics
  participant M as resolveMetric
  participant H as Hooks
  B->>C: app settings charts
  C-->>B: config or TypeError
  B->>U: metrics from options or token
  loop each metric
    U->>M: resolveMetric
    alt ChartsDefinitionError
      U->>U: log charts.metric_invalid, leave out
    else schema not ready
      U->>U: keep, check on first request
    end
  end
  B->>B: permissionsFor and cacheFor
  B->>H: on(http.onRequest, charts.serve)
```

1. Settings are read.
2. Wrong or unknown keys stop the boot.
3. Metrics come from the options, else `ChartsMetricsToken`.
4. Each one is checked against the model.
5. A bad metric is switched off and reported.
6. A test setup without a registered schema defers the check.
7. Without a provider, access depends on `APP_ENV` and loopback.
8. The hook handles the charts path and stops the pipeline.

### 4.6 Engine, function by function

```mermaid
sequenceDiagram
  %% engine.ts computeMetric().
  autonumber
  participant C as computeMetric
  participant Q as scopedQuery
  participant DB as Database
  participant O as orderGroups
  participant S as suppressSmallGroups
  C->>Q: plan and scope
  Q->>DB: wherePolicy, range, filters
  alt ungrouped count
    DB-->>C: count
  else
    DB-->>C: at most maxRows plus 1 rows
    C->>C: Accumulator per group and series
  end
  C->>O: order, top N, other
  C->>S: hide small groups
  C-->>C: MetricResult
```

1. The query is built from the plan and the actor's row filter.
2. Range and filters are pushed to SQL.
3. A plain count never reads rows.
4. One extra row detects an over-long result.
5. Only the needed columns are read from each model.
6. Dates get every bucket; enums declaration order; strings and ids a top N.
7. Runs only for privacy metrics.
8. Keys, series and `meta` are returned.

### 4.7 Manifest

`manifest()` resolves and authorizes every metric for the actor, silently skipping the ones that are off or hidden, and lists `groupByOptions`, `intervals`, `filterable` and `openGroupBy`. A privacy metric offers no intervals.

## 5. Types and schemas

```ts
interface MetricPoint { key: string; values: Record<string, number | null>; suppressed?: string[] }
interface MetricResult { data: MetricPoint[]; series: {key}[]; meta: MetricMeta }
interface MetricInfo { name; label; fn; groupKind; intervals; groupByOptions; filterable; openGroupBy? }
interface ChartsManifest { version: 1; metrics: MetricInfo[] }
```

`meta` also carries `field`, `groupBy`, `interval`, `splitBy`, `dateField`, `from`, `to`, `timezone: 'UTC'`, `minGroupSize`, `suppressedCells`, `truncated`, `openKeys?`. No database schema.

### Widget definitions

`defineWidget` returns frozen data with kinds `kpi line area bar pie` and sizes `sm md lg full`; `defineDashboard` groups widgets. Nothing in this package renders them.

## 6. State machines

See [HLD 5.4](HLD.md#54-metric-state). The rate limiter keeps one fixed window per `tenant|actor`, in memory, at most 10000 keys.

## 7. Errors

| Code | HTTP | Meaning |
|---|---|---|
| `unauthenticated` | 401 | Signed out and not visible |
| `not_found` | 404 | Signed in and unknown, hidden or off |
| `forbidden` | 403 | Tenant required but missing |
| `method_not_allowed` | 405 (`Allow: GET, HEAD`) | Wrong method |
| `validation_failed` | 422 | Bad parameters, with `issues` |
| `payload_too_large` | 422 | Over `maxRows` |
| `rate_limited` | 429 (`Retry-After`) | Budget or concurrency |
| `internal_error` | 500 | Anything else |

Definition mistakes throw `ChartsDefinitionError`; bad config throws `TypeError` at boot. Log events: `charts.metric_invalid`, `charts.metric_failed`, `charts.metric_check_deferred`, `charts.no_permission_provider`, `charts.cache_read_failed`, `charts.cache_write_failed`.

## 8. Configuration resolution

`app.settings['charts']` must be an object with only the known keys. `path` matches `^/[A-Za-z0-9/_-]{0,100}$`, `cacheTtl` 0 to 86400, `maxRows` 1 to 5000000, `rateLimit` 1 to 100000 or `false`, `maxConcurrent` 1 to 1000. The per-metric `cacheTtl` wins over the config.

## 9. Extension points

| Point | How |
|---|---|
| Metrics | `app.container.value(ChartsMetricsToken, metrics)` or `createChartsProvider({ metrics })` |
| Custom routes and jobs | `planRequest` + `computeMetric` (you supply actor and row filter) |
| Manual cache invalidation | `clearChartsCache(cache)` bumps the generation |
| Translation | pass a `messages` catalog to `createChartsHandler` |
| Hook ordering | other handlers may name `charts.serve` |

## 10. Tests

`test/`: installer, provider, shared; `test/server/`: aggregate, fields, hardening, isolation, load, privacy, security, strings; `test/integration/string-groups.test.ts` (several database engines). Dev dependencies include PGlite, `pg` and `mysql2`.

## 11. Limits and open items

- No React widgets.
- No SQL `GROUP BY`; grouped metrics read rows (bounded by `maxRows`).
- Rate limit and concurrency are per process.
- Privacy suppression is not differential privacy; the README lists remaining limits (data changing over time, several overlapping metrics, rows users can add).
- Peer: `@strutvane/framework ^0.4.0 || ^0.5.0`, optional `react ^19.2.0`.
