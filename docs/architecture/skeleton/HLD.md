# skeleton (the app template): High-Level Design

> **npm name:** none (not published) · **Version read:** 0.3.0 · **Code read from:** `main` (snapshot `snap/skeleton/`) · **Laravel equivalent:** `laravel/laravel` · **Status:** released through [create-strutvane](../create-strutvane/HLD.md), which vendors it
>
> Function-level detail is in the [LLD](LLD.md). Back to the [architecture index](../README.md).

## 1. At a glance

The skeleton is the **application a new project starts as**. It has two parts:

- `template/`: a complete, working app for the default (Recommended) installer answers.
- `skeleton.json`: a manifest that says what changes for other answers, as **data only**. Nothing in it is executed.

| Question | Answer |
|---|---|
| Why a separate repo? | One tested source of the app layout. The installer only applies answers. |
| How is it used? | create-strutvane copies it at its own build time, pinned to a git commit |
| What does it depend on? | `@strutvane/framework` `^0.5.7`, `@strutvane/auth` `^0.5.4`, `@strutvane/ui` and a design `^0.5.0` |
| What does the developer get? | Owned code: every file is theirs to change |
| Is Docker here? | No. Docker files are written by the installer, never committed here (ADR-0006) |

## 2. Where it sits

```mermaid
%% The skeleton between the installer and the framework.
flowchart LR
  skel["skeleton<br/>template/ + skeleton.json"]:::pkg
  cs["create-strutvane"]:::pkg
  app["The developer's app"]:::app
  fw["framework"]:::pkg
  auth["auth"]:::pkg
  ui["ui + design package"]:::pkg
  dev(["Developer"]):::actor
  %% Vendoring is a file copy at build time, not one of the six package connections.
  skel -- "vendored copy (git blobs)" --> cs
  cs -- "renders with answers" --> app
  app -- "contracts (types): imports from framework subpaths" --> fw
  app -- "container tokens: AuthMailerToken, MailManagerToken, LoggerToken" --> auth
  app -- "HTTP + manifest: /.well-known/strutvane.json" --> ui
  dev -- "node strut ..." --> app
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The installer vendors the skeleton when it is built, then renders it for each new project.
2. The app imports the framework's public types and helpers (**contracts**).
3. The app binds services the auth add-on asks for (**container tokens**).
4. The React UI reads the server's manifest over HTTP (**HTTP + manifest**).
5. The developer runs everything through `node strut`.

## 3. Responsibilities and non-goals

| It does | It does not |
|---|---|
| Define the folder layout of a new app | Ask questions or generate secrets (the installer does) |
| Provide `strut.js`, the project command line | Ship Docker files |
| Provide typed config files, one user model, one policy, one migration, a seeder chain | Include auth tables (`node strut add auth` and setup copy them) |
| Provide `.env.example` with every key the code reads and no secrets | Include a `.env` |
| Declare, in `skeleton.json`, how answers change files | Run any code from the manifest |
| Prove the app boots (integration test) | Publish to npm |

## 4. Building blocks

```mermaid
%% The two halves of the skeleton repo and the pieces of a new app.
flowchart TB
  subgraph repo ["strutvane-skeleton repository"]
    man["skeleton.json<br/>answers, placeholders, files, rules"]:::pkg
    rdr["src/manifest.ts<br/>validate + resolve answers"]:::pkg
    ren["src/render.ts<br/>pure renderer"]:::pkg
    tpl["template/"]:::app
    cli["scripts/render.ts"]:::pkg
  end
  subgraph newapp ["A rendered app"]
    boot["bootstrap/"]:::app
    conf["config/"]:::app
    code["app/ + routes/ + database/"]:::app
    uix["resources/ui/"]:::app
    tool["strut.js"]:::app
    gen[".strutvane/<br/>generated types and SQL"]:::app
  end
  man --> rdr --> ren
  tpl --> ren
  cli --> ren
  ren --> boot
  ren --> conf
  ren --> code
  ren --> uix
  ren --> tool
  ren --> gen
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `manifest.ts` refuses a broken manifest and unknown answers.
2. `render.ts` is pure: same answers give the same files. No clock, randomness or secrets.
3. `.strutvane/` holds files generated from the migrations and committed, so a fresh clone type-checks.

### 4.1 The app at a glance

```text
my-app/
  strut.js            # node strut <command>: the project command line
  bootstrap/          # builds the Application, lists providers
  app/                # your code: controllers, models, policies, providers, mail
  config/             # typed settings, one file per topic
  database/           # migrations, seeders, factories
  routes/             # web.ts (pages) and api.ts (served under /api)
  resources/ui/       # React entry (only with a UI)
  storage/            # private and public files, framework cache and sessions, logs
  tests/              # Vitest unit and feature tests
  .strutvane/         # generated from migrations (committed), local/ (not committed)
  .env.example        # every key, no secrets
```

## 5. Key flows

### 5.1 Rendering for a set of answers

```mermaid
%% From answers to files.
sequenceDiagram
  autonumber
  participant I as Installer
  participant M as manifest.ts
  participant R as render.ts
  participant T as template files
  I->>M: loadManifest(skeleton.json)
  I->>M: resolveAnswers(given)
  M-->>I: complete answers or all problems
  I->>R: renderSkeleton(root, manifest, answers)
  R->>M: placeholderValues
  loop each file whose when holds
    R->>T: read
    R->>R: copy, or apply @strut blocks and placeholders
  end
  R-->>I: sorted list of path and content
  I->>I: overwrite the two answers files
```

1. and 2. The manifest is validated, then the answers. Unknown answers are refused, never defaulted.
3. to 5. A missing answer takes its default.
6. and 7. Files whose condition is false are left out. `package.json` then gets the dependency rules.
8. The installer replaces `config/auth.ts` and `config/tenancy.ts`, whose contents are too switch-heavy for template syntax.

### 5.2 The first boot of a new app

```mermaid
%% node strut dev in the generated app.
sequenceDiagram
  autonumber
  actor D as Developer
  participant S as strut.js
  participant F as framework CLI
  participant B as bootstrap/app.ts
  participant P as Providers
  D->>S: node strut dev
  S->>S: Docker mode or host mode
  S->>F: runs the framework strutvane program
  F->>B: load default export
  B->>B: configure, withConfig, withProviders, withRouting
  B->>P: register then boot
  P-->>F: app ready, API under /api, /up built in
```

1. to 3. `strut.js` does a few things itself and hands everything else to the framework.
4. and 5. `bootstrap/app.ts` is the one place that builds the Application.
6. and 7. Providers bind services, then use them. With sign-in, the mail provider is listed **before** the auth provider.

### 5.3 A request

```mermaid
%% A browser request with a UI and sign-in.
sequenceDiagram
  autonumber
  actor U as User
  participant A as App server
  participant UI as resources/ui
  participant API as routes/api.ts
  participant DB as database
  U->>A: GET /
  A-->>U: index.html and React bundle
  U->>UI: StrutvaneApp starts
  UI->>A: GET /.well-known/strutvane.json
  UI->>API: GET /api/... with session cookie
  API->>DB: model query with policy and tenant scope
  DB-->>API: rows
  API-->>UI: JSON
```

1. and 2. With a UI the server registers no `/` route: `/` belongs to the UI.
3. and 4. The UI reads the manifest to draw menus and screens.
5. to 8. API writes with a cookie need the CSRF token (the framework's middleware group).

## 6. Data it owns

One migration ships: `database/migrations/0001_01_01_000000_create_users_table.ts`.

```mermaid
%% The only table the skeleton creates itself.
erDiagram
  USERS {
    bigint id PK "identity or auto increment"
    varchar name "255, not null"
    varchar email UK "255, unique index users_email_unique"
    timestamptz email_verified_at "nullable (DATETIME(3) on MySQL)"
    varchar password "nullable"
    varchar remember_token "nullable, 100"
    timestamptz created_at "nullable"
    timestamptz updated_at "nullable"
  }
```

1. The table is `{ global: true }`: people are not team data, so it has no tenant column.
2. Types shown are PostgreSQL's (`id` is `BIGINT`); MySQL uses `BIGINT UNSIGNED` and `DATETIME(3)`. The generated SQL for each engine is in `.strutvane/sql/`.
3. Sign-in tables, cache tables and queue tables are added later (auth migrations, `cache:table`, `queue:table`).

## 7. Configuration

`config/index.ts` registers `app`, `auth` (with sign-in), `cache`, `database`, `filesystems`, `logging`, `session`, `tenancy` and `ui` (with a UI).

| File | Main `.env` keys | Defaults |
|---|---|---|
| `config/app.ts` | `APP_NAME`, `APP_ENV`, `APP_DEBUG`, `APP_URL`, `APP_PORT`, `TRUST_PROXY`, `APP_KEY`, `APP_PREVIOUS_KEYS`, `APP_LOCALE`, `APP_TIMEZONE`, `APP_CURRENCY` | env `production`, debug false, port 3000; `APP_KEY` has **no** default |
| `config/database.ts` | `DB_CONNECTION`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_SOCKET`, `DB_SSLMODE`, `DB_SSL_CA`, `DB_TEST_DATABASE`, `DB_MIGRATION_LOCK_TIMEOUT` | secrets are read only when a connection opens |
| `config/logging.ts` | `LOG_CHANNEL`, `LOG_STACK`, `LOG_LEVEL`, `LOG_FORMAT`, `LOG_PATH`, `LOG_MAX_FILE_SIZE`, `LOG_DAILY_DAYS`, `LOG_DEPRECATIONS_CHANNEL` | stack of daily, debug, 14 days |
| `config/cache.ts` | `CACHE_STORE` | `file` |
| `config/filesystems.ts` | `FILESYSTEM_DISK` | `local` |
| `config/session.ts` | `SESSION_DRIVER`, `SESSION_LIFETIME`, `SESSION_COOKIE` | file, 120 minutes |
| `config/tenancy.ts`, `auth.ts`, `ui.ts` | none (plain data, the CLI reads them too) | teams off, column `tenant_id` |

`.env.example` also lists `DB_*`, `REDIS_*`, `MAIL_*`, `QUEUE_CONNECTION` and `SERVER_*` keys read by the framework and add-ons.

## 8. Security

| Concern | What the template does |
|---|---|
| Missing app key | Boot stops; there is no fallback |
| Detailed errors in production | Off by default, and the framework refuses them in production |
| Forged proxy headers | `TRUST_PROXY` is 0 unless you say how many proxies you run |
| Authorization | `UserPolicy` allows only viewing your own record; a missing method refuses |
| Mass assignment | The `User` model lists `fillable`; `password` and `remember_token` are hidden |
| Session cookie | HttpOnly and SameSite=Lax; Secure and `__Host-` on https |
| Cross-site writes | CSRF on cookie requests; extra origins must be listed |
| Sign-up | `registration: false` |
| Fake users | The factory sets no password, so they can never sign in |
| Test data loss | `tests/support/test-database-guard.ts` refuses anything not named as a test database |
| Supply chain | `.npmrc` blocks install scripts, git dependencies and too-new releases |
| Git | `.gitignore` excludes every `.env*` (except the example) and `docker/` |

## 9. Failure handling

| Failure | Behaviour |
|---|---|
| Bad env value (`APP_DEBUG=yes`) | Boot stops and names the key |
| Config file not listed in `config/index.ts` | It is never loaded; auth stops the boot if `config/auth.ts` exists but is not registered |
| No mail transport in production | Sign-in mail throws `AuthMailNotConfiguredError` instead of dropping mail |
| No mail transport locally | Mail is appended to `storage/logs/mail.log` |
| Docker containers belong to another folder | `strut.js` refuses, so another project is untouched |
| Port taken | `strut.js` moves to a free port and saves it |
| Half-migrated test database | The test helper rebuilds it, only if it is clearly a test database |

## 10. Install and enable

The skeleton is not installed by a command. `npm create strutvane` renders it. Later packages are added with `node strut add <name>`, which adds providers to `bootstrap/providers.ts` and files into `config/` and `database/`. To try it by hand:

```bash
node scripts/render.ts .work/demo name=demo database=sqlite ui=none auth=none
```

## 11. Decisions and references

- [Blueprint §3.1](../../18-v2-blueprint.md): the app layout
- [ADR-0006](../../adr/0006-docker-local-only.md), [ADR-0021](../../adr/0021-generated-apps-may-commit-production-docker-files.md)
- [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md), [ADR-0022](../../adr/0022-laravel-style-log-channels.md)
- [create-strutvane](../create-strutvane/HLD.md), [framework](../framework/HLD.md), [auth](../auth/HLD.md), [ui](../ui/HLD.md)

Where the docs differ from the code: `INSTALLER.md` describes the switch of the installer to this skeleton as future work and lists problems of inline templates that no longer exist. It also says the framework has no database cache store, while `config/cache.ts` here has one.
