# @strutvane/health: High-Level Design

> - **npm:** `@strutvane/health` 0.2.1 (released)
> - **Read from:** the `main` snapshot of `strutvane-health`
> - **Laravel equivalent:** `spatie/laravel-health`
> - **Other file:** [LLD](LLD.md). Index: [../README.md](../README.md)

## 1. At a glance

An app that "is up" can still be broken: a migration never ran, the disk is full, the cache returns wrong values, debug mode was left on. `@strutvane/health` runs **checks** for these, keeps their **history**, sends **alerts**, gives CI an **exit code** and gives monitors a **protected JSON endpoint**.

| Part | What it gives |
|---|---|
| Nine built-in check types | database, migrations, cache, disk space, storage, app key, debug mode, environment, heartbeats |
| Custom checks | `defineCheck({ name, run })` returning `Result.ok`, `warning`, `failed` or `skipped` |
| CLI | `node strut health:check` (exit 0, 1 or 2) and `node strut health:list` |
| Endpoint | `GET /health.json`, token or policy, never public |
| History | table `health_check_results` |
| Alerts | Slack, signed webhook, mail (your transport), throttled, with recovery messages |

The framework's `/up` route stays the public **liveness** probe ("the process answers"). This package is the detailed **readiness** view.

## 2. Where it sits

```mermaid
flowchart LR
  %% Health among its neighbours. Arrow labels name the integration-map mechanism.
  monitor(["Uptime monitor or admin"]):::actor
  operator(["Operator, CI or cron"]):::actor
  app["The app: config/health.ts, .env, providers"]:::app
  health["@strutvane/health"]:::pkg
  fw["@strutvane/framework<br/>container, routes, database, cache, console"]:::pkg
  db[("Database")]:::ext
  slack[("Slack or webhook")]:::ext

  app -- "lists HealthServiceProvider" --> health
  health -- "container tokens: reads Database, Cache, Storage,<br/>HttpClient, Logger, Clock and binds HealthToken" --> fw
  cli["node strut"]:::pkg -- "package.json contribution:<br/>commands and installer" --> health
  operator --> cli
  monitor -. "HTTP: GET /health.json" .-> health
  health -- "history table" --> db
  health -. "HTTPS alert" .-> slack

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The app lists the provider. Everything else is resolved lazily.
2. The package talks to the database, cache and HTTP client only through container tokens.
3. The CLI finds the commands from `package.json` without booting the app. Each command then boots it.

**Framework subpaths imported:**

| Subpath | Used for |
|---|---|
| `@strutvane/framework` | `ServiceProvider`, `Route`, `defineRoutes`, `loadApplication`, `isBootError`, `BootError`, `keyProblem`, `HttpClient`, `CacheStore`, tokens (`CacheManagerToken`, `DatabaseConnectionToken`, `HttpClientToken`, `StorageManagerToken`) |
| `@strutvane/framework/contracts` | `Logger`, `StorageDisk` (types) |
| `@strutvane/framework/core` | `token`, `Token`, `ClockToken`, `LoggerToken`, `NotFoundError`, `RateLimitedError`, `UnauthenticatedError`, `REDACTED`, `sensitiveKeyMatcher` |
| `@strutvane/framework/console` | `defineCommand`, `EXIT`, command types |
| `@strutvane/framework/database` | `sql`, `Connection`, `MIGRATIONS_TABLE` |
| `@strutvane/framework/devkit` | installer types |
| `@strutvane/framework/schema` | `migration` (inside the migration file it writes) |

**Mechanisms used:** 1 contracts, 2 container tokens (binds `HealthToken`, `HealthEnvToken` and `HealthMailerToken` are looked up if the app binds them), 5 `package.json` contributions (`commands`, `installer`, `installs`), 6 HTTP (the JSON endpoint; it is not part of the admin manifest). **Not used:** hooks, domain events.

## 3. Responsibilities and non-goals

**Does:** run checks safely (timeout, errors become results), remove secrets from their output, store and prune history, alert with throttling, serve a protected report.

**Does not:**

| Not done | Note |
|---|---|
| A dashboard screen | No UI; history is read by the endpoint and CLI |
| Scheduling itself | You schedule `health:check` with cron, a systemd timer or the platform |
| Replace `/up` | `/up` stays the framework's public liveness probe |
| Send mail itself | You bind a transport under `HealthMailerToken` |

## 4. Building blocks

```mermaid
flowchart TB
  %% Inside the package.
  provider["HealthServiceProvider<br/>provider.ts"]:::pkg
  settings["resolveHealthSettings<br/>settings.ts"]:::pkg
  svc["Health service<br/>health.ts"]:::pkg
  runner["runChecks<br/>runner.ts"]:::pkg
  checks["Built-in and custom checks<br/>checks/*"]:::pkg
  clean["sanitize.ts"]:::pkg
  report["report.ts, result.ts"]:::pkg
  store["ResultStore<br/>history/store.ts"]:::pkg
  notify["Notifier and channels<br/>notify/*"]:::pkg
  http["healthEndpoint<br/>http/endpoint.ts"]:::pkg
  cli["commands.ts"]:::pkg

  provider --> settings
  provider --> svc
  provider --> http
  cli --> svc
  http --> svc
  svc --> runner
  runner --> checks
  runner --> clean
  svc --> report
  svc --> store
  svc --> notify

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Two doors lead to one `Health` service: the CLI and the HTTP endpoint.
2. The runner is the only way a check is executed, so timeouts and sanitizing apply to custom checks too.
3. Only `Health.run()` (CLI) writes history and sends alerts. The endpoint is read-only.

## 5. Key flows

### 5.1 `node strut health:check`

```mermaid
sequenceDiagram
  %% The scheduled run: checks, history, alerts, exit code.
  autonumber
  participant Op as Scheduler
  participant Cmd as health_check
  participant App as Application
  participant H as Health
  participant R as Runner
  participant S as Store
  participant N as Notifier
  Op->>Cmd: node strut health:check
  Cmd->>App: loadApplication then boot
  Cmd->>H: run(only, store, notify)
  H->>R: all checks in parallel
  R-->>H: sanitized results
  H->>S: save then prune
  H->>N: notify(report)
  N-->>H: alerted, recovered, suppressed
  H-->>Cmd: report and problems
  Cmd->>App: shutdown
  Cmd-->>Op: table and exit code
```

1. Cron or CI calls the command.
2. The command boots the app. A boot failure is reported and exits 1, because for a monitor that is the worst failure.
3. `--only`, `--skip-history` and `--skip-notifications` become run options.
4. Checks run concurrently, each with a deadline.
5. Every result is sanitized before it leaves the runner.
6. The report is stored in one transaction, then old rows are pruned (`keep_days`).
7. Alerts are decided per check.
8. Delivery problems are only logged and listed.
9. History or alert problems do not change the check results.
10. The app is shut down so connections close.
11. Exit 0 is healthy, 1 is failed (or warned with `--fail-on warning`), 2 is a usage error.

### 5.2 `GET /health.json`

```mermaid
sequenceDiagram
  %% A monitor reads the endpoint. The credential is checked before anything else.
  autonumber
  participant M as Monitor
  participant E as Endpoint
  participant C as Cache
  participant H as Health
  M->>E: GET /health.json with bearer token
  alt nothing configured
    E-->>M: 404 like any unknown route
  else token and policy both fail
    E->>C: count the failure for this IP bucket
    E-->>M: 401, or 429 after too many
  else allowed
    E->>H: current(cache_seconds)
    H-->>E: fresh or shared report
    E-->>M: 200 ok or warning, 503 failed
  end
```

1. The monitor sends `Authorization: Bearer <token>` or `X-Health-Token`. The query string is ignored.
2. With no token and no policy the endpoint does not reveal that it exists.
3. A refused request is counted per IPv4 address or IPv6 /64.
4. After `max_failed_attempts` in a minute the refusals become 429. A **valid** credential is never blocked by this counter.
5. An allowed request asks for a report.
6. A report younger than `cache_seconds` is reused. Concurrent requests share one run.
7. The HTTP status alone tells an uptime monitor whether to page someone.

### 5.3 Alerting

```mermaid
sequenceDiagram
  %% One check keeps failing, then recovers.
  autonumber
  participant N as Notifier
  participant C as Cache
  participant Ch as Channels
  N->>C: add sent slot for database failed
  C-->>N: true, first time
  N->>Ch: alert
  N->>C: add the same slot again
  C-->>N: false, throttled
  Note over N,C: later the check is ok again
  N->>C: forget alerted marker
  C-->>N: true, it had alerted
  N->>C: forget both sent slots
  N->>Ch: recovery message
```

1. The throttle slot is claimed with the cache's atomic `add`, so two servers never both send.
2. The first claim wins.
3. Each channel is sent independently.
4. The next run tries again.
5. It is refused for `throttle_minutes`.
6. When the check is `ok`, the "alerted" marker is removed.
7. Only a check that had alerted produces a recovery.
8. Its slots are cleared so a relapse alerts at once.
9. One recovery message goes out (unless `recovery` is off).

### 5.4 Check status

```mermaid
stateDiagram-v2
  %% Status of one check across runs.
  [*] --> Ok
  Ok --> Warning : above warn threshold
  Ok --> Failed : above fail threshold or error
  Warning --> Failed : gets worse
  Failed --> Ok : recovered
  Warning --> Ok : recovered
  Ok --> Skipped : does not apply
  Skipped --> Ok : applies again
```

1. The overall status is the worst of all checks, and `skipped` counts as `ok`.
2. A move from warning to failed uses a different throttle slot, so it alerts again at once.

## 6. Data it owns

```mermaid
erDiagram
  %% One table. One row per check per run; rows of one run share the batch id.
  HEALTH_CHECK_RESULTS {
    int id PK
    varchar batch "run id, indexed"
    varchar check_name
    varchar check_label
    varchar status "ok warning failed skipped"
    varchar summary
    text message "nullable"
    text meta "nullable, JSON text"
    int duration_ms
    int ran_at "epoch ms, bigint, indexed"
  }
```

1. The migration creates it as **internal** (no generated API, screen or sidebar entry) and **global** (one table for the whole app, not per tenant).
2. An extra index covers `(check_name, ran_at)`.
3. It is kept for `keep_days` (default 7) and pruned by `health:check`.

## 7. Configuration

`config/health.ts`, validated at boot. Secrets come from `.env`.

| Key | Default |
|---|---|
| `timeout_ms` | 5000 |
| `endpoint.enabled` / `path` | `true` / `/health.json` |
| `endpoint.token` (`HEALTH_CHECK_TOKEN`) | empty, at least 32 characters when set |
| `endpoint.expose_messages` / `cache_seconds` / `max_failed_attempts` | `false` / 10 / 10 |
| `history.enabled` / `keep_days` | `true` / 7 |
| `checks.database` | on, `warn_ms` 100, `fail_ms` 1000 |
| `checks.disk_space` | on, `storage`, 70% and 90% |
| `checks.storage` | on, `storage/framework` and `storage/logs`, optional `disk` |
| `checks.migrations`, `cache`, `app_key`, `debug_mode`, `environment` | on |
| `checks.heartbeats` | empty list |
| `notifications.on` / `throttle_minutes` / `recovery` | `failed` / 60 / `true` |
| `HEALTH_SLACK_WEBHOOK_URL`, `HEALTH_WEBHOOK_URL`, `HEALTH_WEBHOOK_SECRET`, `HEALTH_MAIL_TO` | empty |

## 8. Security

| Risk | Protection |
|---|---|
| The endpoint leaks infrastructure details | Token or policy required, else 404; `no-store` and `noindex` |
| Token guessing | Constant-time comparison of SHA-256 digests, per-client failure counter, the app's `api` group limit |
| Token in logs | Never read from the query string |
| Secrets inside error messages | All results pass through `sanitize.ts`: known env secrets and their encodings, URL credentials, `key=value` secrets, auth headers, sensitive meta keys |
| Huge or forged output | Summaries 200 and messages 1000 characters, control characters stripped |
| SSRF through webhook URLs | `https` only, the framework `HttpClient` guard, no redirects, Slack host pinned to `hooks.slack.com` |
| Forged alerts at the receiver | HMAC-SHA256 over `timestamp.body` |
| Probing files elsewhere | Check paths must stay inside the app (no `..`, not absolute) |
| A broken custom policy | A policy that throws **denies** |

## 9. Failure handling

| Failure | Result |
|---|---|
| A check hangs | `failed: timed out after N ms`, its `signal` is aborted, others are unaffected |
| A check throws or returns garbage | `failed` result naming the check or the error code, no stack |
| History cannot be written | Warning in `problems`; the report is still valid |
| An alert channel fails | Others still send; the channel name and error code are logged, never the URL |
| Cache unavailable for throttling | The alert is sent anyway (better one too many than none) |
| Cache unavailable at the endpoint | The request is still refused, only counting is lost |
| Invalid config | Boot stops with `invalid_health_config`, listing all problems |
| App does not boot | `health:check` exits 1 and says why |

## 10. Install and enable

`node strut add health` (or `install:health` on framework 0.5+). It:

1. Writes `config/health.ts` if missing.
2. Writes the migration `database/migrations/2026_11_18_000000_create_health_check_results_table.ts`.
3. Adds a random `HEALTH_CHECK_TOKEN` to `.env` (empty in `.env.example`).
4. Adds `HealthServiceProvider` to `bootstrap/providers.ts` and `health` to `config/index.ts`.

Then run `node strut migrate` and schedule `node strut health:check`. Uninstall removes the provider, config entry and env key, and keeps the config file, migration and data.

## 11. Decisions and references

- [Integration map](../../17-integration-map.md) (container tokens).
- [RFC-0003](../../rfcs/0003-errors-and-messages.md) (problem errors used by the endpoint).
- [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md): why the history table is declared global.
- [Security model](../../12-security-model.md).
- **Doc differences in the code comments:** `checks/heartbeat.ts` and `notify/channels.ts` say the framework's scheduler, queue and mailer are not released. This package still does not use them: heartbeats are recorded by your own process and mail goes through your own transport.
