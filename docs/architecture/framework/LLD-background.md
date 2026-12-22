# Framework: Low-Level Design, part 3: background work

> **Package:** `@strutvane/framework` · **Version read:** 0.5.8 · **Code read from:** the framework snapshot (`fix/0.5.8-cli-errors-v2`, the merged `main`)
> **Laravel equivalent:** Cache, Queue, Mail, Notifications, Task Scheduling and Filesystem · **Status:** merged, waiting for npm approval
> **Read with:** [HLD](HLD.md) · [LLD part 1: application core](LLD.md) · [LLD part 2: data layer](LLD-data.md) · [architecture index](../README.md)

This part covers everything that happens outside the normal request and response: caching, queued jobs, mail, notifications, scheduled tasks and file storage. All paths are relative to the framework's `src/`.

```mermaid
flowchart TB
  %% Who uses whom among the background modules. Solid arrows are calls.
  APP["App code and packages"]:::app
  CACHE["cache/"]:::pkg
  QUEUE["queue/"]:::pkg
  MAIL["mail/"]:::pkg
  NOTIF["notifications/"]:::pkg
  SCHED["schedule/"]:::pkg
  STORE["storage/"]:::pkg
  DB[("Database")]:::ext
  SMTP[("SMTP server")]:::ext
  FS[("Local files")]:::ext
  APP --> CACHE
  APP --> QUEUE
  APP --> MAIL
  APP --> NOTIF
  APP --> STORE
  SCHED --> QUEUE
  SCHED --> APP
  NOTIF --> QUEUE
  NOTIF --> MAIL
  QUEUE --> CACHE
  CACHE --> DB
  QUEUE --> DB
  MAIL --> SMTP
  STORE --> FS
  CACHE --> FS
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Application code and add-ons reach each module through a container token or a facade, not through internal files (the [integration map](../../17-integration-map.md) calls these *container tokens*).
2. Notifications reuse queue and mail. The scheduler dispatches jobs and runs commands.
3. `queue:restart` is a value written to the cache, which workers read.

---

## 1. Source layout

```text
cache/
  contract.ts        # CacheStore, TenantScopableCacheStore, CacheLockStore, PrunableCacheStore, CacheManagerToken
  drivers.ts         # CacheDriverRegistry: add-on cache drivers (redis)
  store.ts           # createCacheManager: config -> stores; MemoryCacheStore wiring
  file-store.ts      # one file per entry under storage/framework/cache
  file-lock.ts       # lock files used by the file store
  database-store.ts  # cache and cache_locks tables
  repository.ts      # CacheRepository: get/put/remember/flexible/tags/forTenant/lock
  service.ts         # CacheService: repositories per store
  lock.ts            # CacheLock: get, block, release
  rate-limiter.ts    # RateLimiter over a repository
  serializer.ts      # safe encode/decode of values, size and depth limits
  keys.ts            # key and tenant id validation
  tenant.ts          # which tenant is active
  prune-lottery.ts   # occasional pruning on write
  tables.ts          # cache:table migration text
  errors.ts, catalog.ts  # CacheError codes and messages
queue/
  job.ts             # defineJob, JobCall, options, backoffDelay
  registry.ts        # JobRegistry: name -> job
  discover.ts        # find jobs in the app
  payload.ts         # Envelope, plain-data checks, EnvelopeSigner (HMAC)
  manager.ts         # QueueManager: dispatch, chains, batches, processNext, retries, outbox relay
  runner.ts          # one attempt: context, tenant, timeout
  worker.ts          # Worker loop and stop conditions
  deadline.ts        # withDeadline, settledWithin
  batches.ts         # batch state (memory and database)
  outbox.ts          # transactional outbox store
  completed.ts       # finished job ids (redelivery guard)
  stores.ts          # failed job and unique lock stores
  events.ts          # queue events
  tables.ts          # queue:table tables and migration text
  config.ts          # config/queue.ts, driver registry, createQueueManager
  driver-contract.ts # reusable tests every driver must pass
  tokens.ts, errors.ts
  drivers/database.ts, drivers/memory.ts, drivers/shared.ts
mail/
  contract.ts        # Mailer, MailTransport, MailManagerToken, MailQueueToken
  manager.ts         # MailManagerImpl, mailers and transports
  mailable.ts        # Mailable and renderMailable
  message.ts         # buildMessage and limits
  mime.ts            # encodeMessage (MIME)
  headers.ts, address.ts, attachment.ts, template.ts
  config.ts          # MAIL_* -> ResolvedMailConfig
  drivers.ts         # MailDriverRegistry for add-on transports
  transports.ts      # LogTransport, ArrayTransport
  smtp/connection.ts # line protocol, STARTTLS upgrade
  smtp/settings.ts   # TLS rules
  smtp/transport.ts  # SmtpTransport
  fake.ts            # MailFake for tests
  errors.ts, catalog.ts
notifications/
  notification.ts    # Notification base class and defineNotification
  notifiable.ts      # who can be notified, routes, anonymous notifiable
  manager.ts         # NotificationManagerImpl: send, queue, deliver
  channels.ts        # channel contract and registry
  channels/mail.ts, channels/database.ts, channels/broadcast.ts
  queue.ts           # NotificationQueueToken and job shape
  store.ts           # DatabaseNotificationStore
  data.ts, links.ts, cursor.ts, broadcast.ts, mail-message.ts, notify.ts
  config.ts          # config/notifications.ts
  http.ts            # bell API routes
  tables.ts          # notifications:table migration text
  fake.ts, errors.ts, catalog.ts
schedule/
  schedule.ts        # Schedule and defineSchedule
  task.ts            # ScheduledTask: frequencies, conditions, hooks
  cron.ts, due.ts, zoned.ts  # cron parsing and time zones
  scheduler.ts       # runs due tasks under locks
  runner.ts          # child processes and in-process callbacks
  worker.ts          # ScheduleWorker (schedule:work)
  locks.ts           # ScheduleLockStore: memory and database, tables
  app.ts             # builds a Scheduler from the application
  errors.ts
storage/
  manager.ts         # StorageManager: disks by name, forTenant
  local-disk.ts      # files on disk, sidecar metadata, atomic writes
  memory-disk.ts     # in-memory disk
  tenant-disk.ts     # prefixes tenants/<id>/
  uploaded-file.ts   # UploadedFile: validate and store
  multipart.ts       # streaming multipart parser with limits
  mime.ts            # sniffing and safe content types
  keys.ts            # path traversal protection
  signing.ts         # temporary URLs
  serve-signed.ts, public-files.ts, body.ts
runtime/storage-config.ts  # config/filesystems.ts -> disks
console/commands/app/      # queue.ts, cache-store.ts, schedule.ts, notifications.ts, mail-test.ts, storage-link.ts
```

---

## 2. Public API

| Subpath or entry | Main exports |
|---|---|
| `@strutvane/framework/queue` | `defineJob`, `JobCall`, `JobRegistry`, `QueueManagerToken`, `QueueDriversToken`, `registerQueueDriver`, `QueueError`, `Worker`, `QueueManager` |
| `@strutvane/framework/schedule` | `defineSchedule`, `Schedule`, `ScheduledTask`, `ScheduleLockStore`, `ScheduleLockStoreToken` |
| `@strutvane/framework` (root) | Cache classes (`CacheRepository`, `DatabaseCacheStore`, `CacheDriverRegistryToken`, `RateLimiter`, `CacheLock`), mail, notification channels, storage disks |
| `@strutvane/framework/facades` | Facade access to these services (see [part 1](LLD.md)) |
| `@strutvane/framework/testing` | `queueDriverContract`, the test suite every queue driver must pass |
| `@strutvane/framework/contracts` | `QueueDriver`, `QueueLockStore`, `ReservedJob`, `StorageDisk`, `StorageManager` types |

**Commands:**

| Command | Does |
|---|---|
| `queue:table`, `cache:table`, `notifications:table`, `schedule:table` | Write the migration for the module's tables |
| `queue:work [connection] [--queue --once --sleep --timeout --memory --max-jobs --max-time --rest --stop-when-empty]` | Run a worker |
| `queue:restart` | Ask all workers to stop after their current job |
| `queue:failed`, `queue:retry`, `queue:forget`, `queue:flush`, `queue:clear` | Manage failed and queued jobs |
| `cache:clear`, `cache:forget`, `cache:prune-stale` | Manage cache |
| `notifications:prune` | Delete old notifications |
| `schedule:run`, `schedule:work`, `schedule:list`, `schedule:test`, `schedule:clear-locks` | Run and inspect scheduled tasks |
| `mail:test` | Send a test message |
| `storage:link` | Link `public/storage` to the public disk |

---

## 3. Module by module

### 3.1 Cache

```mermaid
classDiagram
  %% Store contract, repository and driver registry.
  class CacheStore {
    <<interface>>
    +get(key) Promise
    +put(key, value, ttlSeconds) Promise~void~
    +add(key, value, ttlSeconds) Promise~boolean~
    +increment(key, by, ttlSeconds) Promise~number~
    +forget(key) Promise~boolean~
    +flush() Promise~void~
  }
  class CacheRepository {
    +remember(key, ttl, compute) Promise
    +flexible(key, ages, compute) Promise
    +tags(names) TaggedCache
    +lock(name, seconds, owner) CacheLock
    +forTenant(tenantId) CacheRepository
    +global() CacheRepository
  }
  class CacheDriverRegistry {
    +extend(driver, factory) CacheDriverRegistry
    +seal() void
  }
  class DatabaseCacheStore
  class FileCacheStore
  class MemoryCacheStore
  class CacheLock {
    +get(callback) Promise
    +block(seconds) Promise~true~
    +release() Promise~boolean~
  }
  CacheStore <|.. DatabaseCacheStore
  CacheStore <|.. FileCacheStore
  CacheStore <|.. MemoryCacheStore
  CacheRepository --> CacheStore : uses
  CacheRepository ..> CacheLock : creates
  CacheDriverRegistry ..> CacheStore : builds add-on stores
```

1. A *store* only moves strings and numbers. The *repository* adds keys validation, serialisation, tenant scoping, `remember`, tags and locks.
2. Built-in drivers are `memory`, `file` and `database`. The config always has `memory` and `file` stores, even if you list none.
3. An add-on such as [redis](../redis/HLD.md) calls `extend('redis', factory)` in its provider's `register()`. The registry refuses duplicate names, built-in names and registration after the manager was built.

**Keys and safety** (`keys.ts`, `serializer.ts`): keys are non-empty, at most 1,024 bytes, no NUL, no lone surrogate, and cannot start with the reserved `__sv:`. Values are encoded to plain data with a depth limit of 64 and a size limit of 1 MiB by default. A value read back that is not safe plain data is ignored.

**Tenancy:** when a tenant is active (`cache/tenant.ts`), keys, tags and locks are that tenant's. `forTenant(id)` names one explicitly; only the active tenant may be named inside a tenant scope (`cache_tenant_conflict`). The database store keeps the tenant in the `scope` column.

**`flexible(key, [fresh, stale], compute)`** serves a value younger than `fresh` directly; between `fresh` and `stale` it serves it and refreshes in the background; older, it computes now. `settle()` waits for background refreshes.

**Database store**: keys are stored as SHA-256 digests. `put` is an upsert; `add` inserts or takes over an expired row; `increment` retries a compare-and-swap loop. Writes sometimes prune expired rows (`prune-lottery.ts`), and `cache:prune-stale` does it on demand.

**Rate limiter** (`rate-limiter.ts`): `attempt`, `hit`, `tooManyAttempts`, `remaining`, `availableIn`, `clear`, and `forTenant`.

### 3.2 Queue

```mermaid
classDiagram
  %% Job definition, the wire envelope and the manager.
  class JobDefinition {
    +name string
    +dispatch(data) Promise
    +with(data) JobCall
  }
  class JobCall {
    +delay(delay) JobCall
    +onQueue(queue) JobCall
    +onConnection(connection) JobCall
    +viaOutbox() JobCall
    +afterCommit() JobCall
  }
  class Envelope {
    +id string
    +job string
    +data JsonData
    +queue string
    +connection string
    +tries number
    +timeout number
    +tenantId string
  }
  class QueueManager {
    +dispatch(call) Promise
    +processNext(connection, queues, options) Promise
    +chain(calls) PendingChain
    +batch(calls) PendingBatch
    +retryFailed(id) Promise~boolean~
    +relayOutbox(limit) Promise~number~
  }
  class QueueDriver {
    <<interface>>
    +push(queue, payload, options) Promise~string~
    +pop(queue, options) Promise
    +ack(job) Promise~boolean~
    +release(job, delaySeconds) Promise~boolean~
    +extend(job, seconds) Promise~boolean~
    +size(queue) Promise~number~
    +clear(queue) Promise~number~
  }
  class Worker {
    +run() Promise
    +stop() void
  }
  JobDefinition ..> JobCall : creates
  JobCall ..> Envelope : becomes
  QueueManager --> QueueDriver : uses
  QueueManager ..> Envelope : signs
  Worker --> QueueManager : drives
```

1. `defineJob({ name, schema, handle, failed, tries, backoff, timeout, retryUntil, unique })` returns a frozen definition. Names match `^[a-z0-9][a-z0-9._:-]{0,127}$`. Defaults: `tries` 1, `timeout` 60 s, `backoff` 0.
2. A `JobCall` is immutable; each modifier returns a new one.
3. The `Envelope` is the only thing stored. It is canonical JSON with an HMAC-SHA256 signature made from the app keys (`EnvelopeSigner`), so a job written or edited by anything other than the framework is refused. Default maximum 65,535 bytes, ceiling 1 MiB.
4. Built-in connections: `sync` (runs at dispatch), `database`, and a memory driver for tests. Add-on drivers register with `registerQueueDriver`.

**Payload rules** (`assertPlainData`): only plain JSON data, a maximum depth of 32, and keys that look sensitive are refused (`queue_payload_sensitive`). Pass ids, not records.

**Database driver** (`drivers/database.ts`): `pop` selects up to five due, unreserved rows ordered by `available_at`, then claims one with a conditional `UPDATE` (a random reservation, `reserved_until`, `attempts + 1`). Only one worker can win. A crashed worker's job reappears when `reserved_until` passes (`retryAfter`, default 90 s). `ack`, `release` and `extend` require the reservation receipt, so a late worker cannot touch another's job. The job timeout must be below `retryAfter` (`queue_timeout_not_below_retry_after`).

**Backoff** (`backoffDelay`): a number, a list (the last value repeats), or `'exponential'` (random between 0 and `min(3600, 2^(attempt-1))` seconds, full jitter).

**Failed jobs:** stored in `failed_jobs` (memory store when the default connection is `sync`) with the signed payload and the error. `queue:retry` re-reads the signed envelope (not the plain columns), gives it a derived id, pushes it, then forgets the failure.

**Unique jobs:** `unique: { key, for, until }` takes a lock in `queue_locks` at dispatch; a second dispatch returns `undefined` and emits `queue.job.skipped`. The lock is released when processing starts or when the job completes.

**Chains and batches:** `chain([a, b, c])` pushes the next step only after success, with an optional `onFailure`. `batch([...])` keeps counts in `job_batches` and member states in `job_batch_jobs`; `allowFailures()`, `onSuccess`, `onFailure`, `onFinish`.

**After commit and outbox:** `.afterCommit()` pushes only when the current database transaction commits. `.viaOutbox()` writes the job into `queue_outbox` **in the same transaction** as your data; the worker relays it later. Use the outbox when a job must not be lost if the process dies right after the commit.

**Redelivery guard:** finished job ids are kept in `queue_completed` (7 days by default). A job delivered again is not run again, only its follow-ups. A job older than that memory is refused (`queue_job_expired`).

**Tenancy:** the envelope carries the tenant; parsing, `handle`, `failed` and follow-ups run inside `runWithTenant`.

**Worker stop conditions** (`worker.ts`): signal (SIGTERM/SIGINT), `queue:restart`, `--max-time`, `--max-jobs`, memory (default 512 MB), empty queue with `--stop-when-empty`, or a job that ignores its timeout. Exit codes: 0 normal, 2 timed out, 12 memory. An unexpected error is reported and the worker backs off up to 60 s. Missing tables stop it with a setup message (`queue_tables_missing`).

### 3.3 Mail

```mermaid
classDiagram
  %% Mailable, manager and transports.
  class Mailable {
    +envelope()
    +content()
    +attachments()
  }
  class MailManagerImpl {
    +mailer(name) Mailer
    +send(mailable) Promise~SentMessage~
    +queue(mailable) Promise~void~
    +fake() MailFake
    +close() Promise~void~
  }
  class MailTransport {
    <<interface>>
    +send(mail) Promise~TransportResult~
    +close() Promise~void~
  }
  class SmtpTransport
  class LogTransport
  class ArrayTransport
  class MailDriverRegistry {
    +extend(transport, factory) MailDriverRegistry
  }
  MailTransport <|.. SmtpTransport
  MailTransport <|.. LogTransport
  MailTransport <|.. ArrayTransport
  MailManagerImpl --> MailTransport : one per mailer
  MailManagerImpl ..> Mailable : renders
  MailDriverRegistry ..> MailTransport : builds add-on transports
```

1. A `Mailable` describes a message. The manager builds, MIME-encodes and hands it to the transport of the chosen mailer.
2. Built-in transports: `smtp`, `log` (the default, nothing leaves the machine) and `array` (kept in memory). Packages add more through `MailDriverRegistry`.
3. `html` templates escape every value (`template.ts`); only `trustedHtml()` passes markup through. Addresses, subject (max 998) and headers are validated, so a value cannot inject headers.

**SMTP TLS** (`smtp/settings.ts`): TLS is required for a remote host with credentials, and in environments that are not development, unless `MAIL_ALLOW_PLAINTEXT=true`. Asking for TLS off where it is required stops boot (`mail_tls_required`). Default timeouts: 30 s for commands, 10 s to connect.

**Queued mail:** `queue()` checks the addresses, then needs a binding of `MailQueueToken`. The framework queue carries plain JSON and cannot serialise a `Mailable`, so without that binding it fails with `mail_queue_not_configured`. Use `send()`, or a queued notification with a mail channel.

### 3.4 Notifications

```mermaid
classDiagram
  %% Notification, manager and channels.
  class Notification {
    +notificationType string
    +messageFor(channel, notifiable, ctx)
    +locale(locale) Notification
    +afterCommit(enabled) Notification
  }
  class NotificationManagerImpl {
    +register(kinds) void
    +channel(name) NotificationChannel
    +resolveNotifiablesUsing(type, loader) void
    +deliverQueued(job) Promise
    +route(channel, route) AnonymousNotifiable
    +fake() NotificationFake
  }
  class NotificationChannel {
    <<interface>>
    +send(notifiable, notification, delivery) Promise
  }
  class MailChannel
  class DatabaseChannel
  class BroadcastChannel
  class DatabaseNotificationStore {
    +insert(record) Promise~boolean~
    +markRead(owner, id) Promise
    +prune(options) Promise~number~
  }
  NotificationChannel <|.. MailChannel
  NotificationChannel <|.. DatabaseChannel
  NotificationChannel <|.. BroadcastChannel
  NotificationManagerImpl --> NotificationChannel : delivers through
  NotificationManagerImpl ..> Notification : sends
  DatabaseChannel --> DatabaseNotificationStore : writes
```

1. A notification says which channels and what message each gets. Types match `^[a-z0-9][a-z0-9._:-]{0,127}$`.
2. Channels: `mail`, `database`, `broadcast` (needs a `NotificationBroadcasterToken` binding), plus registered ones.
3. `static queue` (default on) sends through the queue; `static rateLimit { max, perSeconds }` limits per notifiable; `afterCommit` defers until the transaction commits and refuses to send under another tenant (`context_lost`).

A queued job holds only the type, the data and a **reference** to the notifiable (`type` and `id`), never the record. A provider registers the loader with `resolveNotifiablesUsing`. The loader's answer must have the same key, and a deleted record results in `skipped: notifiable_missing`. Data is limited to 16 KiB and depth 8, and links are checked (`links.ts`).

**Bell API** (`notifications/http.ts` → `notificationRoutes()`), relative to where you mount the group:

| Method and path | Name | Does |
|---|---|---|
| `GET /` | `index` | List with `status` (all, unread, read), `limit`, `cursor` |
| `GET /count` | `count` | Unread count (capped, default 1,000) |
| `POST /read-all` | `read-all` | Mark all read |
| `POST /{id}/read`, `POST /{id}/unread` | `read`, `unread` | Mark one |
| `DELETE /{id}` | `destroy` | Delete one |

Every query is filtered by the signed-in owner, so one user cannot read another's row.

### 3.5 Scheduler

```mermaid
classDiagram
  %% Schedule definition and the runtime.
  class Schedule {
    +command(name, args) ScheduledTask
    +exec(file, args) ScheduledTask
    +call(name, callback) ScheduledTask
    +job(job, name) ScheduledTask
    +seal(defaultTimeZone) Schedule
  }
  class ScheduledTask {
    +cron(expression) ScheduledTask
    +dailyAt(time) ScheduledTask
    +timezone(zone) ScheduledTask
    +withoutOverlapping(minutes) ScheduledTask
    +onOneServer() ScheduledTask
    +runInBackground() ScheduledTask
    +timeout(seconds) ScheduledTask
  }
  class Scheduler {
    +dueTasks(instant) List~ScheduledTask~
    +runDue(instant) Promise
    +runNow(task) Promise
    +drain(options) Promise~void~
  }
  class ScheduleWorker {
    +run() Promise
    +stop() void
  }
  class ScheduleLockStore {
    <<interface>>
    +acquire(key, owner, ttlSeconds) Promise~boolean~
    +release(key, owner) Promise~boolean~
  }
  Schedule *-- ScheduledTask
  Scheduler --> ScheduledTask : runs
  Scheduler --> ScheduleLockStore : locks
  ScheduleWorker --> Scheduler : ticks every minute
```

1. The app's schedule file exports `defineSchedule((schedule, app) => …)`. `seal()` fixes time zones and task ids, and duplicate or unnamed tasks are refused.
2. Frequency helpers mirror Laravel (`everyMinute`, `hourly`, `dailyAt`, `weekdays`, `monthlyOn` and so on), plus `between`, `when`, `skip`, `environments`, `evenInMaintenanceMode`, output helpers and hooks.
3. Daylight saving is handled by computing wall-clock times in the task's zone (`zoned.ts`).

**Locks:** the default is `DatabaseScheduleLockStore` on `schedule_locks` (`schedule/app.ts` → `defaultLockStore`), replaceable through `ScheduleLockStoreToken` (redis offers one). `onOneServer` locks `task@minute` for one hour; `withoutOverlapping` locks the task id for its minutes (default 1,440). If a lock cannot be taken because the store is broken, the task does not run (`schedule_locks_unavailable`).

**Task kinds:** `command` and `exec` run as child processes (timeout, 10 s kill grace, captured output); `call` and `job` run in process with an `AbortSignal`. A timed-out in-process task that ignores its signal keeps its lock until it really ends.

### 3.6 Storage

```mermaid
classDiagram
  %% Disk contract and its implementations.
  class StorageDisk {
    <<interface>>
    +put(key, body, options) Promise~StoredFile~
    +get(key) Promise
    +exists(key) Promise~boolean~
    +stat(key) Promise
    +delete(key) Promise~void~
    +list(prefix, options) Promise
    +url(key) Promise~string~
    +temporaryUrl(key, options) Promise~string~
  }
  class StorageManager {
    +disk(name) StorageDisk
    +forTenant(tenantId, name) StorageDisk
    +extend(disk) void
    +names() List~string~
  }
  class UploadedFile {
    +validate(rules) List~IssueInput~
    +store(directory, options) Promise~StoredFile~
    +discard() Promise~void~
  }
  StorageManager o-- StorageDisk
  UploadedFile --> StorageManager : stores into
```

1. Disks come from `config/filesystems.ts` (`runtime/storage-config.ts`). Built-in drivers are `local` and `memory`; cloud drivers come from [files](../files/HLD.md) through `extend`.
2. Default roots: `local` → `storage/app/private`, `public` → `storage/app/public`. Disk roots must not overlap.
3. `forTenant` wraps a disk so every key is under `tenants/<tenant id>/`, and listings are returned without the prefix.

**Writing safely** (`local-disk.ts`): the key must be safe (`keys.ts`, no `..`, stays inside the root), the content type must be storable, the body is streamed to a temporary file, then renamed. Metadata (size, SHA-256, type, visibility) lives in a sidecar folder, `.strutvane-disks`, outside the served tree. A failed write removes the temporary file.

**Uploads** (`multipart.ts`, `uploaded-file.ts`): the multipart parser streams with limits; the type is detected from the first 512 bytes, not from the client's name; the stored name is a generated id plus the extension for the detected type. Rule failures give `file_empty`, `file_too_large`, `file_type_not_allowed` or `upload_incomplete`.

**Serving:**

- *Signed URL* (`temporaryUrl`, `signing.ts`, `serve-signed.ts`): default expiry 300 s, maximum 7 days, signed per disk, key and method. The response sets `nosniff`, a sandbox CSP and `Cache-Control: private, no-store`. A bad signature is 403; a missing file 404.
- *Public disk* (`public-files.ts`): mounted under `/storage` (or the path of the disk's `url`), GET and HEAD only; two public disks cannot share a prefix (`public_disk_path_clash`).

---

## 4. Flows in detail

### 4.1 Dispatch, work, retry, fail

```mermaid
sequenceDiagram
  %% A job from dispatch to success, retry or final failure on the database connection.
  autonumber
  participant A as AppCode
  participant M as QueueManager
  participant D as JobsTable
  participant W as Worker
  participant J as Handler
  participant F as FailedJobs
  A->>M: SendWelcome.dispatch(data)
  M->>M: validate plain data and schema
  M->>M: take unique lock if configured
  M->>M: build envelope with tenant, sign it
  M->>D: INSERT job (or afterCommit, or outbox)
  W->>M: processNext(connection, queues)
  M->>D: pop, claim with reservation, attempts + 1
  M->>M: verify signature, queue and connection
  alt bad or unknown job
    M->>F: record failure without running
    M->>D: ack
  else
    M->>M: skip if already completed
    M->>M: check expiry, parse data, renew reservation
    M->>J: handle(data, ctx) with timeout, in tenant
    alt success
      J-->>M: done
      M->>D: record completed, chain and batch follow-ups
      M->>D: ack (delete)
    else ctx.release
      M->>D: release with delay
    else throw or timeout, tries left
      M->>D: release with backoff delay
    else final failure
      M->>F: record signed payload and error
      M->>J: failed(data, error, ctx)
      M->>D: record completed, follow-ups, ack
    end
  end
```

1. Dispatch checks the data before anything is stored, so a bad payload fails in your request (steps 1 to 4).
2. The push happens now, after commit, or into the outbox (step 5).
3. The worker claims a row; only the winner of the conditional update gets it (steps 6 to 7).
4. The envelope's signature and its queue and connection are verified against the row, so a moved or copied row is refused (steps 8 to 10).
5. A redelivery of a finished job runs only the follow-ups (step 11).
6. The handler gets `ctx.signal`, `ctx.log`, `ctx.release()`, `ctx.fail()` and the tenant (steps 12 to 13).
7. Success records the id, runs follow-ups and deletes the row. A failed follow-up releases the job for 10 s, without running the handler again (steps 14 to 16).
8. With tries left, the row is released with backoff (steps 17 to 18).
9. The last failure stores the job, calls `failed()` (bounded by the same timeout) and removes it (steps 19 to 21).
10. A handler that ignores its timeout stays reserved and the worker exits with code 2 so a fresh process takes over.

The `sync` connection runs the same attempt logic immediately inside `dispatch`, and throws the final error to the caller.

### 4.2 Scheduler tick

```mermaid
sequenceDiagram
  %% schedule:work, or a cron calling schedule:run once a minute.
  autonumber
  participant W as ScheduleWorker
  participant S as Scheduler
  participant T as Task
  participant L as LockStore
  W->>W: sleep until the next full minute
  W->>S: runDue(minute)
  S->>S: dueTasks, cron matched in each zone
  S->>L: prune expired locks
  loop each due task
    S->>S: environment, maintenance, when and skip
    opt onOneServer
      S->>L: acquire task@minute
    end
    opt withoutOverlapping
      S->>L: acquire task id
    end
    S->>T: before hooks
    S->>T: run command, call or job
    T-->>S: outcome
    S->>L: release overlap lock
    S->>T: after, onSuccess or onFailure hooks
  end
  S-->>W: report
```

1. `schedule:work` wakes on minute boundaries and warns if minutes were skipped because the process paused (steps 1 to 2).
2. Due tasks are those whose cron fields match the wall-clock time of their own time zone (step 3).
3. Background tasks do not block the next one; others run in order (steps 5 to 12).
4. A skipped task reports a reason: environment, maintenance, condition, other server or overlapping.
5. On shutdown the worker waits for running ticks, then `drain` gives stuck tasks a grace period and releases their locks.

`node strut schedule:run` does steps 3 to 13 once, for system cron.

### 4.3 Sending mail

```mermaid
sequenceDiagram
  %% Mail.to(user).send(new OrderShipped(order))
  autonumber
  participant A as AppCode
  participant M as MailManager
  participant R as Mailable
  participant T as SmtpTransport
  participant S as SmtpServer
  A->>M: to(recipients).send(mailable)
  M->>R: renderMailable
  R-->>M: subject, html, text, attachments
  M->>M: buildMessage with limits, encodeMessage
  alt fake is on
    M->>M: record only
  else
    M->>T: send(message, encoded)
    T->>S: connect, EHLO
    T->>S: STARTTLS when required or offered
    T->>S: AUTH, MAIL FROM, RCPT TO, DATA
    S-->>T: replies
    T-->>M: response and secure flag
  end
  M->>M: log a debug summary, no bodies
  M-->>A: SentMessage with messageId
```

1. The mailable is rendered into a message (steps 1 to 3).
2. Addresses, sizes and headers are checked, then encoded as MIME (step 4).
3. In tests `fake()` records the message instead (step 5).
4. SMTP runs with TLS per the rules above; reply lines are limited in size and count (steps 6 to 11).
5. The log holds the message id, mailer and size, not the content, unless `MAIL_LOG_BODIES` is set for the `log` transport (steps 12 to 13).

Failures raise `MailError` (`mail_invalid_message`, `mail_transport_failed`).

### 4.4 Notification fan-out

```mermaid
sequenceDiagram
  %% notify(users, new InvoicePaid(data)) with mail and database channels, queued.
  autonumber
  participant A as AppCode
  participant N as NotificationManager
  participant X as Connection
  participant Q as Queue
  participant W as Worker
  participant C as Channels
  A->>N: notify(users, notification)
  opt afterCommit and inside a transaction
    N->>X: afterCommit(dispatch)
    N-->>A: deferred
  end
  loop each notifiable
    loop each channel
      N->>N: rate limit and notifiable hooks
      alt queued
        N->>Q: push job with type, data, reference, channel
      else now
        N->>C: send(notifiable, notification, delivery)
      end
    end
  end
  N-->>A: per-channel reports
  W->>N: deliverQueued(job)
  N->>N: find registered type, load notifiable by id
  alt record gone
    N-->>W: skipped notifiable_missing
  else
    N->>C: send
    C-->>N: sent
  end
```

1. With `afterCommit`, nothing is sent if the transaction rolls back (steps 1 to 3).
2. Each recipient and channel is handled on its own, so a failing mail does not stop the database row (steps 4 to 6).
3. One queued job per recipient and channel: a retry repeats only what failed (step 5).
4. The worker loads the notifiable again, in the tenant and locale of the sender (steps 8 to 12).
5. The `database` channel stores under the notification id, so a redelivered job does not create a second row. On-demand (anonymous) recipients skip that channel (`on_demand`).

A delivery failure raises `notification_delivery_failed` with the outcome per channel.

### 4.5 Storing a file

```mermaid
sequenceDiagram
  %% A multipart upload saved to a tenant disk and served by a signed URL.
  autonumber
  participant C as Client
  participant P as MultipartParser
  participant U as UploadedFile
  participant D as Disk
  participant F as FileSystem
  participant V as ServeSignedFile
  C->>P: POST multipart body
  P->>F: stream parts to temp files with limits
  P-->>U: UploadedFile with detected type
  U->>U: validate(rules)
  U->>D: store(directory) under generated id
  D->>D: tenant prefix, safe key, content type
  D->>F: write temp, then rename
  D->>F: write metadata sidecar
  D-->>U: StoredFile
  U->>U: discard temp file
  C->>V: GET signed temporaryUrl
  V->>V: verify signature and expiry
  V->>D: stat and get
  V-->>C: stream with safe headers
```

1. Limits apply while streaming, so a huge body is cut off before it fills the disk (steps 1 to 3).
2. The type comes from the file's bytes (step 3).
3. The key is generated, never taken from the client's file name (step 5).
4. The data file is in place before its metadata, and the write is atomic (steps 6 to 9).
5. Downloads are checked and sent with safe headers (steps 11 to 14).

---

## 5. Types and schemas

All times are epoch milliseconds in `BIGINT` (SQLite `INTEGER`). Every table below is marked internal, so it gets no API or screen.

### 5.1 Queue tables

```mermaid
erDiagram
  %% Created by node strut queue:table, then migrate.
  JOBS {
    varchar id PK
    varchar queue
    text payload "signed envelope"
    int attempts
    int available_at
    int reserved_until
    varchar reservation
    int created_at
  }
  FAILED_JOBS {
    varchar id PK
    varchar connection
    varchar queue
    varchar job
    text payload
    text exception
    int failed_at
  }
  QUEUE_LOCKS {
    varchar key PK
    varchar owner
    int expires_at
  }
  QUEUE_OUTBOX {
    varchar id PK
    varchar connection
    varchar queue
    text payload
    int available_at
    int created_at
    int claimed_until
    varchar claim
    int dispatched_at
  }
  QUEUE_COMPLETED {
    varchar connection PK
    varchar id PK
    varchar outcome "succeeded or failed"
    int completed_at
  }
```

```mermaid
erDiagram
  %% Batch progress. The relation is by batch_id (no foreign key constraint).
  JOB_BATCHES {
    varchar id PK
    varchar name
    int total_jobs
    int pending_jobs
    int failed_jobs
    int created_at
    int cancelled_at
    int finished_at
    int caught_at
  }
  JOB_BATCH_JOBS {
    varchar batch_id PK
    varchar job_id PK
    varchar state "pending, done or failed"
  }
  JOB_BATCHES ||--o{ JOB_BATCH_JOBS : "tracks"
```

1. Indexes: `jobs (queue, available_at)`, `queue_outbox (dispatched_at, available_at)`, `queue_completed (completed_at)`.
2. The names are configurable (`config/queue.ts`); renamed tables are still treated as internal.
3. In a migration-first app, `job_batch_jobs` and `queue_completed` get a unique index on their two key columns instead of a composite primary key.

### 5.2 Cache, scheduler and notification tables

```mermaid
erDiagram
  %% cache:table, schedule:table and notifications:table.
  CACHE {
    varchar key PK "SHA-256 of the key"
    varchar scope "tenant id or empty"
    text value
    int expiration
  }
  CACHE_LOCKS {
    varchar key PK
    varchar scope
    varchar owner_token
    int expiration
  }
  SCHEDULE_LOCKS {
    varchar key PK
    varchar owner
    int expires_at
  }
  NOTIFICATIONS {
    uuid id PK
    uuid tenant_id "only when tenancy is on"
    varchar type
    varchar notifiable_type
    varchar notifiable_id
    text data
    int read_at
    int created_at
  }
```

1. Cache and scheduler tables are `global` (shared by tenants); the cache isolates tenants with `scope` and digested keys.
2. `notifications` has `tenant_id` (and, on PostgreSQL, row-level security) when tenancy is on. Indexes: `(notifiable_type, notifiable_id, created_at)` and `(created_at)`.

---

## 6. State machines

### 6.1 A queued job

```mermaid
stateDiagram-v2
  %% The life of one job on a queued connection.
  [*] --> Deferred : viaOutbox or afterCommit
  Deferred --> Pending : commit and relay
  Deferred --> [*] : transaction rolled back
  [*] --> Pending : pushed
  Pending --> Delayed : delay set
  Delayed --> Pending : available_at reached
  Pending --> Reserved : popped by a worker
  Reserved --> Running : checks passed
  Reserved --> Failed : poisoned, expired or too many attempts
  Running --> Done : success, acked
  Running --> Delayed : retry with backoff or ctx release
  Running --> Failed : final failure or ctx fail
  Running --> Abandoned : ignores its timeout
  Abandoned --> Pending : reservation expires
  Reserved --> Pending : worker died, reservation expires
  Failed --> Pending : queue retry, new derived id
  Done --> [*]
  Failed --> [*] : forget or flush
```

1. "Delayed" and "Reserved" are only columns (`available_at`, `reserved_until`), not separate tables.
2. Attempts count at claim time, so a job that keeps killing its worker still reaches its limit.

### 6.2 A scheduled task in one tick

```mermaid
stateDiagram-v2
  %% One due task from check to result.
  [*] --> Due
  Due --> Skipped : environment, maintenance or condition
  Due --> Locking
  Locking --> Skipped : held by another server or run
  Locking --> Failed : lock store unavailable
  Locking --> Running : locks held
  Running --> Succeeded
  Running --> Failed : error or timeout
  Succeeded --> [*]
  Failed --> [*]
  Skipped --> [*]
```

1. A failure in one task never stops the others or the worker.

---

## 7. Errors

Each module has its own error class with a stable `code` and a hint.

| Module | Codes |
|---|---|
| Cache (`cache/errors.ts`) | `cache_key_invalid`, `cache_value_not_serializable`, `cache_value_too_large`, `cache_ttl_invalid`, `cache_tenant_invalid`, `cache_tenant_conflict`, `cache_tenant_flush_unsupported`, `cache_locks_unsupported`, `cache_lock_invalid`, `cache_lock_timeout`, `cache_tag_invalid` |
| Cache boot | `invalid_cache_driver_name`, `invalid_cache_driver`, `duplicate_cache_driver`, `cache_driver_after_boot`, `unknown_cache_driver` |
| Queue (`queue/errors.ts`) | `queue_payload_not_plain`, `queue_payload_too_large`, `queue_payload_sensitive`, `queue_payload_tampered`, `queue_payload_invalid`, `queue_job_unknown`, `queue_job_invalid`, `queue_job_duplicate_name`, `queue_job_timed_out`, `queue_max_attempts_exceeded`, `queue_job_expired`, `queue_job_failed`, `queue_invalid_name`, `queue_invalid_option`, `queue_connection_unknown`, `queue_driver_unknown`, `queue_timeout_not_below_retry_after`, `queue_no_application`, `queue_not_configured`, `queue_tables_missing` |
| Queue follow-up events | `queue_chain_push_failed`, `queue_batch_update_failed` |
| Mail | `mail_invalid_message`, `mail_transport_failed`, `mail_tls_required`, `mail_queue_not_configured`, `mail_driver_after_boot`, `invalid_mail_driver` |
| Notifications | `notification_invalid`, `notification_delivery_failed`, `notification_queue_not_configured`, `notification_broadcaster_not_configured`, `notification_channel_after_boot` |
| Schedule (`schedule/errors.ts`) | `schedule_duplicate_task`, `schedule_empty`, `schedule_locks_unavailable`, `schedule_locks_unclearable`, `schedule_no_cli`, `schedule_output_outside_app`, `schedule_task_ambiguous`, `schedule_task_failed`, `schedule_task_not_found`, `schedule_task_required`, `schedule_task_timeout`, `schedule_task_unnamed` |
| Storage | `file_empty`, `file_too_large`, `file_type_not_allowed`, `upload_incomplete`, `public_disk_path_clash`, `invalid_disk_url`; `UnsafeKeyError`, `FileNotFoundError` |

**Failure behaviour:**

| Failure | What happens |
|---|---|
| Database down for a worker | Error reported, exponential back off, worker keeps running |
| Push after commit fails | Logged, unique lock released; the committed data stays |
| Outbox row cannot be pushed | Retried when its claim expires |
| Job handler crashes the process | Reservation expires and the job returns |
| Scheduler lock store broken | Task not run (fail closed) |
| SQLite busy in lock stores | Retried with jitter for up to 5 s |
| Disk write fails | Temporary file removed, no metadata written |

---

## 8. Configuration resolution

`config/*.ts` wins; a missing section falls back to env keys and defaults. An empty value counts as unset.

| Area | File and keys | Env | Defaults |
|---|---|---|---|
| Cache | `config/cache.ts`: `default`, `stores.<name>.driver, path, table, lock_table, prune_odds, prune_limit, max_value_bytes` | `CACHE_STORE` (used by the app's config) | manager falls back to `memory`; `memory` and `file` always exist |
| Queue | `config/queue.ts`: `default`, `connections.<name>.driver, table, queue, retryAfter, afterCommit`, `failed`, `locksTable`, `batching`, `outbox`, `completed.retentionDays`, `maxPayloadBytes` | `QUEUE_CONNECTION` | `sync` and `database` connections; `retryAfter` 90 |
| Mail | `config/mail.ts`: `default`, `mailers`, `from` | `MAIL_MAILER`, `MAIL_URL`, `MAIL_SCHEME`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_ENCRYPTION`, `MAIL_TIMEOUT`, `MAIL_EHLO_DOMAIN`, `MAIL_TLS_CA`, `MAIL_ALLOW_PLAINTEXT`, `MAIL_LOG_BODIES`, `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME` | mailer `log`; host `127.0.0.1` |
| Notifications | `config/notifications.ts`: `table`, `after_commit`, `database.max_bytes`, `prune.days`, `bell.user_type, per_page, max_per_page, count_cap` | none | `notifications`, off, 16384, 90, `users`, 20, 100, 1000 |
| Schedule | the app's schedule file; time zone from `app.schedule_timezone`, else `app.timezone` (`scheduleTimeZone`) | none read directly | `UTC` |
| Storage | `config/filesystems.ts`: `default`, `disks.<name>.driver, root, visibility, url`, `signingSecret`, `links` | `FILESYSTEM_DISK` (used by the app's config), `APP_KEY`, `APP_URL` | one private `local` disk; signing secret at least 32 bytes |
| Signing keys | queue envelopes | `APP_KEY`, `APP_PREVIOUS_KEYS` | old keys still verify after rotation |

Each configuration is validated at boot. An unknown driver name stops the boot with a suggestion instead of failing at run time.

---

## 9. Extension points

| Extension | Mechanism | Used by |
|---|---|---|
| Cache driver | `CacheDriverRegistryToken.extend(name, factory)` in `register()` | [redis](../redis/HLD.md) |
| Queue driver | `registerQueueDriver(container, name, factory)`; must pass `queueDriverContract` | [redis](../redis/HLD.md) |
| Scheduler locks | bind `ScheduleLockStoreToken` | [redis](../redis/HLD.md) |
| Mail transport | `MailDriverRegistryToken.extend` | add-on packages |
| Notification channel | `NotificationChannelRegistryToken.extend` | add-on packages |
| Broadcast | bind `NotificationBroadcasterToken` | add-on packages |
| Queued mailables | bind `MailQueueToken` | app provider |
| Storage disk | `StorageManager.extend(disk)` | [files](../files/HLD.md) |
| Observability | `QueueManager.listen` (`queue.job.queued`, `processing`, `processed`, `released`, `failed`, `skipped`, `queue.batch.finished`, `queue.worker.*`) | [queue-dashboard](../queue-dashboard/HLD.md), [inspector](../inspector/HLD.md) |

---

## 10. Tests

| Area | Where |
|---|---|
| Cache | `test/cache/`: store contract, repository, rate limiter, serializer property test, lock concurrency, tenancy attack tests, pruning |
| Queue | `test/queue/`: driver contract, database, worker, lifecycle, batches, payload, hardening, robustness |
| Mail | `test/mail/`: address, headers, MIME, template, scripted SMTP, a Mailpit server test |
| Notifications | `test/notifications/`: manager, HTTP, store on several engines, mail through Mailpit, type tests |
| Schedule | `test/schedule/`: cron, due times, locks, runner, scheduler, worker, type tests |
| Storage | `test/storage/` |

Every queue driver, including add-ons, runs the same contract suite, so their behaviour matches.

---

## 11. Limits and open items

- **Delivery is at least once.** `queue_completed` stops most duplicates, but a handler must still be safe to run twice (a crash after the side effect and before the record).
- **Queued mailables** need your own `MailQueueToken` binding; the framework does not serialise a `Mailable`.
- **Cloud disks** are not in the framework; they come from the files package.
- **The `memory` cache store** is per process, so `cache:clear` on it cannot clear a running server.
- **`sync` queue** runs jobs in the request; delays and `queue:work` do not apply to it.
- **Job timeouts** must be shorter than the connection's `retryAfter`.
- **Doc differences.** [RFC-0006](../../rfcs/0006-queues-and-background-work.md) still says *Draft, implementation in progress* although the queue is built. The integration map lists `sync`, `memory` and `log` as dev drivers; the code's built-in names are `sync`/`database` for queues, `memory`/`file`/`database` for cache and `smtp`/`log`/`array` for mail.

### References

[RFC-0006 queues and background work](../../rfcs/0006-queues-and-background-work.md) · [RFC-0002 file storage and uploads](../../rfcs/0002-file-storage-and-uploads.md) · [integration map §3](../../17-integration-map.md) · [framework package spec](../../06-package-framework.md)
