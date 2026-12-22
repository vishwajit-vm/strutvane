# Inspector: High-Level Design

> **npm:** `@strutvane/inspector` · **Version read:** 0.2.1 · **Code read from:** repo `strutvane-inspector`, `main` snapshot · **Laravel equivalent:** Telescope · **Status:** released as plain 0.x on npm (per its README) · **See also:** [LLD](LLD.md), [ecosystem overview](../README.md)

## 1. At a glance

The inspector records what your app did, so you can look at it afterwards. It keeps five kinds of **entry**:

| Entry type | What it shows | Where it comes from |
|---|---|---|
| `request` | one HTTP request: method, route, query parameters, chosen headers, status, duration, actor id | framework hooks `http.onRequest` and `http.onResponse` |
| `query` | one SQL statement: text, duration, `slow` flag, number of bindings | `Connection.onQuery` |
| `exception` | a reported error: name, code, message, stack, route | an exception reporter the app adds |
| `job` | a queue job event: queued, processed, failed and so on | `QueueManager.listen` |
| `notification` | a sent or failed notification | domain events `notification.sent` / `notification.failed` |

Entries go into one table, `inspector_entries`. They are redacted **before** they are buffered, pruned by age and by count, and served by a read-only JSON API. `@strutvane/ui` draws an admin screen from that API.

It is a debugging tool. So every default makes it hard to leak data with it:

| Default | Meaning |
|---|---|
| **Off** | nothing records unless `INSPECTOR_ENABLED=true` |
| **Refused outside development** | only `local`, `development`, `testing`, `staging`, unless `INSPECTOR_ALLOW_PRODUCTION=true` |
| **Closed** | nobody reads entries until the app binds a gate (or local mode on your own machine) |
| **Redacted** | secrets, credential headers, bodies and SQL bindings are never stored |
| **Bounded** | memory buffer, content size, retention time and row count all have limits |

## 2. Where it sits

```mermaid
flowchart LR
  %% The inspector among its neighbours. Every edge names the allowed mechanism it uses.
  dev(["Developer or operator"]):::actor
  app["The developer's app<br/>bootstrap/providers.ts, config/inspector.ts"]:::app
  fw["@strutvane/framework<br/>hooks, container, events, queue, DB"]:::pkg
  insp["@strutvane/inspector"]:::pkg
  auth["@strutvane/auth<br/>(optional)"]:::pkg
  ui["@strutvane/ui<br/>(optional)"]:::pkg
  db[("App database<br/>table inspector_entries")]:::ext
  app -- "installer contribution (package.json strutvane)" --> insp
  insp -- "container tokens, hooks, domain events, contracts" --> fw
  auth -- "container token PermissionProvider (through the framework)" --> insp
  insp -- "container token ScreenRegistryToken" --> fw
  ui -- "HTTP + manifest" --> insp
  insp -- "parameterised SQL" --> db
  dev --> ui
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The app installs the package. The installer adds the provider, config, migration and env keys.
2. The inspector talks to the framework only through public seams. It imports no other add-on.
3. If `@strutvane/auth` (or the app) binds a `PermissionProvider`, the gate `permissionGate()` can use it.
4. The UI reads the manifest, finds the inspector screen, and calls the API.

### Framework subpaths it imports

| Subpath | What is imported |
|---|---|
| `@strutvane/framework` | `Application`, `ServiceProvider`, `DatabaseConnectionToken`, type `ExceptionReporter` (and `defineConfig` in the generated config) |
| `@strutvane/framework/contracts` | `HTTP_HOOKS` and hook payload types, `Actor`, `PermissionProvider`, `Logger`, screen types |
| `@strutvane/framework/core` | `HooksToken`, `LoggerToken`, `ClockToken`, `EventBusToken`, `PermissionProviderToken`, `ScreenRegistryToken`, `token`, `currentContext`, `uuidv7`, redaction helpers, `serializeError`, `defineMessages` |
| `@strutvane/framework/database` | `Connection`, `sql`, type `QueryEvent` |
| `@strutvane/framework/queue` | `QueueManagerToken`, type `QueueEvent` |
| `@strutvane/framework/devkit` | installer types |
| `@strutvane/framework/schema` | only inside the generated migration |

### Which of the six mechanisms it uses

| Mechanism ([integration map](../../17-integration-map.md)) | Used? | How |
|---|---|---|
| Contracts (types) | yes | hook payloads, `Actor`, `PermissionProvider`, screen descriptor |
| Container tokens | yes | consumes framework tokens; provides `InspectorGateToken` (read) and `InspectorRecorderToken` (bound) |
| Hooks | yes | `http.onRequest`, `http.onResponse` |
| Domain events | yes | listens to `notification.sent`, `notification.failed` |
| Installer / package.json `strutvane` | yes | `strutvane.installer` and `strutvane.installs` |
| HTTP + manifest | yes | JSON API plus one `table-timeline` screen |

## 3. Responsibilities and non-goals

**It does:**

- record the five entry types, redacted and size-bounded;
- write them in batches and prune old ones;
- serve them read-only, behind a deny-by-default gate;
- register one admin screen (framework 0.5, [RFC-0016](../../rfcs/0016-admin-screens-from-manifest.md));
- refuse to run by accident in production.

**It does not (today):**

| Not done | Why |
|---|---|
| Record request or response bodies | reading a body in a hook would consume it, and bodies hold personal data |
| Record SQL bindings or client IP addresses | user and personal data |
| Record log records, direct `Mail.send`, cache events, model events | the framework has no public seam for them yet (RFC-0012 §8) |
| Offer `node strut` commands such as prune or clear | not built *(planned)* |
| Change anything through the API | the API is read-only |

## 4. Building blocks

```mermaid
flowchart TB
  %% Inside the package. Watchers turn framework signals into entries; the recorder stores them.
  prov["InspectorServiceProvider<br/>src/provider.ts"]:::pkg
  subgraph watchers ["Watchers (src/watchers)"]
    wr["request"]:::pkg
    wq["query"]:::pkg
    we["exception"]:::pkg
    wj["job"]:::pkg
    wn["notification"]:::pkg
  end
  red["Redactor<br/>src/redact.ts"]:::pkg
  rec["Recorder<br/>buffer, flush, prune"]:::pkg
  store["DatabaseEntryStore<br/>src/store"]:::pkg
  api["HTTP handler<br/>src/http"]:::pkg
  acc["Access rules<br/>src/access.ts"]:::pkg
  scr["Admin screen entry<br/>src/screen.ts"]:::pkg
  db[("inspector_entries")]:::ext
  %% provider builds everything at boot
  prov --> wr
  prov --> wq
  prov --> we
  prov --> wj
  prov --> wn
  prov --> api
  prov --> scr
  wr --> red
  wq --> red
  we --> red
  wj --> red
  wn --> red
  wr --> rec
  wq --> rec
  we --> rec
  wj --> rec
  wn --> rec
  rec --> store
  api --> acc
  api --> store
  scr --> acc
  store --> db
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The provider reads settings, decides whether to run, and wires everything.
2. Each watcher turns one framework signal into a `NewEntry`, passing values through the redactor.
3. The recorder buffers entries and writes them on a timer.
4. The store does the SQL. Both the recorder and the API use it.
5. The API and the screen share one access rule, so they can never disagree.

| Block | File | Job |
|---|---|---|
| Settings | `src/settings.ts` | validate `config/inspector.ts`, apply safe defaults |
| Activation | `src/activation.ts` | decide on or off from settings and `APP_ENV` |
| Access | `src/access.ts` | who may read |
| Watchers | `src/watchers/*.ts` | build entries |
| Redactor | `src/redact.ts` | hide secrets, bound sizes |
| Recorder | `src/recorder.ts` | buffer, batch, drop, prune |
| Store | `src/store/*.ts` | SQL over `inspector_entries` |
| API | `src/http/*.ts` | list and detail endpoints |
| Screen | `src/screen.ts` | the `table-timeline` manifest entry |

## 5. Key flows

### 5.1 Boot: should it run at all?

```mermaid
flowchart TD
  %% The boot decision. Every "no" leaves the app running with the inspector off.
  a["register(): add messages, read config/inspector.ts"]:::pkg
  b{"config valid?"}:::pkg
  c{"enabled: true in the bad config?"}:::pkg
  stop["boot fails: inspector_invalid_config"]:::pkg
  d{"enabled?"}:::pkg
  e{"APP_ENV is a development name<br/>or allowProduction?"}:::pkg
  f{"database connection available?"}:::pkg
  off["stay off (warn when useful)"]:::pkg
  on["start recorder, watchers, API, screen"]:::pkg
  a --> b
  b -- "no" --> c
  c -- "yes" --> stop
  c -- "no, warn" --> off
  b -- "yes" --> d
  d -- "no" --> off
  d -- "yes" --> e
  e -- "no, warn" --> off
  e -- "yes" --> f
  f -- "no, warn" --> off
  f -- "yes" --> on
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A broken config stops the boot only when the app actually asked to switch the inspector on.
2. An unknown environment name (for example `prod` or a typo) counts as production.
3. Off is the safe state. A debugging tool switched on by mistake must not take production down.

### 5.2 Recording a request and its queries

```mermaid
sequenceDiagram
  %% One request: the hooks note the start, watchers collect, the response hook records.
  autonumber
  participant C as Client
  participant K as FrameworkKernel
  participant P as Provider
  participant R as Recorder
  participant DB as Database
  C->>K: HTTP request
  K->>P: http.onRequest (after auth.identity)
  P->>P: note start time and actor id (skip ignored paths)
  K->>DB: app queries
  DB-->>P: onQuery event
  P->>R: record(query entry)
  K-->>P: http.onResponse (status, route, requestId)
  P->>R: record(request entry)
  K-->>C: response
  Note over R,DB: later, on the flush timer
  R->>DB: INSERT batch into inspector_entries
  R->>DB: prune when due
```

1. The client sends a request.
2. The framework runs the `http.onRequest` chain. The inspector handler runs after authentication, so it knows the actor.
3. It remembers when the request began, keyed by the `Request` object in a `WeakMap`.
4. The app runs its queries.
5. The database connection reports each statement.
6. A query entry is built from the SQL text (never the bindings) and buffered.
7. The response hook fires with status, route template and request id.
8. A request entry is built and buffered.
9. The response goes to the client. Nothing has been written to the database yet, so the request is not slowed.
10. The timer writes the batch.
11. Old rows are deleted when pruning is due.

All entries of one request share its `requestId`, so the UI can show them together.

### 5.3 Reading entries (access check first)

```mermaid
sequenceDiagram
  %% The inspector API. A refused caller sees the app's normal 404.
  autonumber
  participant B as Browser
  participant P as Provider
  participant H as InspectorHandler
  participant A as AccessRules
  participant S as EntryStore
  B->>P: GET /_strutvane/inspector/api/entries
  P->>H: serve(request, context)
  H->>A: admits(gate or local mode)
  alt not admitted
    A-->>H: false
    H-->>P: undefined
    P-->>B: the app router answers its own 404
  else admitted
    A-->>H: true
    H->>H: parse the query string strictly
    H->>S: list(query) inside withoutRecording
    S-->>H: page of entries, newest first
    H-->>P: JSON with no-store headers
    P-->>B: 200
  end
```

1. The browser asks for entries.
2. The `inspector.serve` hook handles only paths under the inspector's prefix.
3. The access rules run before anything else, even before the method check.
4. A refused caller fails the check.
5. The handler returns `undefined`, so there is no inspector answer at all.
6. The app's own router answers 404, the same as for a path that does not exist.
7. An admitted caller continues.
8. Unknown or repeated parameters are a 400, not a silently unfiltered list.
9. The read runs inside `withoutRecording`, so browsing never records itself.
10. Results are ordered by id (UUIDv7, so time order) with a cursor.
11. The handler builds the JSON answer.
12. Every answer carries `no-store` and other defensive headers.

### 5.4 The admin screen

At boot the provider registers one screen with the framework's screen registry. The manifest shows it only to a caller the API would admit. The UI then draws a table with tabs per type, filters, a detail panel and a "Same request" link, and polls the first page every 10 seconds.

```mermaid
sequenceDiagram
  %% How the screen appears: the manifest asks the same access rule as the API.
  autonumber
  participant P as Provider
  participant Reg as ScreenRegistry
  participant F as Framework
  participant UI as AdminUI
  P->>Reg: for package, add(inspector screen)
  UI->>F: read the manifest
  F->>P: visible(context)
  P-->>F: handler.admitted() result
  F-->>UI: screens (only if audience and check pass)
  UI->>P: GET entries (the API checks again)
```

1. The provider registers during `boot()`, only when the inspector is active.
2. The UI fetches the manifest.
3. The framework runs the screen's `visible` function (with its own time budget).
4. That function is the API's access rule.
5. The screen is omitted for platform-only mismatches, refusals, errors or timeouts.
6. The API still checks every request, so the manifest is never the security boundary.

## 6. Data it owns

One table, created by the installer's migration (marked `internal`, so it never becomes an app resource).

```mermaid
erDiagram
  %% The only table. No foreign keys: entries are loose debug records.
  INSPECTOR_ENTRIES {
    varchar id PK "UUIDv7, time ordered, also the page cursor"
    varchar type "request, query, exception, job, notification"
    varchar request_id "framework request id, nullable"
    varchar status "HTTP status, slow, failed, job event"
    int duration_ms "nullable, bigInteger in the migration"
    varchar summary "one line, at most 255 characters"
    text content "redacted JSON, bounded per type"
    int created_at "epoch milliseconds, bigInteger"
  }
```

1. `id` sorts by time, so paging uses `id` and never `OFFSET`.
2. `request_id` groups everything that happened in one request.
3. `content` is JSON text. Too-large content is replaced by a small "truncated" marker.
4. Indexes: `(created_at)`, `(type, id)`, `(request_id)`.

### Entry lifecycle

```mermaid
stateDiagram-v2
  %% An entry from signal to deletion.
  [*] --> Buffered : record() accepted
  [*] --> Dropped : buffer full or recorder stopped
  Buffered --> Stored : flush INSERT succeeds
  Buffered --> Lost : database refuses it
  Stored --> Deleted : older than retentionHours
  Stored --> Deleted : beyond maxEntries
  Dropped --> [*]
  Lost --> [*]
  Deleted --> [*]
```

1. Entries are buffered in memory first.
2. A full buffer drops new entries and counts them.
3. A failing database loses the batch and logs a rate-limited warning.
4. Pruning removes rows by age, then by count.

## 7. Configuration

| Env key | Default | Effect |
|---|---|---|
| `INSPECTOR_ENABLED` | `false` | record and serve |
| `INSPECTOR_ALLOW_PRODUCTION` | `false` | allow it outside development environments |

Also read: `APP_ENV`, `TRUST_PROXY` (and `app.trustProxy`), `APP_URL` (for a boot warning), `STRUTVANE_IN_CONTAINER` (for a Docker warning).

`config/inspector.ts` keys and defaults:

| Key | Default |
|---|---|
| `enabled` / `allowProduction` | `false` / `false` (read from the env keys above) |
| `path` | `/_strutvane/inspector` |
| `uiPath` | `/inspector` |
| `local` | `true` |
| `record.requests`, `queries`, `exceptions`, `jobs`, `notifications` | all `true` |
| `recordUnmatched` | `false` |
| `slowQueryMs` | `100` |
| `ignorePaths`, `headers` | `[]` |
| `redact` | `[]` (the installer's file sets `email`, `phone`) |
| `retentionHours` / `maxEntries` | `24` / `10000` |
| `flushMs` / `bufferLimit` / `pruneEveryMs` | `1000` / `1000` / `60000` |

An unknown key or wrong type raises `inspector_invalid_config`.

## 8. Security

| Protection | How |
|---|---|
| Off by default, refused outside development | `decideActivation` |
| Closed by default | gate or local mode only |
| Exact permission | `permissionGate()` requires platform actor with `inspector.view` by name, not by wildcard |
| Tenant users excluded | entries cross tenants; the screen audience is `platform` |
| Cross-site browser requests refused | `Sec-Fetch-Site` must be `same-origin` or `none` when present |
| Local mode is narrow | `APP_ENV=local`, no trusted proxies, no forwarding headers, loopback peer, loopback URL host and `Host` header |
| Hidden, not forbidden | refused callers get the app's own 404 |
| Redaction at record time | sensitive keys, free-text secrets, URL credentials, JWTs, token-like path segments |
| Never stored | credential headers, bodies, SQL bindings, client IPs |
| Parameterised SQL | the `sql` tag only |
| Defensive response headers | `no-store`, `nosniff`, `frame-ancestors 'none'`, `noindex` |

**Docker note.** A published port reaches a container from the network gateway, not from loopback, and the container cannot see how the port was published. So local mode deliberately stays closed there. Bind a gate and sign in.

## 9. Failure handling

| Failure | What happens |
|---|---|
| Watcher throws | swallowed; one warning per minute |
| Gate throws or returns not `true` | denied |
| Buffer full | entries dropped, counted, logged at the next flush |
| Batch insert fails | retried row by row; after three failures in a row with nothing written, the rest is dropped |
| Table missing | writes warn; API answers `503 inspector_unavailable` |
| No database | inspector stays off with a warning |
| No screen registry (framework older than 0.5) | API works, no screen, one debug line |
| Request hook error | the handler is `failSoft`; the app's request is not affected |
| Shutdown | listeners removed, exception sink detached, buffer flushed |

## 10. Install and enable

```bash
node strut add inspector
node strut migrate
```

Then set `INSPECTOR_ENABLED=true` in `.env`. On framework 0.5 you can also use `npm install @strutvane/inspector` then `node strut install:inspector`.

The installer:

1. writes `config/inspector.ts` (never overwrites);
2. writes `database/migrations/2026_12_08_000000_create_inspector_entries_table.ts`;
3. adds `INSPECTOR_ENABLED=false` and `INSPECTOR_ALLOW_PRODUCTION=false` to `.env` and `.env.example`;
4. lists `InspectorServiceProvider` in `bootstrap/providers.ts` and `inspector` in `config/index.ts`;
5. tells you to add the exception reporter by hand, and warns in Docker mode.

Uninstall removes the provider, the config-index entry and the env keys. It keeps the config file, the migration and the table.

Two manual steps you may want:

```ts
// bootstrap/app.ts: record exceptions too
.withExceptions((exceptions) => { exceptions.report(inspectorReporter) })

// a service provider: grant access outside local mode
app.container.value(InspectorGateToken, permissionGate())
```

## 11. Decisions and references

| Reference | What it decides |
|---|---|
| [RFC-0012](../../rfcs/0012-inspector.md) | scope, activation, storage, redaction, access, connections |
| [RFC-0016](../../rfcs/0016-admin-screens-from-manifest.md) | the admin screen |
| [RFC-0003](../../rfcs/0003-errors-and-messages.md) | problem codes and message catalogs |
| [ADR-0022](../../adr/0022-laravel-style-log-channels.md) | logging and redaction live in the framework |
| [Integration map](../../17-integration-map.md) | the allowed connections |

**Where code and docs differ:**

- The repo's own `RFC.md` still says "Draft"; the hub's RFC-0012 says accepted.
- RFC-0012 lists screens as not in 0.1. They arrived in 0.2 (RFC-0016).
- RFC-0012 §6 does not mention the loopback `Host` header check. The code (and the README) require it.
- package.json `strutvane.installs.env` lists only `INSPECTOR_ENABLED`; the installer also writes `INSPECTOR_ALLOW_PRODUCTION`.
