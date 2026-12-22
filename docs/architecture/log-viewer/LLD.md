# @strutvane/log-viewer: Low-Level Design

> - **npm:** `@strutvane/log-viewer` 0.1.1 (released; repository `strutvane-logs`)
> - **Read from:** the `main` snapshot of `strutvane-logs`
> - **Laravel equivalent:** `opcodesio/log-viewer`
> - **Other file:** [HLD](HLD.md). Index: [../README.md](../README.md)

## 1. Source layout

```text
src/
  index.ts              # root entry: handler, read API, filters, CSV, access helpers
  provider.ts           # createLogViewerProvider(), LogViewerGateToken, audit and error hooks
  installer.ts          # node strut add log-viewer
  install/patch.ts      # edits of providers.ts and config/index.ts
  viewer/
    handler.ts          # createViewerHandler(): routes, login, clear, download, tail
    access.ts           # gate, local mode, token, cookie, IP list, platformGate()
    store.ts            # readPage(), readDayLines(), cursors, redaction
    tail.ts             # createTailStream()
    filters.ts          # parseRecordQuery() and matchesQuery()
    csv.ts              # safe CSV cells
    ui.ts               # the single HTML page and login page
  react/
    index.ts            # ./react entry
    client.ts           # createLogViewerClient()
    LogViewer.tsx       # the React 19 screen
  http/
    core.ts             # request logging helpers (deprecated adapters)
    index.ts            # createRequestLogger() for Web handlers
  adapters/
    node.ts             # node:http
    hono.ts             # Hono middleware
    express.ts          # Express 5 middleware
```

## 2. Public API

| Subpath | Exports |
|---|---|
| `.` | `createViewerHandler`; `readPage`, `readDayLines`, `readLinesForward`, `readLinesBackward`, `describeFiles`, `encodeCursor`, `decodeCursor`, `MAX_LINE_BYTES`, `createTailStream`; `parseRecordQuery`, `matchesQuery`, `QueryError`; `csvCell`, `csvHeader`, `csvRow`, `CSV_COLUMNS`; `platformGate`, `decideAccess`, `buildAllowList`, `ipAllowed`, `isLoopbackHost`, `isLoopbackAddress`, `addressedToLoopback`, `actorTenant`, `isPlatformActor`, `safeEqual`, `sessionValue`, `verifySession`, `SESSION_COOKIE`, `SESSION_TTL_MS`, `MIN_TOKEN_LENGTH`, `LOG_VIEWER_PERMISSION`; `renderViewerPage`, `renderLoginPage`, `escapeHtml`; types |
| `./react` | `LogViewer`, `createLogViewerClient`, `LogViewerApiError`, `queryParams`, `eventSourceTail`, `toQuery`, `VIEWER_LEVELS`, `MAX_PAGE_SIZE`, types |
| `./provider` | default provider, `createLogViewerProvider`, `LogViewerGateToken`, `platformGate`, `auditToLogger`, `errorsToLogger`, `fileChannels`, `readConfig`, `CONFIG_KEY`, `HOOK_NAME` |
| `./installer` | `installer`, `INSTALL_PATHS`, `ENV_KEYS`, `CONFIG_TEMPLATE` |
| `./http`, `./node`, `./hono`, `./express` | request logging and viewer middleware (**deprecated**) |

Token `strutvane.log-viewer.gate`; hook handler `logViewer.serve`.

## 3. Module by module

### 3.1 Handler and access

```mermaid
classDiagram
  %% The handler and the access policy.
  class ViewerOptions {
    +string dir
    +List~string~ bases
    +object channels
    +string basePath
    +authorize(request, context) bool
    +string token
    +List~string~ ipAllowList
    +scopeRecords(request, context) RecordFilter
    +onAudit(event) void
    +onError(error, where) void
    +number maxTails
  }
  class ViewerHandler {
    +string basePath
    +matches(request Request) bool
    +fetch(request Request, info ViewerRequestInfo) Promise~Response~
  }
  class AccessPolicy {
    +authorize(request) bool
    +string token
    +bool local
    +BlockList allowList
    +string cookiePath
  }
  class AccessDecision {
    +string kind
  }
  ViewerOptions ..> ViewerHandler : createViewerHandler
  ViewerHandler --> AccessPolicy
  AccessPolicy ..> AccessDecision : decideAccess
```

1. `AccessDecision.kind` is `allow` (mode `authorize`, `local` or `token`), `login`, `unauthenticated`, `hidden` or `failed`.
2. `platformGate({roles})` refuses any actor with a `tenantId`; with a permission provider it asks `can(actor, 'system.logs', {type: 'system'})`, otherwise it needs a listed role (default `admin`).

### 3.2 Store

```mermaid
classDiagram
  %% Reading and paging.
  class PageOptions {
    +string dir
    +RecordQuery query
    +RecordFilter scope
    +number limit
    +Cursor cursor
    +number maxScanLines
  }
  class Page {
    +List records
    +string nextCursor
    +number scanned
  }
  class Cursor {
    +string group
    +List positions
  }
  class RecordQuery {
    +Set levels
    +number fromMs
    +number toMs
    +string q
    +string route
    +object status
    +string requestId
    +string traceId
    +string tenantId
  }
  PageOptions ..> Page : readPage
  Page ..> Cursor
  PageOptions --> RecordQuery
```

1. A **group** is a day (or `single` for the undated file). A **stream** is one writer process.
2. The cursor is base64url JSON `[1, group, [[file, byteOffset], ...]]`, at most 16384 characters and 512 positions, and validated on every use.

## 4. Flows in detail

### 4.1 Provider (`provider.ts` → `boot()`)

1. `readConfig` checks types; `enabled: false` stops.
2. Reads `LogManagerToken` and `LogViewerGateToken`.
3. Merges access rules: config `ipAllowList`, then gate, then provider options (later wins; empty lists ignored).
4. `fileChannels` picks `single`/`daily` channels writing into `config.path`; else base `strutvane`.
5. Default `onAudit` writes to the logger (`warn` for clear, `info` for download); default `onError` logs `error`.
6. Subscribes `HTTP_HOOKS.request` after `auth.identity`, reading `PermissionProviderToken` per request and passing `actor` and `clientAddress`.

### 4.2 Routing (`handler.ts` → `handle()`)

```mermaid
sequenceDiagram
  %% The order inside one request.
  autonumber
  participant F as fetch
  participant H as handle
  participant A as decideAccess
  participant S as scope
  participant R as route
  F->>H: request and info
  H->>H: path under basePath, else 404
  H->>A: actor, ip, permissions
  A-->>H: decision
  H->>S: actor tenant plus scopeRecords
  H->>R: check route and method
  R-->>H: page, api handler or 404 and 405
```

1. `fetch` wraps everything; any throw becomes 500 `internal_error` and is reported.
2. `/login` is handled before the access check.
3. Hidden means 404 `Not Found` text; an unauthenticated page GET shows the login page with 401; other unauthenticated calls get 401 with `WWW-Authenticate: Bearer`.
4. The scope combines tenant isolation and the custom filter; a throwing hook is 500.
5. `/api/tail` and `/api/download` are GET only; `/api/clear` POST only; others GET or HEAD.

| Route | Handler | Notes |
|---|---|---|
| `GET /` | `page()` | HTML with per-response nonce CSP |
| `GET /api/files` | `files()` | scoped viewers get day names only |
| `GET /api/records` | `records()` → `readPage` | `limit` 1 to 500, default 100 |
| `GET /api/download` | `download()` → `readDayLines` | `day`, `format` `ndjson` or `csv`, audited |
| `GET /api/tail` | `tail()` → `createTailStream` | max 5 |
| `GET /api/session` | CSRF token | random HMAC per handler instance |
| `POST /api/clear` | `clear()` → `clearLogFiles` | platform only, audited |
| `GET, POST /login` | `login()` | body at most 4096 bytes |

Every response sets `nosniff`, `no-referrer`, `no-store`, `X-Frame-Options: DENY`, `noindex` and a strict CSP.

### 4.3 Paging (`store.ts` → `readPage()`)

Days newest first, filtered by the `from`/`to` range. Inside a day each writer stream is read backwards with `readLinesBackward`; the newest head wins (`compareLogFiles` breaks ties). Each line: parse, `viewerSanitizer`, `matchesQuery`, then `scope`. The scan budget is 100000 lines, after which the page returns a cursor even with few results.

### 4.4 Download, tail and clear

- `readDayLines` merges streams oldest first; undated files are filtered by day. Lines over 1 MiB are skipped.
- Tail: polls every 1000 ms, reads at most 1 MiB per file per poll, keeps a partial last line, heartbeats every 15 s, ends after 3 stalled beats, 1 MiB queued, 1 hour, or abort. The slot is released exactly once.
- Clear: scoped callers refused; same-origin (`Origin`, `Sec-Fetch-Site`); `x-csrf-token`; JSON with `confirm: "DELETE"` and optional `before`, never later than today; `clearLogFiles` keeps each stream's newest file.

### 4.5 Browser side

`createLogViewerClient` validates the base path, encodes every parameter, uses `credentials: 'same-origin'`, and turns problem responses into `LogViewerApiError`. `<LogViewer>` pages with "load older", keeps at most `maxRows` (default 2000) rows, and can live-tail through `eventSourceTail`.

### 4.6 Request-logging adapters (deprecated)

`resolveRequestLogging` (default ignores `/health` and `/ready`, slow 1000 ms, header `x-request-id`), `safePath` masks opaque path segments and secrets, level `error` for 5xx or thrown, `warn` for slow or aborted, else `info`. They use `createLogManager` when no logger is given.

### 4.7 Token sign-in

```mermaid
sequenceDiagram
  %% handler.ts login() with access.ts decideAccess().
  autonumber
  participant B as Browser
  participant H as login
  participant A as decideAccess
  B->>H: GET /login
  H-->>B: form, only where a token can open
  B->>H: POST token as form or JSON
  H->>H: same origin, content type, 4 KiB limit
  H->>A: loginToken
  alt token matches
    A-->>H: login with signed cookie
    H-->>B: 303 with Set-Cookie
  else
    H-->>B: form again with 401
  end
```

1. The browser asks for the form.
2. A gate or a failing IP list means no form, just 404.
3. The token travels in the body, never the URL.
4. Cross-site posts are refused.
5. The comparison is constant time.
6. The cookie is `expires.hmac`, HttpOnly, SameSite=Strict, Secure on HTTPS, scoped to the viewer path.
7. The page reloads with the cookie.

### 4.8 One page of records

```mermaid
sequenceDiagram
  %% handler.ts records() and store.ts readPage().
  autonumber
  participant H as records
  participant P as readPage
  participant L as listLogFiles
  participant R as readLinesBackward
  participant F as accept
  H->>P: query, scope, limit, cursor
  P->>L: files of the selected bases
  P->>P: group by day, streams per writer
  loop newest group first
    P->>R: next line of each stream
    P->>P: parse and sanitize
    P->>F: matchesQuery then scope
  end
  P-->>H: records, nextCursor, scanned
```

1. The handler has checked `limit` and decoded the cursor.
2. Only known base names are listed.
3. Days outside `from` and `to` are skipped.
4. Each stream is read from its end, or from the cursor offset.
5. Redaction happens before matching.
6. A scope function that throws hides the record.
7. The cursor records each stream's byte position.

### 4.9 Live tail

```mermaid
sequenceDiagram
  %% handler.ts tail() and tail.ts createTailStream().
  autonumber
  participant H as tail
  participant S as createTailStream
  participant F as files
  participant B as Browser
  H->>H: take a slot
  H->>S: query, scope, request signal
  S->>F: describeFiles, start at the end
  loop poll
    S->>F: readRange of new bytes
    S-->>B: data lines that pass accept
  end
  S->>H: onClose releases the slot
```

1. More than `maxTails` gives 429.
2. The abort signal closes the stream.
3. Old records are not replayed.
4. A partial last line waits for the next poll.
5. Records are sanitized and scoped exactly like pages.
6. Release happens once on every ending path.

### 4.10 Clearing old files

```mermaid
sequenceDiagram
  %% handler.ts clear().
  autonumber
  participant B as Browser
  participant H as clear
  participant F as clearLogFiles
  participant A as audit
  B->>H: GET /api/session
  H-->>B: csrfToken
  B->>H: POST /api/clear confirm DELETE
  H->>H: unscoped, same origin, CSRF, JSON
  H->>F: before (today or earlier)
  F-->>H: deleted names
  H->>A: action clear
  H-->>B: deleted
```

1. The page asks for the token after access was granted.
2. It is random per handler instance.
3. The body must contain `confirm: "DELETE"`.
4. A caller scoped to a tenant is refused.
5. A `before` date later than today is ignored.
6. Today's files and each writer's newest file are never deleted.
7. The audit record names the caller.
8. The deleted names are returned.

## 5. Types and schemas

No database. A record: `{ time, level, msg, requestId?, traceId?, tenantId?, actorId?, fields?, err?, ... }`. `route` and `status` filters look inside `fields`. CSV columns are `CSV_COLUMNS`. Installed env keys: `LOG_VIEWER_ENABLED`, `LOG_VIEWER_TOKEN`.

## 6. State machines

See [HLD 5.4](HLD.md#54-login-and-tail-states). A tail stream:

```mermaid
stateDiagram-v2
  %% One live tail.
  [*] --> Open : slot taken
  Open --> Open : poll and ping
  Open --> Closed : abort, cancel, stall, overflow or 1 hour
  Closed --> [*] : slot released
```

1. Every ending path releases the slot once.

## 7. Errors

RFC 9457 `application/problem+json` with `type: about:blank`.

| Code | HTTP | Meaning |
|---|---|---|
| `invalid_query` | 400 | Bad filter, limit, cursor, day, format, channel |
| `invalid_body` | 400 | Bad clear body |
| `unauthenticated` | 401 | Token needed or wrong |
| `forbidden` | 403 | Scoped clear, cross-origin, CSRF |
| `method_not_allowed` | 405 | With `Allow` |
| `payload_too_large` | 413 | Body over 4096 bytes |
| `unsupported_media_type` | 415 | Wrong content type |
| `rate_limited` | 429 | Too many tails (`Retry-After: 10`) |
| `internal_error` | 500 | Gate, scope, audit reporting or other failure |

A viewer you may not open is a plain 404. Config mistakes throw `TypeError`/`RangeError` at boot.

## 8. Configuration resolution

The config file is read from `app.settings.logViewer`. An explicit `token` must be at least 16 characters; a short `LOG_VIEWER_TOKEN` from the environment is ignored (`tokenFromEnv`). `APP_ENV` comes from the log manager's config, else the environment. `path` matches `^/[A-Za-z0-9/_-]*$`, not `/`, no `//`. IP entries must be addresses or CIDR ranges.

## 9. Extension points

| Point | How |
|---|---|
| Access gate | `LogViewerGateToken` or `createLogViewerProvider({viewer})` |
| Narrow records | `scopeRecords` |
| Audit | `onAudit`; failures `onError` |
| Own admin | `<LogViewer>` or `createLogViewerClient` |
| Non-Strutvane server | `createViewerHandler` |

## 10. Tests

`test/`: csv, http, installer, provider, react (jsdom), request-paths, viewer, viewer-hardening, viewer-merge, viewer-read-api, viewer-tenancy. Run `npm test`.

## 11. Limits and open items

- Sees only the files on its own server; no database store.
- CSRF token and tail count are per process: behind several instances, a clear can be refused by a different instance.
- The adapters are deprecated and will move to the framework *(planned)*.
- Peers: `@strutvane/framework ^0.4.0 || ^0.5.0`; optional `express`, `hono`, `react`, `react-dom`.
- Tested against framework 0.5.2 (dev dependency).
