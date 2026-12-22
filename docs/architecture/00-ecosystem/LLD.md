# The Strutvane ecosystem: Low-Level Design

> - **Scope:** the exact cross-package machinery: the shared contracts, the container, hooks and events, the package.json `strutvane` block, how the CLI loads and vets contributions, how installers write files safely, and the CI and release pipeline every repo shares.
> - **Read from:** `@strutvane/framework` 0.5.8 (`src/contracts`, `src/core`, `src/devkit`, `src/console/project`), every package's `package.json`, and `strutvane-tooling`.
> - **See also:** [HLD](HLD.md) · [index](../README.md) · [framework LLD](../framework/LLD.md)

## 1. Source layout: where the cross-package code lives

```text
C:/personal_projects/strutvane/            # the hub repo (decisions, not code)
├── docs/                                  # blueprint 00–21, adr/, rfcs/, research/, architecture/ (this folder)
├── spikes/                                # Phase 0 experiments; CONSISTENCY-2026-11-15.md = numbered decisions
├── scripts/                               # state-check, identity-check, setup-workspace, backup-private, plan-to-pdf
├── STATE.md, HANDOFF.md                   # live status and the session hand-over log
└── packages/<name>/                       # each package is its own git repo (git-ignored by the hub)

packages/framework/src/                    # the cross-package machinery, inside the framework
├── contracts/                             # mechanism 1: types every package compiles against (imports nothing)
│   ├── actor.ts                           # Actor, ActorType, Permission ("invoice.update" or "*")
│   ├── permission.ts                      # PermissionProvider: can(), filterFor(), filterableFields?()
│   ├── tenancy.ts                         # TenantContext, TenantStrategy (shared, schema, database)
│   ├── query-filter.ts                    # QueryFilter: the portable filter tree policies return
│   ├── list-query.ts                      # list query shape: filter, sort, page, search, include
│   ├── problem.ts                         # Problem (RFC 9457) and ValidationIssue
│   ├── http-hooks.ts                      # HTTP_HOOKS and the http.onRequest / onResponse payloads
│   ├── manifest.ts                        # MANIFEST_PATH, ResourceDescriptor, FieldDescriptor, screens
│   ├── screens.ts                         # ScreenRegistry, ScreenRegistrar (RFC-0016)
│   ├── events.ts                          # DomainEvent, ActorStamp, FieldChange (audit-shaped facts)
│   ├── installer.ts                       # Installer, InstallContext (fs, env, deps, config, log)
│   ├── storage.ts, queue.ts, logger.ts    # StoredFile/disk, job, logger shapes
│   ├── field-type.ts, standard-schema.ts  # field type names, Standard Schema interop
│   └── resource-catalog.ts                # the catalogue of resources other packages may read
├── core/                                  # mechanisms 2–4 at run time (imports contracts only)
│   ├── container.ts                       # typed tokens, singleton/scoped lifetimes, dispose
│   ├── tokens.ts                          # well-known tokens: Logger, Clock, Hooks, PermissionProvider, ScreenRegistry …
│   ├── hooks.ts                           # ordered, fail-closed hook chains
│   ├── events.ts                          # in-process event bus with isolated listeners
│   ├── errors/, messages/                 # error registry and message catalogs (RFC-0003)
│   └── application.ts, config.ts, env.ts, context.ts, clock.ts, uuid.ts, logger/
├── devkit/                                # mechanism 5 on disk (imports contracts only)
│   ├── transaction.ts                     # all-or-nothing multi-file writes with journal and recovery
│   ├── installer.ts, generator.ts         # running a package installer, generating owned files
│   ├── env-editor.ts, config-patcher.ts   # editing .env / .env.example and config/*.ts safely
│   ├── deps-editor.ts, app-patcher.ts     # package.json dependencies, provider registration
│   └── merge/                             # three-way merge for upgrades (ADR-0012)
└── console/project/                       # mechanism 5 when the CLI runs
    ├── boundary.ts                        # which folder may count as a project
    ├── contributions.ts                   # resolving and vetting strutvane.commands / installer / templates
    ├── plugin-commands.ts                 # loading contributed commands, best effort per package
    ├── package-migrations.ts              # the stricter gate for contributed SQL migrations
    ├── channel.ts                         # which npm dist-tag first-party packages install from
    └── semver.ts                          # compat range checks
```

## 2. The cross-package public API

Every add-on imports only these subpaths of the published framework:

| Subpath | What an add-on takes from it |
|---|---|
| `@strutvane/framework/contracts` | `Actor`, `Permission`, `PermissionProvider`, `QueryFilter`, `Problem`, `ValidationIssue`, `HTTP_HOOKS`, `HttpRequestHookPayload`, `HttpResponseHookPayload`, `MANIFEST_PATH`, `ResourceDescriptor`, `ScreenRegistry`, `DomainEvent`, `Installer`, `InstallContext` |
| `@strutvane/framework/core` | `token()`, the well-known tokens (`LoggerToken`, `HooksToken`, `EventBusToken`, `PermissionProviderToken`, `ScreenRegistryToken`, …), error classes, message registration |
| `@strutvane/framework/devkit` | Installer helpers used inside `install()` |
| `@strutvane/framework/provider` | `ServiceProvider`, the base class an add-on's provider extends |
| `@strutvane/framework/http`, `/database`, `/queue`, `/schedule`, `/log`, `/facades` | Routing helpers, the query layer, jobs, scheduled tasks, the logger, Laravel-style facades |
| `@strutvane/framework/testing` | Test app factories and helpers |

The key contracts, as they are in the code:

```mermaid
classDiagram
  %% The shared contracts (src/contracts). Every package compiles against these, nothing else.
  class Actor {
    +id string
    +type ActorType
    +tenantId string
    +roles List~string~
    +permissions List~Permission~
    +attrs Record
  }
  class PermissionProvider {
    <<interface>>
    +can(actor, action, resource, context) Promise~Decision~
    +filterFor(actor, action, resourceType) Promise~QueryFilter~
    +filterableFields(actor, resourceType) Promise~Set~
  }
  class Decision {
    +allowed bool
    +reason string
  }
  class TenantContext {
    +id string
    +strategy TenantStrategy
    +connection string
    +region string
  }
  class Problem {
    +type string
    +title string
    +status number
    +detail string
    +instance string
    +code string
    +traceId string
    +issues List~ValidationIssue~
    +fieldErrors Record
  }
  class Installer {
    <<interface>>
    +name string
    +description string
    +enhances List~string~
    +install(ctx InstallContext) Promise~void~
    +uninstall(ctx InstallContext) Promise~void~
  }
  class InstallContext {
    +projectRoot string
    +answers Record
    +dryRun bool
    +fs InstallFs
    +env InstallEnv
    +deps InstallDeps
    +config InstallConfig
    +log InstallLogger
  }
  class ScreenRegistry {
    <<interface>>
    +for(packageName string) ScreenRegistrar
  }
  PermissionProvider ..> Decision : returns
  PermissionProvider ..> Actor : reads
  Installer ..> InstallContext : receives
  Actor --> TenantContext : tenantId points to
```

1. `Actor.type` is `user`, `service` or `system`. `Permission` is a template type: `"<resource>.<action>"` or `"*"`.
2. `PermissionProvider.filterFor()` returns `{ op: 'false' }` when nothing is allowed, and must never be broader than `can()` per record. `filterableFields` is optional: without it the framework uses its own set.
3. `Decision.reason` names the rule that decided (`"allow:role=manager"`, `"default-deny"`) and never holds personal data.
4. `TenantStrategy` is `shared`, `schema` or `database`.
5. In the code `filterableFields` is declared with `?` (optional) and returns `ReadonlySet<string>`; Mermaid cannot draw those two details.

## 3. Module by module: the six mechanisms in code

### 3.1 Mechanism 2: the container (`core/container.ts`, `core/tokens.ts`)

```mermaid
classDiagram
  %% The dependency-injection container. Tokens are typed, so resolve() returns the right type.
  class Token~T~ {
    +name string
  }
  class Resolver {
    <<interface>>
    +make(token) T
    +has(token) bool
  }
  class Container {
    <<interface>>
    +bind(token, factory) Container
    +singleton(token, factory, options) Container
    +scoped(token, factory, options) Container
    +value(token, value) Container
    +createScope() Container
    +onDispose(cleanup) void
    +dispose() Promise~void~
    +disposed bool
  }
  class ContainerError {
    +code ContainerErrorCode
  }
  Resolver <|-- Container
  Container ..> Token : keyed by
  Container ..> ContainerError : throws
```

1. `token<T>(name)` creates a typed key, e.g. `token<Logger>('strutvane.logger')`. Two packages that create a token with the same name still get **different** tokens unless they import the same constant, which is why tokens live in `core/tokens.ts`.
2. A **scope** (`createScope()`) is made per request, so request-bound services (the actor, the tenant) never leak between requests.
3. `dispose()` runs every registered disposer in reverse, so connections and timers are always closed on shutdown.
4. Four lifetimes: `bind` (a new instance on every `make`), `singleton` (one per container), `scoped` (one per scope) and `value` (a ready-made value). `singleton` and `scoped` accept a `dispose` callback.
5. Misuse throws `ContainerError` with one of five codes (§7).

**Well-known tokens other packages use** (from `core/tokens.ts` and framework modules):

| Token | Name string | Bound by | Resolved by |
|---|---|---|---|
| `LoggerToken` | `strutvane.logger` | framework | every package |
| `ClockToken`, `IdGeneratorToken` | `strutvane.clock`, `strutvane.ids` | framework | every package (testable time, UUIDv7) |
| `MessagesToken`, `ErrorRegistryToken` | `strutvane.messages`, `strutvane.errors` | framework | every package registers codes and messages |
| `EventBusToken`, `HooksToken` | — | framework | every package |
| `PermissionProviderToken` | — | **auth** | framework CRUD, files, inspector, dashboards, … |
| `ResourceCatalogToken` | — | framework | add-ons that need the list of models |
| `ScreenRegistryToken` | `strutvane.screens` | framework | inspector, dashboards (admin screens) |
| `CacheDriverRegistryToken` | — | framework | redis registers the `redis` driver |
| `StorageManagerToken` | — | framework | files adds cloud disks |
| `QueueDriversToken`, `MailDriverRegistryToken`, `NotificationChannelRegistryToken` | — | framework | add-ons register drivers and channels |

### 3.2 Mechanism 3: hooks (`core/hooks.ts`)

```mermaid
classDiagram
  %% Ordered interception points. Fail closed unless a handler opts into failSoft.
  class HookRegistry~M~ {
    <<interface>>
    +on(hook, handler, options) void
    +run(hook, payload) Promise~payload~
    +order(hook) List~string~
  }
  class HookOptions {
    +name string
    +before List~string~
    +after List~string~
    +failSoft bool
  }
  class HookControl {
    <<interface>>
    +stop() void
  }
  class HookError {
    +hook string
    +handler string
  }
  HookRegistry ..> HookOptions : on() takes
  HookRegistry ..> HookControl : passes to each handler
  HookRegistry ..> HookError : wraps a handler error
```

`run(hook, payload)` works like this:

```mermaid
sequenceDiagram
  %% One hook run, e.g. resource.serialize with auth's auth.fieldRead registered.
  autonumber
  participant Caller as Framework (caller)
  participant H as HookRegistry.run
  participant A as handler 1 (e.g. auth.fieldRead)
  participant B as handler 2
  Caller->>H: run(resource.serialize, payload)
  H->>H: order handlers: registration order, then before and after hints
  H->>A: handler(payload, control)
  alt returns a new payload
    A-->>H: payload with a changed record
  else returns nothing
    A-->>H: undefined, payload kept
  else throws
    A-->>H: error
    H-->>Caller: reject with HookError(hook, handler) unless failSoft
  end
  opt control.stop() was called
    H-->>Caller: current payload, later handlers skipped
  end
  H->>B: handler(payload, control)
  B-->>H: payload
  H-->>Caller: final payload
```

1. Order is deterministic: registration order, adjusted by `before` / `after` hints. A hint naming a handler that is not installed is ignored, so "run before auth" is safe in an app without auth.
2. A handler transforms by returning a new payload, or returns nothing to keep it.
3. **Fail closed:** an error aborts the chain and the request, wrapped in a `HookError` that names the hook and handler. Only `failSoft: true` handlers report and continue.

**Hook names in use** (payloads in the [integration map §4](../../17-integration-map.md)):

| Hook | Owner | Registered by |
|---|---|---|
| `http.onRequest` | framework (`HTTP_HOOKS.request`) | auth (actor + tenant, auth routes), log-viewer (its route) |
| `http.onResponse` | framework (`HTTP_HOOKS.response`) | logging, inspector, observability |
| `resource.beforeQuery` | framework, project engine only | none today; can only narrow |
| `resource.beforeWrite` | framework, project engine only | auth `auth.fieldWrite` |
| `resource.serialize` | framework, project engine only | auth `auth.fieldRead` |
| `manifest.build` | framework, project engine only | auth `auth.fieldManifest` |

The `resource.*` and `manifest.build` hooks are run by the older project engine (`http/resource-routes.ts`, `openapi/manifest.ts`). The Application engine used by new apps applies the same rules through each model's policy (`http/app/resource-controller.ts`: `viewScope`, `readableFields`), and runs only the `http.*` hooks.

### 3.3 Mechanism 4: domain events (`core/events.ts`, `contracts/events.ts`)

```mermaid
classDiagram
  %% Facts announced after they happen. Listeners are isolated from each other and from the emitter.
  class EventBus~E~ {
    <<interface>>
    +on(type, listener) unsubscribe
    +once(type, listener) unsubscribe
    +emit(type, payload, options) Promise~EmitResult~
    +listenerCount(type) number
  }
  class EmitOptions {
    +version number
    +tenantId string
    +actor ActorStamp
    +idempotencyKey string
    +correlationId string
  }
  class DomainEvent {
    +id string
    +occurredAt string
    +actor ActorStamp
    +tenantId string
    +action string
    +resource TypeAndId
    +changes List~FieldChange~
    +reason string
  }
  class FieldChange {
    +field string
    +from unknown
    +to unknown
    +redacted bool
  }
  EventBus ..> EmitOptions
  EventBus ..> DomainEvent : delivers
  DomainEvent *-- FieldChange
```

1. **Isolation:** one failing listener never stops the others or breaks the emitter. Errors are collected, reported through `onListenerError` and returned in the `EmitResult`. Tests can set `throwListenerErrors`.
2. `idempotencyKey` defaults to the event id. Consumers must be idempotent, because cross-process delivery (outbox → queue, built by the framework on this bus) is at-least-once.
3. `FieldChange.redacted` marks a change whose values were hidden (passwords, secrets).

### 3.4 Mechanism 5: the package.json `strutvane` block

Every package describes itself in its own `package.json`. A real example (inspector 0.2.1):

```json
{
  "strutvane": {
    "manifestVersion": 1,
    "id": "inspector",
    "displayName": "Inspector",
    "description": "See requests, queries, exceptions, jobs and notifications while you develop",
    "category": "developer-tools",
    "tags": ["debugging", "requests", "queries"],
    "kind": "package",
    "docs": "https://github.com/vishwajit-vm/strutvane-inspector#readme",
    "framework": "^0.5.0",
    "compat": "^0.5.0",
    "installer": "./dist/installer.mjs",
    "installs": {
      "config": ["config/inspector.ts"],
      "env": [{ "key": "INSPECTOR_ENABLED", "description": "…", "secret": false }],
      "migrations": ["create_inspector_entries_table"],
      "routes": [{ "method": "GET", "path": "/_strutvane/inspector/api/entries" }],
      "providers": ["@strutvane/inspector/provider"]
    }
  }
}
```

| Key | Read by | Meaning |
|---|---|---|
| `manifestVersion`, `id`, `displayName`, `description`, `category`, `tags`, `kind`, `docs` | the installer catalogue, `node strut` package lists | How the package is shown and grouped. `kind` is `package` or `design`. |
| `framework`, `compat` | `console/project/contributions.ts` → `checkCompat()` | The framework versions it works with. A third-party package **must** declare `compat`. |
| `installer` | `node strut add`, `install:<name>` | Module exporting the `Installer` (§2). |
| `commands` | every `node strut` run | Module exporting extra commands (`auth:*`, `search:*`, …). |
| `templates` | `node strut upgrade` | Templates for owned files. |
| `migrations` | `node strut migrate`, `migrate:status` | Folder holding `<dialect>/*.sql`. Passes the strict gate in §4.3. |
| `installs` | the catalogue and `doctor` | A declaration of what the installer adds: config files, env keys, migrations, routes, providers. |
| `allowConsole` | the synced CI lint | Exact files allowed to call `console.*` (CLI entry points). |

Which packages declare what (from each `package.json`, snapshot 2026-12-22):

| Package | `installer` | `commands` | `migrations` | `compat` |
|---|---|---|---|---|
| framework | — | yes | — (own migrator) | `^0.5.0` |
| auth | — | yes | `./migrations` | `^0.5.6` |
| social-login, redis, files, charts, log-viewer, search, health | yes (files: none declared) | search, health | — | `^0.3`–`^0.5` ranges |
| inspector, dashboards, observability, queue-dashboard | yes | dashboards | via `installs.migrations` | `^0.4`/`^0.5` |
| crisp, strata | — (designs) | — | — | `^0.5.0` |
| the 8 unreleased add-ons | yes | agent-tools | via `installs.migrations` | `^0.4.0` |

### 3.5 Mechanism 6: HTTP + manifest

- The manifest lives at `MANIFEST_PATH = '/.well-known/strutvane.json'` (`contracts/manifest.ts`), version `MANIFEST_VERSION = 1`, built by `http/app/manifest.ts` per actor.
- Screens from add-ons use `SCREENS_VERSION = 1` and `ScreenType` `'table-timeline' | 'widget-grid'` (open for more).

```mermaid
classDiagram
  %% The manifest the ui reads (contracts/manifest.ts). One ResourceDescriptor per model the actor may use.
  class ResourceDescriptor {
    +name string
    +path string
    +label string
    +pluralLabel string
    +titleField string
    +fields List~FieldDescriptor~
    +actions List~ActionDescriptor~
    +capabilities ResourceCapabilities
    +softDeletes bool
    +tenantScoped bool
    +audited bool
    +relations List~ResourceRelationDescriptor~
  }
  class FieldDescriptor {
    +name string
    +type FieldTypeName
    +label string
    +required bool
    +nullable bool
    +unique bool
    +readOnly bool
    +writeOnce bool
    +filterOperators List~FilterOperator~
    +sortable bool
    +searchable bool
    +enumValues List~string~
    +relation RelationDescriptor
    +widget string
  }
  class ResourceCapabilities {
    +list bool
    +view bool
    +create bool
    +update bool
    +delete bool
    +restore bool
    +export bool
  }
  class ActionDescriptor {
    +name string
    +label string
    +permission Permission
    +scope string
    +confirm bool
    +variant string
  }
  class RelationDescriptor {
    +kind string
    +target string
    +foreignKey string
  }
  class ResourceRelationDescriptor {
    +name string
    +kind manyToMany
    +label string
    +target string
    +titleField string
    +pivot PivotDescriptor
  }
  class PivotDescriptor {
    +path string
    +foreignKey string
    +relatedKey string
    +maxPerPage number
    +capabilities PivotCapabilities
  }
  ResourceDescriptor *-- FieldDescriptor
  ResourceDescriptor *-- ActionDescriptor
  ResourceDescriptor *-- ResourceCapabilities
  ResourceDescriptor *-- ResourceRelationDescriptor
  FieldDescriptor *-- RelationDescriptor
  ResourceRelationDescriptor *-- PivotDescriptor
```

1. `RelationDescriptor.kind` is `belongsTo`, `hasOne`, `hasMany` or `manyToMany`; `ActionDescriptor.scope` is `record` or `collection`; `variant` is `default`, `primary` or `danger`.
2. `manifest.build` handlers may remove or narrow `relations`, never add them. After the last handler the framework prunes relations whose target is gone ([RFC-0011](../../rfcs/0011-manifest-many-to-many.md)).

## 4. Flows in detail

### 4.1 Is this folder a project? (`console/project/boundary.ts`)

Before the CLI imports anything from a folder's `node_modules` or reads its `.env`, the folder must qualify:

```mermaid
flowchart TD
  %% The project boundary check, mirrored in the npx launcher (npx/src/launcher.ts).
  start(["node strut ... in folder D"]):::actor
  decl{"package.json declares the CLI<br/>or strutvane.config.ts exists?"}
  root{"D is a drive or file-system root,<br/>the OS temp folder itself,<br/>or above the home folder?"}
  posix{"POSIX?"}
  owner{"Owned by the current user?<br/>(or root inside the dev container)"}
  ok["Treat D as the project"]:::pkg
  no["Refuse: not a project"]:::ext
  start --> decl
  decl -- "no" --> no
  decl -- "yes" --> root
  root -- "yes" --> no
  root -- "no" --> posix
  posix -- "no (Windows)" --> ok
  posix -- "yes" --> owner
  owner -- "yes" --> ok
  owner -- "no" --> no

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. **Why:** a folder that anyone can write to (a temp folder, a drive root, an extracted archive) must never become "the project" for every folder below it, or a planted `node_modules` would run code.
2. Inside the Strutvane dev container (`STRUTVANE_IN_CONTAINER=1`) a root-owned bind mount is accepted, because Docker Desktop shows mounted folders as root-owned and the container has no other users.

### 4.2 Loading contributed commands (`console/project/plugin-commands.ts`, `contributions.ts`)

```mermaid
sequenceDiagram
  %% Every node strut run: built-in commands plus commands from installed packages.
  autonumber
  participant CLI as console main
  participant P as Project
  participant C as contributions.ts
  participant M as package module
  CLI->>P: read the app's package.json dependencies
  loop each dependency with a contributor name
    CLI->>C: checkCompat(pkg, cliVersion)
    alt incompatible or a plugin without compat
      C-->>CLI: PluginProblem kind incompatible, skip it
    else compatible
      CLI->>C: resolveContribution(pkg, commands)
      C->>C: realpath, then isInside(package folder) and isInNodeModules
      alt outside its folder
        C-->>CLI: unsafe_contribution, skip it
      else inside
        CLI->>M: importFile(path)
        M-->>CLI: exported commands
        CLI->>CLI: validate each command, else PluginProblem invalid-command
      end
    end
  end
  CLI->>CLI: mergeCommands(builtins, contributed): a plugin never replaces a real built-in
```

1. Only **direct** dependencies with a contributor name count: `@strutvane/*`, `strutvane-plugin-*`, `@scope/strutvane-plugin-*`.
2. **Best effort per package:** one broken plugin is reported and skipped; it never stops the built-in commands or the other plugins.
3. `mergeCommands()` lets a contributed command fill a built-in *placeholder*, but never replace a real built-in, so a plugin cannot hijack `node strut add` or `upgrade`. Between two plugins, the first by package name wins.
4. The module must resolve, after following symlinks, **inside the package's own folder** in `node_modules`. A manifest pointing at `../../../x.js`, an absolute path or a symlink out is refused with `unsafe_contribution`.

### 4.3 The stricter gate for package migrations (`console/project/package-migrations.ts`)

Contributed SQL runs as the **database owner role**, so it passes one more check than code:

```mermaid
flowchart TD
  %% Which packages may contribute SQL to node strut migrate.
  dep{"1. Direct dependency with a<br/>contributor name?"}
  en{"2. Enabled: strutvane.config.ts<br/>has a value import from it?"}
  cp{"3. Third-party: declares a<br/>satisfied compat range?"}
  ct{"4. Folder resolves inside the<br/>package folder in node_modules?"}
  use["Folder handed to migrate as<br/>PackageMigrationDir {package, dir}"]:::pkg
  ign["Ignored silently<br/>(doctor warns)"]:::planned
  stop7["Command stops: exit 7"]:::ext
  stopu["Command stops: unsafe_contribution"]:::ext
  dep -- "no" --> ign
  dep -- "yes" --> en
  en -- "no" --> ign
  en -- "yes" --> cp
  cp -- "no" --> stop7
  cp -- "yes" --> ct
  ct -- "no" --> stopu
  ct -- "yes" --> use

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. **Enabled** means `strutvane.config.ts` imports a value from the package, which is what `node strut add` writes when it registers the provider. Installing is not enough, and `import type` does not count. The check parses the file with `oxc-parser`, loaded only when needed.
2. The framework never scans `node_modules` itself. As defence in depth it re-checks with `realpath` that each dialect folder and `.sql` file stays inside the package folder.

### 4.4 An installer writing files: the devkit transaction (`devkit/transaction.ts`)

```mermaid
sequenceDiagram
  %% node strut add <pkg>: every file change is staged, then committed all at once.
  autonumber
  participant I as package installer
  participant S as staged fs
  participant T as commitTransaction
  participant St as .strutvane/staging/tx
  participant P as project files
  I->>S: write config/x.ts, edit .env and .env.example, add provider, add dependency
  S->>S: keep every change in memory (dry run stops here and prints a diff)
  S->>T: commit(operations)
  T->>T: refuse if an interrupted transaction exists (recover first)
  T->>St: stage: new content + backup of each original + journal.json (0600, folder 0700)
  loop each operation
    T->>P: rename staged file over its target (atomic per file) or delete
  end
  alt a step fails
    T->>P: restore the already-committed targets from their backups
  end
  T->>St: remove the staging folder
```

1. **Stage, then commit:** nothing in the project changes until every new content and backup is written.
2. **Rollback:** if a rename fails, the targets already replaced are restored.
3. **Crash safety:** if the process dies mid-commit, the journal survives. `recoverTransactions()` restores the old state on the next run, and new transactions refuse to start until it has.
4. **Hardening:** a replaced file keeps its permission bits (a `0600` `.env` stays `0600`); `.strutvane` and its staging folder must be real folders, not symlinks; recovery refuses journals owned by another user, paths that leave the project or touch `.git/` or `node_modules/`, and never deletes recursively.

### 4.5 Boot order across packages

```mermaid
sequenceDiagram
  %% Provider order and what each package does in register() and boot().
  autonumber
  participant App as Application
  participant FW as framework providers
  participant AU as auth provider
  participant AD as add-on providers
  participant AP as app providers
  App->>FW: register(): Logger, Hooks, Events, Database, Cache, Queue, Screens ...
  App->>AU: register(): bind PermissionProviderToken, TenantResolver
  App->>AD: register(): e.g. redis extends CacheDriverRegistry with redis
  App->>AP: register(): app bindings
  App->>FW: boot()
  App->>AU: boot(): hook http.onRequest (+ field-rule hooks for the project engine)
  App->>AD: boot(): routes, screens via ScreenRegistry.for(name), commands, listeners
  App->>AP: boot()
  App->>App: guards: PermissionProvider present outside local, every route checked
```

1. All `register()` calls run before any `boot()`: an add-on may resolve a token that a later provider binds.
2. A driver must be registered in `register()`, so the framework can resolve the configured store in its own `boot()`. A `config/cache.ts` store naming an unregistered driver stops boot with `unknown_cache_driver`, which suggests `node strut install:redis`.

## 5. Types and schemas

- **Problem** (`application/problem+json`): `type`, `title`, `status`, `detail?`, `instance?`, `code` (lowercase snake_case, stable), `traceId?`, `issues?` (the source of truth for validation), `fieldErrors?` (convenience map by dotted path like `lines.2.amount`), plus extra members as RFC 9457 allows.
- **Installer env entry** (`EnvVar`): `key`, `value?`, `secret?`, `comment?`. With `secret: true` a random secret is generated instead of `value`. Keys are written to `.env` with values and to `.env.example` with empty values, and `comment` goes above the key in both.
- **Package migration folder:** `<migrations>/<dialect>/<timestamp>_<name>.sql`, e.g. `migrations/postgres/…_strutvane_auth_identity.sql`. Files are idempotent.
- **Tables per package** are in each package's LLD. The cross-package rule: every tenant-scoped table has a tenant id column under RLS ([ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md)).

## 6. State machines

### 6.1 A devkit transaction

```mermaid
stateDiagram-v2
  %% devkit/transaction.ts
  [*] --> Staging : commit called
  Staging --> Refused : interrupted transaction found
  Staging --> Committing : backups and journal written
  Committing --> Done : every rename succeeded
  Committing --> RollingBack : a rename failed
  RollingBack --> RolledBack : targets restored
  Committing --> Interrupted : process died
  Interrupted --> Recovering : next run, recoverTransactions
  Recovering --> RolledBack : old state restored
  Done --> [*]
  RolledBack --> [*]
  Refused --> [*]
```

### 6.2 A package version, from branch to npm `latest`

```mermaid
stateDiagram-v2
  %% The release pipeline (strutvane-tooling canonical workflows, ADR-0016, ADR-0018).
  [*] --> Branch
  Branch --> PullRequest : push and open PR with a changeset
  PullRequest --> Branch : CI red, fix
  PullRequest --> Merged : CI green on Linux, Windows, macOS, reviews resolved
  Merged --> Versioned : version PR, changeset version
  Versioned --> Staged : release.yml publishes with OIDC and provenance
  Staged --> Live : maintainer approves with 2FA
  Staged --> Rejected : maintainer rejects
  Live --> Released : GitHub Release from the CHANGELOG
  Released --> [*]
```

1. `release.yml` only runs when the repo variable `RELEASE_ENABLED=true` is set.
2. A `409 version exists` from npm counts as a skip only when the tarball matches CI's build; otherwise it fails closed.

## 7. Errors that cross package boundaries

| Code / exit | Raised by | Meaning and fix |
|---|---|---|
| `unsafe_contribution` | `console/project/contributions.ts` | A package's `commands`, `installer`, `templates` or `migrations` path leaves its own folder. The package is broken or malicious; it is not run. |
| exit 7 (`MISSING_COMPAT` / `INCOMPATIBLE_PACKAGE`) | `checkCompat()` / `assertCompatible()` | The package's `strutvane.compat` range excludes this framework, or a third-party package declares none. Update one of them. |
| `unknown_token`, `circular_dependency`, `scope_required`, `already_resolved`, `disposed` | `core/container.ts` `ContainerError` | Container misuse; the message names the token. |
| `HookError` | `core/hooks.ts` | A hook handler threw; the request fails closed. The message names the hook and handler. |
| `unknown_cache_driver`, `duplicate_cache_driver` | framework cache | A configured driver is not registered, or two packages claim one name. |
| `database_unreachable`, `database_login_failed`, `database_permission_denied`, `database_not_configured` | framework database layer | The database cannot be reached or used; the message says what to check (and, for permissions, which GRANT to run). |
| `validation_failed` (422), `not_found` (404), `unauthenticated`, `forbidden` | framework, auth | The common request errors every package returns as Problems. |

## 8. Configuration resolution across packages

```mermaid
flowchart LR
  %% How one setting reaches a package at boot.
  envf[(".env<br/>this computer, never committed")]:::ext
  procenv[("process environment<br/>wins over .env")]:::ext
  cfg["config/*.ts<br/>env.string(...), env.optional(...) with defaults"]:::app
  repo["ConfigRepository<br/>validated at boot"]:::pkg
  prov["package provider<br/>reads its section"]:::pkg
  procenv --> cfg
  envf --> cfg
  cfg --> repo --> prov

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A package never reads `process.env` directly: it reads its own `config/<name>.ts` section through the config repository, so every key is declared, typed and defaulted in one place the developer owns.
2. The package's installer writes both the config file and the `.env` / `.env.example` keys, so the app works right after `node strut add`.
3. Missing or malformed keys stop boot with the key's name.

## 9. Extension points (what a third-party plugin may use)

| Want to… | Use | Mechanism |
|---|---|---|
| Add `node strut` commands | `strutvane.commands` in package.json, name `strutvane-plugin-*` | 5 |
| Install config, env keys, providers | `strutvane.installer` exporting an `Installer` | 5 |
| Add tables | `strutvane.migrations` folder (strict gate §4.3) | 5 |
| Change request handling | `http.onRequest` / `http.onResponse` hooks | 3 |
| Change what a record or manifest shows | `resource.serialize`, `manifest.build` hooks (narrow only) | 3 |
| Provide a service, driver or disk | bind or extend a token in `register()` | 2 |
| React to changes | listen to domain events | 4 |
| Add admin screens | `ScreenRegistryToken` → `for(name).add(...)` | 2 + 6 |

## 10. Tests and gates every repo shares

| Gate | Where | What it proves |
|---|---|---|
| `npm run ci` | each repo (synced scripts) | lint (Biome), typecheck (strict TS), tests with coverage 90/90/85/90, build |
| Tests 3× in a row | synced `ci.yml` | no flaky tests |
| Matrix | synced `ci.yml` | Linux, Windows and macOS on Node 24, `--unhandled-rejections=strict` |
| `npm audit --omit=dev --audit-level=high` | synced `ci.yml` | no high vulnerabilities in runtime dependencies |
| TruffleHog | synced `ci.yml` | no secrets in any commit of the PR (fake test values marked `trufflehog:ignore`) |
| Tarball checks, publint, attw | synced `ci.yml` | the published package contains the right files and types |
| No `console.` in `src/` | synced lint | packages log through the framework logger (except `allowConsole` files) |
| Real engines for SQL | framework, auth, add-ons | data logic tested against PostgreSQL, MySQL, MariaDB and SQLite, never mocks |

## 11. Limits and open items

- **Designs ↔ ui:** how design packages attach to `@strutvane/ui` is implemented in ui (`defineDesign`), but not yet written down as a connection in the integration map.
- **Hub docs lag the code** in places (the hub integration map still says `@strutvane/logs`, `/api/v1` and `sv` in some rows; the code uses `@strutvane/log-viewer`, `/api` and `node strut`). These files follow the code.
- **`cli.register` hook** is *(planned)*: today commands arrive only through `strutvane.commands`.
- **Archived repos** (contracts, core, devkit, cli) still exist read-only; their npm names are to be deprecated with a pointer to the framework subpaths.
