# @strutvane/health: Low-Level Design

> - **npm:** `@strutvane/health` 0.2.1 (released)
> - **Read from:** the `main` snapshot of `strutvane-health`
> - **Laravel equivalent:** `spatie/laravel-health`
> - **Other file:** [HLD](HLD.md). Index: [../README.md](../README.md)

## 1. Source layout

```text
src/
  index.ts                 # public entry (checks, service, stores, channels, settings)
  provider.ts              # HealthServiceProvider, createHealth(), env and mailer tokens
  commands.ts              # health:check and health:list
  installer.ts             # install and uninstall
  settings.ts              # config/health.ts validation and defaults
  health.ts                # Health service, HealthToken, UnknownCheckError
  check.ts                 # HealthCheck, CheckContext, defineCheck(), name rules
  result.ts                # CheckResult, Result builders, severity, thresholds
  report.ts                # HealthReport, createReport(), publicReport()
  runner.ts                # runChecks(): deadline, error capture, validation, sanitizing
  sanitize.ts              # removes secrets and control characters from results
  checks/
    built-in.ts            # builtInChecks(settings): the enabled checks in order
    options.ts             # invalidOption(), isContainedPath(), errorText()
    database.ts            # SELECT 1 and latency
    migrations.ts          # files in database/migrations against the migrations table
    cache.ts               # write, read, delete a probe key
    disk-space.ts          # statfs percent used
    storage.ts             # writable folders and optionally a storage disk
    app-key.ts             # APP_KEY and APP_PREVIOUS_KEYS
    debug-mode.ts          # APP_DEBUG per environment
    environment.ts         # .env.example keys present
    heartbeat.ts           # recordHeartbeat() and age of the last beat
  history/
    store.ts               # ResultStore, DatabaseResultStore, MemoryResultStore
    migration-stub.ts      # the migration file the installer writes
  http/
    endpoint.ts            # healthEndpoint(): token or policy, failure counting
    ip-bucket.ts           # IPv4 address or IPv6 /64 bucket
  install/
    config-stub.ts         # the config/health.ts source
    patch.ts               # careful edits of providers.ts and config/index.ts
  notify/
    channels.ts            # slackChannel, webhookChannel, mailChannel, signature()
    notifier.ts            # Notifier: throttle and recovery
```

## 2. Public API

### `@strutvane/health`

| Group | Exports |
|---|---|
| Checks | `defineCheck`, `checkProblem`, `checkLabel`, `CHECK_NAME`, `MAX_CHECK_NAME_LENGTH`, `MAX_CHECK_TIMEOUT_MS`, types `HealthCheck`, `CheckContext` |
| Factories | `databaseCheck`, `migrationsCheck`, `cacheCheck`, `diskSpaceCheck`, `storageCheck`, `appKeyCheck`, `debugModeCheck`, `environmentCheck`, `heartbeatCheck`, `builtInChecks` |
| Helpers | `recordHeartbeat`, `envKeys`, `migrationNames`, `CACHE_PROBE_PREFIX`, `HEARTBEAT_PREFIX`, `DEFAULT_WRITABLE_PATHS` |
| Results | `Result`, `severity`, `worstStatus`, `thresholdStatus`, `thresholdProblem`, `isHealthStatus`, `HEALTH_STATUSES` |
| Service | `Health`, `HealthToken`, `UnknownCheckError`, types `HealthOptions`, `RunOptions`, `RunOutcome`, `HealthAuthorizer` |
| Reports | `createReport`, `publicReport`, types `CheckRun`, `HealthReport` |
| Runner | `runChecks`, `failureFrom`, `DEFAULT_CHECK_TIMEOUT_MS` |
| Sanitizing | `sanitizeText`, `sanitizeMeta`, `sanitizeResult`, `secretValues` |
| History | `DatabaseResultStore`, `MemoryResultStore`, `RESULTS_TABLE`, `MAX_HISTORY_ROWS`, `MIGRATION_FILE_NAME`, `MIGRATION_PATH`, `MIGRATION_SOURCE` |
| Endpoint | `healthEndpoint`, `presentedToken` |
| Alerts | `slackChannel`, `webhookChannel`, `mailChannel`, `signature`, `Notifier` |
| Settings | `resolveHealthSettings`, `MIN_TOKEN_LENGTH`, `HealthSettings` |

### Other subpaths

| Subpath | Exports |
|---|---|
| `./provider` | `HealthServiceProvider`, `createHealth`, `HealthEnvToken`, `HealthMailerToken` |
| `./commands` | default command list, `healthCommands(deps)` |
| `./installer` | `installer` (also default) |

Token names: `strutvane.health`, `strutvane.health.env`, `strutvane.health.mailer`.

## 3. Module by module

### 3.1 Checks and results

```mermaid
classDiagram
  %% The contract every check follows.
  class HealthCheck {
    <<interface>>
    +string name
    +string label
    +number timeoutMs
    +run(context CheckContext) CheckResult
  }
  class CheckContext {
    +string basePath
    +string environment
    +object env
    +make(token Token) value
    +has(token Token) bool
    +config(path string) value
    +now() number
    +AbortSignal signal
  }
  class CheckResult {
    +string status
    +string summary
    +string message
    +object meta
  }
  HealthCheck ..> CheckContext : receives
  HealthCheck ..> CheckResult : returns
```

1. `run` may return a promise. `label` and `timeoutMs` are optional.
2. A name must match `^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`, at most 64 characters. A label is at most 100. A timeout is 1 to 60000 ms.
3. `meta` holds only strings, numbers, booleans and null.

### 3.2 Built-in checks

| Name | Factory, defaults | What fails |
|---|---|---|
| `database` | `databaseCheck({warnMs:100, failMs:1000})` | No connection, `SELECT 1` error, or latency at `failMs` |
| `migrations` | `migrationsCheck()` | Pending files (failed), ran without file (warning). No folder is skipped, no table means nothing ran |
| `cache` | `cacheCheck({warnMs:250, failMs:2000})` | Unknown store, error or wrong value; no cache manager is skipped. Probe key `health:probe:<random>`, TTL 60 s |
| `disk-space` | `diskSpaceCheck({path:'storage', 70, 90})` | Percent not available to the app, via `statfs` |
| `storage` | `storageCheck({paths, disk?})` | A probe file (`wx`, mode 0600) cannot be written and read, or the disk probe `health-checks/probe-...` fails |
| `app-key` | `appKeyCheck()` | `keyProblem()` for `app.key` / `APP_KEY` or any previous key. Never echoes a key |
| `debug-mode` | `debugModeCheck()` | `app.debug` true: failed in `production`, warning in `staging` |
| `environment` | `environmentCheck({ignore, required})` | Keys of `.env.example` missing, or required keys empty. Names only. No file is skipped |
| `<heartbeat>` | `heartbeatCheck({heartbeat, 120 s, 600 s})` | No beat, or too old. Name: `:` and `.` become `-` |

A bad factory option throws a `BootError` (`invalid_health_check`) at boot.

### 3.3 Service, runner, store, notifier

```mermaid
classDiagram
  %% Main classes and who uses whom.
  class Health {
    +register(checks List~HealthCheck~) Health
    +forget(name string) Health
    +authorizeUsing(authorizer function) Health
    +list() List~HealthCheck~
    +run(options RunOptions) Promise~RunOutcome~
    +current(maxAgeMs number) Promise~HealthReport~
  }
  class ResultStore {
    <<interface>>
    +save(report HealthReport) Promise~void~
    +latest() Promise~HealthReport~
    +history(options object) Promise~List~
    +prune(beforeMs number) Promise~number~
  }
  class DatabaseResultStore
  class MemoryResultStore
  class Notifier {
    +notify(report HealthReport) Promise~NotifyOutcome~
  }
  class NotificationChannel {
    <<interface>>
    +string name
    +send(notification) Promise~void~
  }
  ResultStore <|.. DatabaseResultStore
  ResultStore <|.. MemoryResultStore
  Health o-- ResultStore : optional
  Health o-- Notifier : optional
  Notifier o-- NotificationChannel
```

1. `register` refuses invalid checks (`invalid_health_check`) and duplicate names (`duplicate_health_check`). Use `forget` then `register` to replace a default.
2. `authorizeUsing` keeps only the last policy.
3. The provider uses `DatabaseResultStore` only when history is enabled and a database connection is bound. `MemoryResultStore` is for tests and other apps.
4. A notifier exists only if at least one channel and a default cache store exist.

## 4. Flows in detail

### 4.1 Provider (`provider.ts`)

1. `register()`: `resolveHealthSettings(config('health'))` validates everything, then `HealthToken` is bound lazily to `createHealth(app, settings)`.
2. If `endpoint.enabled`, it adds `Route.get(path, healthEndpoint(...)).name('health.json')` in the `api` group.
3. `createHealth()` builds the context factory (container, config, clock), reads the environment (`HealthEnvToken`, else `.env` under `process.env`), then the store, notifier and `builtInChecks(settings)`.

### 4.2 One check run (`runner.ts` → `runOne()`)

```mermaid
sequenceDiagram
  %% The life of one check execution.
  autonumber
  participant H as Health
  participant R as runOne
  participant Ck as Check
  participant S as sanitize_ts
  H->>R: check and options
  R->>R: start timer and AbortController
  par the check
    R->>Ck: run(context with signal)
    Ck-->>R: CheckResult or throw
  and the deadline
    R->>R: after timeoutMs abort and fail
  end
  R->>R: validated(result)
  R->>S: sanitizeResult(result, secrets)
  S-->>R: safe result
  R-->>H: CheckRun with durationMs
```

1. `Promise.all` runs every check at once.
2. The deadline is `check.timeoutMs` or the configured default. The timer is `unref`ed.
3. The check runs.
4. A throw becomes `failureFrom(error)`: summary is the error code, message the error text.
5. If the timer wins, the result is `timed out after N ms` and `signal` is aborted.
6. A missing or unknown status becomes `invalid result`.
7. Secrets and control characters are removed.
8. The safe result returns.
9. The run records its duration.

### 4.3 Service (`health.ts`)

- `run()`: `#select(only)` (throws `UnknownCheckError` listing known names), `#runChecks`, then `store.save` and `store.prune(now - keepDays*86400000)` inside one `try`, then `notifier.notify`. It never throws for failing checks.
- `current(maxAgeMs)`: returns `#last` if young, else joins `#inFlight` (single flight) and runs all checks. It does not store or notify.
- `createReport(id, time, runs)` derives the status with `worstStatus`, so it cannot disagree with the checks.

### 4.4 Endpoint (`http/endpoint.ts`)

```mermaid
flowchart TB
  %% Decision tree of one request to the endpoint.
  start["request"]:::pkg --> cfg{"token or policy set?"}:::pkg
  cfg -- "no" --> nf["404 NotFoundError"]:::ext
  cfg -- "yes" --> tok{"token matches, or policy returns true?"}:::pkg
  tok -- "yes" --> rep["health.current(cache_seconds)"]:::pkg
  tok -- "no" --> cnt["cache.increment failures, 60 s window"]:::pkg
  cnt -- "over max_failed_attempts" --> r429["429 RateLimitedError"]:::ext
  cnt -- "otherwise" --> r401["401 with WWW-Authenticate Bearer"]:::ext
  rep --> status{"overall failed?"}:::pkg
  status -- "yes" --> s503["503 JSON"]:::app
  status -- "no" --> s200["200 JSON"]:::app

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The token is checked first, with `timingSafeEqual` over SHA-256 digests.
2. The counter key is `health:endpoint:failed:<ipBucket>`.
3. `ipBucket` maps IPv4-mapped IPv6 to its IPv4 address and other IPv6 to its /64.
4. The body is `publicReport`: status, `finishedAt`, and per check name, label, status, summary, duration, plus message only if `expose_messages`. `meta` is never served.
5. Headers: `cache-control: no-store`, `x-robots-tag: noindex`.

### 4.5 History (`history/store.ts`)

`save` inserts one row per check in one transaction, so `latest()` never sees half a run. `latest` reads the newest `batch`, then its rows by id. `history` clamps `limit` to 1..1000 (default 100). Rows that do not look like results are skipped, and prototype keys are dropped from `meta`. All SQL uses the framework's `sql` tag.

### 4.6 Notifier (`notify/notifier.ts`)

| Cache key | Meaning | TTL |
|---|---|---|
| `health:notify:sent:<name>:<status>` | Throttle slot | `throttleMinutes` |
| `health:notify:alerted:<name>` | This check alerted | 7 days |

A check alerts when its severity reaches `on` and its status is not `ok`. Channels get a `HealthNotification` (`subject`, `text`, `status`, `checks`) through `Promise.allSettled`. Send limits: 5 s timeout, 64 KiB response, no redirects.

The webhook body is `{ event: 'health.alert', ... }` with `x-health-timestamp` and, with a secret of 32+ characters, `x-health-signature: sha256=<hex>`.

### 4.7 Commands (`commands.ts`)

`withApp()` loads the app (`loadApplication`), applies `--force-debug`, boots, warns if `HealthToken` is missing, runs inside `app.run()`, and always calls `app.shutdown()`.

| Command | Flags |
|---|---|
| `health:check` | `--only <name>` (repeatable), `--fail-on failed or warning`, `--skip-history`, `--skip-notifications`, `--force-debug`, and the global `--json` |
| `health:list` | `--force-debug` |

### 4.8 Sanitizer (`sanitize.ts`)

It collects spans to hide from the **original** text, merges them and replaces them once, so one rule cannot break another. Sources: known secret values (env names that look sensitive, or URLs with credentials, at least 6 characters, plus their URL, JSON, base64 and base64url forms), URL credentials, `key=value` secrets, `Authorization` and `Cookie` headers, `Bearer`, `Basic` and `Token` values, Digest `response=`, and Redis `AUTH` arguments. Meta keys that look sensitive are dropped with the framework's `sensitiveKeyMatcher`. Limits: summary 200, message 1000, 32 meta entries.

### 4.9 A scheduled run, function by function

```mermaid
sequenceDiagram
  %% Health.run() in health.ts.
  autonumber
  participant H as run
  participant R as runChecks
  participant St as DatabaseResultStore
  participant N as Notifier
  H->>H: select(only)
  H->>R: checks in parallel
  R-->>H: CheckRun list
  H->>H: createReport
  opt store wanted
    H->>St: save(report)
    H->>St: prune(older than keepDays)
  end
  opt notify wanted
    H->>N: notify(report)
  end
  H-->>H: RunOutcome
```

1. Unknown names throw `UnknownCheckError`.
2. All checks start together.
3. Each result is already sanitized.
4. The status is derived from the runs.
5. One transaction for the report.
6. Old rows are deleted.
7. Delivery failures are listed in `problems`.
8. The CLI turns the outcome into an exit code.

## 5. Types and schemas

Table `health_check_results` (see [HLD 6](HLD.md#6-data-it-owns)): `id`, `batch` varchar(36) indexed, `check_name` varchar(64), `check_label` varchar(255), `status` varchar(16), `summary` varchar(255), `message` text null, `meta` text null, `duration_ms` int, `ran_at` bigint indexed, index `(check_name, ran_at)`. Flags `internal: true, global: true`.

```ts
type HealthStatus = 'ok' | 'warning' | 'failed' | 'skipped'
interface CheckRun { name; label; status; summary; message?; meta; durationMs }
interface HealthReport { id; status: 'ok'|'warning'|'failed'; finishedAt; checks }
```

```mermaid
erDiagram
  %% health_check_results, from history/migration-stub.ts.
  HEALTH_CHECK_RESULTS {
    int id PK
    varchar batch "indexed"
    varchar check_name "indexed with ran_at"
    varchar check_label
    varchar status
    varchar summary
    text message
    text meta
    int duration_ms
    bigint ran_at "indexed, epoch ms"
  }
```

1. There are no foreign keys: a run is just rows sharing `batch`.

## 6. State machines

Check status: see [HLD 5.4](HLD.md#54-check-status). The endpoint's single-flight run has two states:

```mermaid
stateDiagram-v2
  %% Health.current() single flight.
  [*] --> Idle
  Idle --> Running : no fresh report
  Running --> Running : more callers join
  Running --> Idle : report stored in last
```

1. While a run is in progress every caller gets the same promise.
2. After it finishes the report is reused for `cache_seconds`.

## 7. Errors

| Code or class | Where | HTTP or exit | Meaning |
|---|---|---|---|
| `invalid_health_config` | boot | - | Bad config values, all listed |
| `invalid_health_check` | boot | - | Bad check definition or factory option |
| `duplicate_health_check` | boot | - | Name registered twice |
| `invalid_health_channel` | boot | - | Bad webhook URL, secret or mail address (URL never echoed) |
| `NotFoundError` | endpoint | 404 | No token and no policy configured |
| `UnauthenticatedError` | endpoint | 401 | Wrong or missing credential |
| `RateLimitedError(60)` | endpoint | 429 | Too many failures from one client |
| `UnknownCheckError` | CLI | exit 2 | `--only` names an unknown check |
| `TypeError` / `RangeError` | helpers | - | Bad heartbeat name or throttle minutes |

## 8. Configuration resolution

1. The provider reads the `health` tree (absent means all defaults).
2. `resolveHealthSettings` collects every problem, then throws once.
3. Cross-checks: `database.warn_ms <= fail_ms`, `disk_space.warn_percent <= fail_percent`, token length at least 32, path plain (no `..`, no `//`) and not `/up`.
4. `notifications.mail_to` is split on commas. Without `HealthMailerToken` a warning is logged and mail is off.
5. The environment used by checks is `HealthEnvToken` if bound, else `.env` under `process.env`.

## 9. Extension points

| Hook | How |
|---|---|
| Custom checks | `app.make(HealthToken).register(myCheck)` in a provider's `boot()` |
| Replace a built-in | `health.forget('disk-space').register(diskSpaceCheck({...}))` |
| Endpoint access for signed-in admins | `health.authorizeUsing((ctx) => ...)` |
| Mail alerts | `app.container.value(HealthMailerToken, { send })` |
| Heartbeats | call `recordHeartbeat(store, name, Date.now())` from your worker |
| Another channel | implement `NotificationChannel` (the provider only wires Slack, webhook and mail) |
| Another history backend | implement `ResultStore` |

## 10. Tests

`test/`: `check`, `checks/checks`, `commands`, `health`, `history/store`, `http/endpoint`, `http/ip-bucket` (pins the framework's bucket examples), `installer`, `notify/channels`, `notify/notifier`, `provider`, `result`, `runner`, `sanitize`, `sanitize-carriers`, `settings`. Run `npm test`, or `npm run ci` for the whole gate.

## 11. Limits and open items

- No UI screen and no built-in scheduling.
- Framework scheduler and queue do not record heartbeats automatically.
- Mail requires your own transport.
- `ipBucket` copies the framework's function because it is not exported.
- The history check of migrations compares names only; `migrate:status` verifies checksums.
- Peer and `strutvane.compat`: `^0.3.0 || ^0.4.0 || ^0.5.0`; dev dependency 0.5.0.
