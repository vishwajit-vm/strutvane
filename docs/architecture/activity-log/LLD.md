# Activity log: Low-Level Design

> **npm:** `@strutvane/activity-log` · **Version read:** 0.0.0
> **Code read from:** the snapshot of branch `feat/activity-log-0.1`
> **Laravel equivalent:** `spatie/laravel-activitylog` · **Status:** not released
> **Other files:** [HLD](HLD.md) · [architecture index](../README.md)

## 1. Source layout

```text
src/
  index.ts            # public barrel: re-exports the building blocks
  provider.ts         # ActivityLogServiceProvider: config, listeners, routes, command, schedule
  settings.ts         # config/activity.ts validation and defaults
  recorder.ts         # ActivityRecorder: model events and activity() into rows
  changes.ts          # pure functions: properties and snapshot from a model event
  redact.ts           # createRedactor(): key matcher, text patterns, size bounds
  names.ts            # regexes for tables, events, logs, keys, plus modelNameFor()
  activity.ts         # activity() helper and subjectOf()
  store.ts            # ActivityStore over the activity_log table
  orm.ts              # typed bridge to the framework Model() for untyped tables
  policy.ts           # mayReadFeed, mayOnRecord, readableFields (fail closed)
  commands.ts         # activity:prune
  errors.ts           # codes, PROBLEMS catalog, ActivityLogError, isTenantRequired
  tokens.ts           # ActivityRecorderToken
  installer.ts        # node strut install:activity-log and uninstall
  install/stubs.ts    # config, policy and migration file sources
  http/
    handlers.ts       # feed() and history()
    query.ts          # strict query-string parsers
    respond.ts        # no-store headers, json(), problem()
```

## 2. Public API

Three entry points (`package.json` `exports`).

| Subpath | Main exports |
|---|---|
| `@strutvane/activity-log` | `activity`, `subjectOf`, `ActivityRecorder`, `ActivityStore`, `createHandlers`, `view`, `parseFeedQuery`, `parseHistoryQuery`, `buildChange`, `snapshotOf`, `bounded`, `isLoggable`, `createRedactor`, `resolveSettings`, `mayReadFeed`, `mayOnRecord`, `readableFields`, `pruneCommand`, `ActivityLogError`, `PROBLEMS`, name regexes, `ActivityRecorderToken` |
| `.../provider` | `ActivityLogServiceProvider` (default), `ACTIVITY_LOG_TARGET`, `ActivityRecorderToken` |
| `.../installer` | `installer` (default) |

```ts
activity(event: string, options?: {
  subject?: ActivitySubject | object   // model instance or { type, id }
  properties?: Record<string, unknown>
  description?: string                  // redacted, up to 255 characters
  log?: string
  causer?: ActorStamp | null            // null records nobody
}): Promise<boolean>                    // false when the log is disabled
subjectOf(subject): { type: string; id: string | number }
```

`activity()` throws `activity_log_not_installed` when the provider is missing and `activity_log_invalid_entry` for a bad subject.

**Framework subpaths imported:** `@strutvane/framework`, `/contracts`, `/core`, `/database`, `/console`, `/devkit`, and `/schema` (inside the generated migration).

## 3. Module by module

### 3.1 Recorder and pure change building

```mermaid
%% The write side: who holds what.
classDiagram
  class ActivityLogServiceProvider {
    +register(app)
    +boot(app)
    +shutdown()
  }
  class ActivityRecorder {
    +attach(bus) Function
    +record(table, verb, event) Promise~void~
    +custom(input) Promise~void~
    +prune(tenantId, days) Promise~number~
  }
  class ActivityStore {
    +insert(entry) Promise~void~
    +previousSnapshot(type, id) Promise~Snapshot~
    +page(filters, cursor, limit) Promise~EntryPage~
    +prune(before, tenantId, column) Promise~number~
  }
  class Redactor {
    <<interface>>
    +value(data) unknown
    +text(text, max) string
    +sensitive(key) bool
  }
  ActivityLogServiceProvider ..> ActivityRecorder : creates at boot
  ActivityRecorder --> ActivityStore : writes
  ActivityRecorder --> Redactor : uses
```

1. The provider creates the recorder at `boot()` and binds it under `ActivityRecorderToken`.
2. The recorder keeps small in-memory maps: rules per table, a promise chain per record, last prune time per tenant and a warn-once set.

**`recorder.ts` details**

| Member | What it does and why |
|---|---|
| `attach(bus)` | Subscribes `modelEventName(table, verb)` for each listed table and event. Returns an unsubscribe function |
| `record()` | Never throws. Validates the payload shape, checks `payload.table` equals the table (two tables can share a singular name), checks the key with `keyText` |
| `#serially(key, work)` | Chains writes about one record (`tenant|table|id`) so old-value derivation is in order inside one process |
| `#guarded()` | Turns failures into a rate-limited warning. A tenant error is warned once |
| `#rulesFor()` | Reads the table's real columns from `rowModel(table).info()` once, so relations loaded into `toJSON()` are never stored |
| `#maybePrune()` | Prunes at most every `pruneEveryMinutes` per tenant |

**`changes.ts`**

- `isLoggable(name, rules)`: valid identifier, a real column, allowed by `only`, not in `except` or `ignore`, and not `id` or the tenant column.
- `snapshotOf()`: redacted copy. If over 16,000 serialized characters, every value becomes `[…]`.
- `buildChange(verb, event, previous, rules)`:

| Verb | `changes` |
|---|---|
| `created` | every loggable attribute as `new` |
| `updated` | only changed names, `old` taken from `previous`, and `old_known: false` when there is none. Nothing loggable changed returns `undefined` |
| `deleted` | every loggable attribute as `old`, plus `soft` |
| `restored` | empty change set |

- `bounded()`: over 16,000 characters, values become `[…]`, names stay, `truncated: true` is set.

### 3.2 Redaction (`redact.ts`)

`createRedactor({ extraKeys })` uses the framework's `sensitiveKeyMatcher` over `DEFAULT_SENSITIVE_KEYS` plus the app's `redact` list.

| Bound | Default |
|---|---|
| String length (`maxString`) | 1,000 |
| Nesting depth (`maxDepth`) | 4 |
| Items per array or object (`maxItems`) | 50 |
| Total string characters per value (`maxChars`) | 8,000 |

`text()` replaces PEM private key blocks, known provider key shapes, JWTs, `Bearer` credentials, passwords inside URLs, and values in `key=value` pairs whose key is sensitive. It redacts **before** cutting, so a cut cannot hide part of a secret from the patterns. Object keys that are not plain identifiers are dropped, and `__proto__`, `constructor`, `prototype` are refused.

### 3.3 Read side

```mermaid
%% The read side: handlers, parser, policy checks and responses.
classDiagram
  class ActivityHandlers {
    <<interface>>
    +feed(ctx) Promise~Response~
    +history(ctx) Promise~Response~
  }
  class ParsedQuery {
    +filters EntryFilters
    +cursor string
    +limit number
  }
  class PolicyChecks {
    <<module>>
    +mayReadFeed(registry, user)
    +mayOnRecord(registry, model, ability, user, record)
    +readableFields(registry, model, user)
  }
  ActivityHandlers ..> ParsedQuery : parses
  ActivityHandlers --> PolicyChecks : asks
  ActivityHandlers --> ActivityStore : reads
```

1. `createHandlers()` builds both handlers and caches one `rowModel` per subject table.
2. `serve()` wraps each handler: package errors become problems, tenant errors become `activity_log_tenant_required`, anything else becomes `activity_log_unavailable` with a name-only warning.

**Query rules (`http/query.ts`):** unknown or repeated parameters are refused.

| Parameter | Rule | Route |
|---|---|---|
| `subject_type` | table name pattern | feed |
| `subject_id` | key pattern, needs `subject_type` | feed |
| `causer_id` | key pattern | feed |
| `event` | event pattern | both |
| `log` | log pattern | feed |
| `since`, `until` | ISO 8601 or epoch ms, `since` before `until` | feed |
| `cursor` | positive integer | both |
| `limit` | 1 to 100, default 25 | both |

**Policy checks (`policy.ts`):** only a literal `true` allows. A thrown error denies. `readableFields` returns `undefined` for "everything", a string list to limit, and `[]` when anything is wrong.

### 3.4 Provider

| Step | `register(app)` when enabled | `boot(app)` |
|---|---|---|
| 1 | resolve settings from config key `activity` | if disabled, `markDisabled(container)` and stop |
| 2 | `app.addRoutes` with prefix `settings.path`, group `api`, routes `activity.index` and `activity.show` (when `routes`) | warn when `models` is empty |
| 3 | `app.addCommand(pruneCommand(...))` | build recorder with `ClockToken`, redactor, tenant column |
| 4 | `app.addSchedule` daily `activity:prune` | bind token, `attach(EventBusToken)` |

`shutdown()` unsubscribes and drops the recorder.

## 4. Flows in detail

### 4.1 Model event to row

```mermaid
%% Function level write path in recorder.ts.
sequenceDiagram
  autonumber
  participant B as EventBus
  participant R as record
  participant C as changes
  participant S as ActivityStore
  B->>R: DomainEvent with table, key, record
  R->>R: modelPayload, rulesFor, keyText
  R->>R: compare event tenant with currentTenant
  R->>R: stamp actor and request id
  R->>R: serially then guarded then inTenant
  R->>S: previousSnapshot
  R->>C: buildChange
  alt nothing loggable
    R->>R: return without writing
  else
    R->>S: insert
    R->>R: maybePrune
  end
```

1. and 2. The payload is checked, never trusted. Missing fields end the flow silently.
3. A tenant mismatch, or a global-table event in a tenancy app, is skipped with one warning.
4. The actor comes from the event, else from `currentContext()`. Ids and types that are not plain are dropped.
5. Writes for one record are serialized and run in the record's tenant through `runWithTenant`.
6. to 9. See section 3.1.

### 4.2 History request

```mermaid
%% Function level read path for one record in http/handlers.ts.
sequenceDiagram
  autonumber
  participant H as history
  participant Q as parseHistoryQuery
  participant M as rowModel
  participant P as policy
  participant S as page
  H->>H: require ctx.user
  H->>Q: parse ctx.query
  H->>H: table in settings.models and id matches KEY_TEXT
  H->>M: query().withTrashed().find(key)
  H->>P: mayOnRecord view
  opt record is trashed
    H->>P: mayOnRecord restore
  end
  H->>S: store.page with subject filters
  H->>P: readableFields per subject type
  H->>H: view() filters changes and description
```

1. and 2. Guests get 401. Bad query strings get 400 before the database is touched.
3. to 7. Every failure from here to the policy check is the same 404. A load error is warned at most once a minute.
8. Integer-looking keys are compared as numbers so every engine agrees.
9. to 11. `view()` drops unreadable change names. When fields are limited, `description` is set to `null` and custom `properties` are filtered.

### 4.3 Prune

1. `pruneCommand` validates `--days` (1 to 99999) and every `--tenant` (UUID).
2. It runs inside `app.run` so the ORM has a connection.
3. `ActivityRecorder.prune` computes `now - days * 86400000` and returns 0 when days is 0 or less.
4. `ActivityStore.prune` runs a `DELETE` through `connection.run(unsafeRaw('activity-log retention', ...))`, with a tenant condition and tenant option when a tenant is given.

## 5. Types and schemas

```mermaid
%% Column level view of the only table.
erDiagram
  ACTIVITY_LOG {
    int id PK
    uuid tenant_id "t.tenant, tenancy only"
    varchar log_name "64"
    varchar event "64"
    varchar subject_type "64, nullable"
    varchar subject_id "128, nullable"
    varchar causer_type "32, nullable"
    varchar causer_id "128, nullable"
    varchar request_id "64, nullable"
    varchar description "255, nullable"
    jsonb properties
    jsonb snapshot "nullable, hidden"
    int logged_at "big integer ms"
  }
```

1. The table is created with `{ internal: true }`, so it gets no generated API or screen.
2. Indexes: `[tenant, subject_type, subject_id]`, `[tenant, logged_at]`, `[tenant, causer_id]` (tenant column only with tenancy).

Served entry (`EntryView`): `id`, `log`, `event`, `subject`, `causer`, `request_id`, `description`, `changes`, `old_known?`, `soft?`, `truncated?`, `properties?`, `logged_at` (ISO 8601). Page: `{ data, next_cursor }`, newest first by `id`. `page()` asks for `limit + 1` rows to know whether another page exists.

## 6. State machines

None for stored data: entries are written once and never updated. The only lifecycle is the recorder's.

```mermaid
%% The provider and recorder lifecycle.
stateDiagram-v2
  [*] --> Registered : register()
  Registered --> Disabled : enabled is false
  Registered --> Listening : boot() attaches
  Listening --> Stopped : shutdown()
  Disabled --> [*]
  Stopped --> [*]
```

1. `Disabled`: nothing is bound and `activity()` returns `false`.
2. `Listening`: events are recorded until `shutdown()`.

## 7. Errors

Codes from `src/errors.ts`. Problems are `application/problem+json` with `type`, `title`, `status`, `code`, `hint` and sometimes `detail`.

| Code | Status | Meaning |
|---|---|---|
| `activity_log_invalid_config` | 500 | Bad setting or bad command flag |
| `activity_log_invalid_query` | 400 | Bad query parameter |
| `activity_log_invalid_entry` | 500 | Bad `activity()` call |
| `activity_log_not_installed` | 500 | Provider not registered |
| `activity_log_unauthenticated` | 401 | Guest |
| `activity_log_forbidden` | 403 | No `viewAny` for the feed |
| `activity_log_tenant_required` | 403 | Request has no tenant in a tenancy app |
| `activity_log_not_found` | 404 | Hidden or missing history |
| `activity_log_unavailable` | 503 | Table or database not usable |

`isTenantRequired(error)` matches by `name === 'TenantRequiredError'` or code `tenant_required`, because the framework has two classes with that name.

## 8. Configuration resolution

1. `register()` reads the config key `activity` if it exists.
2. `resolveSettings(raw)` returns the defaults for no file.
3. Unknown top-level or per-model keys throw, so typos fail at boot.
4. Ranges: `retentionDays` 0 to 36500, `pruneEveryMinutes` 1 to 10080.
5. `models.activity_log` is refused, because recording the log's own writes would grow forever.
6. `only: []` is refused (it would store nothing).
7. The tenant column comes from `config('tenancy')` when `enabled` is `true`, default `tenant_id`.

## 9. Extension points

| Point | How |
|---|---|
| Who may read the feed | `viewAny` on the `ActivityLog` policy |
| Who may see a record's history | `view` (and `restore`) on the model's own policy, `readableFields` |
| Policy name for a table | `models.<table>.model` |
| Custom entries | `activity()` from any app code |
| Extra secret keys | `redact` |
| Reuse the pieces | the exported `createRedactor`, `ActivityStore`, `createHandlers` |

Allowed connections used: container tokens (`EventBusToken`, `PolicyRegistryToken`, `LoggerToken`, `ClockToken`), domain events, HTTP routes, console command, installer.

## 10. Tests

`npm run ci` runs Biome, `tsc`, Vitest with coverage thresholds and `tsdown`.

| File | Covers |
|---|---|
| `test/capture.test.ts` | events to rows with a real v2 application, tenancy, retention on write |
| `test/http.test.ts` | history, feed, tenancy attack cases, readable fields |
| `test/redact.test.ts` | secrets, names, bounds |
| `test/query.test.ts` | strict parser, fuzzed with fast-check |
| `test/rls.test.ts` | row-level security on PGlite with a non-owner role |
| `test/settings.test.ts`, `test/provider.test.ts`, `test/installer.test.ts` | config, wiring and command, install and uninstall |
| `test/types.test-d.ts` | public types |

SQLite (`node:sqlite`) and PGlite run in process. `NEXT.md` notes no MySQL or server PostgreSQL run.

## 11. Limits and open items

- Entries are written **after commit**, so a crash can lose one.
- Old values are derived from the previous snapshot. Two processes updating the same record at once can see events out of order.
- A record created before install has `old_known: false`.
- Mass writes and global-table changes (in tenancy apps) are not recorded.
- History for a model on a non-default connection is not supported.
- Hard-deleted records have no history page. They remain in the feed.
- Open: UI, hub RFC port, `strutvane-tooling` manifest target, MySQL and server PostgreSQL runs, framework seams listed in `RFC.md` section 9.
