# Queue dashboard: High-Level Design

> **npm:** `@strutvane/queue-dashboard` · **Version read:** 0.1.0 · **Code read from:** repo `strutvane-queue-dashboard`, `main` snapshot · **Laravel equivalent:** Horizon · **Status:** 0.1.0, first release (per its README) · **See also:** [LLD](LLD.md), [ecosystem overview](../README.md)

## 1. At a glance

The queue dashboard shows what your background jobs are doing, and lets a platform operator act on failed ones.

| View | What it shows |
|---|---|
| Overview | jobs per minute, processed, failed, failure rate, p50/p95/p99 runtime, waiting jobs, active workers, a chart, per queue and per job |
| Jobs | pending, delayed and reserved jobs, oldest first |
| Completed | recent outcomes: processed, failed, released, skipped |
| Failed | failed jobs with redacted error; retry, forget, flush |
| Job detail | state, attempts, limits, chain, batch, history, and the payload if allowed |
| Batches | progress and members; cancel |
| Workers | each `queue:work` process with its heartbeat |
| Schedule | your scheduled tasks, if you connect a source |

It does not run jobs itself. The framework's queue does that. This package **reads** the queue, **records** its events, and **calls** the queue manager for the few actions.

It is **closed by default**: until you grant access it answers exactly like a path your app does not have.

## 2. Where it sits

```mermaid
flowchart LR
  %% The queue dashboard among its neighbours. Edges name the mechanism.
  op(["Platform operator"]):::actor
  app["Developer's app<br/>gate, config/queue-dashboard.ts"]:::app
  fw["@strutvane/framework<br/>queue, hooks, keyring, container"]:::pkg
  qd["@strutvane/queue-dashboard"]:::pkg
  auth["@strutvane/auth<br/>(optional)"]:::pkg
  db[("Database<br/>jobs, failed_jobs, batches,<br/>queue_dashboard_* tables")]:::ext
  op -- "HTTP: page and JSON API" --> qd
  app -- "installer contribution (package.json strutvane)" --> qd
  app -- "container token: gate, schedule, audit" --> qd
  qd -- "container tokens, hooks, contracts" --> fw
  auth -- "container token PermissionProvider (through the framework)" --> qd
  qd -- "reads queue tables, writes own tables" --> db
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The operator opens `/_strutvane/queues`.
2. The app decides who is allowed, by binding a gate.
3. The package asks the framework for the queue manager, keyring and database.
4. It never imports another add-on.

### Framework subpaths it imports

| Subpath | What is imported |
|---|---|
| `@strutvane/framework` | `Application`, `ServiceProvider`, `DatabaseConnectionToken`, `KeyringToken` (`defineConfig` in the generated config) |
| `@strutvane/framework/contracts` | `HTTP_HOOKS`, hook payload, `Actor`, `PermissionProvider`, `Logger` |
| `@strutvane/framework/core` | `ClockToken`, `HooksToken`, `LoggerToken`, `PermissionProviderToken`, `token` |
| `@strutvane/framework/database` | `Connection`, `sql`, `SqlFragment` |
| `@strutvane/framework/queue` | `QueueManagerToken`, `QueueManager`, `EnvelopeSigner`, `DEFAULT_QUEUE_TABLES`, event and envelope types |
| `@strutvane/framework/devkit` | installer types |
| `@strutvane/framework/schema` | only inside the generated migration |

### Which of the six mechanisms it uses

| Mechanism ([integration map](../../17-integration-map.md)) | Used? | How |
|---|---|---|
| Contracts (types) | yes | `Actor`, `PermissionProvider`, hook payload, `Logger` |
| Container tokens | yes | consumes framework tokens; provides gate, schedule, audit, recorder tokens |
| Hooks | yes | `http.onRequest`, handler `queueDashboard.serve` |
| Domain events | no | it listens to `QueueManager.listen` (the queue manager's own listener), not the event bus |
| Installer / package.json `strutvane` | yes | `strutvane.installer`, `strutvane.installs` |
| HTTP + manifest | partly | its own page and JSON API; it registers **no** manifest screen, so `@strutvane/ui` is not needed |

## 3. Responsibilities and non-goals

**It does:** record queue metrics; show jobs, failures, batches, workers and schedule; retry, forget, flush and cancel with protection; keep tenants apart.

**It does not:**

| Not done | Note |
|---|---|
| Run or schedule jobs | the framework does |
| List jobs held outside the database (for example Redis) | only sizes are shown |
| Read job data while recording | events carry ids, names, timings and error codes only |
| Draw through `@strutvane/ui` | it ships its own page |
| Autoscale or manage worker processes | not built |

## 4. Building blocks

```mermaid
flowchart TB
  %% Two halves: recording (left) and serving (right).
  prov["QueueDashboardServiceProvider"]:::pkg
  rec["MetricsRecorder<br/>metrics/recorder.ts"]:::pkg
  store["Metrics store<br/>Database or Memory"]:::pkg
  h["HTTP handler<br/>http/handler.ts"]:::pkg
  acc["Access rules<br/>access.ts, csrf.ts"]:::pkg
  src["QueueSource<br/>data/source.ts"]:::pkg
  pres["Presenters and redactor<br/>data/present.ts, redact.ts"]:::pkg
  ov["Overview math<br/>data/overview.ts"]:::pkg
  ui["Page, script, style<br/>ui/"]:::pkg
  qm["Framework QueueManager"]:::pkg
  db[("Database")]:::ext
  prov --> rec
  prov --> h
  qm -- "events" --> rec
  rec --> store
  store --> db
  h --> acc
  h --> src
  h --> store
  h --> pres
  h --> ov
  h --> ui
  src --> db
  src --> qm
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Recording runs in every process that boots the app (web servers and `queue:work`).
2. Serving runs where the request arrives.
3. `QueueSource` is the only place that reads queue tables.

## 5. Key flows

### 5.1 Recording metrics

```mermaid
sequenceDiagram
  %% Queue events become per-minute counters and worker heartbeats.
  autonumber
  participant W as QueueWorker
  participant M as QueueManager
  participant R as MetricsRecorder
  participant S as MetricsStore
  participant DB as Database
  W->>M: process a job
  M->>R: listen event (processed, failed, released)
  R->>R: add to the minute bucket in memory
  R->>R: update worker counters
  Note over R,S: every flushSeconds
  R->>S: write(deltas, recent jobs, heartbeats)
  S->>DB: upsert counters in one batch
  R->>S: prune old rows hourly
```

1. A worker runs a job.
2. The queue manager reports events (never job data).
3. Counts and a runtime histogram are added in memory.
4. The worker's counters and status are updated.
5. The timer writes.
6. Counters are added to existing rows.
7. Old rows are removed by retention.

A failed write keeps the counters and retries; the queue is never slowed or broken.

### 5.2 Opening the dashboard

```mermaid
sequenceDiagram
  %% A refused caller gets the app's own 404.
  autonumber
  participant B as Browser
  participant P as Provider
  participant H as DashboardHandler
  participant A as decideAccess
  B->>P: GET /_strutvane/queues
  P->>H: serve(request, actor, ip, permissions)
  H->>A: allow list, gate or local mode
  alt hidden
    A-->>H: hidden
    H-->>P: undefined
    P-->>B: the app's normal 404
  else allowed
    A-->>H: mode, tenant, manage, payloads
    H-->>P: page with per-response nonce and CSRF token
    P-->>B: 200
  end
```

1. The browser asks for the page.
2. The hook runs after authentication, so the actor is known.
3. Access is decided before the route is looked at.
4. A refused caller gets the decision "hidden".
5. The handler gives no answer.
6. The app's router answers as for any unknown path.
7. An allowed caller's decision records mode, tenant and abilities.
8. The page gets a strict content security policy and a token.
9. The browser receives it. The script then calls the JSON API, which applies the same rules on every request.

### 5.3 Retrying a failed job

```mermaid
sequenceDiagram
  %% State-changing actions need origin, token, ability and typed confirmation.
  autonumber
  participant B as Browser
  participant H as DashboardHandler
  participant Src as QueueSource
  participant M as QueueManager
  participant Au as AuditHook
  B->>H: POST api/failed/retry with CSRF header
  H->>H: same origin and valid token
  H->>H: manage ability, JSON, small body
  H->>H: confirm equals the job id
  H->>Src: failed.find(id) and tenant visibility
  H->>M: retryFailed(id)
  M-->>H: done or refused
  H->>Au: audit event (actor, tenant, action, outcome)
  H-->>B: 200 or problem
```

1. The browser posts.
2. A cross-site request or bad token is refused and audited.
3. A caller without `manage` is refused and audited.
4. The typed confirmation prevents accidents.
5. A job of another tenant looks like a missing job.
6. The framework re-verifies the signature before queueing it again.
7. The queue may refuse (changed `APP_KEY`, unregistered job name).
8. Every action is audited.
9. The result returns.

### 5.4 What a tenant sees

A signed-in actor with a `tenantId` only ever sees jobs whose **signed** envelope names its tenant. Views that span tenants (overview, completed, batches, workers, schedule, cancel batch) answer 403. This rule is enforced by the handler, independently of the gate.

## 6. Data it owns

Three tables, all marked `internal`. It also reads the framework's `jobs`, `failed_jobs`, `job_batches` and `job_batch_jobs`.

```mermaid
erDiagram
  %% Own tables. No foreign keys: metrics outlive jobs.
  QUEUE_DASHBOARD_METRICS {
    varchar id PK "key of bucket, connection, queue, job"
    int bucket_at "start of the minute, epoch ms"
    varchar connection
    varchar queue
    varchar job
    int queued
    int processed
    int failed
    int released
    int runtime_total "milliseconds"
    int runtime_max
    int h0_to_h15 "runtime histogram counters"
  }
  QUEUE_DASHBOARD_JOBS {
    varchar id PK
    varchar job_id "queue job id"
    varchar status "processed, failed, released, skipped"
    int attempt
    int duration_ms
    varchar error_code
    int recorded_at
  }
  QUEUE_DASHBOARD_WORKERS {
    varchar id PK "one per worker process run"
    varchar host
    int pid
    varchar status "running, idle, stopped"
    int last_seen_at
    int processed
    int failed
    varchar last_error
  }
```

1. `h0` to `h15` are 16 real columns; the diagram shows them as one.
2. Times are epoch milliseconds (`bigInteger`).

### Worker and job states

```mermaid
stateDiagram-v2
  %% A queued job as the dashboard reports it.
  [*] --> Delayed : available later
  [*] --> Pending : available now
  Delayed --> Pending : time arrives
  Pending --> Reserved : a worker takes it
  Reserved --> Processed : success
  Reserved --> Pending : released for retry
  Reserved --> Failed : out of tries
  Failed --> Pending : retry action
  Failed --> Forgotten : forget or flush
  Processed --> [*]
  Forgotten --> [*]
```

1. `pending`, `delayed` and `reserved` are computed from `available_at` and `reserved_until`.
2. A worker is shown as `stale` when its heartbeat is older than the stale limit.

## 7. Configuration

Env key: `QUEUE_DASHBOARD_ENABLED` (generated config default `true`). Also used: `APP_ENV`, `APP_KEY` (through the keyring).

| `config/queue-dashboard.ts` | Default | Meaning |
|---|---|---|
| `enabled` | `true` | serve and record |
| `path` | `/_strutvane/queues` | URL prefix |
| `local` / `localManage` / `localPayloads` | `true` / `false` / `false` | local mode |
| `ipAllowList` | none | client IPs or CIDR ranges |
| `redact` | `[]` (installer: `email`, `phone`) | more payload keys to hide |
| `pollSeconds` | `5` (2 to 300) | page refresh |
| `metrics.enabled` | `true` | record metrics |
| `metrics.retentionDays` | `7` (1 to 90) | per-minute metrics |
| `metrics.recentHours` | `24` (1 to 720) | recent outcomes |
| `metrics.flushSeconds` | `5` (1 to 300) | write interval |

An invalid value stops the boot and names the setting.

## 8. Security

The repo ships a `THREAT-MODEL.md`. The protections:

| Area | Protection |
|---|---|
| Access | deny by default; only a literal `true` from the gate admits; a throwing gate hides |
| Platform only | `platformGate()` refuses any actor with a `tenantId`; permissions `queueDashboard.view`, `.manage`, `.payloads` |
| Tenancy | handler rules independent of the gate; verified envelope tenant; sealed caller-bound cursors |
| Payloads | hidden by default; redacted and bounded when shown; each view audited |
| Forged rows | envelopes are verified with `EnvelopeSigner` (from `APP_KEY`); unverified rows show nothing from the payload |
| Actions | POST only, JSON, same origin, CSRF token bound to actor and expiry, typed confirmation, separate `manage` ability, audit |
| XSS | page writes data with `textContent`; nonce-based CSP, no inline script |
| Injection | strict parameter patterns; bound SQL through `sql` |
| Size limits | page size 100, scan 2000 rows per request, bodies 4 KiB |
| Local mode | `APP_ENV=local`, loopback address and host, no forwarding headers; read-only unless opted in; for your own machine only |
| Caching and framing | `no-store`, `frame-ancestors 'none'`, `X-Frame-Options: DENY` |

There is one open hardening item, tracked privately.

**Tip:** with `@strutvane/auth`, add `queueDashboard` to `wildcardExclude` in `config/auth.ts`, so a `'*'` role does not receive these permissions by accident.

## 9. Failure handling

| Failure | Result |
|---|---|
| Metrics tables missing | warned at most once a minute; overview says `metrics: false` |
| Queue tables missing | `queueSizes: false`, or 503 on lists |
| No database or `sync` connection | metrics kept in memory |
| Recorder error | swallowed; queue unaffected |
| Buffers full | oldest aggregates dropped and logged |
| Write fails | counters restored and retried |
| Unexpected error | logged; `queue_dashboard_internal_error` |
| Audit hook throws | the action still succeeded; the error is ignored |

## 10. Install and enable

```bash
node strut add queue-dashboard
node strut queue:table
node strut migrate
```

The installer writes `config/queue-dashboard.ts` and the migration `2026_11_29_000000_create_queue_dashboard_tables.ts`, adds `QUEUE_DASHBOARD_ENABLED` to `.env` and `.env.example`, and lists the provider. Then grant access:

```ts
app.container.value(QueueDashboardGateToken, platformGate())
```

Uninstall keeps the config, the migration and the data.

## 11. Decisions and references

| Reference | Subject |
|---|---|
| The repo's `THREAT-MODEL.md`, `SECURITY.md` | threats and reporting |
| [RFC-0006](../../rfcs/0006-queues-and-background-work.md) | queues and observability events |
| [RFC-0003](../../rfcs/0003-errors-and-messages.md) | problem codes |
| [Integration map](../../17-integration-map.md) | allowed connections |

**Where code and docs differ:** `THREAT-MODEL.md` calls the first version "0.1.0 (planned as 0.3.0-next.0)" and its header says 0.3.0-next.0; `package.json` says 0.1.0.
