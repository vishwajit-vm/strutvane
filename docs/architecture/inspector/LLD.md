# Inspector: Low-Level Design

> **npm:** `@strutvane/inspector` · **Version read:** 0.2.1 · **Code read from:** repo `strutvane-inspector`, `main` snapshot · **Laravel equivalent:** Telescope · **Status:** released as plain 0.x on npm (per its README) · **See also:** [HLD](HLD.md), [ecosystem overview](../README.md)

## 1. Source layout

```text
src/
  index.ts                     # public building blocks (entry ".")
  provider.ts                  # InspectorServiceProvider, tokens, watcher wiring (entry "./provider")
  installer.ts                 # DevkitInstaller for node strut add / install:inspector (entry "./installer")
  settings.ts                  # config/inspector.ts: validation and safe defaults
  activation.ts                # pure on/off decision
  access.ts                    # gate, permissionGate, local mode, origin and host checks
  entry.ts                     # entry types: EntryType, NewEntry, Entry
  errors.ts                    # InspectorError, codes, PROBLEMS table
  messages.ts                  # inspector.* message catalog
  recorder.ts                  # buffer, flush, prune, recording suppression
  redact.ts                    # redaction and size bounds
  screen.ts                    # table-timeline admin screen (RFC-0016)
  http/
    handler.ts                 # list and detail endpoints
    query.ts                   # strict query-string parsing
    respond.ts                 # JSON and RFC 9457 responses with defensive headers
  store/
    store.ts                   # EntryStore and DatabaseEntryStore
    tables.ts                  # createInspectorTables (tests and scripts)
  watchers/
    request.ts                 # request entry, header allow and refuse lists
    query.ts                   # query entry, literal stripping
    exception.ts               # inspectorReporter and exception entry
    job.ts                     # job entry from QueueEvent
    notification.ts            # notification entry
    url.ts                     # path masking and origin reduction
  install/
    patch.ts                   # careful edits of providers.ts and config/index.ts
    stubs.ts                   # generated config and migration sources
test/
  access, installer, messages, provider, query, recorder, redact,
  screen, settings, store, watchers (.test.ts)
  types.test-d.ts              # type-level tests
  helpers/app.ts               # a test app
```

## 2. Public API

### 2.1 `@strutvane/inspector`

| Export | Signature or shape |
|---|---|
| `resolveSettings(raw)` | returns `InspectorSettings`; throws `InspectorError` |
| `CONFIG_KEY`, `DEFAULT_PATH`, `DEFAULT_UI_PATH` | `'inspector'`, `'/_strutvane/inspector'`, `'/inspector'` |
| `decideActivation(settings, environment)` | returns `Activation { active, reason }` |
| `DEVELOPMENT_ENVIRONMENTS` | `local`, `development`, `testing`, `staging` |
| `permissionGate(options?)` | returns `InspectorGate` |
| `admits(options)` | `Promise<boolean>` |
| `isLoopback`, `isLoopbackHost`, `isCrossOrigin`, `isForwarded`, `trustedProxyCount`, `FORWARDING_HEADERS`, `INSPECTOR_VIEW_PERMISSION` | access helpers |
| `Recorder`, `withoutRecording(fn)`, `isRecordingSuppressed()` | recording |
| `createRedactor(options?)`, `ELIDED` | returns `Redactor { value, text, sensitive }` |
| `DatabaseEntryStore`, `serializeContent`, `CONTENT_BUDGET`, `MAX_CONTENT_BYTES` | storage |
| `createInspectorTables(connection)`, `ENTRIES_TABLE` | DDL for tests and scripts |
| `requestEntry`, `queryEntry`, `stripLiterals`, `MAX_SQL`, `jobEntry`, `notificationEntry`, `NOTIFICATION_EVENTS`, `exceptionEntry`, `inspectorReporter` | entry builders |
| `headerAllowList`, `DEFAULT_HEADERS`, `REFUSED_HEADERS`, `isTokenLike`, `maskPath`, `maskPathsInText`, `originOf` | filtering helpers |
| `createInspectorHandler(options)` | returns `InspectorHandler { matches, serve, admitted }` |
| `parseListQuery(params)`, `DEFAULT_LIMIT`, `MAX_LIMIT`, `STATUS_MAX`, `REQUEST_ID_MAX` | query parsing |
| `inspectorScreen`, `inspectorScreenRegistration`, `localModePossible`, `INSPECTOR_SCREEN_ID`, `INSPECTOR_PACKAGE`, `INSPECTOR_REFRESH_SECONDS` | screen |
| `InspectorError`, `isInspectorError`, `PROBLEMS` | errors |
| `INSPECTOR_MESSAGES`, `INSPECTOR_MESSAGES_EN`, `inspectorMessage(key, params)` | catalog |
| `ENTRY_TYPES`, `isEntryType`, types `Entry`, `EntryType`, `NewEntry`, `ListQuery`, `EntryPage`, `EntryRow`, `EntryStore`, `PruneBounds` | data shapes |

### 2.2 `@strutvane/inspector/provider`

| Export | Meaning |
|---|---|
| `InspectorServiceProvider` (also default) | the provider the installer lists |
| `InspectorGateToken` | `token('strutvane.inspector.gate')`; the app binds its gate here |
| `InspectorRecorderToken` | `token('strutvane.inspector.recorder')`; bound at boot when on |
| `HOOK_NAME` | `'inspector.serve'`, for ordering hints |
| `permissionGate`, `inspectorReporter`, `INSPECTOR_VIEW_PERMISSION`, gate types | re-exports |

### 2.3 `@strutvane/inspector/installer`

Default and named `installer: DevkitInstaller` with `install(ctx)` and `uninstall(ctx)`.

## 3. Module by module

### 3.1 Provider

```mermaid
classDiagram
  %% The provider owns the recorder and handler it builds at boot.
  class ServiceProvider {
    +register(app)
    +boot(app)
    +shutdown()
  }
  class InspectorServiceProvider {
    +recorder Recorder
    +handler InspectorHandler
    +register(app)
    +boot(app)
    +shutdown()
  }
  class Recorder
  class InspectorHandler {
    <<interface>>
    +matches(request) bool
    +serve(request, context) Promise~Response~
    +admitted(request, context) Promise~bool~
  }
  ServiceProvider <|-- InspectorServiceProvider
  InspectorServiceProvider --> Recorder : creates
  InspectorServiceProvider --> InspectorHandler : creates
```

1. `register` adds the message catalog and reads the config. It resolves no other service.
2. `boot` decides activation and wires watchers. It keeps every unsubscribe function in `#stops`.
3. `shutdown` calls them, detaches the exception sink and stops the recorder.

Private helpers: `#registerScreen`, `#watchRequests`, `guarded(logger)` (swallow and rate-limit), `warnIfLocalModeLooksProxied`, `warnIfLocalModeInContainer`, `explicitlyEnabled`, `optional(make)`.

Two redactors are built. The default one is for exceptions (stacks need room). The `compact` one (`maxString 256`, `maxItems 20`, `maxDepth 4`, `maxChars 2000`) is for requests, queries, jobs and notifications, so a flood of them stays small.

### 3.2 Recorder and store

```mermaid
classDiagram
  %% Recorder writes through the store interface, so tests can use a fake.
  class Recorder {
    +pending int
    +dropped int
    +record(entry)
    +start()
    +flush() Promise~void~
    +stop() Promise~void~
  }
  class EntryStore {
    <<interface>>
    +insert(rows) Promise~void~
    +list(query) Promise~EntryPage~
    +find(id) Promise~Entry~
    +prune(bounds) Promise~int~
  }
  class DatabaseEntryStore {
    -connection
  }
  EntryStore <|.. DatabaseEntryStore
  Recorder --> EntryStore : writes
```

`Recorder` fields: the buffer, a drop counter, an unref'd `setInterval` timer, the in-flight flush promise, the last prune time, rows written since the last prune, and the last warning time.

| Method | Behaviour |
|---|---|
| `record` | ignored when stopped or suppressed; drops when `buffer.length >= bufferLimit`; cuts `requestId` to 64 and `status` to 32; rounds `durationMs` to a non-negative integer or `null`; never throws |
| `start` | timer every `flushMs`, `unref()`ed so it never keeps the process alive |
| `flush` | concurrent calls share one promise; runs `#write` inside `withoutRecording`; never rejects |
| `stop` | clears the timer, flushes once, then ignores later entries |
| `#write` | logs the drop count; inserts in chunks of 100; prunes when `pruneEveryMs` passed or new rows exceed `max(100, ceil(maxEntries / 10))` |
| `#insert` | on batch failure retries row by row; stops after 3 failures in a row with nothing written |
| `#warn` | at most once per 60 s; logs error **name and code only**, never the message (it can quote data) |

`DatabaseEntryStore`:

| Method | SQL |
|---|---|
| `insert` | one multi-row `INSERT` (8 parameters per row); values cut and `content` serialised with its type's budget |
| `list` | `SELECT ... WHERE type, status, request_id, id < cursor` then `ORDER BY id DESC LIMIT n+1`; the extra row means `nextCursor` |
| `find` | `SELECT ... WHERE id = ?` |
| `prune` | `DELETE WHERE created_at < before`; then find the id at `OFFSET keep` and `DELETE WHERE id <= that` (works on every engine) |

`serializeContent(content, maxBytes)` returns the JSON, or `{"truncated":true,"bytes":N}` when too large, or `{"unserializable":true}`. It never cuts JSON in half.

### 3.3 Access

| Function | Rule |
|---|---|
| `isCrossOrigin` | `Sec-Fetch-Site` present and not `same-origin` / `none` |
| `admits` | refuse cross-origin; if a gate exists only `true` admits (errors deny); else local mode needs all conditions |
| `isForwarded` | any of `forwarded`, `x-forwarded-for`, `x-forwarded-host`, `x-forwarded-proto`, `x-real-ip`, `via` |
| `hostHeaderName` | parses the `Host` header into a bare host name, or `undefined` for garbage |
| `trustedProxyCount` | non-zero or unparsable means proxies are trusted, so local mode closes |
| `permissionGate` | actor exists, has no `tenantId`, `can(permission)` allowed, and two random "probe" permissions are not allowed (which would prove a wildcard grant); skips probes if the signal is aborted |

Local mode conditions, all required: `local` setting on; `APP_ENV` is `local`; `trustedProxies === 0`; no forwarding headers; loopback client IP; loopback host in the request URL; loopback `Host` header.

### 3.4 Watchers

| Function | Input | Output highlights |
|---|---|---|
| `requestEntry(seen, redactor, headers)` | finished request | path is the route template, else the masked path; query as a redacted object; allow-listed headers (`referer`, `origin` cut to origin); `status` string |
| `queryEntry(event, {requestId, slowMs, redactor})` | `QueryEvent` | returns `undefined` for SQL naming `inspector_entries`; strips literals, collapses spaces, redacts, cuts to 2000; `bindings` is a count |
| `jobEntry(event, requestId, redactor)` | `QueueEvent` | only `queued`, `skipped`, `processed`, `released`, `failed`, `batch.finished`; worker lifecycle events ignored |
| `notificationEntry(type, payload, requestId, redactor)` | domain event payload | status `sent` / `failed`; fields redacted |
| `exceptionEntry(error, info, redactor)` | error and `ExceptionInfo` | `serializeError`, paths masked, name 128, message 2000, stack 8000 |
| `inspectorReporter` | framework reporter | forwards to the module-level sink; never throws; returns `undefined` so default logging continues |

`setExceptionSink(next, only)` swaps the sink only if it still is `only`, so one app shutting down never detaches another app's recorder in the same process.

`isTokenLike(segment)`: at least 40 characters, or at least 16 URL-safe characters containing both a letter and a digit.

### 3.5 Redactor

Order for a string: cap the input scanned (`max * 2 + 256`), replace JWTs, `Bearer`/`Basic`/`Token` values, URL passwords, then sensitive `key=value` pairs, then cut with a `[…] (N characters)` note. For objects: keys are checked for sensitivity on the **real** key, then shown redacted and at most 128 characters; depth, item count and total character budget are bounded; `Object.fromEntries` keeps a `__proto__` key as plain data.

The sensitive list is the framework's `DEFAULT_SENSITIVE_KEYS` plus the app's `redact`, matched by `sensitiveKeyMatcher`.

### 3.6 HTTP handler

| Method and path | Answer |
|---|---|
| `GET {path}/api/entries?type&status&request_id&cursor&limit` | `{ data, meta: { page: { size, hasMore, nextCursor? } }, next_cursor }` |
| `GET {path}/api/entries/{id}` | `{ data: Entry }` |

`serve` order: match prefix, **admit**, method (`GET`/`HEAD` else 405 with `allow`), route, parse, read. `read()` turns a store failure into `503 inspector_unavailable`. Unknown errors log the name only and answer `500 inspector_internal_error`.

Response headers (`BASE_HEADERS`): `x-content-type-options`, `referrer-policy`, `cache-control: no-store`, `x-frame-options: DENY`, `cross-origin-resource-policy`, `x-robots-tag`, `content-security-policy`.

### 3.7 Screen

`inspectorScreen(settings)` returns a `table-timeline` descriptor:

| Part | Value |
|---|---|
| id / path / nav | `inspector` / `uiPath` / group key `inspector.screen.group`, icon `activity`, order 10 |
| list | endpoint `{path}/api/entries`, `cursor`, `limit`, size 50 (max 100), newest first |
| row key / time | `id` / `createdAt` |
| columns | time, type, summary, status, duration |
| tabs | all, requests, queries, exceptions, jobs, notifications |
| filters | `type` (enum), `status` (text, 32), `request_id` (text, 64) |
| detail | `{entries}/{id}`: summary, request id, SQL (queries), stack (exceptions), content |
| link | "Same request" filters by `request_id` |
| refresh | every 10 s |

`inspectorScreenRegistration` sets `audience: 'platform'`, `visible` = `handler.admitted`, and `guests: true` only when `localModePossible` is true.

## 4. Flows in detail

### 4.1 Boot wiring

```mermaid
sequenceDiagram
  %% provider.ts: register then boot.
  autonumber
  participant App as Application
  participant P as InspectorServiceProvider
  participant S as settings.ts
  participant A as activation.ts
  participant R as Recorder
  App->>P: register(app)
  P->>App: addMessages(INSPECTOR_MESSAGES_EN)
  P->>S: resolveSettings(config inspector)
  App->>P: boot(app)
  P->>A: decideActivation(settings, environment)
  A-->>P: active and reason
  P->>App: make(DatabaseConnectionToken)
  P->>R: new Recorder(store, limits) then start()
  P->>App: value(InspectorRecorderToken, recorder)
  P->>P: createInspectorHandler and register screen
  P->>P: watch requests, queries, jobs, notifications, exceptions
```

1. The framework calls `register`.
2. Messages are added even when the inspector is off; they only fill `inspector.*` keys.
3. Invalid config: rethrown only if `enabled` is `true`, otherwise remembered and logged in `boot`.
4. The framework calls `boot`.
5. The activation function is pure.
6. Off reasons return early, with warnings for `production_refused`.
7. A missing or throwing connection binding means off.
8. The recorder starts its timer.
9. Tests can call `flush()` through this token.
10. The screen is skipped with a debug line when `ScreenRegistryToken` is missing.
11. Each watcher is added only if its `record.*` switch is on. Jobs need a resolvable `QueueManagerToken`; notifications need `EventBusToken`.

### 4.2 Request hooks

```mermaid
sequenceDiagram
  %% provider.ts watchRequests: both hook handlers are failSoft.
  autonumber
  participant Hooks as HooksRegistry
  participant P as Provider
  participant H as InspectorHandler
  participant R as Recorder
  Hooks->>P: http.onRequest payload
  P->>P: ignored if handler path or ignorePaths prefix
  P->>P: WeakMap set start time and actor id
  alt inspector path
    P->>H: serve(request, actor, clientAddress, permissions, signal)
    H-->>P: Response or undefined
    P->>Hooks: control.stop() and return payload with response
  end
  Hooks->>P: http.onResponse payload
  P->>P: skip unmatched 404 unless recordUnmatched
  P->>R: record(requestEntry)
```

1. The handler named `inspector.serve` runs `after: ['auth.identity']`.
2. The inspector's own path is never recorded.
3. The start is stored only when request recording is on.
4. `PermissionProvider` is looked up per request, so a late binding is used.
5. `serve` runs the access rules.
6. `undefined` means hidden: the chain goes on and the app answers 404.
7. The response hook is registered only when `record.requests` is on.
8. A request no route matched that answered 404 is dropped by default, so scanners cannot fill the table.
9. The entry carries route template, status, duration, actor id and request id.

### 4.3 Query, job, notification and exception watchers

```mermaid
sequenceDiagram
  %% All four go through the same guarded wrapper into record().
  autonumber
  participant Src as FrameworkSignal
  participant G as guarded
  participant W as WatcherFunction
  participant R as Recorder
  Src->>G: onQuery, listen, bus event or reporter
  G->>W: build entry with requestId from currentContext()
  W-->>G: NewEntry or undefined
  G->>R: record(entry) when defined
  R->>R: drop if suppressed, stopped or full
```

1. The signal arrives on the framework's own call path.
2. `guarded` catches errors and logs the error name at most once a minute.
3. The builder redacts.
4. Some events produce nothing (own SQL, worker events).
5. The recorder never throws.
6. The exception reporter is the odd one out: it goes through the module sink, not through `guarded`, and has its own `try`.

### 4.4 Flush and prune

```mermaid
flowchart TD
  %% recorder.ts write path.
  t["timer or stop() calls flush()"]:::pkg
  g{"flush already running?"}:::pkg
  share["return the same promise"]:::pkg
  w["inside withoutRecording: take buffer"]:::pkg
  d["log dropped count if above zero"]:::pkg
  i["insert in chunks of 100"]:::pkg
  f{"batch failed?"}:::pkg
  rr["retry row by row"]:::pkg
  p{"prune due?"}:::pkg
  pr["delete by age, then by count"]:::pkg
  x["done"]:::pkg
  t --> g
  g -- "yes" --> share
  g -- "no" --> w
  w --> d
  d --> i
  i --> f
  f -- "yes" --> rr
  f -- "no" --> p
  rr --> p
  p -- "yes" --> pr
  p -- "no" --> x
  pr --> x
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The buffer is swapped out, so new entries keep arriving during the write.
2. "Due" means time passed, or a burst wrote more rows than the slack allows.
3. A prune failure only warns.

### 4.5 List request

```mermaid
sequenceDiagram
  %% http/handler.ts list path.
  autonumber
  participant H as handler.ts
  participant Q as query.ts
  participant S as DatabaseEntryStore
  participant DB as Database
  H->>Q: parseListQuery(searchParams)
  alt bad parameter
    Q-->>H: throws InspectorError inspector_invalid_query
    H-->>H: problemFrom(error) gives 400
  else valid
    Q-->>H: ListQuery
    H->>S: list(query) within withoutRecording
    S->>DB: SELECT with limit plus one
    DB-->>S: rows
    S-->>H: data and nextCursor
    H-->>H: json 200 with meta.page and next_cursor
  end
```

1. The handler passes the raw query string to the parser.
2. Unknown parameters, repeats, or a bad type, status, id or limit are rejected. The message never echoes the value sent.
3. `problemFrom` answers 400 with the error's own message.
4. A valid query keeps only known fields.
5. `withoutRecording` uses `AsyncLocalStorage`, so it follows async calls.
6. One extra row is asked for to detect a next page.
7. Invalid stored JSON is shown as `{}` rather than throwing.
8. The store returns the page.
9. `next_cursor` is deprecated but kept for 0.1 clients.

## 5. Types and schemas

```ts
interface Entry {            // returned by the API
  id: string                 // UUIDv7
  type: 'request' | 'query' | 'exception' | 'job' | 'notification'
  requestId: string | null
  status: string | null
  durationMs: number | null
  summary: string
  content: Record<string, unknown>
  createdAt: number          // epoch ms
}
```

Column types (migration, `src/install/stubs.ts`):

| Column | Type | Note |
|---|---|---|
| `id` | `string(36)` primary | |
| `type` | `string(16)` | |
| `request_id` | `string(64)` nullable | indexed |
| `status` | `string(32)` nullable | |
| `duration_ms` | `bigInteger` nullable | |
| `summary` | `string(255)` | |
| `content` | `text` | |
| `created_at` | `bigInteger` | indexed |

Indexes: `(created_at)`, `(type, id)`, `(request_id)`. `createInspectorTables` builds the same shape with raw DDL (`MEDIUMTEXT` on MySQL and MariaDB, and it checks `information_schema` before creating an index there).

Content budgets in bytes of JSON: request 4096, query 4096, job 2048, notification 4096, exception 60000.

```mermaid
erDiagram
  %% Logical grouping of entries by request id. There is no foreign key.
  INSPECTOR_ENTRIES {
    varchar id PK
    varchar type
    varchar request_id "links rows of one request"
    text content
  }
```

1. `request_id` is the only link between rows, and it is not a foreign key.
2. The one-table design is on purpose: a debug record must never fail because another row is missing.

## 6. State machines

### 6.1 Provider

```mermaid
stateDiagram-v2
  %% The provider's life in one process.
  [*] --> Registered : register()
  Registered --> Off : disabled, refused or no database
  Registered --> Active : boot() wires watchers
  Active --> Stopped : shutdown()
  Off --> [*]
  Stopped --> [*]
```

1. An `Off` provider has no listeners and no screen.
2. `shutdown` in `Active` unsubscribes, then flushes.

### 6.2 Recorder

```mermaid
stateDiagram-v2
  %% The recorder's buffer and timer.
  [*] --> Idle : constructed
  Idle --> Running : start()
  Running --> Flushing : timer tick
  Flushing --> Running : write finished
  Running --> Stopped : stop()
  Flushing --> Stopped : stop() after write
  Stopped --> [*]
```

1. Only one write runs at a time.
2. After `Stopped`, `record` and `start` do nothing.

## 7. Errors

| Code | HTTP | Meaning |
|---|---|---|
| `inspector_invalid_config` | 500 (boot error) | a setting is unknown or of the wrong type |
| `inspector_invalid_query` | 400 | bad, unknown or repeated query parameter |
| `inspector_not_found` | 404 | unknown path or entry (also pruned entries, bad id) |
| `inspector_method_not_allowed` | 405 | not `GET` or `HEAD` |
| `inspector_unavailable` | 503 | the store read failed, usually a missing migration |
| `inspector_internal_error` | 500 | anything unexpected |

Body shape: `{ type: 'about:blank', title, status, code, detail?, hint }` with `application/problem+json`. Titles and hints come from `inspector.problem.<code>.title|hint`. The API writes English. A refused caller receives none of these; they get the app's 404.

The boot also warns (not errors) for: refused production, production override, invalid config while disabled, no database, local mode behind a likely proxy, local mode inside Docker. The framework may raise `screen_path_conflict` when a page already exists at `uiPath`.

## 8. Configuration resolution

1. `register` reads `config('inspector')` if it exists, else `undefined` (all defaults, off).
2. `resolveSettings`: the value must be a plain object; unknown keys fail; `path` and `uiPath` must match `^/[A-Za-z0-9_\-/]{1,120}$`, not end in `/`, not contain `//`, and be apart from each other; integer settings must be in range; booleans strict; lists at most 100 valid strings; `record` keys checked.
3. Ranges: `slowQueryMs` 0 to 600000; `retentionHours` 1 to 720; `maxEntries` 100 to 1000000; `flushMs` 50 to 60000; `bufferLimit` 10 to 100000; `pruneEveryMs` 1000 to 86400000.
4. `.env` is read by the config file (`env.boolean`), so `node strut config:cache` can cache the result.
5. `APP_ENV` comes from `app.environment`; trusted proxies from `app.trustProxy` and `TRUST_PROXY`, the larger wins.

## 9. Extension points

| Point | Use |
|---|---|
| `InspectorGateToken` | your own access rule, `({ actor, ip, permissions, signal }) => boolean` |
| `permissionGate({ permission })` | require another permission name |
| `InspectorRecorderToken` | call `flush()` in tests or scripts |
| `HOOK_NAME` | order another hook around the inspector |
| `config.redact`, `config.headers`, `config.ignorePaths` | adjust what is kept |
| `lang/<locale>/*.ts` with `inspector.*` keys | translate or reword the screen |
| `EntryStore` interface | another store in a custom setup (the provider always uses the database) |

## 10. Tests

| File | Covers |
|---|---|
| `test/access.test.ts` | admits, exact grants, local mode, activation |
| `test/settings.test.ts` | every setting and bound |
| `test/redact.test.ts` | keys, free text, shape limits |
| `test/watchers.test.ts` | each entry builder, no secrets anywhere |
| `test/recorder.test.ts` | buffer limit, bad rows, bursts, suppression |
| `test/store.test.ts` | SQL, budgets, pruning (PGlite is a dev dependency) |
| `test/query.test.ts` | strict parsing, fuzzed with `fast-check` |
| `test/provider.test.ts` | end to end through an app, access attacks, activation, growth |
| `test/screen.test.ts` | the served screen entry and who sees it |
| `test/installer.test.ts` | install, repeat, uninstall |
| `test/messages.test.ts`, `test/types.test-d.ts` | catalog and types |

Run with `npm run ci` (Biome, `tsc`, Vitest with coverage, `tsdown`).

## 11. Limits and open items

- Log records, direct mail sends, cache events and model events are not recorded (framework seams missing, RFC-0012 §8).
- A provider cannot add an exception reporter, so the app adds `inspectorReporter` by hand.
- `QueryEvent` has no connection name, so only the default connection is watched.
- The inspector copies the framework's free-text redaction patterns (not exported from `/core`).
- Docker users need a gate; local mode stays closed in a container by design.
- Problem texts are English in every locale.
- Entries are best effort: a full buffer or a failing database loses data rather than slowing the app.
- No prune or clear command *(planned)*.
