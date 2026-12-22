# @strutvane/framework: High-Level Design

> **npm:** `@strutvane/framework` · **Version read:** 0.5.8 · **Code read from:** branch `fix/0.5.8-cli-errors-v2` (the same content as merged `main`) · **Laravel equivalent:** `laravel/framework` · **Status:** merged, waiting for npm approval.
>
> **Other files:** [LLD (application core)](LLD.md) · [LLD: data layer](LLD-data.md) · [LLD: background work](LLD-background.md) · [all packages](../README.md)

## 1. At a glance

`@strutvane/framework` is the server half of Strutvane. You declare your tables and models as TypeScript, and the framework gives you migrations, an ORM, a secured CRUD API, OpenAPI docs, queues, mail, cache, a scheduler, logging and a command line (`node strut …`). One npm package holds all of it, the way `laravel/framework` holds all of Laravel.

**Why one package.** Until 0.1 the kernel, contracts, installer SDK and CLI were separate repos. They were folded in (see `CONSOLIDATION.md` in the framework repo), so an app installs one thing and gets one version of each part. The old layering survives as folders with strict import rules (section 4).

| Fact | Value |
|---|---|
| Language | TypeScript strict, ESM only |
| Node | `>=24.3` (`package.json` `engines`) |
| HTTP | Its own router and kernel for `bootstrap/app.ts` apps; Hono for the older `createHttpApp` engine |
| Database engines | `mysql` (default), `mariadb`, `pgsql`, `sqlite` (ORM and migrations). PGlite and libSQL drivers also exist |
| Optional peers | `pg`, `mysql2`, `@libsql/client`, `@electric-sql/pglite` |
| Main runtime libraries | `hono`, `@hono/zod-openapi`, `zod`, `drizzle-orm`, `drizzle-kit`, `busboy`, `oxc-parser`, `magicast`, `diff`, `node-diff3`, `@clack/prompts` |
| Bins | `strutvane`, `strutvane-cli` (both run `dist/console/bin.mjs`) |
| Subpath exports | `.`, `./provider`, `./http`, `./database`, `./schema`, `./queue`, `./schedule`, `./commands`, `./testing`, `./contracts`, `./core`, `./devkit`, `./console`, `./facades`, `./log` |

### 1.1 Two ways an app can run

The code holds two application styles. It is important to know which one you are reading.

| Style | Recognised by | HTTP engine | API base | Who decides access |
|---|---|---|---|---|
| **Application** (the current design, "v2") | `bootstrap/app.ts` exists and there is no `strutvane.config.ts` | `Application.handle()` with the framework's router | `/api` (configurable with `apiPrefix`) | Policies (`app/policies`), route middleware, abilities |
| **Project** (the older design, "v1") | `strutvane.config.ts` exists | `createHttpApp()` on Hono | `/api/v1` by default (`apiBasePath`) | The bound `PermissionProvider` |

`src/runtime/server.ts` → `startProject()` picks between them with `isApplicationProject()`. New apps use the Application style. Both share the data layer, security helpers and error model.

## 2. Where it sits

```mermaid
flowchart LR
  %% The framework among its neighbours. Labels name one of the six allowed mechanisms.
  dev(["Developer"]):::actor
  user(["End user or client app"]):::actor
  app["The developer's app<br/>bootstrap/app.ts, app/, config/, routes/"]:::app
  fw["@strutvane/framework"]:::pkg
  auth["@strutvane/auth"]:::pkg
  ui["@strutvane/ui (browser)"]:::pkg
  addons["Add-ons: files, redis, inspector,<br/>dashboards, search, health and others"]:::pkg
  db[("PostgreSQL, MySQL, MariaDB or SQLite")]:::ext
  smtp[("SMTP server, Slack webhook")]:::ext

  dev -- "node strut commands" --> fw
  app -- "imports subpaths (contracts, types)" --> fw
  user -- "HTTP" --> fw
  auth -. "container token: PermissionProvider<br/>hook: http.onRequest" .-> fw
  addons -. "container tokens, hooks,<br/>installer and package.json contributions" .-> fw
  ui -. "HTTP + manifest<br/>/.well-known/strutvane.json" .-> fw
  fw -- "SQL" --> db
  fw -- "SMTP, HTTPS" --> smtp
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The developer drives the framework with `node strut`. The CLI lives inside the framework.
2. The app imports only the public subpaths.
3. End users and client apps talk HTTP to the running app.
4. `auth` never gets imported by the framework. It plugs in by binding a container token and by registering hooks.
5. Add-ons connect through container tokens, hooks, installers and the `strutvane` field of their `package.json`.
6. The UI only needs HTTP and the manifest. It never imports server code.

The six mechanisms are defined in the [integration map](../../17-integration-map.md) §2: contracts (types), container tokens, hooks, domain events, installer `enhances` and `strutvane` contributions, and HTTP + manifest.

## 3. Responsibilities and non-goals

**The framework does:**

| Area | What it covers |
|---|---|
| Application lifecycle | Config, env validation, boot guards, service providers, shutdown |
| HTTP | Routing, middleware, controllers, form requests, CSRF, CORS, security headers, throttle, idempotency, signed URLs, maintenance mode |
| Authorization seams | Policies and the gate (deny by default), the `PermissionProvider` contract |
| Data | Schema builder, migrations, ORM, CRUD resources, tenancy with PostgreSQL row-level security |
| Background work | Queue, scheduler, mail, notifications, cache, file storage |
| Operations | Logging channels, error reporting, debug page, CLI, diagnostics |
| Contracts and SDK | Shared types for all packages, the installer and generator SDK |

**The framework does not:**

- Sign users in, issue sessions, manage roles, 2FA or teams. That is [auth](../auth/HLD.md). The framework has only the seams (`SessionStore`, `PermissionProvider`, `http.onRequest`).
- Draw screens. That is [ui](../ui/HLD.md) and the design packages.
- Provide cloud disks or a Redis driver. Add-ons such as [files](../files/HLD.md) and [redis](../redis/HLD.md) register drivers.
- Import any add-on. Add-ons depend on the framework, never the other way.
- Cover some planned items: the `Hash` facade is a placeholder (`facades/coming-soon.ts`), and some database commands are placeholders that report `framework_command_missing` or `framework_required`.

## 4. Building blocks

### 4.1 Layering

```mermaid
flowchart BT
  %% Import direction inside the package: arrows point to what a layer may import.
  contracts["contracts<br/>types and wire protocols, imports nothing of ours"]:::pkg
  core["core<br/>container, app lifecycle, errors, events, hooks"]:::pkg
  devkit["devkit<br/>installers, generators, safe file edits"]:::pkg
  console["console<br/>the node strut command line"]:::pkg
  modules["framework modules<br/>http, routing, data, queue, mail and the rest"]:::pkg
  core --> contracts
  devkit --> contracts
  console --> contracts
  console --> core
  console --> devkit
  modules --> contracts
  modules --> core
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `contracts` is the bottom. It has no imports from this package.
2. `core` is the kernel. It knows nothing about HTTP or databases.
3. `devkit` and `console` form the developer tooling. `console` loads app code and package code at run time, and it is allowed to import `core` and `devkit`.
4. The framework modules use `contracts` and `core`. Parts import each other by relative path, never by package name.
5. One leaf, `support/lazy.ts` (load a heavy dependency on first use), is shared by every layer.

### 4.2 Module map: the request side

```mermaid
flowchart TB
  %% The folders of src/ that take part in booting and serving requests.
  entry["index.ts and entries/<br/>public exports"]:::pkg
  foundation["foundation<br/>Application, config, env, caches"]:::pkg
  runtime["runtime<br/>serve, server, migrate, dev UI"]:::pkg
  http["http<br/>kernel, context, middleware, resources"]:::pkg
  routing["routing<br/>Route builder, router, URLs"]:::pkg
  security["security<br/>keys, signer, headers, CSRF, SSRF client"]:::pkg
  auth["auth<br/>gate and policies"]:::pkg
  validation["validation<br/>form requests"]:::pkg
  session["session<br/>session store seam"]:::pkg
  exceptions["exceptions<br/>handler and debug page"]:::pkg
  logging["logging<br/>channels and redaction"]:::pkg
  facades["facades<br/>Cache, DB, Log and others"]:::pkg
  openapi["openapi<br/>document and manifest"]:::pkg
  maintenance["maintenance<br/>down and up"]:::pkg
  testing["testing<br/>test client and factories"]:::pkg

  entry --> foundation
  runtime --> foundation
  foundation --> http
  foundation --> routing
  foundation --> security
  foundation --> exceptions
  foundation --> logging
  foundation --> maintenance
  http --> auth
  http --> validation
  http --> session
  http --> openapi
  facades --> foundation
  testing --> foundation
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Arrows show the main "uses" direction. They are not an exhaustive import graph.
2. `foundation/application.ts` is the hub: it builds the app and runs every request.
3. `facades` and `testing` sit on top. They only look things up in the current app.

### 4.3 Module map: data, background work and tooling

```mermaid
flowchart TB
  %% The other folders of src/. Details of the first two groups are in LLD-data and LLD-background.
  subgraph data_group ["Data layer"]
    database["database<br/>drivers, ORM, seeding"]:::pkg
    schema["schema<br/>blueprint, replay, DDL"]:::pkg
    migrations["migrations<br/>runner, RLS, sandbox"]:::pkg
    query["query<br/>portable filters"]:::pkg
    model["model<br/>v1 defineModel"]:::pkg
    datalayer["data<br/>v1 repository"]:::pkg
  end
  subgraph bg_group ["Background work and IO"]
    queue["queue"]:::pkg
    schedule["schedule"]:::pkg
    mail["mail"]:::pkg
    notifications["notifications"]:::pkg
    cache["cache"]:::pkg
    storage["storage"]:::pkg
  end
  subgraph tool_group ["Tooling and base"]
    console["console"]:::pkg
    devkit["devkit"]:::pkg
    core["core"]:::pkg
    contracts["contracts"]:::pkg
    support["support"]:::pkg
  end
  database --> query
  migrations --> schema
  datalayer --> model
  schedule --> queue
  notifications --> mail
  notifications --> queue
  console --> devkit
  core --> contracts
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. There are two data styles. `model/` and `data/` serve project mode. `database/orm` and `schema/` serve application mode.
2. Background modules are bound into the container at boot and open connections only on first use.

### 4.4 Module reference

| Folder | Job | Detail |
|---|---|---|
| `foundation` | The `Application`, config files, env, providers, caches, listeners, screens, navigation | [LLD](LLD.md) |
| `runtime` | Node adapter, start/stop, project loading, `migrate`, dev server | [LLD](LLD.md) |
| `http` | Kernel stages, `HttpContext`, middleware, resource controller, v1 engine | [LLD](LLD.md) |
| `routing` | `Route` builder, router, URL generator | [LLD](LLD.md) |
| `security` | Keyring, encryption, signer, headers, CORS, CSRF settings, SSRF-safe HTTP client, redirects | [LLD](LLD.md) |
| `auth`, `validation`, `session` | Policies and gate, form requests, session store seam | [LLD](LLD.md) |
| `exceptions`, `logging`, `maintenance` | Error rendering, log channels, down/up | [LLD](LLD.md) |
| `openapi`, `facades`, `testing`, `support`, `entries` | Docs, static accessors, test helpers, helpers, public subpaths | [LLD](LLD.md) |
| `contracts`, `core`, `devkit`, `console` | Shared types, kernel, installer SDK, CLI | [LLD](LLD.md) |
| `database`, `schema`, `migrations`, `query`, `model`, `data` | Data layer | [LLD-data](LLD-data.md) |
| `cache`, `queue`, `mail`, `notifications`, `schedule`, `storage` | Background work and IO | [LLD-background](LLD-background.md) |

## 5. Key flows

### 5.1 Lifecycle: configure, boot, serve, stop

```mermaid
stateDiagram-v2
  %% The core application state machine (core/application.ts).
  state "shutting-down" as ShuttingDown
  [*] --> Created : createApp
  Created --> Booting : boot
  Booting --> Booted : every register then every boot succeeded
  Booting --> Failed : a provider threw
  Booted --> ShuttingDown : shutdown
  Failed --> ShuttingDown : shutdown
  Created --> ShuttingDown : shutdown
  ShuttingDown --> Stopped : providers stopped, container disposed
  Stopped --> [*]
```

1. `create()` builds the object and does no input or output.
2. `boot()` runs once. The first request or command triggers it. A second call shares the same promise.
3. `shutdown()` runs providers' `shutdown()` in reverse order and then disposes the container. It is bounded by a timeout (10 seconds by default), and reports `timedOut` and errors instead of hanging.

```mermaid
sequenceDiagram
  %% node strut start for a bootstrap/app.ts project.
  autonumber
  participant CLI as node strut start
  participant RT as runtime server
  participant BA as bootstrap app file
  participant A as Application
  participant C as core app
  participant N as Node HTTP server

  CLI->>RT: startProject(root)
  RT->>BA: import bootstrap/app.ts
  BA-->>RT: Application from create()
  RT->>A: serveUi if a built UI exists
  RT->>A: boot()
  A->>A: load env, config, check boot guards
  A->>A: run withMiddleware and withExceptions callbacks
  A->>C: boot()
  C->>C: register() of every provider
  C->>A: kernel boot (defaults, database, queue, mail, routes)
  C->>C: boot() of each app and package provider
  C->>A: kernel checks (screens, routes)
  RT->>A: check serve guards (https APP_URL)
  RT->>N: serve on port and host
  N-->>CLI: Listening
  Note over CLI,N: SIGINT, SIGTERM or a shutdown message calls stop
  CLI->>N: close the server
  CLI->>A: shutdown()
```

1. The CLI command `start` calls `startProject()`.
2. and 3. The app file is imported and returns an `Application` that has done no work yet.
4. A built UI in `dist/web` is mounted on the same port. In `dev`, Vite is used instead.
5. to 7. Environment and config are loaded and validated. A dangerous setting (for example `APP_DEBUG=true` in production) stops here.
8. to 12. All providers register first, then boot. The framework's own kernel provider boots first, the framework's check provider boots last, so app routes exist before they are checked.
13. In production an `APP_URL` that is not https is logged as an error. With `APP_REQUIRE_HTTPS=true` it refuses to start.
14. and 15. Node listens. Server limits bound slow clients.
16. and 17. On a signal the server drains, then providers shut down.

**Why `register()` then `boot()`.** A provider may need a service that another provider binds. Registering everything first means `boot()` can rely on any token.

### 5.2 One request, end to end (Application mode)

```mermaid
sequenceDiagram
  %% Node socket to response for a resource route. Files: runtime/serve.ts, foundation/application.ts, http/app.
  autonumber
  participant N as Node adapter
  participant A as Application handle
  participant S as Kernel stages
  participant H as http.onRequest hooks
  participant M as Route middleware
  participant R as ResourceController
  participant O as ORM
  participant E as ExceptionHandler

  N->>A: Request with peer address
  A->>A: request id, nonce, locale, client ip
  A->>A: open log, request and app scopes
  A->>S: run global stages
  S->>S: trusted host, public files, maintenance
  S->>S: CORS preflight, timeout
  S->>A: route
  A->>A: method spoofing and route match
  A->>A: CSRF check for routes with csrf
  A->>H: run with request, actor null
  H-->>A: actor, tenant, headers or a full response
  A->>A: set actor and tenant scope
  A->>M: run aliases in order
  M->>A: every middleware called next
  A->>A: route model binding
  A->>R: call the action
  R->>R: authorize with the policy
  R->>O: query with the policy scope
  O-->>R: rows
  R-->>A: JSON Response
  A->>E: only on a thrown error
  A->>A: security headers, CORS, request id, XSRF cookie
  A-->>N: Response
  A->>H: http.onResponse (observe only)
  A->>A: terminable middleware and deferred work
```

1. The Node adapter turns the socket request into a web `Request` and passes the real peer address.
2. The request id is taken from `X-Request-Id` only when the peer is a trusted proxy, otherwise a new UUIDv7 is made. A CSP nonce and a locale are chosen.
3. Each request gets its own log context, request context and "current application", so `Log`, `config()` and facades find the right things.
4. to 7. Global stages run for every request, even a 404. A wrong `Host` is refused first (`untrusted_host`). Public files under `/storage/…` are served here. Maintenance mode answers 503. CORS preflights are answered. A request that runs longer than 30 seconds answers 503.
8. An HTML form may send `_method` to mean `PUT`, `PATCH` or `DELETE`.
9. CSRF is checked before the hooks, so a route a hook answers itself (sign-in) is protected too.
10. and 11. Hooks resolve who is calling. This is where `auth` plugs in. A hook may answer the request itself.
12. With tenancy on, the request runs as that tenant.
13. and 14. Middleware runs in a fixed priority for the protections (csrf, signed, auth, can, throttle, idempotent).
15. Binding happens after middleware, so a guest gets 401 before learning whether a record exists.
16. to 20. The controller authorizes, queries and serializes.
21. Any thrown error becomes a problem response (5.4).
22. and 23. The same headers are added to successes and errors.
24. and 25. Hook and terminable work never changes the sent response.

### 5.3 A CRUD list request and the policy filter

```mermaid
sequenceDiagram
  %% GET /api/posts in Application mode (http/app/resource-controller.ts).
  autonumber
  participant C as Client
  participant R as ResourceController
  participant P as Policy
  participant M as Model (ORM)
  participant D as Database

  C->>R: GET posts with filter, sort, page, include
  R->>P: authorize viewAny
  alt not allowed
    R-->>C: 403 forbidden
  end
  R->>R: readAccess for fields and includes
  R->>P: list scope from viewScope
  P-->>R: all, none or constraints
  R->>M: paginate with query, constraints, access
  M->>D: parameterised SQL with scope and tenant
  D-->>M: rows
  M-->>R: page
  loop each row
    R->>P: view(user, row)
  end
  R-->>C: 200 with data and meta
```

1. The list query protocol (ADR-0011) is `filter[field][op]`, `sort`, `page[size]`, `page[cursor]` or `page[number]`, `search` and `include`.
2. and 3. The policy is the controller's own, else `app/policies/<model>.policy.ts`, else the generated fallback (admins only, or the role map if `config/auth.ts` opts in). A denial is 403.
4. An include needs `viewAny` on the related model and shows only rows that model's own API would show.
5. and 6. The policy's `viewScope()` becomes SQL constraints. A `view` method that reads the record must have a `viewScope`, or boot refuses the resource.
7. to 10. The ORM applies constraints, tenant scope and soft deletes in the database.
11. `view` still has the last word on each row. If a row is dropped, totals are removed from `meta` so hidden rows are not counted.
12. The response body is `{ data, meta }`.

In **project mode** the same idea uses the bound `PermissionProvider`: `filterFor()` returns a portable `QueryFilter`, the `resource.beforeQuery` hook may narrow it further, and it is bound and compiled to SQL (`http/policy-filter.ts`, `query/`). See [LLD](LLD.md) section 4.

### 5.4 When something throws

```mermaid
sequenceDiagram
  %% Error to response (exceptions/handler.ts, core/errors).
  autonumber
  participant X as Any code in the request
  participant A as Application
  participant H as ExceptionHandler
  participant L as Logger
  participant Reg as Registry and messages

  X-->>A: throw
  A->>H: render(error, request info)
  H->>L: report, only for status 500 and above
  H->>H: custom renderers from withExceptions
  H->>Reg: code to status, title, detail
  alt unknown error in local or testing with APP_DEBUG
    H-->>A: debug page or problem with debug member
  else browser asked for a page that does not exist
    H-->>A: small HTML 404 page
  else
    H-->>A: application/problem+json
  end
```

1. and 2. All errors funnel to one handler.
3. Only real server faults are reported. Expected states such as maintenance are not.
4. The app may override rendering with `withExceptions()`.
5. A stable `code` maps to status and texts, translated by locale.
6. to 8. Developers see details only in `local` or `testing`. Everyone else sees a safe problem document with a `traceId` that equals the request id and the log line.

### 5.5 The command line

```mermaid
sequenceDiagram
  %% node strut <command>: how commands are found (console/framework/run.ts).
  autonumber
  participant U as Developer
  participant Run as runCli
  participant B as Built-in commands
  participant P as Packages in package.json
  participant App as bootstrap/app.ts
  participant Cmd as Command

  U->>Run: node strut words and flags
  Run->>Run: find project root, scan global flags
  Run->>B: exact built-in name
  alt not an exact built-in
    Run->>P: read strutvane.commands and installer fields
    Run->>App: load app and take app commands
    Run->>Run: merge, warn on name clashes
  end
  Run->>Run: parse args, resolve APP_ENV
  Run->>Run: production guard for destructive commands
  Run->>Cmd: run(context)
  Cmd-->>U: text or one JSON document, exit code
```

1. and 2. `strut.js` in the app root starts the framework's bin. Global flags include `--json`, `--dry-run`, `--yes`, `--env`, `--cwd` and `--force`.
3. A fast path: a built-in named exactly skips loading package code.
4. to 6. Otherwise commands are collected from installed contributor packages (`@strutvane/*` or `strutvane-plugin-*`), from each package's installer (`install:<name>`) and from the app's `withCommands()`. A contributed command may replace a *placeholder* built-in (that is how `migrate` comes from the framework), but never a real built-in.
7. and 8. `APP_ENV` is read the same way the app will read it. A destructive command needs `--force --i-understand` outside safe environments.
9. and 10. The command runs. Exit codes are part of the public contract (see [LLD](LLD.md) section 7.4).

### 5.6 How package commands, migrations and installers load

| Package.json `strutvane` key | What it adds | Gate before it loads |
|---|---|---|
| `commands` | `node strut` commands | Direct dependency with a contributor name, `compat` satisfied, path inside the package |
| `installer` | `node strut add <name>` and `install:<name>` | The package named on the command line, same checks |
| `templates` | Files that `upgrade` can merge | Same checks |
| `migrations` | Package SQL migrations | Also: enabled by a value import in `strutvane.config.ts` |
| `compat` | Version range the package supports | Third-party packages must declare it |

The framework itself contributes through the same door: its `package.json` has `"commands": "./dist/commands.mjs"`, which provides `migrate`, `migrate:*`, `db:seed`, `sync`, `start`, `dev` and `build`.

### 5.7 Tenancy with PostgreSQL row-level security

```mermaid
sequenceDiagram
  %% How a tenant id travels from the request into the database session.
  autonumber
  participant H as http.onRequest hook
  participant A as Application
  participant O as ORM connection
  participant PG as PostgreSQL

  H-->>A: tenant id
  A->>O: runWithTenant(id, work)
  O->>PG: BEGIN
  O->>PG: set_config app.tenant_id, transaction local
  O->>PG: SELECT on a tenant table
  PG->>PG: restrictive RLS policy compares tenant_id
  PG-->>O: only this tenant's rows
  O->>PG: COMMIT
```

1. An identity layer sets `tenant` on the hook payload.
2. With tenancy enabled (`config/tenancy.ts`), the request runs as that tenant.
3. and 4. The connection sets `app.tenant_id` for this transaction only. Session-level settings are never used, because pooled connections are reused ([ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md)).
5. to 7. The ORM also adds the tenant condition. PostgreSQL enforces it again with a `RESTRICTIVE`, `FORCE`d policy.
8. The transaction ends, and the setting ends with it. A tenant table queried without a tenant fails with `tenant_required` (fail closed). MySQL, MariaDB and SQLite have application scoping only.

### 5.8 Logging channels

```mermaid
flowchart LR
  %% One log call to one or more channels (logging/).
  code["Log.info or app logger"]:::app
  ctx["context: requestId, traceId, actorId, tenantId"]:::pkg
  red["redaction and size limits"]:::pkg
  stack["channel chosen by LOG_CHANNEL, default stack"]:::pkg
  single["single file"]:::ext
  daily["daily files"]:::ext
  streams["stderr or stdout"]:::ext
  slack["Slack webhook for critical records"]:::ext

  code --> ctx --> red --> stack
  stack --> single
  stack --> daily
  stack --> streams
  stack --> slack
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Every record gets the ids of the current request.
2. Secrets are redacted before anything is written.
3. The `stack` channel fans out to the channels in `LOG_STACK`. See [ADR-0022](../../adr/0022-laravel-style-log-channels.md). Files are in `storage/logs/`.

### 5.9 Background work at a glance

```mermaid
sequenceDiagram
  %% Dispatch a job and run it (details in LLD-background).
  autonumber
  participant R as Request code
  participant Q as QueueManager
  participant D as Driver (database or memory)
  participant W as queue worker
  participant J as Job handler

  R->>Q: dispatch job
  Q->>D: push signed payload
  Note over Q,D: inside a database transaction the push can wait for commit
  W->>D: pop and reserve
  W->>J: run with tenant and context
  alt success
    W->>D: ack
  else failure
    W->>D: release with backoff or record in failed_jobs
  end
```

1. and 2. Payloads are signed with keys derived from `APP_KEY`.
3. Events and queued work tied to a transaction run only after it commits (`Connection.afterCommit`).
4. `node strut queue:work` processes jobs until stopped.
5. and 6. A successful job is acknowledged. A failed one is retried with backoff, then kept in `failed_jobs`.

The scheduler (`schedule:run` or `schedule:work`) reads the schedule from `routes/console.ts` and package providers, and uses a lock store so a task runs once. Mail and notifications are sent directly or through the queue.

## 6. Data it owns

The framework owns only the tables of its own modules. Each is created by a migration you generate with a `*:table` command (except the migration history, which the migrator makes itself). Business tables belong to the app.

```mermaid
erDiagram
  %% Framework-owned tables. Columns are a summary; see LLD-data and LLD-background.
  MIGRATIONS {
    text name "migrations (schema runner) or strutvane_migrations (v1 runner)"
  }
  JOBS {
    varchar id PK
    varchar queue
    text payload
    int attempts
    int available_at
  }
  FAILED_JOBS {
    varchar id PK
    varchar queue
    varchar job
    text exception
  }
  QUEUE_LOCKS {
    varchar key PK
    varchar owner
    int expires_at
  }
  JOB_BATCHES {
    varchar id PK
  }
  CACHE {
    varchar key PK
    varchar scope
    text value
    int expiration
  }
  CACHE_LOCKS {
    varchar key PK
    varchar owner_token
    int expiration
  }
  NOTIFICATIONS {
    uuid id PK
    varchar type
    varchar notifiable_type
    varchar notifiable_id
    text data
  }
  SCHEDULE_LOCKS {
    varchar key PK
    varchar owner
    int expires_at
  }
  JOB_BATCHES ||--o{ JOBS : "groups"
```

1. Queue tables are `jobs`, `failed_jobs`, `queue_locks`, `job_batches`, `queue_outbox` and `queue_completed` (plus a batch jobs table). Names are configurable.
2. Cache tables are `cache` and `cache_locks` for the `database` store.
3. `notifications` holds the in-app bell messages. In teams apps it has a tenant column.
4. `schedule_locks` stops two servers running the same task.
5. These names are on the internal-tables list (`schema/internal-tables.ts`), so they never get an automatic CRUD API. The same list covers identity tables such as `users` and `sessions`.
6. Files owned on disk: `storage/logs/`, `storage/framework/down` (maintenance), `storage/framework/sessions` (default session store), `storage/app/` (files), `bootstrap/cache/*.json` (sealed caches) and `.strutvane/` (generated types and schema snapshot).

## 7. Configuration

Config files are `config/<name>.ts` in the app, typed through `defineConfig((env) => …)`. Values come from the process environment first, then `.env`.

| Config file | What it sets |
|---|---|
| `config/app.ts` | name, env, debug, url, key, previous keys, `trustProxy`, port, host, `server` limits |
| `config/database.ts` | default connection and extra named connections |
| `config/logging.ts` | channels |
| `config/cache.ts`, `config/queue.ts`, `config/mail.ts`, `config/notifications.ts` | background modules |
| `config/filesystems.ts` | disks |
| `config/tenancy.ts` | tenancy on/off and tenant column |
| `config/auth.ts` | `generatedResources` (`admin-only` default, or `role-map`) |
| `config/session.ts` | cookie name and CSRF exceptions/origins |

| Env group | Keys |
|---|---|
| App | `APP_ENV` (`local`, `testing`, `staging`, `production`), `APP_DEBUG`, `APP_KEY`, `APP_PREVIOUS_KEYS`, `APP_URL`, `APP_HOST`, `APP_NAME`, `APP_REQUIRE_HTTPS`, `TRUST_PROXY` |
| Database | `DB_CONNECTION`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `DB_URL`, `DB_SOCKET`, `DB_SSLMODE`, `DB_SSL_CA`, `DB_MIGRATION_URL`, `DB_MIGRATION_USERNAME`, `DB_MIGRATION_PASSWORD`, `DB_STATEMENT_TIMEOUT_MS`, `DB_QUERY_CANCEL` and related limits |
| Logging | `LOG_CHANNEL`, `LOG_STACK`, `LOG_LEVEL`, `LOG_FORMAT`, `LOG_DAILY_DAYS`, `LOG_MAX_FILE_SIZE`, `LOG_PATH`, `LOG_SLACK_WEBHOOK_URL`, `LOG_DEPRECATIONS_CHANNEL`, `LOG_WORKER_ID` |
| Server limits | `SERVER_HEADERS_TIMEOUT_MS`, `SERVER_REQUEST_TIMEOUT_MS`, `SERVER_MAX_HEADERS`, `SERVER_MAX_CONNECTIONS` |
| Background | `CACHE_STORE`, `QUEUE_CONNECTION`, `FILESYSTEM_DISK`, `MAIL_*` |

Defaults that matter: port 3000, API prefix `/api`, health route `/up`, request timeout 30 s, JSON body 1 MiB with depth 32 and 1,000 keys. Details are in [LLD](LLD.md) section 8.

## 8. Security

The rule is **secure by default, fail closed**.

| Threat | Protection |
|---|---|
| Missing authorization | A missing policy method denies. A resource without a usable policy stops boot (`missing_policy`). Generated ones default to admins only |
| Data of another tenant | ORM tenant scope plus PostgreSQL RLS; tenant tables refuse unscoped queries |
| Forged cross-site writes | CSRF on every unsafe cookie request (419), plus `Origin` / `Sec-Fetch-Site` checks. Webhooks opt out explicitly and `route:list --security` shows it |
| Host header abuse | Trusted hosts allowlist (400) |
| Browser attacks | CSP with a per-request nonce, `nosniff`, `X-Frame-Options: DENY`, HSTS on https, `Secure` `__Host-` cookies |
| Brute force | Rate limiters `api` (60/min), `login` (5/min per IP), `password-reset` |
| Hostile input | Prototype-safe JSON parsing with limits, strict list-query protocol, mass assignment only through `fillable` |
| Replayed writes | `Idempotency-Key` support |
| Tampered links and caches | HMAC-signed URLs, AES-256-GCM sealed bootstrap caches |
| Server-side request forgery | `safeFetch` / `Http` refuse private and special addresses |
| Secrets in logs | Redaction is always on; model fields marked hidden or sensitive are registered at boot |
| Internal tables over HTTP | Never automatic resources |
| Risky settings | Boot refuses `APP_DEBUG=true` in production unless `--force-debug`, and database checks refuse a privileged runtime role in production |

Keys come from `APP_KEY` (with `APP_PREVIOUS_KEYS` for rotation). Each purpose derives its own key with HKDF.

## 9. Failure handling

| What can go wrong | What happens |
|---|---|
| Bad config or env value | Boot stops with a `BootError` that names the setting and how to fix it |
| A provider throws at boot | State `failed`, `ProviderError` names the provider and phase |
| Database unreachable or login refused | Stable CLI codes (`database_unreachable`, `database_login_failed`, exit 5); over HTTP, transient database errors become 503 with `Retry-After` |
| A request runs too long | 503 after the request timeout, late results are discarded |
| A response hook or terminable middleware throws | Logged; the response already sent is unchanged |
| An exception renderer or debug page throws | Logged; the plain problem is sent |
| Log destination slow or full | Bounded, priority-aware queue; shutdown drain is bounded |
| Migration conflicts | Lock, checksum and drift checks; destructive changes need an explicit flag |
| Shutdown hangs | Bounded by the timeout; errors are collected |
| Stale or altered bootstrap cache | Ignored with a warning; boot uses the real files |

## 10. Install and enable

The framework is the base, so there is no `install:framework`. A new app comes from `npm create strutvane` ([create-strutvane](../create-strutvane/HLD.md), [skeleton](../skeleton/HLD.md)).

| Command | Does |
|---|---|
| `node strut add <package>` | Installs the npm package, runs its installer (config, `.env`, providers, routes, migrations) |
| `node strut install:<name>` | Runs the installer of an already installed package |
| `node strut remove <package>` | Reverses it. Files you edited are kept |
| `node strut make:migration`, `migrate` | Schema first: the migration creates the table, and the model, resource registration and UI entry follow |

Installers edit files through a staged, all-or-nothing file system, so a failure changes nothing (see [LLD](LLD.md) section 3.4).

## 11. Decisions and references

| Reference | Subject |
|---|---|
| [00 Executive summary](../../00-executive-summary.md) | Canonical decisions D1 to D24 |
| [18 v2 blueprint](../../18-v2-blueprint.md) | Laravel flow, single-package framework, phases |
| [06 Framework package](../../06-package-framework.md) | Original specification (older `sv` naming) |
| [17 Integration map](../../17-integration-map.md) | Allowed connections between packages |
| [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md) | RLS rules |
| [ADR-0008](../../adr/0008-policy-predicates-two-valued-semantics.md) | Two-valued policy predicates |
| [ADR-0022](../../adr/0022-laravel-style-log-channels.md) | Logging in the framework |
| [RFC-0001](../../rfcs/0001-contracts-v0.md) | Contracts v0 |
| [RFC-0003](../../rfcs/0003-errors-and-messages.md) | Errors and messages |
| [RFC-0006](../../rfcs/0006-queues-and-background-work.md) | Queues (status Draft) |
| [RFC-0007](../../rfcs/0007-database-connections.md) | Several database connections (status Draft) |
| [RFC-0009](../../rfcs/0009-model-relations-in-resources.md) | Relations in resources |
| [RFC-0011](../../rfcs/0011-manifest-many-to-many.md) | Many-to-many in the manifest |
| [RFC-0014](../../rfcs/0014-query-aggregates.md) | Query aggregates |
| [RFC-0016](../../rfcs/0016-admin-screens-from-manifest.md) | Admin screens from the manifest |

**Where the docs differ from the code (the code wins):**

- The integration map still names packages `@strutvane/contracts`, `@strutvane/core` and `cli`, and uses `sv`. In the code they are subpaths of `@strutvane/framework` and the command is `node strut`.
- The map lists tokens `TenantResolver`, `IdentityEngine`, `AuditSink` and `FileScanner`, and hooks `upload.validated`, `errors.unhandled`, `errors.register` and `cli.register`. The framework code defines none of them.
- The `resource.*` and `manifest.build` hooks run only in the project-mode engine (`createHttpApp`). The Application-mode `ResourceController` uses policies instead. The map notes this for `manifest.build`.
- The framework's `CLAUDE.md` status text still describes `0.1.0-next.0`.
