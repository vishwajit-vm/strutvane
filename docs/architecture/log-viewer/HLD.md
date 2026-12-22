# @strutvane/log-viewer: High-Level Design

> - **npm:** `@strutvane/log-viewer` 0.1.1 (released; repository `strutvane-logs`, formerly `@strutvane/logs`)
> - **Read from:** the `main` snapshot of `strutvane-logs`
> - **Laravel equivalent:** `opcodesio/log-viewer`
> - **Other file:** [LLD](LLD.md). Index: [../README.md](../README.md)

## 1. At a glance

The framework writes the logs. This package **reads** them: browse, search, live tail, download and clear, at `/_strutvane/logs`.

| Part | What |
|---|---|
| Built-in page | One HTML page, no build step |
| Read API | `/api/files`, `/records`, `/download`, `/tail`, `/session`, `/clear` |
| React screen | `<LogViewer>` for your own admin |
| Framework-free handler | `createViewerHandler()` for any `Request`/`Response` server |
| Request-logging adapters | Node, Hono, Express (**deprecated**) |

Since [ADR-0022](../../adr/0022-laravel-style-log-channels.md), logging itself (channels, redaction, files in `storage/logs/`) is `@strutvane/framework/log`. This package is **only the viewer** (plus the deprecated adapters).

### How RFC-0004 is partly superseded

[RFC-0004](../../rfcs/0004-logs-package.md) designed a full `@strutvane/logs` package.

| RFC-0004 said | Now | Why |
|---|---|---|
| The package owns the pipeline and replaces the `Logger` token | The framework owns it; this package binds no logger | ADR-0022 |
| NDJSON files `YYYY-MM-DD.ndjson` | `line` (default) or `json` in `storage/logs/strutvane-YYYY-MM-DD.log` | ADR-0022 |
| Six pino-style levels | Eight RFC 5424 levels; `warn`, `fatal`, `trace` are aliases | ADR-0022 |
| Permissions `logs.view`, `.export`, `.clear` | One permission, `system.logs`, via `platformGate()` | what the code does |
| Database store, OTel export, `logs:*` commands | Not in this package. The framework has `log:tail`, `log:list`, `log:clear` | ADR-0022 |
| Config `config/logs.ts`, `LOGS_*` | `config/log-viewer.ts`, `LOG_VIEWER_*` | rename |
| Viewer is locked down by default, IP list, gate, local, token | **Still true**, and built | RFC-0004 §6 |

## 2. Where it sits

```mermaid
flowchart LR
  %% The viewer among its neighbours. Labels name the integration-map mechanism.
  operator(["Operator in a browser"]):::actor
  app["The app: config/log-viewer.ts,<br/>gate in app provider"]:::app
  viewer["@strutvane/log-viewer"]:::pkg
  fw["@strutvane/framework<br/>log manager, hooks, logger"]:::pkg
  auth["@strutvane/auth<br/>actor and PermissionProvider"]:::pkg
  files[("storage/logs files")]:::ext

  operator -. "HTTP: /_strutvane/logs" .-> viewer
  app -- "binds LogViewerGateToken (container token)" --> viewer
  viewer -- "hook: http.onRequest (logViewer.serve, after auth.identity)" --> fw
  viewer -- "container tokens: LogManager, Logger,<br/>PermissionProvider, Hooks" --> fw
  auth -- "container token: binds PermissionProvider" --> fw
  fw -- "writes" --> files
  viewer -- "reads and clears" --> files

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The viewer never writes log records. The framework does.
2. It answers inside the request hook, after auth has resolved the actor.
3. Auth is optional: without it the gate can only use roles the actor has.

**Framework subpaths imported:**

| Subpath | Used for |
|---|---|
| `@strutvane/framework/contracts` | `HTTP_HOOKS`, `HttpRequestHookPayload`, `Logger`, `LogLevel`, `Actor`, `Permission`, `PermissionProvider` |
| `@strutvane/framework/core` | `defineProvider`, `token`, `HooksToken`, `LoggerToken`, `PermissionProviderToken` |
| `@strutvane/framework/log` | `LogManagerToken`, `createLogManager`, `createSanitizer`, `listLogFiles`, `describeFiles`, `readRange`, `readLinesBackward`, `parseLogLine`, `parseLogFileName`, `compareLogFiles`, `clearLogFiles`, `resolveLogPath`, `toLevel`, `runWithLogContext`, `redactString`, `REDACTED` |
| `@strutvane/framework/devkit` | installer |
| `@strutvane/framework` | `defineConfig` in the generated config file |

**Mechanisms used:** 1 contracts, 2 container tokens, 3 hooks, 5 `package.json` contributions (`installer`), 6 HTTP (no manifest). **Not used:** domain events.

## 3. Responsibilities and non-goals

**Does:** read, merge, search, tail, download and clear log files; decide who may; audit downloads and clears.

**Does not:** write application logs (framework), store logs in a database, export to OTel (that is `@strutvane/observability`), read other servers' files (each server shows its own disk).

## 4. Building blocks

```mermaid
flowchart TB
  %% Inside the package.
  provider["provider.ts<br/>wires the framework"]:::pkg
  handler["viewer/handler.ts<br/>routes"]:::pkg
  access["viewer/access.ts<br/>who may open"]:::pkg
  store["viewer/store.ts<br/>paging and merging"]:::pkg
  tail["viewer/tail.ts<br/>server-sent events"]:::pkg
  filters["viewer/filters.ts, csv.ts"]:::pkg
  ui["viewer/ui.ts<br/>built-in page"]:::pkg
  react["react/LogViewer and client"]:::pkg
  adapters["adapters and http<br/>(deprecated)"]:::planned

  provider --> handler
  handler --> access
  handler --> store
  handler --> tail
  store --> filters
  tail --> store
  handler --> ui
  react -. "HTTP" .-> handler
  adapters --> handler

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `createViewerHandler` holds everything. The provider only feeds it.
2. The grey box is built code that is deprecated, not planned.

## 5. Key flows

### 5.1 Access decision

```mermaid
flowchart TB
  %% Order of checks for every request.
  r["request"]:::pkg --> ip{"IP allow-list set<br/>and peer not listed?"}:::pkg
  ip -- "yes" --> nf["404"]:::ext
  ip -- "no" --> g{"gate bound?"}:::pkg
  g -- "yes" --> ga{"gate returns true?"}:::pkg
  ga -- "yes" --> ok["allow"]:::app
  ga -- "no" --> nf
  ga -- "throws" --> e500["500 internal_error"]:::ext
  g -- "no" --> l{"APP_ENV local and loopback?"}:::pkg
  l -- "yes" --> ok
  l -- "no" --> t{"token set and presented<br/>or usable?"}:::pkg
  t -- "right" --> ok
  t -- "wrong or missing" --> u["401 or login page"]:::ext
  t -- "no token" --> nf

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The IP list narrows everything.
2. A gate, when bound, is the **only** rule.
3. Local mode opens only for loopback `Host` and peer. A non-loopback local request without a credential still sees 404.
4. The token is accepted as a bearer header, or posted once to `/login` for a cookie. Never in the URL.

### 5.2 Reading records

```mermaid
sequenceDiagram
  %% A page of log records.
  autonumber
  participant B as Browser
  participant H as Handler
  participant S as readPage
  participant F as Log files
  B->>H: GET /api/records with filters
  H->>H: decide access
  H->>H: scope = own tenant plus scopeRecords
  H->>S: query, scope, limit, cursor
  loop newest first across writer streams
    S->>F: read lines backwards
    S->>S: parse, redact again, filter
  end
  S-->>H: records and nextCursor
  H-->>B: JSON
```

1. The browser asks with filters.
2. Access is checked.
3. An actor with a `tenantId` only sees its own records, whatever the gate says.
4. The store reads.
5. Files of several processes are merged by timestamp.
6. Every record is redacted again before searching, so a search cannot guess a secret.
7. A cursor marks where each stream stopped.
8. Records return newest first.

### 5.3 Live tail

```mermaid
sequenceDiagram
  %% Server-sent events.
  autonumber
  participant B as Browser
  participant H as Handler
  participant T as createTailStream
  participant F as Log files
  B->>H: GET /api/tail
  H->>H: at most 5 tails
  H->>T: stream
  T->>F: remember current sizes
  loop every second
    T->>F: read appended bytes
    T-->>B: data events
  end
  T-->>B: ping every 15 s
  Note over T: ends on abort, stall, 1 hour or 1 MiB queued
```

1. The page opens an `EventSource`.
2. A sixth tail gets 429.
3. The stream starts.
4. Only new lines are sent.
5. Files that shrank or appeared are read from the start.
6. Matching records are pushed.
7. Heartbeats keep the connection alive and detect a stalled reader.

### 5.4 Login and tail states

```mermaid
stateDiagram-v2
  %% Token sign-in in the browser.
  [*] --> Hidden
  Hidden --> LoginForm : token only access
  LoginForm --> Signed : right token posted
  LoginForm --> LoginForm : wrong token
  Signed --> LoginForm : cookie expires after 8 hours
```

1. With a gate there is no token form.

## 6. Data it owns

None. It reads files the framework writes. No tables. A session cookie `sv_log_viewer_session` (signed, 8 hours) is the only state in the browser.

## 7. Configuration

`config/log-viewer.ts` (key `logViewer`):

| Setting | Default |
|---|---|
| `enabled` (`LOG_VIEWER_ENABLED`) | `true` |
| `path` | `/_strutvane/logs` |
| `token` (`LOG_VIEWER_TOKEN`) | empty; at least 16 characters when set |
| `ipAllowList` | `[]`, which means no IP restriction |

Framework keys it follows: `APP_ENV`, `LOG_PATH` (default `storage/logs`), and `config/logging` channels that write into that directory.

## 8. Security

| Risk | Protection |
|---|---|
| Viewer open on the internet | Closed by default; 404 for outsiders |
| Token in history or logs | Header or POST body only; constant-time comparison |
| DNS rebinding in local mode | Loopback `Host`, URL and peer required |
| Tenant reads another tenant | Tenant actors filtered to their `tenantId`; cannot clear |
| Stored XSS via log text | `textContent` only, nonce-based CSP, React text nodes |
| CSV formula injection | Cells starting like a formula are prefixed |
| CSRF on clear | CSRF token, same origin, JSON, `confirm: DELETE` |
| Path traversal | File names come from the listing and must match the framework pattern |
| Resource exhaustion | Scan and line limits, tail cap, chunked reads |
| Silent failure of a gate | Refused with 500 and reported to the logger |

## 9. Failure handling

| Failure | Result |
|---|---|
| Gate or `scopeRecords` throws | 500 `internal_error`, logged; nothing shown |
| `onAudit` throws | Request continues, failure reported |
| Missing directory or unreadable file | Skipped, empty results |
| Corrupt line or over 1 MiB | Skipped |
| Invalid setting | Boot fails naming it |

## 10. Install and enable

`node strut add log-viewer`: writes `config/log-viewer.ts`, registers it in `config/index.ts`, adds `LOG_VIEWER_ENABLED=true` and an empty `LOG_VIEWER_TOKEN` to `.env` and `.env.example`, and adds the provider to `bootstrap/providers.ts`. `node strut remove log-viewer` reverses everything except your config file. To open it in production, bind a gate:

```ts
app.container.value(LogViewerGateToken, { authorize: platformGate() })
```

## 11. Decisions and references

- [ADR-0022](../../adr/0022-laravel-style-log-channels.md), [ADR-0015](../../adr/0015-logs-own-pipeline-per-process-files.md), [RFC-0004](../../rfcs/0004-logs-package.md) section 6.
- [Integration map](../../17-integration-map.md). Note that it still describes `logs` as replacing the `Logger` token, which the code no longer does.
- The repository README.
