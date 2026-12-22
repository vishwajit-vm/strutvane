# The Strutvane ecosystem: High-Level Design

> - **Scope:** every Strutvane package together: how they depend on each other, how they talk at run time, and how an app is created, run, extended and released.
> - **Read from:** the code of every repo (snapshot 2026-12-22, see [the index](../README.md) §2), plus the hub's [integration map](../../17-integration-map.md) and [v2 blueprint](../../18-v2-blueprint.md).
> - **Laravel equivalent:** the whole Laravel ecosystem: `laravel/framework`, `laravel/laravel`, the installer, Fortify/Sanctum, Filament/Nova, Horizon, Telescope, Pulse and friends.
> - **Next:** the [Low-Level Design](LLD.md) has the exact contracts, payloads and algorithms. Each package's own design is in its folder ([index](../README.md)).

## 1. At a glance

Strutvane is an MIT TypeScript framework for business apps. Its promise, in four commands:

```text
npm create strutvane@latest my-app      # asks questions, installs, migrates, seeds
cd my-app && node strut dev             # API + admin UI on one port
node strut make:model Invoice           # declare a model as fields and types
node strut migrate                      # SQL migration → typed CRUD API → admin screens → sidebar entry
```

Everything the framework generates is ordinary code in the app, which the developer owns and can change.

| Question | Answer |
|---|---|
| What runs in production? | One Node.js process per app: the **framework** (HTTP server, ORM, queues, scheduler) with **add-ons** loaded as service providers, and the **ui** served as a static React build from the same port. |
| What does a developer install? | `create-strutvane` once. It writes the app from the **skeleton** template and installs `@strutvane/framework`, `@strutvane/auth`, `@strutvane/ui`, one **design** and the add-ons they picked. |
| How do packages talk? | Only through **six mechanisms** (§5). Add-ons never import each other. |
| Where is data kept? | In the app's database (PostgreSQL, MySQL, MariaDB or SQLite). Each package owns its own tables. Tenancy is enforced by PostgreSQL row-level security. |
| How is it released? | One repo and one npm package each. CI gates every PR; merging to `main` **stages** the version on npm, and a maintainer approves it with 2FA. |

## 2. Context: who and what surrounds an app

```mermaid
flowchart TB
  %% System context (C4 level 1): the people and systems around one Strutvane app.
  dev(["👤 Developer<br/>writes models, runs node strut"]):::actor
  admin(["👤 Admin user<br/>uses the generated admin screens"]):::actor
  client(["👤 API client<br/>mobile app, partner system, script"]):::actor
  ops(["👤 Operator<br/>deploys, watches health and logs"]):::actor

  subgraph appbox ["A Strutvane app (one Node.js process per instance)"]
    app["🧩 The app<br/>app/models, config, routes, policies<br/>+ @strutvane/* packages"]:::app
  end

  npm[("npm registry<br/>@strutvane/* packages")]:::ext
  db[("Database<br/>PostgreSQL / MySQL / MariaDB / SQLite")]:::ext
  redis[("Redis<br/>optional: cache, queue, locks")]:::ext
  store[("Object storage<br/>local disk, S3, Azure Blob")]:::ext
  mail[("Mail server<br/>SMTP or API")]:::ext
  idp[("Identity providers<br/>Google, Microsoft, GitHub, Apple")]:::ext
  otel[("Telemetry backend<br/>OTLP collector, Prometheus")]:::ext

  dev -- "npm create strutvane, node strut ..." --> app
  npm -- "installs packages" --> app
  admin -- "HTTPS: admin UI + JSON API" --> app
  client -- "HTTPS: JSON API with a token" --> app
  ops -- "health, metrics, logs" --> app
  app -- "SQL, RLS per tenant" --> db
  app -. "optional" .-> redis
  app -- "files" --> store
  app -- "emails, notifications" --> mail
  app -. "OAuth 2 / OIDC (social-login)" .-> idp
  app -. "traces, metrics (observability)" .-> otel

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The **developer** creates the app with `npm create strutvane`, then works through `node strut <command>` (Laravel's `php artisan`).
2. **Admin users** use the generated React admin. **API clients** call the same JSON API with a token. Both go through the same permission checks.
3. The app depends on one **database**. Redis, object storage, a mail server, identity providers and a telemetry backend are optional and arrive with add-ons.

## 3. The package map

```mermaid
flowchart TB
  %% Every repo, grouped by role. Arrows are compile-time (peer) dependencies.
  subgraph start ["Getting started"]
    create["create-strutvane<br/>installer"]:::pkg
    skel["strutvane-skeleton<br/>app template"]:::pkg
    npx["strutvane (npx)<br/>finds the app's CLI"]:::pkg
  end
  subgraph corebox ["Core"]
    fw["@strutvane/framework<br/>contracts, core, devkit, console,<br/>HTTP, ORM, queues, mail, cache, logs"]:::pkg
    auth["@strutvane/auth<br/>identity, RBAC, tenancy"]:::pkg
    ui["@strutvane/ui<br/>React admin, behaviour only"]:::pkg
  end
  subgraph looks ["Designs (the look of ui)"]
    crisp["design-crisp"]:::pkg
    vivid["design-vivid"]:::pkg
    strata["design-strata<br/>(PR open, planned default)"]:::planned
  end
  subgraph addons ["Add-ons (released)"]
    social["social-login"]:::pkg
    files["files"]:::pkg
    redis["redis"]:::pkg
    health["health"]:::pkg
    search["search"]:::pkg
    ie["import-export"]:::pkg
    charts["charts"]:::pkg
    lv["log-viewer"]:::pkg
    insp["inspector"]:::pkg
    dash["dashboards"]:::pkg
    obs["observability"]:::pkg
    qd["queue-dashboard"]:::pkg
  end
  subgraph wip ["Add-ons (built on branches, not released)"]
    al["activity-log"]:::planned
    at["agent-tools"]:::planned
    ae["api-explorer"]:::planned
    bk["backup"]:::planned
    cm["comments"]:::planned
    pv["privacy"]:::planned
    st["settings"]:::planned
    tg["tags"]:::planned
  end
  subgraph infra ["Project infrastructure (not on npm)"]
    tool["strutvane-tooling<br/>configs, CI, release"]:::pkg
    docs["strutvane-docs<br/>docs website"]:::pkg
    hub["strutvane (hub)<br/>blueprint, ADRs, RFCs"]:::pkg
  end

  create -- "copies" --> skel
  auth -- "peer" --> fw
  ui -- "peer" --> fw
  crisp -- "peer" --> ui
  vivid -- "peer" --> ui
  strata -- "peer" --> ui
  addons -- "peer" --> fw
  wip -- "peer" --> fw
  tool -. "syncs configs into every repo" .-> corebox

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

| Group | Packages | What they share |
|---|---|---|
| Getting started | create-strutvane, skeleton, npx | Run once, or before the app's own CLI exists. They never run inside a live app. |
| Core | framework, auth, ui | The release train: versions move together (0.5.x today). |
| Designs | crisp, vivid, strata | Peer of `@strutvane/ui` only. Pure look: tokens, fonts, shell, skins. |
| Add-ons | 12 released + 8 on branches | Peer of `@strutvane/framework` only, never of each other. Each installs itself with `node strut install:<name>`. |
| Infrastructure | tooling, docs, hub | Keep the repos consistent, document them, and hold the decisions. |

**Archived repos** (code moved into the framework): `strutvane-contracts` → `@strutvane/framework/contracts`, `strutvane-core` → `/core`, `strutvane-devkit` → `/devkit`, `strutvane-cli` → `/console`.

## 4. Dependency rules (compile time)

```mermaid
flowchart BT
  %% Who may import whom. Arrows point from the importer to what it imports.
  subgraph fwbox ["@strutvane/framework (one npm package, parts imported by relative path)"]
    contracts["contracts<br/>types + wire shapes, imports nothing"]:::pkg
    core["core<br/>container, config, errors,<br/>messages, events, hooks"]:::pkg
    devkit["devkit<br/>staged file edits, installers"]:::pkg
    console["console<br/>node strut commands"]:::pkg
    modules["framework modules<br/>http, database, queue, mail, ..."]:::pkg
  end
  addon["Any add-on<br/>auth, files, search, ..."]:::pkg
  uipkg["@strutvane/ui"]:::pkg
  design["A design package"]:::pkg
  appcode["🧩 The app"]:::app

  core --> contracts
  devkit --> contracts
  console --> contracts
  console --> core
  console --> devkit
  modules --> contracts
  modules --> core
  addon -- "subpath imports, e.g. @strutvane/framework/core<br/>(peer + dev dependency)" --> fwbox
  uipkg -- "peer" --> fwbox
  design -- "peer" --> uipkg
  appcode --> fwbox
  appcode --> addon
  appcode --> uipkg
  appcode --> design

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. **Inside the framework**, `contracts` imports nothing of ours, `core` and `devkit` import only `contracts`, and `console` may use all three. Parts import each other by relative path, never through the package name.
2. **Add-ons depend on the published framework as a peer (+ dev) dependency.** An app therefore has exactly one copy of it, which container tokens and `instanceof` checks rely on.
3. **Add-ons never import each other.** When two add-ons must cooperate, they meet through one of the six mechanisms in §5. Example: auth protects files' downloads through the `PermissionProvider` token, not an import.
4. CI refuses `link:`, `file:` and `workspace:` specs, so committed code depends only on **published** versions.

## 5. The six allowed connections

```mermaid
flowchart LR
  %% The only six ways one package may affect another (integration map §2).
  A["Package A"]:::pkg
  B["Package B"]:::pkg
  A -- "1. contracts: shared types<br/>Actor, Problem, QueryFilter, StoredFile" --> B
  A -- "2. container token: a live service<br/>auth provides PermissionProvider" --> B
  A -- "3. hook: intercept B's pipeline<br/>http.onRequest, resource.serialize" --> B
  A -. "4. domain event: a fact, at least once<br/>file.uploaded, auth.user.registered" .-> B
  A -- "5. installer enhances + package.json strutvane block<br/>commands, migrations, installer" --> B
  A -. "6. HTTP + manifest at run time<br/>ui reads /.well-known/strutvane.json" .-> B

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

| # | Mechanism | When it happens | Real examples in the code |
|---|---|---|---|
| 1 | **Contracts** | Compile time | `@strutvane/framework/contracts`: `Problem`, `Actor`, `PermissionProvider`, `ResourceDescriptor`, `HTTP_HOOKS`, `Installer` |
| 2 | **Container tokens** | Boot: a provider's `register()` binds, others resolve | `PermissionProviderToken` (auth), `CacheDriverRegistryToken` (redis registers its driver), `ScreenRegistryToken` (inspector, dashboards add admin screens), `StorageManagerToken` (files adds disks) |
| 3 | **Hooks** | Each request or action, synchronous | `http.onRequest` (auth resolves the actor, log-viewer answers its route), `http.onResponse` (logging, inspector). In the older project engine only: `resource.beforeWrite` / `resource.serialize` / `manifest.build` (auth's field rules) |
| 4 | **Domain events** | After the fact, asynchronous, at least once | `<model>.created/updated/deleted/restored` from the framework (`database/orm/events.ts`); `auth.user.registered` from auth |
| 5 | **Installer + package.json** | `node strut add`, `install:<name>`, `migrate`, every CLI run | The `strutvane` block: `installer`, `commands`, `migrations`, `compat`, `allowConsole` |
| 6 | **HTTP + manifest** | Browser ↔ server | ui fetches `GET /.well-known/strutvane.json` (`MANIFEST_PATH`), then the CRUD API |

A connection not on this list is not allowed. Adding one means updating the [integration map](../../17-integration-map.md) in the same PR.

## 6. Run-time architecture of one app

```mermaid
flowchart TB
  %% Container view (C4 level 2) of a running app: one process, one port.
  browser(["👤 Browser"]):::actor
  apiclient(["👤 API client"]):::actor

  subgraph proc ["Node.js process: node strut start (or dev)"]
    server["Node HTTP server<br/>runtime/serve.ts"]:::pkg
    kernel["Application.handle()<br/>foundation/application.ts"]:::pkg
    mw["Middleware + hooks<br/>trusted hosts, CSRF, session,<br/>rate limits, http.onRequest"]:::pkg
    router["Router<br/>routes/api.ts, routes/web.ts,<br/>generated CRUD resources"]:::pkg
    crud["CRUD resource layer<br/>validate, policy filter, query, serialize"]:::pkg
    authp["auth provider<br/>PermissionProvider, TenantResolver"]:::pkg
    orm["Database layer<br/>Drizzle behind an adapter"]:::pkg
    static["Static files<br/>ui build, public/"]:::pkg
    addons["Add-on providers<br/>files, search, inspector, ..."]:::pkg
  end
  subgraph bg ["Background processes (same code, other entry points)"]
    worker["node strut queue:work"]:::pkg
    sched["node strut schedule:work"]:::pkg
  end
  db[("Database")]:::ext
  logs[("storage/logs/*.log")]:::ext

  browser -- "HTML, JS, CSS" --> server
  browser -- "JSON API + session cookie" --> server
  apiclient -- "JSON API + bearer token" --> server
  server --> kernel --> mw --> router
  router --> crud
  router --> static
  crud -- "token: can, filterFor" --> authp
  crud --> orm --> db
  mw -- "hook: http.onRequest" --> authp
  addons -. "tokens, hooks, routes" .-> kernel
  worker --> orm
  sched --> worker
  kernel -- "Log channels" --> logs

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. **One port** serves the API, the admin UI's static build and the manifest. In `dev`, Vite's dev server sits behind the same port.
2. `Application.handle()` is the single entry point for every request. It boots the app lazily on the first call (§7.2).
3. **Queue workers and the scheduler** are the same app started through other commands, so they share models, config and providers.
4. Logs go through the framework's channels into `storage/logs/` ([ADR-0022](../../adr/0022-laravel-style-log-channels.md)). The log-viewer add-on only reads them.

## 7. Key flows

### 7.1 Creating an app: `npm create strutvane@latest my-app`

```mermaid
sequenceDiagram
  %% From an empty folder to a running app. Details: create-strutvane HLD.
  autonumber
  actor Dev as Developer
  participant NPM as npm
  participant CS as create-strutvane
  participant SK as Vendored skeleton
  participant App as my-app folder
  participant DB as Database
  Dev->>NPM: npm create strutvane@latest my-app
  NPM->>CS: download and run the installer
  CS->>Dev: questions: Recommended or Custom, database, design, add-ons
  Dev-->>CS: answers (or flags such as --db sqlite --yes)
  CS->>SK: render the template with the answers
  SK-->>App: app/, config/, routes/, database/, strut.js, .env, .env.example
  CS->>NPM: npm install (registry only, install scripts only from the allowlist)
  CS->>DB: check the database (own server, or Docker compose kept out of git)
  CS->>App: node strut migrate, then seed and create the admin user
  CS-->>Dev: next steps: cd my-app and node strut dev
```

1. Steps 1–2: npm downloads `create-strutvane`, the only package the developer installs by name.
2. Steps 3–4: the questions can be skipped with flags for CI and scripts.
3. Steps 5–6: the app is rendered from a copy of the skeleton **vendored inside the installer**, so an install never fetches templates from GitHub.
4. Steps 7–9: dependencies, database, migrations, seed and admin user. Any failure stops with a message that says how to fix it.

### 7.2 Booting the application

```mermaid
sequenceDiagram
  %% What happens before the first request is answered.
  autonumber
  participant Entry as strut.js / serve-main.ts
  participant App as Application
  participant Cfg as Config + env
  participant Prov as Providers (framework, auth, add-ons, app)
  participant Rt as Router
  Entry->>App: Application.configure(...).create() (no I/O)
  Entry->>App: first request or command calls boot()
  App->>Cfg: load config/*.ts and .env, validate every key
  App->>App: boot guards: database safety, tenancy check, PermissionProvider present outside local
  loop every provider, in order
    App->>Prov: register() binds container tokens
  end
  loop every provider, in order
    App->>Prov: boot() uses tokens, adds hooks, routes, screens, commands
  end
  App->>Rt: compile routes and check every one (middleware, abilities, bindings, policies)
  Rt-->>App: ready, or a boot error that names the fix
```

1. `create()` is cheap and does no I/O, so tests can build many apps.
2. Configuration is validated before any provider runs. A missing or malformed `.env` key stops boot with the key's name.
3. **Every `register()` runs before any `boot()`**, so a provider may resolve a token bound by a provider registered after it.
4. Every route is checked at boot, so a typo in a middleware alias or policy fails at start-up (and in `node strut route:list`), not on the first request.
5. Outside the `local` environment, boot **refuses to start** with no `PermissionProvider` unless the app explicitly declares a public API.

### 7.3 One API request, end to end

The framework holds **two HTTP engines** ([framework HLD §1.1](../framework/HLD.md)). New apps (with `bootstrap/app.ts`) use the **Application** engine shown here. Older apps with `strutvane.config.ts` use the **project** engine (`createHttpApp()` on Hono, API under `/api/v1`), where the same checks run through the `PermissionProvider` token and the `resource.*` hooks instead of policies; it is drawn in the [framework LLD](../framework/LLD.md).

```mermaid
sequenceDiagram
  %% GET /api/invoices?filter[status]=open by a signed-in user of tenant T, Application engine.
  autonumber
  actor U as Admin user
  participant S as serve.ts
  participant K as Application.handle
  participant A as auth (http.onRequest hook)
  participant C as ResourceController
  participant P as Invoice policy
  participant D as PostgreSQL
  U->>S: GET /api/invoices?filter[status]=open (session cookie)
  S->>K: Web Request (body size limited, timeout armed)
  K->>K: kernel stages: trusted hosts, maintenance mode, CSRF on writes
  K->>A: hooks.run(http.onRequest)
  A-->>K: actor = user 42, tenant = T (session cookie refreshed)
  K->>K: router: route middleware, route model bindings
  K->>C: index action
  C->>P: viewAny(user), then viewScope(user) and indexConstraints
  P-->>C: allowed, plus SQL conditions (own team only)
  C->>P: readableFields(user)
  P-->>C: fields this user may read
  C->>C: check the client filter, sort, fields and include against readable fields
  C->>D: transaction with set_config(app.tenant_id, T, true), then SELECT with parameters only
  D-->>C: rows (row-level security also limits them to tenant T)
  C->>C: check view per row, strip unreadable fields, apply each include's own policy
  C-->>K: 200 JSON page
  K-->>U: response (hooks.run(http.onResponse) for logging and inspector)
```

1. Steps 2–3: limits and protections run in the kernel before any app code.
2. Steps 4–5: **auth resolves who is calling** through the `http.onRequest` hook (`foundation/application.ts` runs it). With no session or token the actor is `null`.
3. Steps 8–11: **deny by default.** The model's policy (from `app/policies`, or a role-map policy built from `config/auth.ts` that asks auth's `PermissionProvider.filterFor()`) must allow the action, and gives the SQL form of "which rows" (`viewScope`) and the readable fields.
4. Step 12: the client's filters, sorts, sparse fields and includes may only use fields this user can read. An `?include=` is checked against the **related** model's own policy, so it can never show what that model's own API would refuse.
5. Steps 13–14: tenancy is enforced twice: by the policy's conditions, and by PostgreSQL **row-level security** under the tenant set for this transaction only ([ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md)).
6. Step 15: every row is checked again with `view`, and fields the user may not read are removed from every record that leaves the API.
7. Any error on the way becomes an **RFC 9457 Problem** with a stable `code` (§7.6).

### 7.4 The admin UI drawing its screens

```mermaid
sequenceDiagram
  %% How @strutvane/ui builds screens with no hand-written page per model.
  autonumber
  actor U as Admin user
  participant UI as ui (React)
  participant API as framework HTTP
  participant H as Policies (or manifest.build hooks)
  U->>UI: open /admin
  UI->>API: GET /.well-known/strutvane.json
  API->>H: build the manifest for this actor
  H-->>API: unreadable fields removed, unwritable fields readOnly, forbidden actions off
  API-->>UI: resources, fields, actions, capabilities, relations, screens
  UI->>UI: sidebar from resources and add-on screens
  U->>UI: click Invoices
  UI->>API: GET /api/invoices?page[size]=25
  API-->>UI: rows
  UI-->>U: table, filters and buttons only for allowed actions
```

1. The **manifest** describes every resource this actor may use: its fields, types, filters, actions and capabilities.
2. The manifest is shaped per actor (by the policies in the Application engine, by auth's `manifest.build` hook in the project engine), so **the UI never shows a button the server would refuse**. The server still checks every call.
3. Add-on admin screens (inspector, dashboards) arrive in the manifest's `screens` member from the `ScreenRegistryToken` ([RFC-0016](../../rfcs/0016-admin-screens-from-manifest.md)), so ui needs no code for them.
4. The design package (crisp, vivid or strata) only changes how this looks.

### 7.5 Adding a package: `node strut add search`

```mermaid
sequenceDiagram
  %% Installing an add-on into an existing app. Install order never changes the result.
  autonumber
  actor Dev as Developer
  participant CLI as node strut (console)
  participant PM as npm
  participant Pkg as node_modules/@strutvane/search
  participant DK as devkit transaction
  participant App as App files
  Dev->>CLI: node strut add search
  CLI->>CLI: validate the name (no paths, URLs or file: specs), search → @strutvane/search
  CLI->>PM: npm install @strutvane/search
  CLI->>Pkg: read package.json strutvane block
  CLI->>CLI: compat range satisfied? installer path inside the package folder?
  CLI->>Pkg: load installer, call install(ctx)
  Pkg->>DK: stage config/search.ts, .env + .env.example keys, provider registration
  DK->>DK: enhances: extra pieces when auth or ui are present
  DK->>App: commit every staged change at once (or nothing)
  CLI-->>Dev: what changed and the next command (node strut migrate)
```

1. Step 2: the name is checked before anything runs.
2. Step 5: a package whose `strutvane.compat` range excludes this framework is refused (exit 7). Its installer module must resolve **inside its own folder** in `node_modules`.
3. Steps 6–9: the installer edits files only through devkit's staged transaction, so a failure leaves the app untouched. `--dry-run --diff` shows the change without writing.
4. `node strut install:<name>` re-runs the installer of a package that is already installed.

### 7.6 Errors, from throw to screen

```mermaid
flowchart LR
  %% One error model for every package (RFC-0003).
  thrown["A package throws<br/>e.g. ForbiddenError"]:::pkg
  handler["Exception handler<br/>framework"]:::pkg
  catalog["Message catalog<br/>each package registers its codes"]:::pkg
  problem["RFC 9457 Problem<br/>type, title, status, code, detail, issues, traceId"]:::pkg
  log[("storage/logs<br/>redacted")]:::ext
  uiview["ui shows the message<br/>field errors under fields"]:::pkg
  thrown --> handler
  handler -- "look up code" --> catalog
  catalog --> problem
  handler -- "report (500s with stack)" --> log
  problem -- "application/problem+json" --> uiview

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Every error has a stable lowercase `code` (`validation_failed`, `forbidden`, `database_unreachable`, …) that clients can branch on.
2. Messages come from **catalogs**, never hard-coded text, so they can be translated and changed by the app.
3. A `Problem` never carries secrets or stack traces; those go only to the redacted log.

### 7.7 Releasing a package

```mermaid
sequenceDiagram
  %% From a branch to npm latest. Same in every published repo (strutvane-tooling).
  autonumber
  actor M as Maintainer
  participant GH as GitHub (PR, protected main)
  participant CI as ci.yml
  participant RW as release.yml
  participant NPM as npm
  M->>GH: open PR (changeset included)
  GH->>CI: lint, typecheck, tests 3x, coverage, build, audit, secrets scan, tarball checks
  CI-->>GH: verify on Linux, Windows, macOS (required)
  M->>GH: version PR (changeset version), then merge to main
  GH->>RW: push to main (RELEASE_ENABLED=true)
  RW->>NPM: publish with provenance through OIDC, as a staged version
  NPM-->>M: staged id, waiting for approval
  M->>NPM: approve with 2FA
  NPM-->>M: version is live on latest
  M->>GH: GitHub Release from the CHANGELOG at the published commit
```

1. `main` is protected: changes arrive only through PRs with every required check green.
2. CI runs the tests three times in a row to catch flaky tests before release.
3. The release workflow **stages** the version through npm trusted publishing (no tokens stored anywhere). Nothing goes live until a person approves it with 2FA ([ADR-0016](../../adr/0016-release-flow-version-on-main.md), [ADR-0018](../../adr/0018-staged-npm-publishing.md)).
4. Before 1.0, every approved 0.x version goes to npm `latest`.

## 8. Data ownership

```mermaid
erDiagram
  %% Which package owns which tables (high level; columns in each package's LLD).
  FRAMEWORK_TABLES {
    text migrations "applied migrations, framework"
    text jobs "queue jobs and failed jobs, framework"
    text cache "database cache store, framework"
    text sessions "database sessions, framework"
  }
  AUTH_TABLES {
    text users "identities"
    text sessions_tokens "sessions, API tokens"
    text roles_permissions "roles, assignments"
    text tenants_teams "tenants, teams, members"
    text mfa_passkeys "2FA secrets, passkeys"
  }
  APP_TABLES {
    text models "one table per app/models file"
  }
  ADDON_TABLES {
    text files "files, attachments"
    text health "check history"
    text inspector "recorded entries"
    text dashboards "dashboards, widgets"
    text others "per add-on, prefixed"
  }
  AUTH_TABLES ||--o{ APP_TABLES : "tenant_id scopes rows"
  AUTH_TABLES ||--o{ ADDON_TABLES : "tenant_id and user ids"
  FRAMEWORK_TABLES ||--o{ APP_TABLES : "migrations create"
```

1. **Each package owns its tables** and ships their migrations; `node strut migrate` applies them through the package.json `migrations` entry, after strict checks (LLD §5).
2. App tables are generated from `app/models/*.model.ts` by migration diffing.
3. Tenant-scoped tables carry a tenant id that PostgreSQL row-level security checks on every query.

The exact framework and auth tables are in the [framework data LLD](../framework/LLD-data.md) and the [auth LLD](../auth/LLD.md).

## 9. Configuration

| Layer | Where | Who writes it | Example |
|---|---|---|---|
| Environment | `.env` (never committed) and `.env.example` (committed, no secrets) | the installer, each package's installer | `APP_KEY`, `DB_URL`, `LOG_CHANNEL`, `MAIL_MAILER` |
| Config files | `config/*.ts` in the app | the skeleton, package installers | `config/database.ts`, `config/auth.ts`, `config/logging.ts` |
| Code | `app/providers`, `app/policies`, `routes/*.ts`, `strutvane.config.ts` | the developer | providers, policies, routes |
| Per-computer | `.strutvane/local/` (git-ignored) | `node strut` | Docker mode, chosen ports |

Every key a package reads is written to both `.env` and `.env.example` by its installer, and validated at boot.

## 10. Security architecture

| Layer | Default | Where |
|---|---|---|
| Authorization | **Deny by default.** No `PermissionProvider` outside `local` means no boot. | framework boot guard, auth |
| Tenancy | PostgreSQL RLS under five rules, plus policy filters | [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md), auth, framework database layer |
| Policy semantics | NULL-safe, two-valued; a rule on a NULL actor value fails closed | [ADR-0008](../../adr/0008-policy-predicates-two-valued-semantics.md), [ADR-0017](../../adr/0017-allow-rules-bind-fail-closed-on-null-actor-values.md) |
| Field rules | Unreadable fields stripped on every way out; unwritable fields refused | policies' `readableFields` (Application engine); auth hooks `auth.fieldRead`, `auth.fieldWrite`, `auth.fieldManifest` (project engine) |
| Web | CSRF on cookie writes, trusted hosts, secure cookies, request body and time limits | framework `http/` |
| Logging | Redaction always on; no request bodies or secrets by default | framework `logging/` |
| Supply chain | npm registry only, install scripts only from an allowlist, `min-release-age`, provenance | synced `.npmrc`, tooling CI |
| Errors | Problems carry no secrets or stack traces | framework exception handler |

## 11. Failure handling across the ecosystem

| Failure | What happens |
|---|---|
| A config key is missing or invalid | Boot stops and names the key and how to set it. |
| An add-on needs a newer framework | `node strut add` refuses with exit 7 and the version range. |
| A package installer fails half-way | devkit's transaction writes nothing. |
| The database is unreachable or refuses login | A specific code (`database_unreachable`, …) instead of an internal error, and the CLI says what to check. |
| A hook handler or policy throws | The request fails closed (500 or the thrown error); restricted data is never returned. |
| A queue job fails | Retried with backoff, then kept as a failed job for `queue:retry`. |
| A release fails CI | Nothing is staged; `main` keeps the last good version. |

## 12. Decisions and references

| Topic | Where |
|---|---|
| Canonical decisions D1–D24 | [00 executive summary](../../00-executive-summary.md) |
| The v2 blueprint (Laravel's flow, repo layout) | [18 v2 blueprint](../../18-v2-blueprint.md) |
| Every allowed connection | [17 integration map](../../17-integration-map.md) |
| Security model | [12 security model](../../12-security-model.md) |
| Production readiness gates R1–R9 | [19 production readiness](../../19-production-readiness.md) |
| Logging in the framework | [ADR-0022](../../adr/0022-laravel-style-log-channels.md) |
| Native identity engine | [ADR-0023](../../adr/0023-native-identity-engine-default.md) |
| Errors and messages | [RFC-0003](../../rfcs/0003-errors-and-messages.md) |
| Admin screens from the manifest | [RFC-0016](../../rfcs/0016-admin-screens-from-manifest.md) |
