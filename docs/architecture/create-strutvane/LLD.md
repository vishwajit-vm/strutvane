# create-strutvane: Low-Level Design

> **npm name:** `create-strutvane` · **Version read:** 0.5.5 · **Code read from:** `main` (snapshot `snap/create-strutvane/`) · **Laravel equivalent:** `laravel/installer` · **Status:** released
>
> Read the overview first: [HLD](HLD.md). Back to the [architecture index](../README.md).

## 1. Source layout

```text
create-strutvane/
  package.json                 # npm metadata; bin and exports
  src/
    cli.ts                     # the executable: wires real terminal, disk, programs, clock into main()
    index.ts                   # programmatic entry: main, checkNodeVersion, MINIMUM_NODE, EXIT, VERSION
    main.ts                    # the whole flow: parse, ask, render, write, run steps, finish, resume
    args.ts                    # strict command line: flags from the question registry, help text
    swallowed-flags.ts         # detects flags npm kept for itself when "--" was forgotten
    question-registry.ts       # every question: flag, default, when, ask, packages, availability
    questions.ts               # the engine: ask missing, review screen, change one answer
    options.ts                 # types, DEFAULTS, resolveOptions (all cross-checks), URL parsing
    catalogue.ts               # untrusted catalogue.json reader, "offered" rules, follow-ups
    catalogue/secret-words.ts  # refuses catalogue questions that ask for secrets
    catalogue/text.ts          # display-text safety for catalogue strings
    data/catalogue.json        # snapshot of the hub catalogue (49 entries)
    add-ons.ts                 # which "node strut add" commands the migrate step runs
    version.ts                 # VERSION, core ranges, minimum versions, pins, DIST_TAG
    semver-range.ts            # tiny range checker (^, ~, >=) for compatibility
    names.ts                   # SQL identifiers, test database, Compose name, PostgreSQL roles
    validate-name.ts           # npm and Windows safe project names, suggestion
    project-target.ts          # "." handling, shell-safe "cd" words
    env-file.ts                # .env parse, quote, set, comment out; secret and password generators
    ports.ts                   # isPortFree, pickFreePort
    spawn.ts                   # no-shell child processes, PATH resolution, logging, redaction
    npm-cli.ts                 # finds npm-cli.js next to node (never npm.cmd)
    docker-info.ts             # docker info arguments, Windows-containers check
    prompter.ts                # prompt interface and CancelledError
    clack-prompter.ts          # @clack/prompts implementation
    reporter.ts                # spinners or plain lines
    printable.ts               # strips terminal escapes from outside text
    package-root.ts            # locates the installed package folder
    write-files.ts             # all-or-nothing writer with rollback
    setup-state.ts             # setup.json and strutvane.json loading and validation
    finish.ts                  # "Ready" and "not finished" boxes, equivalent command
    exit-codes.ts              # EXIT
    skeleton/app.ts            # renders the vendored skeleton, runs "answers" generators
    skeleton/vendor-record.ts  # vendored file list, stored names (_gitignore, _npmrc), blob ids
    templates/project.ts       # the complete file list of a new app
    templates/env.ts           # .env sections and rendering of .env and .env.example
    templates/app-files.ts     # answer configs, admin seeder, vitest config, auth and tenancy config
    templates/auth-roles.ts    # role presets and the wildcard exclude list
    templates/compose.ts       # docker/compose.yaml and database init scripts
    templates/workflow-files.ts# CI, editor, dev container, Dockerfile, deploy recipe
    steps/types.ts             # Step, StepContext, StepOutcome, failed()
    steps/runner.ts            # the step engine, recovery loop, ordering
    steps/recovery.ts          # recovery menu per failure kind
    steps/secrets.ts           # APP_KEY and database passwords into .env
    steps/ports.ts             # move busy ports before start
    steps/database.ts          # Docker containers, SQLite file, or your own server
    steps/compose.ts           # docker compose argument builder and exec
    steps/docker-leftovers.ts  # other-project data detection before first "up"
    steps/own-server-check.ts  # reads strut --json output, classifies database errors, SQL hints
    steps/database-rights.ts   # permission failures and the RLS role warning
    steps/sqlite-fallback.ts   # switch to SQLite, or to your own server
    steps/install.ts           # npm ci or install, allowlisted rebuild
    steps/installed-versions.ts# refuses stale core packages
    steps/migrate.ts           # add-ons, auth migration, cache/queue tables, migrate --seed
    steps/git.ts               # guarded first commit
    steps/command-failure.ts   # names a failed strut command by its cause
    steps/env-io.ts            # read and write .env inside the project
  scripts/vendor-skeleton.ts   # copies the skeleton at a pinned git ref into skeleton/
  skeleton/                    # vendored skeleton (template, skeleton.json, renderer) + vendor.json
```

## 2. Public API

The package is mainly a program. It exports a small programmatic surface from `src/index.ts`:

| Export | Signature | Meaning |
|---|---|---|
| `main` | `main(environment: InstallerEnvironment): Promise<ExitCode>` | Runs the installer; never calls `process.exit` |
| `InstallerEnvironment` | interface | Every outside effect (argv, cwd, env, prompter, reporter, spawn, ports, clock, secrets) |
| `checkNodeVersion` | `(version: string): string or undefined` | A friendly message when Node is older than 24.3 |
| `MINIMUM_NODE` | `{ major: 24, minor: 3 }` | The floor |
| `EXIT` | `{ ok: 0, failed: 1, incomplete: 2, cancelled: 130 }` | Exit codes |
| `ExitCode` | type | One of the values of `EXIT` |
| `VERSION` | `string` | The package.json version |

### 2.1 Command line

| Command | Meaning |
|---|---|
| `create-strutvane [name]` | Create a project (default command) |
| `--resume <dir>` | Continue setup; used by `node strut setup` |
| `--help`, `-h` | Help, built from the registry |
| `--version`, `-v` | Version |
| `--yes`, `-y` | Take every default |
| `--dev`, `--no-dev` | Start the dev server at the end or not |
| `--preview-catalogue` | Developer flag: offer unreleased packages |
| `--auth`, `--ci` | Old names of `--sign-in` and `--ci-workflow`; accepted with a notice |

All question flags are listed in the [HLD](HLD.md) §4.1. Booleans also take `--no-<name>`. A repeated single-value flag with two different values is an error. Unknown flags suggest the closest name (edit distance 2 or less).

## 3. Module by module

### 3.1 The environment and `main()`

```mermaid
%% The injected environment: tests replace every member.
classDiagram
  class InstallerEnvironment {
    +argv List~string~
    +cwd string
    +env ProcessEnv
    +interactiveTerminal boolean
    +prompter Prompter
    +spawn Spawner
    +isPortFree PortProbe
    +npmCli() string
    +generateSecret() string
    +generatePassword() string
    +now() Date
  }
  class Prompter {
    +select(spec) Promise
    +confirm(spec) Promise
    +multiselect(spec) Promise
    +password(spec) Promise
    +info(text) void
    +note(title, lines) void
  }
  class Reporter {
    +intro(text) void
    +step(title) Progress
    +warn(text) void
    +error(text) void
    +box(title, lines) void
    +outro(text) void
  }
  class Spawner {
    +run(spec) Promise~CommandResult~
  }
  InstallerEnvironment --> Prompter : uses
  InstallerEnvironment --> Reporter : builds
  InstallerEnvironment --> Spawner : uses
```

1. `clack-prompter.ts` implements `Prompter` for real terminals; `reporter.ts` has `clackReporter` and `plainReporter`.
2. `Spawner` is a function type; `nodeSpawner` in `spawn.ts` is the real one.

Important functions in `main.ts`:

| Function | Does |
|---|---|
| `main()` | parse, notices, help/version, Node check, then `create` or `resume` |
| `parse()` | command line errors; checks npm-swallowed flags first |
| `isInteractive()` | terminal, not `--yes`, not `CI` |
| `create()` | the create flow |
| `checkGivenAnswers()` | rejects bad flag combinations and used folders before any question |
| `checkConnectionSecrets()` | parses a database URL; refuses an empty password for a remote server |
| `secretsFromEnvironment()` | fills secret questions from their variables |
| `writeFiles()` | renders, adds `setup.json` and the leftover marker, writes |
| `restoreLocalFiles()` | on resume, writes missing `.env` and `docker/` files only |
| `recheckSecrets()` | resets the secrets step if `.env` has weak or missing secrets |
| `typedAdminPasswordForResume()` | asks again for a typed password if the admin is not created yet |
| `setUp()` | builds the `StepContext` and calls `runSteps` |
| `finish()` | summary box, optional `npm run dev`, exit code |

### 3.2 The question registry

```mermaid
%% The question interface that args, help, review and packages all read.
classDiagram
  class Question {
    +id AnswerKey
    +row number
    +group QuestionGroup
    +recommended boolean
    +alwaysAsk boolean
    +flag FlagSpec
    +secretEnv string
    +when(answers) boolean
    +visible(answers) boolean
    +answered(answers) boolean
    +ask(prompter, answers, context) Promise~Answers~
    +read(raw, problems) Answers
    +describe(answers) string
    +flagWords(answers) List~string~
    +packages(answers) List~string~
    +settle(answers) Answers
    +tidy(answers) Answers
    +availabilityProblem(answers) string
  }
  class FlagSpec {
    +name string
    +type string
    +usage string
    +help string
    +multiple boolean
    +defaultLabel string
  }
  Question --> FlagSpec : has
```

1. The factories in `question-registry.ts` (`select`, a yes/no factory, a list factory, a text factory) build each question, so behaviour is uniform.
2. `flag` is absent only for secrets, which have `secretEnv` instead.
3. `when` says the question applies; `visible` also requires a real choice after unreleased packages are removed.

Exported helpers: `QUESTIONS`, `QUESTION_GROUPS`, `questionFor()`, `projectPackages()` (framework first, then the others sorted), `availabilityProblems()`, `settleAnswers()`, `unavailableReason()`, `isOfferedFeature()`.

`questions.ts`:

| Function | Does |
|---|---|
| `askMissing()` | loops until no question applies; a later answer can switch an earlier one on (teams then SSO) |
| `pruneAnswers()` | drops answers that no longer apply |
| `reviewLines()` | folder, grouped answers, teams note |
| `review()` | Create, Change, Cancel loop |

### 3.3 Options

`resolveOptions(answers, cwd, catalogue)` collects **every** problem and throws one `OptionsError`. Examples of rules it enforces:

| Rule | Message idea |
|---|---|
| API-only projects have no UI | `--ui`, `--design`, `--appearance`, `--pwa`, `--live-updates`, `--ui-languages` are refused |
| Teams need sign-in | refuses `--teams` with `--sign-in none` |
| Connection details only without Docker and not SQLite | refuses `--db-*` |
| `--db-ssl-ca` only with `verify-ca` or `verify-full` | refused otherwise |
| CI workflow needs git | refuses `--ci-workflow` with `--no-git` |
| AI provider needs AI | refuses `--ai-provider` alone |
| Database password must fit `.env` | no line breaks; not all three quote kinds |
| Project name | npm and Windows safe (`validateProjectName`) |

`parseDatabaseUrl()` accepts `mysql://`, `mariadb://`, `postgres://`, `postgresql://`, needs a host, database and user, and reads `sslmode` or `ssl-mode`.

### 3.4 Rendering the project

`templates/project.ts` → `renderProject(options, typed, settings)`:

```mermaid
%% How the file list of a new app is built.
flowchart TB
  opt["ProjectOptions"]:::pkg
  skelR["renderSkeletonApp<br/>(skeleton/app.ts)"]:::pkg
  gens["answers generators<br/>configAuth, tenancyConfig"]:::pkg
  envs["buildEnvSections +<br/>renderEnvFiles"]:::pkg
  deps["appDependencies<br/>core ranges + catalogue ranges + driver"]:::pkg
  fin["finishSkeletonFile<br/>package.json, README, ui.ts, seeder, strut.js +x"]:::pkg
  extra["strutvane.json, AGENTS.md,<br/>installerAppFiles, workflowFiles, dockerFiles"]:::pkg
  out["sorted file list<br/>(duplicate paths throw)"]:::app
  opt --> skelR
  skelR --> gens
  skelR --> envs
  opt --> deps
  skelR --> fin
  envs --> fin
  deps --> fin
  fin --> out
  extra --> out
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `renderSkeletonApp` maps options to the skeleton's answers (`skeletonAnswers`) and calls the **same renderer the skeleton tests** (`skeleton/src/render.ts`).
2. Files with mode `answers` are replaced by the named generator. A missing generator throws with "vendor a matching skeleton".
3. `.env.example` comes from the skeleton plus appended keys; `.env` gets machine values.
4. `package.json` gets the merged dependencies and `allowScripts` (`fsevents: false` refused, then the template's own entries).
5. Absorbed packages (`core`, `contracts`, `cli`, `devkit`, `logs`) throw if anything would install them.
6. With `STRUT_LOCAL_PACKAGES`, `@strutvane/*` dependencies become `file:` paths under `.strutvane/local/packages`.

`skeletonApiPrefix()` reads `apiPrefix:` from non-comment lines of `bootstrap/app.ts` (default `/api`) so `config/api.ts` and `AGENTS.md` agree.

### 3.5 Writing files

`write-files.ts`:

| Function | Behaviour |
|---|---|
| `targetProblem()` | the folder may be missing, empty, or contain only `.git` |
| `writeProjectFiles()` | creates with flag `wx` (never overwrite); `.env*` except example at mode `0600`, `strut.js` at `0755` |
| `rollBack()` | removes the new folder, or only the new entries of an existing folder |
| `writeLocalFiles()` | writes missing local files on resume |

### 3.6 Setup state

```mermaid
%% The setup state saved in .strutvane/local/setup.json.
classDiagram
  class SetupState {
    +version number
    +resumeWith List~string~
    +options StoredOptions
    +steps Map~StepId, StepRecord~
  }
  class StepRecord {
    +status StepStatus
    +at string
    +note string
  }
  SetupState *-- StepRecord
```

1. `StepId` is one of `files`, `secrets`, `ports`, `database`, `install`, `migrate`, `git`.
2. `StepStatus` is `pending`, `done`, `failed` or `skipped`. `at` and `note` are optional.
3. `saveState` writes a temporary file and renames it, so a crash cannot leave half a file.
4. `loadState` re-validates options with `resolveOptions`; with no `setup.json` it builds state from `strutvane.json` (`files` done, the rest pending, empty `resumeWith`). A damaged file throws `SetupStateError` with the fix.

### 3.7 The step engine

```mermaid
%% What a step is.
classDiagram
  class Step {
    +id StepId
    +title string
    +needs(options) List~StepId~
    +applies(options) boolean
    +everyRun(options) boolean
    +stillDone(context) Promise~string~
    +run(context) Promise~StepOutcome~
  }
  class StepContext {
    +directory string
    +options ProjectOptions
    +spawn Spawner
    +dockerCommand string
    +logFile string
    +prompter Prompter
    +typedAdminPassword string
    +hostUser HostUser
  }
  class StepOutcome {
    +status string
    +message string
    +showOnce ShowOnce
    +failure StepFailure
  }
  Step ..> StepContext : receives
  Step ..> StepOutcome : returns
```

1. `everyRun` and `stillDone` are optional.
2. `StepOutcome` is `done`, `skipped` or `failed`.

`steps/runner.ts` → `runSteps()` algorithm:

1. Mark steps that do not apply as `done` ("not chosen").
2. Make up to two passes. In pass one, a `done` step with `stillDone` is checked; `everyRun` steps run again.
3. A step whose `needs` are not done is recorded `pending` ("waiting for ...").
4. `runOne` loops: run, report, record. Exceptions become `command-failed`.
5. On failure without a recoverer, record `failed` and stop.
6. With a recoverer: `retry`, `sqlite` (`switchToSqlite`), `own-server` or `edit-connection` (`useOwnServer`; if `install` is not done the step is requeued for the second pass), `skip` or `stop`.
7. The same error twice adds a warning with the log path and `node strut doctor`.
8. `summarise` returns unfinished steps and one-time values.

### 3.8 Recovery menu

| Failure kind | Choices, in order |
|---|---|
| `docker-missing`, `docker-stopped` | own server, start Docker, SQLite, retry, skip, stop |
| `database-connection` | edit connection, retry, skip, stop |
| all others | retry, skip, stop (skip first after a repeat) |

`start-docker` prints install or start instructions, asks "Is Docker running now?", then retries.

## 4. Flows in detail

### 4.1 Secrets (`steps/secrets.ts`)

```mermaid
%% How secrets are generated and kept private.
sequenceDiagram
  autonumber
  participant R as runner
  participant S as secretsStep
  participant E as .env
  R->>S: run(context)
  S->>E: readEnvFile
  S->>S: secretsNeedingValues(text, options)
  loop each missing key
    S->>S: generateSecret() (random bytes)
    S->>S: setEnvValue
  end
  S->>E: writeEnvFile and chmod 600 (not on Windows)
  S-->>R: done with the key names only
```

1. and 2. The `.env` written at creation has empty secret values.
3. A secret is missing when empty, or when `APP_KEY` is shorter than 43 characters.
4. and 5. Values are random; names only are printed.
6. The file becomes owner-only on POSIX.

Keys marked secret: `APP_KEY`, and in Docker mode `DB_PASSWORD`, `DB_ROOT_PASSWORD` and (PostgreSQL) `DB_MIGRATION_PASSWORD`.

### 4.2 Ports (`steps/ports.ts`, `ports.ts`)

- `isPortFree()` first tries to connect (300 ms) and then to listen exclusively on `127.0.0.1`.
- `pickFreePort()` tries 20 ports from the preferred one, then throws `NoFreePortError`.
- Keys: `APP_PORT` (default 3000, also updates `APP_URL`), `FORWARD_DB_PORT` (3306 or 5432), `FORWARD_MAILPIT_PORT` (8025). The last two only in Docker mode.

### 4.3 Database (`steps/database.ts`)

`databaseStep.needs`: `secrets`, `ports`, and also `install` for your own server.

```mermaid
%% The three database paths.
flowchart TB
  run["databaseStep.run"]:::pkg
  d{"Docker mode?"}:::pkg
  s{"SQLite?"}:::pkg
  cont["startContainers"]:::pkg
  file["createSqliteFile<br/>database/database.sqlite"]:::pkg
  own["prepareOwnServer"]:::pkg
  probe["reach(host, port), 3 s"]:::pkg
  st["node strut migrate:status --json"]:::ext
  run --> d
  d -- "yes" --> cont
  d -- "no" --> s
  s -- "yes" --> file
  s -- "no" --> own
  own --> probe
  probe --> st
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Your own server is first probed with plain TCP (skipped for a socket or `DB_URL`), so "not running" is said clearly.
2. Then `migrate:status --json` runs with `DB_PASSWORD`, `DB_URL` and the URL password redacted.
3. Outcomes: connected; database missing (prints `createDatabaseSql`); permission denied (the framework's `GRANT` hint, or the installer's SQL); login refused; unreachable; project error; other.
4. With teams on PostgreSQL, `rlsRoleWarning` reads `node strut security:check --json` and warns when the role bypasses row-level security.

`startContainers` in order: `checkDocker`, `claimComposeName`, `writeHostUser` (`STRUT_UID`, `STRUT_GID` on Linux), SQLite file if chosen, `upWithPortRetries` (`up -d --wait --wait-timeout 180`, up to 5 port moves with random spread), `unboundServices` check (`docker compose port`), `--force-recreate` of unbound services.

### 4.4 Docker leftovers (`steps/docker-leftovers.ts`)

```mermaid
%% Protecting other projects' Docker data.
stateDiagram-v2
  [*] --> unclaimed : new .env written
  unclaimed --> claimed : nothing found under the name
  unclaimed --> asking : containers or volumes found
  asking --> claimed : rename to a free name
  asking --> claimed : remove, only if not owned elsewhere
  asking --> stopped : user stops
  claimed --> [*]
```

1. The marker `.strutvane/local/docker-name-unclaimed` makes the check happen once per new `.env`.
2. `findLeftovers` looks for containers and volumes labelled with the Compose project.
3. Without a prompter the choice is always `rename`.
4. `freeProjectName` tries `<name>-2` and on, up to 50 attempts.
5. If Docker does not answer, the step fails rather than guessing.

### 4.5 Install (`steps/install.ts`, `installed-versions.ts`)

```mermaid
%% Installing with npm safely.
sequenceDiagram
  autonumber
  participant I as installStep
  participant N as npm
  participant V as installed-versions.ts
  I->>I: Docker mode chown the node_modules volume
  I->>N: npm ci or install --ignore-scripts --no-audit --no-fund
  alt network or locked file error
    I->>N: retry once
  end
  I->>V: ensureMinimumVersions
  V->>V: read installed versions of core packages
  alt a version is below the minimum
    V->>N: npm install name@^minimum
  end
  I->>N: npm rebuild of allowScripts packages only
  I-->>I: done, or a classified failure
```

1. In Docker mode the named volume is owned by root until this step changes it.
2. `ci` is used when a lockfile exists. Never `npm.cmd`: node runs `npm-cli.js`.
3. Errors are classified as `network`, `locked`, `registry`, `npm-version`, `missing` or `other`, each with its own hint.
4. to 6. A stale lockfile or `node_modules` can pin an old core package. It is moved up explicitly.
7. Only packages marked `true` in `allowScripts` run their install scripts.

`installStillThere` re-checks on resume: the framework must be present and nothing below minimum.

### 4.6 Migrate (`steps/migrate.ts`)

```mermaid
%% Add-ons, auth tables, cache and queue tables, then migrate and seed.
sequenceDiagram
  autonumber
  participant M as migrateStep
  participant S as node strut
  loop each non-core package
    M->>S: add name --yes (plus flags)
  end
  opt sign-in chosen
    M->>S: auth:migration
  end
  opt tables missing
    M->>S: cache:table and queue:table
  end
  M->>S: migrate --seed (password in STRUT_SEED_ADMIN_PASSWORD)
  S-->>M: Admin created, Admin exists, or an error
  M-->>M: show the password once if newly created
```

1. `add-ons.ts` → `addOnInstalls` picks every package that is not in the core train. Social login gets `--providers`, search gets `--engine`.
2. and 3. Auth ships its migrations inside the package; this command copies them into the app.
4. and 5. `frameworkTables` adds the tables when the cache or queue uses the database, unless the migration file already exists.
6. The password travels only in an environment variable and is redacted from the log.
7. and 8. The one-time password is returned only for email sign-in, a newly created admin and a password that was not typed.

`databaseStillMigrated` reads `migrate:status --json`; an empty `ran` list means the database was emptied, so migrations run again.

### 4.7 Git (`steps/git.ts`)

1. `git --version`; if missing, the step is **skipped** with advice.
2. `git rev-parse --show-toplevel`: inside another repository, nothing new is created.
3. Otherwise `git init -b main`.
4. `git check-ignore` must ignore every entry of `MUST_BE_IGNORED` (`.env`, `.env.local`, setup state, `docker/compose.yaml`, SQLite files, logs).
5. `git add -A`, then `isForbiddenInCommit` checks the staged list; anything forbidden means unstage and fail.
6. `git commit -m "chore: initial commit from create-strutvane"`. A missing identity is a `git-identity` failure with the two `git config` commands.

### 4.8 Finish (`finish.ts`)

| Function | Output |
|---|---|
| `readyLines()` | App URL, database, design, mail inbox, admin, API token line, add-on lines, daily commands |
| `tokenLine()` | the `auth:token:create` command when API tokens are chosen |
| `equivalentCommand()` | the same project as one command with flags |
| `unfinishedLines()` | which steps are left and `npm run setup` |
| `inProject()` | a safe `cd` prefix; no runnable command for folder names that cannot be quoted |

## 5. Types and schemas

### 5.1 `strutvane.json`

```json
{
  "version": 1,
  "createdWith": "create-strutvane 0.5.5",
  "framework": "^0.5.7",
  "answers": { "name": "my-app", "database": "mysql" },
  "packages": ["@strutvane/framework", "@strutvane/auth"]
}
```

The `answers` object is shortened here. Secret answers (`SECRET_ANSWERS`) are removed before writing.

### 5.2 Environment sections written by `templates/env.ts`

| Section | Keys |
|---|---|
| Application | `APP_NAME`, `APP_ENV`, `APP_KEY`, `APP_DEBUG`, `APP_URL`, `APP_PORT`, `TRUST_PROXY`, `# APP_REQUIRE_HTTPS` |
| Logging | `LOG_LEVEL` |
| Cache, files, sessions | `CACHE_STORE`, `QUEUE_CONNECTION`, `FILESYSTEM_DISK`, `SESSION_COOKIE` |
| Database | `DB_CONNECTION`, host, port, names, user, password, URL, socket, TLS, migration keys, timeouts, unsafe opt-outs |
| Database (Docker) | `FORWARD_DB_PORT`, `DB_ROOT_PASSWORD`; PostgreSQL also app and owner roles |
| Redis | `REDIS_*` |
| Search | `MEILISEARCH_HOST` (only with the meilisearch container) |
| Mail | `MAIL_MAILER`; in Docker `MAIL_HOST`, `MAIL_PORT`, `FORWARD_MAILPIT_PORT` |
| Docker | `COMPOSE_PROJECT_NAME`, `STRUT_UID`, `STRUT_GID` |
| First admin | `SEED_ADMIN_EMAIL` |
| AI | `AI_PROVIDER` and the provider's key line |

`renderEnvFiles` sets keys the skeleton already has, and appends the rest under a comment. In `.env.example` secret values are empty and `localOnly` values are not forced.

### 5.3 Names (`names.ts`)

| Function | Result for `acme-portal` |
|---|---|
| `sqlIdentifier` | `acme_portal` |
| `testDatabaseName` | `acme_portal_test` |
| `newComposeName` | `acme-portal-` plus 6 random hex characters |
| `postgresRoles` | owner `acme_portal_owner`, app `acme_portal_app` |

### 5.4 Docker compose services

| Service | Image | Notes |
|---|---|---|
| `app` | `node:24` | runs as `STRUT_UID:STRUT_GID`, `STRUTVANE_IN_CONTAINER=1`, port `APP_PORT` on 127.0.0.1 |
| `db` | `mysql:8.4` or `postgres:18-alpine` | health check; init scripts create the test database and, for PostgreSQL, the roles |
| `mailpit` | `axllent/mailpit:v1.33` | only the inbox is published |
| `redis` | `redis:8-alpine` | only when `@strutvane/redis` is picked; nothing published |
| `meilisearch` | `getmeili/meilisearch:v1.16` | only when search uses meilisearch |

Volumes: `node-modules`, `db-data`, `meilisearch-data`.

### 5.5 The catalogue

`Catalogue` = categories plus entries. Each `CatalogueEntry` has `id`, `name`, `description`, `category`, `kind` (`package` or `design`), `popular`, `published`, `status` (`available`, `preview`, `in-development`, `planned`, `shelved`), `package`, `versions` (each with a `framework` range), `deprecated`, `followUps`. An entry is **offered** when it is not deprecated or shelved, published, has a version whose range admits the framework version, is in a pickable category and is not part of the core train. Invalid entries are skipped, not fatal. Follow-up questions are `select`, `confirm` or `multiselect` (at most 6 per package).

### 5.6 Every file a new app gets beyond the skeleton

| File | Written when | By |
|---|---|---|
| `.env` | always | `templates/env.ts` |
| `strutvane.json` | always | `templates/project.ts` |
| `.strutvane/local/setup.json` | always | `main.ts` |
| `.strutvane/local/docker-name-unclaimed` | Docker mode | `steps/docker-leftovers.ts` |
| `AGENTS.md` | `agents` answer | `templates/project.ts` |
| `config/api.ts`, `config/mail.ts`, `config/security.ts`, `config/monitoring.ts` | always | `templates/app-files.ts` |
| `config/permissions.ts` | sign-in chosen | `templates/app-files.ts` |
| `config/ai.ts` | AI or MCP chosen | `templates/app-files.ts` |
| `database/seeders/admin.seeder.ts` | sign-in chosen | `templates/app-files.ts` |
| `vitest.config.ts` | UI and tests | `templates/app-files.ts` |
| `tests/browser/home.spec.ts` | browser testing | `templates/app-files.ts` |
| `.github/workflows/ci.yml` | git and CI | `templates/workflow-files.ts` |
| `.vscode/settings.json`, `.vscode/extensions.json` | editor setup | `templates/workflow-files.ts` |
| `.devcontainer/devcontainer.json`, `.devcontainer/compose.yaml` | dev container | `templates/workflow-files.ts` |
| `deploy/README.md` | deploy not `later` | `templates/workflow-files.ts` |
| `Dockerfile`, `.dockerignore` | deploy `docker` | `templates/workflow-files.ts` |
| `docker/compose.yaml`, `docker/initdb/*` | Docker mode | `templates/compose.ts` |

The generated CI workflow of a new app runs `npm ci --ignore-scripts` and, when there are tests, `npm test` on Node 24. It has `contents: read` only.

### 5.7 The production Dockerfile (opt-in)

```mermaid
%% Three build stages of the generated Dockerfile.
flowchart LR
  b["build stage<br/>npm ci, node strut build"]:::app
  d["deps stage<br/>npm ci --omit=dev"]:::app
  r["run stage<br/>sources + dist + prod deps<br/>user node, port 3000"]:::app
  b --> r
  d --> r
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The first stage checks that the app loads and builds the UI.
2. The second installs production dependencies only.
3. The last stage runs as the non-root `node` user, logs JSON to stderr, has a `HEALTHCHECK` on `/up` and starts `node node_modules/.bin/strutvane start` so that it receives SIGTERM.

`.dockerignore` excludes `.env*`, `.git`, `node_modules`, `storage/`, `tests/`, `docker/`, local Strutvane state and editor folders.

### 5.8 Sign-in settings written to `config/auth.ts`

`configAuth(options)` turns answers into feature switches: `password` for email sign-in, `emailLink` for magic link, `registration`, `emailVerification`, `twoFactor` and `passkeys` from the security list, `apiTokens` when API access is tokens. The role map comes from `templates/auth-roles.ts`: `PLATFORM_ADMIN_ROLE` is `admin` (platform scope), `TEAM_OWNER_ROLE` is `owner` (tenant scope, only with teams). `WILDCARD_EXCLUDE` keeps `*` patterns away from identity, token, role and audit records. `tenancyConfig(options)` writes `enabled` and the resolver into `config/tenancy.ts`.

### 5.9 Output safety

Text that comes from outside (file paths, program output, Docker listings) passes `printable` or `printableLine` (`printable.ts`), which removes terminal escape sequences and control characters. `project-target.ts` → `shellWord` returns nothing for folder names that cannot be quoted safely, and the installer then prints no runnable `cd` command.

## 6. State machines

The step states and the Docker name states are drawn in the [HLD](HLD.md) §5.4 and in §4.4 of this file. The review loop:

```mermaid
%% The review screen loop.
stateDiagram-v2
  [*] --> Asking
  Asking --> Review : all answered
  Review --> Change : Change an answer
  Change --> Asking : re-ask, prune, ask new ones
  Review --> Writing : Create it
  Review --> Cancelled : Cancel or Ctrl+C
  Cancelled --> [*]
  Writing --> [*]
```

1. Changing one answer can make others apply or stop applying.
2. `pruneAnswers` removes stale answers so they cannot become a conflict.

## 7. Errors

### 7.1 Exit codes

| Code | Name | When |
|---|---|---|
| 0 | `ok` | ready |
| 1 | `failed` | command line, option conflicts, Node too old, write failure, bad resume state |
| 2 | `incomplete` | a setup step failed or was skipped |
| 130 | `cancelled` | Ctrl+C before writing |

### 7.2 Error classes

| Class | File | Meaning |
|---|---|---|
| `ArgsError` | `args.ts` | command line problems |
| `OptionsError` | `options.ts` | conflicting answers |
| `CancelledError` | `prompter.ts` | user cancelled |
| `TargetNotEmptyError` | `write-files.ts` | folder in use |
| `SetupStateError` | `setup-state.ts` | damaged or missing state |
| `UnsafeCommandError` | `spawn.ts` | a shell script was asked to run |
| `UnsafeEnvValueError` | `env-file.ts` | a value `.env` cannot hold |
| `NoFreePortError` | `ports.ts` | 20 ports busy |
| `CatalogueError` | `catalogue.ts` | unreadable catalogue |
| `NpmNotFoundError` | `npm-cli.ts` | npm not found |

### 7.3 Step failure kinds

`docker-missing`, `docker-stopped`, `install-failed`, `database-unreachable`, `database-connection`, `database-sql`, `git-identity`, `command-failed`.

`steps/command-failure.ts` classifies a failed `node strut` run by cause: `permission-denied` (the framework's `database_permission_denied`), `unreachable`, `login-refused`, `failed-run` (a migration or seeder), `project` (validation, exit 3), `other`. It reads the `--json` envelope first, then the human output, never the exit number alone.

## 8. Configuration resolution

For each answer the order is:

1. Command-line flag.
2. For secrets, the environment variable (`secretEnv`), only if the question applies.
3. The question typed at the prompt (interactive only).
4. `DEFAULTS` in `options.ts`, or a computed default (database from teams, Docker from database and availability, admin email from the name, time zone from the computer).
5. `settleAnswers` moves a default off an unreleased package.
6. `resolveOptions` validates all of them together and freezes the result.

On resume the order is: `.strutvane/local/setup.json`, else `strutvane.json`, then the same validation.

## 9. Extension points

| Point | How |
|---|---|
| New question | add one entry in `question-registry.ts`; flags, help, review and `strutvane.json` follow |
| New optional package | add it to the hub catalogue and rebuild `data/catalogue.json`; its follow-up questions come from the entry |
| Add-on installation | the package ships its own `node strut add` installer (`enhances` / `strutvane` block) |
| Another app layout | change the skeleton, then `npm run vendor:skeleton -- --repo <clone> --ref <commit>` |
| Drive the installer from a tool | call `main(environment)` with your own prompter, spawner and clock |

## 10. Tests

| Suite (in `test/`) | Covers |
|---|---|
| `options-and-flags`, `questions`, `registry`, `availability`, `catalogue` | answers, flags, catalogue safety |
| `skeleton-render`, `vendored-skeleton`, `generated-files`, `generated-apps`, `env-and-templates`, `env-keys` | the files produced |
| `main-flow`, `recovery-and-resume`, `state-and-files`, `interrupt` | the flow and rollback |
| `docker-leftovers`, `multi-project`, `own-server`, `own-server-check`, `command-failure` | database and Docker logic |
| `install-step`, `install-versions`, `windows-safety`, `printed-commands` | npm, spawning, safe output |
| `e2e`, `docker.e2e`, `own-server.e2e`, `auth-features.e2e`, `install-scripts.e2e`, `stack-cleanup.e2e` | real npm, git, databases; some opt-in |
| `acceptance-0-5-1`, `acceptance-0-5-5`, `acceptance-1215` | regression tests of acceptance findings |

Tools: `npm run ci` runs lint, type check, tests with coverage (90/90/85/90) and build. `STRUT_LOCAL_PACKAGES` and `test/fixtures/packages` give stand-ins for the framework and auth; `STRUT_AUTH_TARBALL` or `STRUT_E2E_REGISTRY=1` use the real packages.

## 11. Limits and open items

- Setup cannot create a database on your own server; it prints the SQL.
- `--pwa`, live updates, SSO, OAuth server, AI, activity log and browser testing answers depend on packages that are not published, so they are hidden or refused. *(planned)*
- `mcp-server` and `monitoring` answers are recorded in config files; they need their packages.
- The catalogue snapshot must be rebuilt whenever the framework line moves.
- With `--sign-in none` no command creates an API token yet.
- Docker is for local development only; `docker/` is git-ignored.
