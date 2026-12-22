# skeleton (the app template): Low-Level Design

> **npm name:** none (not published) · **Version read:** 0.3.0 · **Code read from:** `main` (snapshot `snap/skeleton/`) · **Laravel equivalent:** `laravel/laravel` · **Status:** released through [create-strutvane](../create-strutvane/LLD.md)
>
> Overview: [HLD](HLD.md). Back to the [architecture index](../README.md).

## 1. Source layout

```text
strutvane-skeleton/
  skeleton.json                  # manifest: answers, placeholders, files, package rules, installer files
  src/manifest.ts                # read and validate the manifest, resolve answers, placeholder values
  src/render.ts                  # pure renderer: @strut blocks, placeholders, package.json rules
  scripts/render.ts              # CLI: render into a new folder
  INSTALLER.md                   # how create-strutvane takes it over (partly historical)
  test/                          # manifest, render, env, strut.js Docker mode, integration
  template/
    strut.js                     # the project CLI (see section 4.3)
    package.json                 # scripts and dependencies with {{APP_NAME}}
    .npmrc                       # npm supply-chain guards
    .gitignore                   # keeps secrets, docker/ and runtime files out
    .gitattributes               # LF line endings
    .editorconfig                # whitespace rules
    .env.example                 # every key, no secrets
    README.md                    # the new app's readme
    tsconfig.json                # strict TypeScript for the app
    vite.config.ts               # UI build: root resources/ui, output dist/web
    bootstrap/app.ts             # builds the Application
    bootstrap/providers.ts       # ordered provider list
    bootstrap/cache/.gitignore   # keeps the folder
    app/http/controllers/health.controller.ts   # GET /api/health
    app/http/controllers/welcome.controller.ts  # GET / for API-only apps
    app/http/middleware/.gitkeep                # your middleware
    app/http/requests/.gitkeep                  # your form requests
    app/mail/auth-mailer.ts      # where auth mail goes
    app/models/user.ts           # User model
    app/policies/user.policy.ts  # UserPolicy
    app/providers/app.provider.ts            # your services
    app/providers/auth-mail.provider.ts      # binds AuthMailerToken
    config/app.ts                # application
    config/auth.ts               # sign-in features and roles (answers file)
    config/cache.ts              # cache stores
    config/database.ts           # connections and migrations
    config/filesystems.ts        # disks
    config/index.ts              # registry of config files
    config/logging.ts            # log channels
    config/session.ts            # sessions
    config/tenancy.ts            # teams switch (answers file)
    config/ui.ts                 # design, appearance, languages
    database/migrations/0001_01_01_000000_create_users_table.ts   # users
    database/seeders/database.seeder.ts      # runs other seeders (marker block)
    database/seeders/user.seeder.ts          # 5 sample users
    database/factories/user.factory.ts       # fake users
    database/.gitignore          # ignores SQLite files
    public/robots.txt            # static file
    resources/ui/index.html      # page shell
    resources/ui/main.tsx        # StrutvaneApp entry
    resources/ui/theme.css       # your overrides
    resources/ui/tsconfig.json   # UI TypeScript settings
    routes/api.ts                # /api routes
    routes/web.ts                # browser routes
    storage/**/.gitignore        # keeps empty runtime folders
    tests/feature/health.test.ts             # boots the app
    tests/unit/health.controller.test.ts     # unit test
    tests/support/test-database.ts           # migrates the test database
    tests/support/test-database-guard.ts     # refuses non-test databases
    .strutvane/resources.json, schema.json   # generated model data
    .strutvane/sql/*.sql                     # generated SQL for four engines
    .strutvane/types/models.d.ts             # generated types
```

## 2. Public API

No npm exports. The "API" is what the installer imports from the vendored copy:

| Export | File | Signature |
|---|---|---|
| `loadManifest` | `src/manifest.ts` | `(file: string) => Manifest` |
| `validateManifest` | `src/manifest.ts` | `(value: unknown) => Manifest` |
| `resolveAnswers` | `src/manifest.ts` | `(manifest, given?) => Answers` |
| `holds` | `src/manifest.ts` | `(condition, answers) => boolean` |
| `placeholderValues` | `src/manifest.ts` | `(manifest, answers) => Record<string, string>` |
| `snake` | `src/manifest.ts` | `(value: string) => string` |
| `renderSkeleton` | `src/render.ts` | `({ root, manifest, answers, read? }) => RenderedFile[]` |
| `applyBlocks` | `src/render.ts` | `(text, answers, file) => string` |
| `fillPlaceholders` | `src/render.ts` | `(text, values, file) => string` |
| `ManifestError` | `src/manifest.ts` | error with a `code` and all `problems` |

Constants: `PLACEHOLDER_NAME`, `SAFE_VALUE`, `PLACEHOLDER`.

## 3. Module by module

### 3.1 The manifest

```mermaid
%% The manifest data model.
classDiagram
  class Manifest {
    +version number
    +framework string
    +templateDir string
    +answers Map~string, AnswerSpec~
    +placeholders Map~string, PlaceholderSpec~
    +files List~FileSpec~
    +packageJson PackageRules
    +installerFiles List~InstallerFile~
  }
  class AnswerSpec {
    +type string
    +values List~string~
    +pattern string
    +default string
    +installerOption string
  }
  class PlaceholderSpec {
    +from string
    +map Map~string, string~
    +transform string
  }
  class FileSpec {
    +path string
    +mode string
    +when Condition
    +generator string
    +note string
  }
  class PackageRule {
    +name string
    +value string
    +when Condition
  }
  Manifest *-- AnswerSpec
  Manifest *-- PlaceholderSpec
  Manifest *-- FileSpec
  Manifest *-- PackageRule
```

1. `type` is `enum`, `boolean` or `string`. `values` belongs to enum, `pattern` to string.
2. `mode` is `copy`, `template` or `answers`.
3. A condition looks like `ui not none` or `design is crisp`; several answers must all hold.

Answers and defaults:

| Answer | Type | Values or rule | Default |
|---|---|---|---|
| `name` | string | `[a-z0-9][a-z0-9._-]{0,213}` | `my-app` |
| `ui` | enum | admin, blank, none | admin |
| `design` | enum | crisp, vivid | crisp |
| `auth` | enum | email, magic-link, none | email |
| `teams` | boolean | true, false | false |
| `database` | enum | mysql, postgres, sqlite | mysql |
| `docker` | boolean | true, false | false |
| `testing` | enum | vitest, vitest-playwright, none | vitest |
| `locale`, `timezone`, `currency` | string | patterns | en, UTC, USD |

Placeholders: `APP_NAME`, `APP_SLUG` (snake case), `APP_LOCALE`, `APP_TIMEZONE`, `APP_CURRENCY`, `DB_CONNECTION` (postgres maps to `pgsql`), `DB_HOST` (`db` in Docker mode), `DB_PORT`, `DB_USERNAME`, `DESIGN`, `DESIGN_PACKAGE`.

`validateManifest` checks: version 1, safe relative paths without `..`, unknown answers in conditions, impossible condition values, placeholder maps covering every option, duplicate files, and installer files that are not also template files. It reports **all** problems together.

### 3.2 The renderer

| Function | Rule |
|---|---|
| `applyBlocks` | a whole comment line `@strut:if <answer> is or not <values>` up to `@strut:endif`; blocks nest; a marker inside a line is an error |
| `fillPlaceholders` | every `{{NAME}}` must be in the manifest, else an error |
| `applyPackageRules` | dependencies and devDependencies are replaced by the rules and sorted; scripts keep template order |
| `renderSkeleton` | files whose condition holds, sorted by path |

Safety: placeholder values must match `SAFE_VALUE` (no quotes, spaces, `<`, `$` or newlines), so they are safe in JSON, TypeScript, HTML, CSS and `.env` without escaping.

### 3.3 `bootstrap/app.ts`

```mermaid
%% The Application builder chain.
flowchart LR
  c["Application.configure<br/>basePath"]:::app
  cfg["withConfig(config)"]:::app
  prov["withProviders(providers)"]:::app
  rt["withRouting<br/>web, api, apiPrefix /api, health /up"]:::app
  mw["withMiddleware<br/>(hooks for CSRF)"]:::app
  ex["withExceptions"]:::app
  cr["create()"]:::app
  c --> cfg --> prov --> rt --> mw --> ex --> cr
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The default export is the built app; every `node strut` command loads it.
2. `/up` answers GET and HEAD, also during maintenance.
3. To version the API, change `apiPrefix` here and in `config/api.ts` together.

`bootstrap/providers.ts`: `AppServiceProvider`, then (with sign-in) `AuthMailServiceProvider`, then the default export of `@strutvane/auth/provider`. There is no auto-discovery.

### 3.4 Application classes

```mermaid
%% Classes in app/.
classDiagram
  class User {
    +fillable name, email
    +hidden password, remember_token
  }
  class UserPolicy {
    +view(actor AuthUser, user User) boolean
  }
  class AppServiceProvider {
    +register(app) void
    +boot(app) void
  }
  class AuthMailServiceProvider {
    +register(app) void
  }
  class HealthController {
    +__invoke(ctx HttpContext) Response
  }
  class WelcomeController {
    +__invoke(ctx HttpContext) Response
  }
  UserPolicy ..> User : guards
```

1. `UserPolicy.view` allows only when the actor's id equals the user's id.
2. `WelcomeController` escapes the app name before writing HTML.
3. `AuthMailServiceProvider` binds `AuthMailerToken` with a mailer from `app/mail/auth-mailer.ts`, using `MailManagerToken` when present and `LoggerToken` for warnings.

`createAuthMailer(options)` chooses: the framework mailer if it has a real transport; else in a local environment append to `storage/logs/mail.log` (mode `0600`); else warn once and throw `AuthMailNotConfiguredError` when mail is sent. `authMailContent(mail)` builds subject and text for each mail type.

### 3.5 Tests in the app

`tests/support/test-database.ts` → `migrateTestDatabase()` applies pending migrations to `DB_TEST_DATABASE`. It rebuilds from scratch when a run was cut off, a migration that already ran changed, or old rows block a new column. `test-database-guard.ts` refuses if the test database is empty, equals `DB_DATABASE`, is not named like a test database, or a URL would point elsewhere; it asks the server which database was really reached. It waits for another migrator up to 110 s (`LOCK_TIMEOUT_MS`).

## 4. Flows in detail

### 4.1 Rendering

```mermaid
%% renderSkeleton, function by function.
sequenceDiagram
  autonumber
  participant C as Caller
  participant R as renderSkeleton
  participant P as placeholderValues
  participant B as applyBlocks
  participant F as fillPlaceholders
  participant K as applyPackageRules
  C->>R: root, manifest, answers
  R->>P: compute values
  loop files with a true condition
    alt mode template
      R->>B: apply blocks
      R->>F: fill placeholders
      opt package.json
        R->>K: apply dependency rules
      end
    else copy or answers
      R->>R: keep text
    end
  end
  R-->>C: files sorted by path
```

1. and 2. Values are computed once; an unsafe value stops rendering.
3. to 7. Only template files are processed.
8. `answers` files keep the Recommended rendering; the installer overwrites them.

### 4.2 `config/auth.ts` shape

`features`: `password`, `emailLink` (false), `registration` (false), `emailVerification`, `passwordReset`, `passwordConfirmation`, `twoFactor`, `passkeys` (false), `apiTokens`, `teams` (false), `impersonation` (false). `passwords.rejectCommon` is true. `roles`: `admin` (global, all patterns plus user rights) and `member` (global, view and create, update and delete own). `wildcardExclude` lists identity, token, role and audit records so `*` never reaches them. `newModelDefaults: 'inherit-role-patterns'`, `defaultRoles: []`.

### 4.3 `strut.js`

The entry reads `argv`; `help` and no command mean `list`.

```mermaid
%% How strut.js dispatches a command.
flowchart TB
  a["node strut cmd"]:::actor
  s{"cmd is setup?"}:::app
  setup["setup(): saved installer command,<br/>or npm pack + npm exec"]:::app
  d{"Docker mode and<br/>not in container?"}:::app
  svc["services:* and db:shell<br/>handled on the host"]:::app
  fwd["docker compose exec app<br/>node strut cmd"]:::ext
  pt{"npm, npx, node, shell?"}:::app
  here["runHere"]:::app
  fwk["run the framework program<br/>(node_modules bin strutvane)"]:::pkg
  a --> s
  s -- "yes" --> setup
  s -- "no" --> d
  d -- "yes" --> svc
  d -- "yes, other command" --> fwd
  d -- "no" --> pt
  pt -- "yes" --> here
  pt -- "no" --> fwk
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `setup` always runs on this computer. It uses `.strutvane/local/setup.json`'s saved command when those files still exist. Otherwise it reads the version from `strutvane.json` (`createdWith`), downloads that exact tarball with `npm pack` (so the release-age exemption applies) and runs it with `--resume`.
2. Docker mode is `answers.docker` in `strutvane.json`, unless `.strutvane/local/env.json` overrides it for this computer.
3. Without Docker, `services:*` stops with a message.
4. Commands that are not handled here go to the framework program found from `node_modules/@strutvane/framework/package.json` `bin.strutvane` (refused if it has `..` or is absolute).

Commands handled by `strut.js` in Docker mode: `services:up [--adopt-moved]`, `services:down [--volumes]`, `services:status`, `services:logs [service]`, `services:destroy [--yes]`, `services:rename [--yes]`, `db:shell`, `npm`, `npx`, `node`, `shell`.

Key functions: `projectName`, `ownProject` (refuses containers of another folder), `checkCopied` (moved or copied folder), `confirmSharedName`, `ensureServices` (port checks and `compose up`), `setEnvValues` (locked, atomic `.env` edit), `execIn`, `envNamesToForward` (only the variables named by `--<word>-env` flags are copied), `destroyServices`, `renameProject` (copies volumes), `stopLeftoverServers` and `runServer` (a newer `dev` replaces the old server inside the container).

```mermaid
%% Protecting the Docker name of a project.
stateDiagram-v2
  [*] --> Checking
  Checking --> Own : containers belong to this folder
  Checking --> Foreign : folder exists elsewhere
  Checking --> Unknown : folder cannot be checked
  Checking --> Moved : old folder is gone
  Foreign --> Refused
  Unknown --> Refused : without adopt-moved
  Unknown --> Own : with adopt-moved
  Moved --> Own : user confirms or adopt-moved
  Moved --> Refused : otherwise
  Own --> [*]
  Refused --> [*]
```

1. A folder that still exists is never touched.
2. A drive that is not connected looks like a missing folder, so taking over is never automatic.

## 5. Types and schemas

- `RenderedFile`: `{ path, content }`, path relative with forward slashes.
- `ManifestErrorCode`: `invalid_manifest`, `invalid_answers`, `invalid_template`.
- Generated app data: `.strutvane/schema.json`, `resources.json`, `types/models.d.ts`, and `sql/migrations.<engine>.sql` and `sql/schema.<engine>.sql` for mariadb, mysql, postgres and sqlite. They come from the migrations (`node strut migrate` or `sync`) and are committed.

The users table is shown in the [HLD](HLD.md) §6.

## 6. State machines

The Docker name state machine is in §4.3. The test database has three situations: **ready** (only pending migrations applied), **broken** (rebuilt from scratch) and **unsafe** (refused). No other stateful object is in the skeleton.

## 7. Errors

| Code or class | Where | Meaning |
|---|---|---|
| `invalid_manifest` | `manifest.ts` | the manifest is wrong |
| `invalid_answers` | `manifest.ts` | unknown answer, bad value or unsafe placeholder |
| `invalid_template` | `render.ts` | unbalanced block, unknown placeholder |
| `AuthMailNotConfiguredError` | `app/mail/auth-mailer.ts` | no mail transport outside local |

The template defines no HTTP error codes of its own; errors come from the framework.

## 8. Configuration resolution

1. `.env` is loaded by the framework; real environment variables win over it.
2. Each `config/*.ts` reads values through typed readers (`env.string`, `env.integer`, `env.boolean`, `env.oneOf`, `env.url`, `env.optional`). A wrong value stops the boot with the key name.
3. Fallbacks in the file apply to a fresh clone without `.env`.
4. Secrets such as `DB_PASSWORD`, `DB_URL` and `LOG_SLACK_WEBHOOK_URL` are deliberately not in the config tree, which is cached by `config:cache`.

## 9. Extension points

| Extension | Where |
|---|---|
| Services | `app/providers/app.provider.ts` `register` and `boot` |
| Sidebar entries, events | `boot` (`app.navigation.add`) |
| Routes | `routes/web.ts`, `routes/api.ts` |
| Seeders | between the `strut:seeders` markers in `database.seeder.ts` |
| UI pages | `routes` array in `resources/ui/main.tsx` |
| Brand colours and fonts | `resources/ui/theme.css` |
| Disks, log channels, cache stores | the matching config file |
| Packages | `node strut add <name>` |

`strut.js` is meant to be editable: `npm run setup` never overwrites it.

## 10. Tests

| Test (in `test/`) | Checks |
|---|---|
| `manifest.test.ts`, `render.test.ts` | manifest rules, every answer combination |
| `env.test.ts`, `framework-env-keys.ts` | `.env.example` lists what the code reads, no secrets |
| `auth-config.test.ts`, `auth-mailer.test.ts`, `filesystems-config.test.ts` | config behaviour |
| `strut-docker.test.ts`, `strut-multi-project.test.ts`, `strut-setup.test.ts`, `no-docker.test.ts` | `strut.js` with a fake docker |
| `test-database-guard.test.ts` | refusals |
| `integration.test.ts` | renders an app, installs the real framework and auth (needs `STRUT_FRAMEWORK_TARBALL` and `STRUT_AUTH_TARBALL`), type-checks, migrates, seeds, tests, boots |

`npm run ci` is `biome check . && tsc --noEmit && vitest run`.

## 11. Limits and open items

- No Docker files are committed; the installer writes them.
- Sign-in, cache and queue tables are not in the template; setup adds them.
- `config/auth.ts` and `config/tenancy.ts` are written by installer generators, so template edits to them apply only to the Recommended rendering.
- The installer's vendored copy can lag this repository until re-vendored.
