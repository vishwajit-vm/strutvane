# Queue dashboard: Low-Level Design

> **npm:** `@strutvane/queue-dashboard` · **Version read:** 0.1.0 · **Code read from:** repo `strutvane-queue-dashboard`, `main` snapshot · **Laravel equivalent:** Horizon · **Status:** 0.1.0, first release (per its README) · **See also:** [HLD](HLD.md), [ecosystem overview](../README.md)

## 1. Source layout

```text
src/
  index.ts                 # public building blocks (entry ".")
  provider.ts              # QueueDashboardServiceProvider and tokens (entry "./provider")
  installer.ts             # devkit installer (entry "./installer")
  access.ts                # gate, platformGate, local mode, IP allow list
  csrf.ts                  # CSRF token and same-origin checks
  settings.ts              # config/queue-dashboard.ts validation
  schedule.ts              # ScheduleSource and task sanitising
  redact.ts                # redactor
  errors.ts                # QueueDashboardError and PROBLEMS
  data/
    source.ts              # QueueSource: reads queue tables, verifies envelopes
    present.ts             # turns rows into API objects, applies visibility
    overview.ts            # totals, per queue and per job stats, chart series
  metrics/
    recorder.ts            # queue events to buffered deltas and heartbeats
    store.ts               # MemoryMetricsStore, DatabaseMetricsStore
    histogram.ts           # runtime buckets and percentiles
    tables.ts              # createDashboardTables
  http/
    handler.ts             # routes, actions, audit
    query.ts               # parameter reader, sealed cursors
    respond.ts             # responses, problems, body reader
  ui/
    page.ts                # HTML and CSP
    assets.ts              # script and stylesheet as strings
  install/
    patch.ts               # edits providers.ts and config/index.ts
    stubs.ts               # generated config and migration
test/
  access, csrf, handler-access, handler-actions, handler-jobs, installer,
  integration, overview, query, recorder, redact, settings, source-edges,
  store, tenancy, ui (.test.ts), types.test-d.ts
  helpers/                 # app, engines, database servers
```

## 2. Public API

### 2.1 `@strutvane/queue-dashboard`

| Group | Exports |
|---|---|
| access | `decideAccess`, `platformGate`, `permissionName`, `buildAllowList`, `ipAllowed`, `isLoopbackAddress`, `isLoopbackHost`, `addressedToLoopback`, `actorTenant`, `isPlatformActor`, `PERMISSION_SHAPE`, `QUEUE_DASHBOARD_RESOURCE`, `QUEUE_DASHBOARD_PERMISSION`, `QUEUE_MANAGE_PERMISSION`, `QUEUE_PAYLOADS_PERMISSION` and types |
| CSRF | `CSRF_HEADER`, `CSRF_TTL_MS`, `csrfSubject`, `issueCsrfToken`, `verifyCsrfToken`, `crossOriginReason` |
| data | `QueueSource`, `visibleTo`, `MAX_SCAN`, `QUEUED_STATES`, `presentQueued`, `presentFailed`, `presentDetail`, `buildOverview` |
| HTTP | `createDashboardHandler`, `FLUSH_PHRASE`, `encodeCursor`, `decodeCursor`, types `AuditEvent`, `DashboardHandler` |
| metrics | `MetricsRecorder`, `DatabaseMetricsStore`, `MemoryMetricsStore`, `createDashboardTables`, `DASHBOARD_TABLES`, `BUCKET_BOUNDS_MS`, `bucketOf`, `percentile` |
| other | `createRedactor`, `ELIDED`, `resolveSettings`, `CONFIG_KEY`, `DEFAULT_PATH`, `sanitizeTasks`, `QueueDashboardError`, `PROBLEMS` |

### 2.2 `/provider`

| Export | Token name or meaning |
|---|---|
| `QueueDashboardServiceProvider` (default) | the provider |
| `QueueDashboardGateToken` | `strutvane.queue-dashboard.gate` |
| `QueueDashboardScheduleToken` | `strutvane.queue-dashboard.schedule` |
| `QueueDashboardAuditToken` | `strutvane.queue-dashboard.audit` |
| `QueueDashboardRecorderToken` | `strutvane.queue-dashboard.recorder` |
| `HOOK_NAME` | `queueDashboard.serve` |
| `auditToLogger(logger)` | default audit sink |

### 2.3 `/installer`

Default `installer` with `install` and `uninstall`.

## 3. Module by module

### 3.1 Access

```mermaid
classDiagram
  %% The gate the app binds and the decision it produces.
  class DashboardGate {
    <<interface>>
    +authorize(request, context) bool
    +can(ability, context) bool
  }
  class AccessPolicy {
    +gate DashboardGate
    +local bool
    +localManage bool
    +localPayloads bool
    +allowList BlockList
  }
  class AccessDecision {
    +kind string
    +mode string
    +tenant string
    +manage bool
    +payloads bool
  }
  AccessPolicy --> DashboardGate
  AccessPolicy ..> AccessDecision : decideAccess
```

`decideAccess` order:

1. An `ipAllowList` miss hides.
2. With a gate: `authorize` must return `true` (errors hide); `manage` and `payloads` come from `can` (absent or error means no).
3. Without a gate: hidden unless `local` (which itself requires `APP_ENV=local`), a loopback peer, a loopback `Host` and URL host, and no `Forwarded`, `X-Forwarded-*` or `X-Real-IP` header.

`platformGate({ roles, payloadRoles })`: refuses actors with a tenant. With a `PermissionProvider` it asks `can(actor, permission, { type: 'queueDashboard' })`. Without one it uses role names (`admin` for view and manage by default; no payload role by default).

`permissionName()` accepts only `<resource>.<action>`, enforced by a type and at load time.

### 3.2 CSRF

Token: `<expires>.<base64url HMAC-SHA256>` over `strutvane-queue-dashboard:<subject>:<expires>`, valid 8 hours. `csrfSubject` is a JSON array of actor type, id and tenant (so ids cannot collide), or `local`. `verifyCsrfToken` accepts any of the derived keys (rotation) with constant-time compare. `crossOriginReason` rejects a different `Origin` or a `Sec-Fetch-Site` other than `same-origin`.

### 3.3 QueueSource

| Method | Behaviour |
|---|---|
| `decode(payload)` | `EnvelopeSigner.decode`; unverified keeps a reason code |
| `connections()` | each connection with driver, default queue and table name (database driver only) |
| `snapshot(extra)` | grouped `SUM(CASE ...)` per queue for database connections (500 queues max); `driver.size` for others (50 max); `sync` skipped |
| `listJobs(filter, scope)` | keyset page by `(available_at, id)`; job filter by `LIKE` then verified check; scope filter; scans at most `MAX_SCAN` (2000) in chunks of 200 |
| `listFailed(filter, scope)` | keyset by `(failed_at, id)` descending; memory failed store filtered in process |
| `findJob(id)` | each database queue table, then the failed store |
| `flushFailed(scope)` | platform: `failed.flush()`; tenant: forget up to 500 of its own, `more` if further |
| `listBatches` / `findBatch` | batch tables, or `queue_dashboard_unavailable` under `sync` |

```mermaid
classDiagram
  %% Rows returned by the source.
  class QueueSource {
    +snapshot() Promise
    +listJobs(filter, scope) Promise
    +listFailed(filter, scope) Promise
    +findJob(id) Promise
    +flushFailed(scope) Promise
    +listBatches(filter) Promise
    +findBatch(id) Promise
  }
  class QueuedRow {
    +id string
    +state string
    +attempts int
    +availableAt int
  }
  class FailedRow {
    +id string
    +job string
    +failedAt int
  }
  class Decoded {
    +verified bool
    +envelope Envelope
    +reason string
  }
  QueueSource ..> QueuedRow
  QueueSource ..> FailedRow
  QueuedRow --> Decoded
  FailedRow --> Decoded
```

1. A row is one union: queued or failed.
2. `visibleTo(decoded, scope)` is true for platform callers, or for a verified envelope with the same tenant.

### 3.4 Presenters and redaction

`common()` adds `verified`, `job`, `tenantId` (platform only), batch and chain info. An unverified row shows job `(unverified)` and the reason. `error()` returns only `name` and `code` when payloads are not allowed; otherwise the redacted message (and stack, 8000 max, in detail). `presentDetail` adds envelope facts (tries, timeout, backoff, chain, batch, unique) and `data` only when payloads are allowed (`payload: 'shown' | 'hidden' | 'unverified'`). Redaction: the framework's sensitive keys plus `redact`, free-text secret patterns, bounded depth and size.

### 3.5 Recorder

| Event | Effect |
|---|---|
| `queue.job.queued` | `queued++` in the minute delta |
| `queue.job.processed` | `processed++`, runtime sum, max, histogram; worker count; recent row |
| `queue.job.failed` | `failed++`; worker `lastError`; recent row |
| `queue.job.released` | `released++`; recent row |
| `queue.job.skipped` | recent row only |
| `queue.job.processing`, `queue.worker.*` | worker status and heartbeat |
| `queue.batch.finished` | ignored (batches are read from tables) |

Bounds: 5000 delta keys and 5000 recent rows (oldest dropped and counted). Flush writes one batch; a flush requested while one runs shares one follow-up. A failed write restores counters. Prune runs hourly.

### 3.6 Metrics stores

`MetricsStore`: `write`, `totals`, `series`, `recent`, `history`, `workers`, `prune`. `DatabaseMetricsStore` upserts metrics by id (`ON CONFLICT` or `ON DUPLICATE KEY UPDATE`, adding counters) and workers by id; inserts recent jobs ignoring duplicates. `MemoryMetricsStore` is used for a `sync` default connection or no database.

Percentiles: 15 fixed bounds from 5 ms to 300 s plus overflow (16 counters); `percentile` interpolates inside the bucket, capped by the observed maximum.

`buildOverview` adds rows per queue and in total, `throughputPerMinute`, `failureRate`, runtime stats, top 50 jobs, and `resample` to about 60 chart points.

### 3.7 HTTP handler

Routes under `path`:

| Route | Method | Who |
|---|---|---|
| `/`, `''` | GET | allowed callers (page) |
| `/assets/app.js`, `/assets/app.css` | GET | allowed callers, cached 1 day private |
| `/api/session` | GET | abilities, CSRF token, connections |
| `/api/overview?window&connection` | GET | platform only |
| `/api/jobs?connection&state&queue&job&cursor&limit` | GET | tenant filtered |
| `/api/completed?status&...` | GET | platform only |
| `/api/failed?...` | GET | tenant filtered |
| `/api/job?id` | GET | tenant filtered |
| `/api/batches`, `/api/batch?id` | GET | platform only |
| `/api/workers`, `/api/schedule` | GET | platform only |
| `/api/failed/retry`, `/forget`, `/flush` | POST | manage |
| `/api/batches/cancel` | POST | manage and platform |

`serve` returns `undefined` for hidden callers; `fetch` returns a plain 404 in that case (for standalone use). Query strings are read by `QueryReader` (unknown or repeated parameter refused; `ID_PATTERN`, `NAME_PATTERN`, `JOB_PATTERN`; limit 1 to 100, default 25). Cursors are AES-256-GCM, key derived with HKDF from the CSRF key, the caller's subject as additional data.

## 4. Flows in detail

### 4.1 Boot

```mermaid
sequenceDiagram
  %% provider.ts.
  autonumber
  participant App as Application
  participant P as Provider
  participant R as MetricsRecorder
  participant H as createDashboardHandler
  App->>P: register(app)
  P->>P: resolveSettings
  App->>P: boot(app)
  P->>P: choose memory or database store
  P->>R: new, then manager.listen and start
  P->>P: QueueSource with EnvelopeSigner from keyring
  P->>H: build handler with CSRF keys
  P->>App: hook http.onRequest after auth.identity
```

1. Register.
2. A bad setting stops the boot here.
3. Boot; nothing happens when `enabled` is false.
4. The store depends on the default connection.
5. The recorder is only created when metrics are on; it is bound to its token.
6. Signing keys come from the keyring, derived for `queue`.
7. The handler needs `APP_KEY`, otherwise a config error.
8. The hook serves only paths under `path`.

### 4.2 Request and access

```mermaid
flowchart TD
  %% handler.ts serve().
  a["path under basePath?"]:::pkg
  b["decideAccess"]:::pkg
  h["return undefined: app answers 404"]:::pkg
  r["find route"]:::pkg
  n["problem queue_dashboard_not_found"]:::pkg
  m{"method allowed?"}:::pkg
  e["405 with allow header"]:::pkg
  run["run route with Context"]:::pkg
  err["known error to problem, other to internal error"]:::pkg
  a --> b
  b -- "hidden" --> h
  b -- "allow" --> r
  r -- "none" --> n
  r -- "found" --> m
  m -- "no" --> e
  m -- "yes" --> run
  run -- "throws" --> err
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Access is decided before routing, so hidden callers learn nothing.
2. The context carries the access result, visibility flags and the cursor codec.

### 4.3 Overview

```mermaid
sequenceDiagram
  %% handler.ts overview().
  autonumber
  participant H as handler
  participant S as MetricsStore
  participant Q as QueueSource
  participant O as buildOverview
  H->>H: platformOnly and parse window
  H->>S: totals and series
  H->>Q: snapshot(queues seen in metrics)
  H->>S: workers not stopped
  H->>O: compute overview
  O-->>H: totals, queues, jobs, series
```

1. Tenants get 403.
2. A metrics read failure sets `metrics: false`.
3. A snapshot failure sets `queueSizes: false`.
4. Active workers are counted within the stale window.
5. The math is pure.
6. The JSON is returned.

### 4.4 Action: flush

```mermaid
sequenceDiagram
  %% handler.ts readAction then flush.
  autonumber
  participant B as Browser
  participant H as handler
  participant Src as QueueSource
  B->>H: POST api/failed/flush
  H->>H: crossOriginReason and verifyCsrfToken
  H->>H: manage, content type, body at most 4096 bytes
  H->>H: confirm equals flush failed jobs
  H->>Src: flushFailed(tenant scope)
  Src-->>H: removed and more
  H->>H: audit flush with count
  H-->>B: 200
```

1. The request arrives.
2. Failures here are audited as refused.
3. Then the body is read with a hard size cap.
4. A wrong phrase is 422.
5. A tenant only removes its own records.
6. The result says how many.
7. The audit goes to the hook or the logger (`warn`).
8. Done.

### 4.5 Job detail

`job()` finds the row (queue tables, then failed store). A tenant caller gets 404 for another tenant's job and for history of a finished job it cannot verify. History comes from `queue_dashboard_jobs`. If payloads are visible, a `view_payload` audit event is written (id only).

## 5. Types and schemas

Columns and indexes (migration in `src/install/stubs.ts`, same shape as `createDashboardTables`):

| Table | Columns | Index |
|---|---|---|
| `queue_dashboard_metrics` | `id` PK, `bucket_at`, `connection`, `queue`, `job`, `queued`, `processed`, `failed`, `released`, `runtime_total`, `runtime_max`, `h0`..`h15` | `bucket_at` |
| `queue_dashboard_jobs` | `id` PK, `job_id`, `connection`, `queue`, `job`, `status`, `attempt`, `duration_ms`, `error_code`, `recorded_at` | `recorded_at`, `job_id` |
| `queue_dashboard_workers` | `id` PK, `host`, `pid`, `connection`, `queues`, `status`, `started_at`, `last_seen_at`, `processed`, `failed`, `last_error` | `last_seen_at` |

```ts
interface AuditEvent { action: 'retry' | 'forget' | 'flush' | 'cancel_batch' | 'view_payload';
  at, actorId, actorType, tenantId, mode: 'gate' | 'local', target?, count?,
  outcome: 'ok' | 'not_found' | 'refused', errorCode? }
```

## 6. State machines

```mermaid
stateDiagram-v2
  %% A worker record.
  [*] --> Running : queue.worker.started
  Running --> Idle : queue.worker.idle
  Idle --> Running : job processing
  Running --> Stopped : queue.worker.stopping
  Idle --> Stopped : queue.worker.stopping
  Stopped --> [*] : last heartbeat written
```

1. `stale` is not stored: it is computed when `lastSeenAt` is older than `max(60000, flushSeconds * 3000)` ms.
2. A stopped worker is forgotten after its final beat is written.

## 7. Errors

| Code | HTTP | Meaning |
|---|---|---|
| `queue_dashboard_invalid_config` | 500 (boot) | bad setting or missing signing key |
| `queue_dashboard_invalid_query` | 400 | bad parameter or cursor |
| `queue_dashboard_invalid_body` | 400 | not JSON object or bad id |
| `queue_dashboard_confirmation_required` | 422 | confirmation missing or wrong |
| `queue_dashboard_csrf_mismatch` | 403 | origin or token wrong |
| `queue_dashboard_forbidden` | 403 | no `manage` ability |
| `queue_dashboard_tenant_scope` | 403 | cross-tenant view for a tenant caller |
| `queue_dashboard_not_found` | 404 | missing or not visible |
| `queue_dashboard_method_not_allowed` | 405 | wrong method |
| `queue_dashboard_payload_too_large` | 413 | body over 4 KiB |
| `queue_dashboard_unsupported_media_type` | 415 | not JSON |
| `queue_dashboard_action_failed` | 409 | the queue refused the retry |
| `queue_dashboard_unavailable` | 503 | tables, connection or batch store missing |
| `queue_dashboard_internal_error` | 500 | unexpected |

Body: RFC 9457 `{ type: 'about:blank', title, status, code, detail?, hint }`.

## 8. Configuration resolution

1. `register` calls `resolveSettings` on `config('queueDashboard')`.
2. `path` must match `^/[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*$`, at most 128.
3. `ipAllowList` entries must be IPs or CIDRs; `redact` entries match `^[A-Za-z0-9_.-]{1,64}$`; integers are range checked; booleans strict.
4. Queue table names come from the app's `queue` config (`connections.*.table`, `failed.table`, `batching.table`, `batching.jobsTable`) with `DEFAULT_QUEUE_TABLES` as defaults.
5. `QUEUE_DASHBOARD_ENABLED` is read by the generated config with `env.boolean`.

## 9. Extension points

| Point | Use |
|---|---|
| `QueueDashboardGateToken` | own `authorize` and `can` |
| `platformGate({ roles, payloadRoles })` | role fallback without a permission provider |
| `QueueDashboardScheduleToken` | feed the Schedule view |
| `QueueDashboardAuditToken` | send audit events to your log |
| `QueueDashboardRecorderToken` | call `flush()` in scripts or tests |
| `createDashboardHandler` | mount it yourself |

## 10. Tests

| Area | Files |
|---|---|
| access, CSRF | `access.test.ts`, `csrf.test.ts`, `handler-access.test.ts` |
| actions and jobs | `handler-actions.test.ts`, `handler-jobs.test.ts` |
| tenancy matrix | `tenancy.test.ts` |
| recorder, store, overview | `recorder.test.ts`, `store.test.ts`, `overview.test.ts` |
| parsing and redaction | `query.test.ts`, `redact.test.ts` (both with `fast-check`) |
| UI, settings, installer, types | `ui.test.ts`, `settings.test.ts`, `installer.test.ts`, `types.test-d.ts` |
| real engines | `integration.test.ts`, `source-edges.test.ts` |

## 11. Limits and open items

- One open hardening item, tracked privately.
- Metrics are per process and approximate (histogram percentiles); a crashed process loses its last seconds.
- Jobs outside the database cannot be listed.
- Retrying runs a job again, so jobs should be idempotent; under `sync` the retry runs inside the request.
- A tenant-filtered page may stop early after scanning 2000 rows and continue with the cursor.
- The redaction patterns are a copy of a shared set.
