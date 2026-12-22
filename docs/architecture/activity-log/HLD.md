# Activity log: High-Level Design

> **npm:** `@strutvane/activity-log` · **Version read:** 0.0.0 (a minor changeset is waiting, so the first release is 0.1.0)
> **Code read from:** the snapshot of branch `feat/activity-log-0.1`
> **Laravel equivalent:** `spatie/laravel-activitylog` · **Status:** not released, built on the branch
> **Other files:** [LLD](LLD.md) · [architecture index](../README.md)

## 1. At a glance

The activity log answers one question: **who changed this record, and from what to what?**

For every table listed in `config/activity.ts`, each create, update, delete and restore becomes one row in the `activity_log` table. The row holds the actor, the tenant, the request id and the changed attributes (old value and new value). Secrets are removed *before* the row is written. App code can add its own rows with `activity()`. Two read-only JSON routes serve the history of one record and a feed of recent changes.

| Question | Answer |
|---|---|
| What does it record? | Model events `created`, `updated`, `deleted`, `restored`, plus custom `activity()` entries |
| Who may read? | Nobody, until the app's policies say so |
| What does the app write? | A list of tables in `config/activity.ts`. Models stay unchanged |
| What does it need? | Only `@strutvane/framework` (peer `^0.4.0`) |
| Is there a UI? | No. A History tab and Activity page are *(planned)* |

## 2. Where it sits

```mermaid
%% Context: who talks to the activity log, and through which allowed connection.
flowchart LR
  dev(["Developer"]):::actor
  reader(["Signed-in reader"]):::actor
  app["App code: models, controllers, jobs"]:::app
  pol["App policies in app/policies"]:::app
  fw["@strutvane/framework: ORM, event bus, HTTP, console, scheduler"]:::pkg
  al["@strutvane/activity-log"]:::pkg
  db[("Database: activity_log")]:::ext
  dev -- "installer (package.json strutvane)" --> al
  app -- "save or delete a model" --> fw
  fw -. "domain events: table.created and others" .-> al
  app -- "activity() (container token)" --> al
  al -- "container tokens: EventBus, Logger, Clock, PolicyRegistry" --> fw
  al -- "asks view and viewAny" --> pol
  al -- "ORM through contracts and subpaths" --> db
  reader -. "HTTP GET /api/activity" .-> al
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The developer installs the package. The installer writes config, a policy, a migration and env keys.
2. The app saves models as usual. The framework emits a **domain event** after the database commit.
3. The package listens on the event bus and writes an entry. It never imports the app's models.
4. Readers call two HTTP routes. The app's policies decide what they may see.

The package imports no other add-on. See the [integration map](../../17-integration-map.md).

## 3. Responsibilities and non-goals

| It does | It does not (in 0.1) |
|---|---|
| Record model changes for listed tables | Record mass updates such as `Model.where(...)` (the ORM emits no events for them) |
| Redact secrets at write time | Read auditing (who *looked*) |
| Serve record history and a feed | Ship any UI *(planned)* |
| Keep the table bounded by retention | A tamper-evident hash chain (decided against for 0.1) |
| Respect tenancy and policies | A platform-wide, cross-tenant explorer |

**Why no hash chain?** Entries are written after commit, so a missing entry could also be a crash. A chain could not tell those apart. The package itself has no code path that updates an entry.

## 4. Building blocks

```mermaid
%% Components inside the package and how data moves between them.
flowchart TB
  prov["provider.ts: wiring"]:::pkg
  set["settings.ts: validate config"]:::pkg
  rec["recorder.ts: event listeners"]:::pkg
  chg["changes.ts: build old and new"]:::pkg
  red["redact.ts: hide secrets"]:::pkg
  act["activity.ts: custom entries"]:::pkg
  store["store.ts: table access"]:::pkg
  hand["http/handlers.ts: two routes"]:::pkg
  qry["http/query.ts: strict parser"]:::pkg
  poli["policy.ts: fail-closed checks"]:::pkg
  cmd["commands.ts: activity:prune"]:::pkg
  prov --> set
  prov --> rec
  prov --> hand
  prov --> cmd
  rec --> chg
  chg --> red
  rec --> store
  act --> rec
  hand --> qry
  hand --> poli
  hand --> store
  cmd --> rec
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `provider.ts` reads the settings and binds the recorder, routes, command and schedule.
2. The **write path** is recorder, then changes, then redact, then store.
3. The **read path** is handlers, then the query parser and policy checks, then store.

## 5. Key flows

### 5.1 Recording a model change

```mermaid
%% A saved model becomes one audit entry, after the database commit.
sequenceDiagram
  autonumber
  participant A as AppCode
  participant O as ORM
  participant B as EventBus
  participant R as ActivityRecorder
  participant S as ActivityStore
  participant D as Database
  A->>O: invoice.save()
  O->>D: UPDATE and COMMIT
  O->>B: emit invoices.updated
  B->>R: record(table, verb, event)
  R->>R: check table, key and tenant
  R->>S: previousSnapshot(table, id)
  S->>D: SELECT newest snapshot
  R->>R: buildChange() redacts and diffs
  R->>S: insert(entry)
  S->>D: INSERT activity_log
  R->>R: maybe prune old entries
```

1. The app saves a model.
2. The ORM writes and commits.
3. It emits a domain event named after the table.
4. The recorder receives it.
5. It drops events that are not for this table, have an odd key, or do not match the tenant.
6. and 7. It reads the last snapshot of this record. That is where the **old** values come from, because the event has only new values.
8. It builds the change set. Nothing loggable changed means no entry.
9. and 10. The entry is inserted in the record's tenant.
11. At most once per hour per tenant, entries past retention are deleted.

A failure here never reaches the user. The change is already saved, so the recorder logs a warning and carries on.

### 5.2 Reading one record's history

```mermaid
%% GET /api/activity/{subjectType}/{subjectId}: every refusal looks like "not found".
sequenceDiagram
  autonumber
  participant C as Client
  participant H as Handlers
  participant O as ORM
  participant P as PolicyRegistry
  participant S as ActivityStore
  C->>H: GET history of a record
  alt no user
    H-->>C: 401 unauthenticated
  end
  H->>H: parse query and check table is listed
  H->>O: find record with trashed
  O-->>H: record or nothing
  H->>P: view (and restore if trashed)
  alt denied, missing or unlisted
    H-->>C: 404 not found
  else allowed
    H->>S: page(filters, cursor, limit)
    H->>P: readableFields
    H-->>C: 200 data and next_cursor
  end
```

1. to 3. Only signed-in users continue.
4. The query string is parsed strictly, and the table must be listed in the config.
5. and 6. The record is loaded in the caller's tenant.
7. The subject's policy decides. A soft-deleted record also needs `restore`.
8. to 12. A single 404 covers "not allowed", "does not exist" and "not recorded". A caller cannot learn which. Allowed answers are filtered to the readable fields.

### 5.3 The feed and a custom entry

```mermaid
%% The feed needs its own grant, and activity() writes entries that are not model changes.
sequenceDiagram
  autonumber
  participant J as AppJob
  participant F as activity function
  participant R as ActivityRecorder
  participant C as Client
  participant H as Handlers
  J->>F: activity(event, options)
  F->>R: custom(entry)
  R->>R: validate names and redact
  R-->>J: written
  C->>H: GET /api/activity
  H->>H: viewAny on ActivityLog
  alt refused
    H-->>C: 403 forbidden
  else granted
    H-->>C: 200 newest first with cursor
  end
```

1. to 4. `activity()` returns `true` when written and `false` when the log is switched off. A mistake in the call **throws**, because it is the caller's bug.
5. to 8. The feed is separate from history. The installed policy denies everyone until the app grants `viewAny`.

### 5.4 Pruning

`node strut activity:prune` runs daily from the scheduler. Under PostgreSQL row-level security, the runtime role cannot see other tenants, so name them with `--tenant`. On-write pruning covers the active tenants.

## 6. Data it owns

```mermaid
%% The single table. Columns come from the migration stub in src/install/stubs.ts.
erDiagram
  ACTIVITY_LOG {
    int id PK "insert order and cursor"
    uuid tenant_id "only with tenancy"
    varchar log_name
    varchar event
    varchar subject_type "table name"
    varchar subject_id "key as text"
    varchar causer_type
    varchar causer_id
    varchar request_id
    varchar description
    jsonb properties "changes old and new"
    jsonb snapshot "hidden, never served"
    int logged_at "epoch ms, big integer"
  }
```

1. There is no foreign key to the recorded table. History must outlive the record.
2. `snapshot` keeps the redacted record so the next update can show old values. It is never returned.
3. Indexes: `(subject_type, subject_id)`, `logged_at`, `causer_id`, each led by the tenant column when tenancy is on.

## 7. Configuration

`config/activity.ts` (all keys optional; unknown keys are refused):

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Record and serve at all |
| `path` | `/api/activity` | Where the routes are mounted |
| `routes` | `true` | Serve the read API (recording is independent) |
| `models` | `{}` | Tables to record, each with `model`, `only`, `except`, `events` |
| `redact` | `['email','phone']` | More keys whose values are hidden |
| `ignore` | `['created_at','updated_at','deleted_at']` | Attributes never stored |
| `retentionDays` | `365` | `0` keeps forever |
| `pruneEveryMinutes` | `60` | At most one on-write prune per tenant in this period |
| `defaultLog` | `default` | Log name for model events |

| `.env` key | Default |
|---|---|
| `ACTIVITY_LOG_ENABLED` | `true` |
| `ACTIVITY_LOG_RETENTION_DAYS` | `365` |

## 8. Security

- **Redact before write.** Hidden and secret columns are never in the event. Sensitive key names lose their value. Token-like text inside strings is replaced.
- **Deny by default.** No policy means no access. Errors in a policy also deny.
- **Field rules apply.** `readableFields(user)` filters what history shows.
- **Tenant scope.** With tenancy, the table has a tenant column, and PostgreSQL also gets row-level security ([ADR-0007](../../adr/README.md) family of rules).
- **No echo.** Problem messages never repeat the caller's input. Database messages are never logged, only error names and codes.
- **Hardened answers.** Every response is `no-store` with `nosniff`, frame denial and a `default-src 'none'` policy.

## 9. Failure handling

| What goes wrong | What happens |
|---|---|
| Insert fails after the change | Warning at most once a minute. The user's change stays |
| Process dies between commit and insert | That entry is lost (a known limit of after-commit events) |
| Table listed but not in the schema | Warned once, events skipped |
| Change on a global table in a tenancy app | Not recorded, warned once |
| Database down while reading the feed | `503 activity_log_unavailable` |
| Invalid config | Boot fails with `activity_log_invalid_config` |
| Log disabled | Nothing is bound, `activity()` returns `false` |

## 10. Install and enable

`node strut install:activity-log` (or `node strut add activity-log`), with `--tenancy` or `--no-tenancy` to override detection:

1. writes `config/activity.ts` and `app/policies/activity-log.policy.ts` (never overwrites),
2. writes the migration `2026_12_13_000000_create_activity_log_table.ts`,
3. adds the two env keys to `.env` and `.env.example`,
4. registers `ActivityLogServiceProvider` and the `activity` config.

Then run `node strut migrate`, list tables under `models`, and grant the feed. Uninstall removes the provider, config entry and env keys, and keeps files and data.

## 11. Decisions and references

- The package's `RFC.md` (draft, to be ported to the hub): capture seam, entry format, threat model, framework gaps.
- [ADR-0022](../../adr/0022-laravel-style-log-channels.md): package logging goes through the framework logger.
- [Integration map](../../17-integration-map.md): tokens, events, HTTP and installer connections.
- Open (from `RFC.md` and `NEXT.md`): in-transaction model seam, `original` values on model events, model registry by table, a tenant directory for pruning, UI, MySQL and server PostgreSQL runs, hub RFC port, tooling manifest target.
- Where `RFC.md` and code differ: none found in the areas read.
