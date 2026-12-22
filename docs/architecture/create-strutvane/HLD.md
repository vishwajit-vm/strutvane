# create-strutvane: High-Level Design

> **npm name:** `create-strutvane` · **Version read:** 0.5.5 · **Code read from:** `main` (snapshot `snap/create-strutvane/`) · **Laravel equivalent:** `laravel/installer` (plus Sail) · **Status:** released
>
> Read the function-level detail in the [LLD](LLD.md). Back to the [architecture index](../README.md).

## 1. At a glance

`npm create strutvane@latest my-app` turns an empty folder into a running app. It asks how you want the app set up, writes the files, generates secrets, picks free ports, starts or checks a database, installs packages with npm, runs migrations and seeders, creates the first admin and makes the first git commit.

| Question | Answer |
|---|---|
| What is it? | A command-line program (`src/cli.ts`, published as `dist/`) run through `npm create` or `npx` |
| Why does it exist? | So that a new app is correct and secure from the first minute, on Windows, macOS and Linux |
| Where does the app layout come from? | From a **vendored copy** of the [skeleton](../skeleton/HLD.md) in `skeleton/` (pinned commit, every file's git blob id recorded) |
| What does it own? | The questions, the secrets, Docker files, `strutvane.json`, the setup steps and the files that are pure answers |
| Which versions does a new app get? | `@strutvane/framework` `^0.5.7`, `@strutvane/auth` `^0.5.4`, `@strutvane/ui` and the design `^0.5.0` (`src/version.ts`) |
| What does it need? | Node 24.3 or newer. npm 11.19 or newer inside the new app. Docker is optional. |

Exit codes are fixed (`src/exit-codes.ts`), so CI can act on them without reading text:

| Code | Meaning |
|---|---|
| 0 | The app is ready |
| 1 | Invalid input, or writing failed. Nothing was left on disk. |
| 2 | The project exists but a setup step is unfinished. Run `npm run setup`. |
| 130 | Cancelled before anything was written |

## 2. Where it sits

```mermaid
%% Where create-strutvane sits: what it reads at build time, and what it touches on your computer.
flowchart LR
  dev(["Developer"]):::actor
  cs["create-strutvane<br/>(installer)"]:::pkg
  skel["skeleton<br/>(template + skeleton.json)"]:::pkg
  cat["package catalogue<br/>(src/data/catalogue.json)"]:::pkg
  npmreg[("npm registry")]:::ext
  docker[("Docker Compose")]:::ext
  dbsrv[("MySQL / PostgreSQL / SQLite")]:::ext
  git[("git")]:::ext
  app["The new app<br/>(owned by the developer)"]:::app
  fw["framework<br/>(strut.js runs its CLI)"]:::pkg
  addons["add-ons<br/>(auth, redis, search, ...)"]:::pkg
  %% The skeleton is copied in at installer build time, not fetched at run time.
  skel -- "vendored copy (file copy, not a package connection)" --> cs
  cat -- "bundled snapshot" --> cs
  dev -- "npm create strutvane@latest" --> cs
  cs -- "writes files" --> app
  cs -- "npm install / ci" --> npmreg
  cs -- "compose up" --> docker
  cs -- "probes, creates SQLite file" --> dbsrv
  cs -- "init + first commit" --> git
  cs -- "runs node strut migrate, add, auth:migration" --> fw
  fw -. "installer enhances: node strut add &lt;package&gt;" .-> addons
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The skeleton is **copied into the installer when the installer is built** (`npm run vendor:skeleton`), so creating an app needs no download of a template.
2. The package catalogue is a JSON snapshot shipped with the installer. It says which optional packages are published and compatible.
3. The only run-time connection to other Strutvane packages is through the new app: the installer runs `node strut add <name>` for each picked add-on, which is the **installer `enhances` / `strutvane` contributions** mechanism of the [integration map](../../17-integration-map.md).
4. The installer never imports the framework. It talks to it as a separate program (`node strut ...`) and reads its `--json` output.

## 3. Responsibilities and non-goals

| It does | It does not |
|---|---|
| Ask questions, with flags and environment variables for CI | Accept a secret as a command-line flag |
| Write a whole project or nothing (all-or-nothing) | Overwrite an existing non-empty folder |
| Generate `APP_KEY` and database passwords into `.env` only | Store a secret in `strutvane.json` or `.env.example` |
| Run setup steps and remember which finished | Create your own database (it prints the SQL for an administrator) |
| Create a Docker stack with a unique project name | Delete Docker data that may belong to another project |
| Install picked add-ons with their own installers | Offer a package that is not published and compatible |
| Resume with `npm run setup` | Upgrade an existing app *(planned: there is no upgrade command here)* |

## 4. Building blocks

```mermaid
%% The main parts inside create-strutvane and who calls whom.
flowchart TB
  cli["cli.ts<br/>real terminal, disk, clock"]:::pkg
  main["main.ts<br/>the whole flow"]:::pkg
  args["args.ts<br/>command line"]:::pkg
  reg["question-registry.ts<br/>every question"]:::pkg
  ask["questions.ts<br/>ask + review"]:::pkg
  opts["options.ts<br/>validate, defaults"]:::pkg
  catal["catalogue.ts<br/>optional packages"]:::pkg
  proj["templates/project.ts<br/>render the file list"]:::pkg
  skel["skeleton/app.ts<br/>vendored renderer"]:::pkg
  tmpl["templates/env, compose,<br/>app-files, workflow-files"]:::pkg
  write["write-files.ts<br/>all-or-nothing"]:::pkg
  state["setup-state.ts<br/>setup.json"]:::pkg
  runner["steps/runner.ts<br/>step engine"]:::pkg
  steps["steps/*: secrets, ports,<br/>database, install, migrate, git"]:::pkg
  spawn["spawn.ts<br/>no-shell child processes"]:::pkg
  finish["finish.ts<br/>summary"]:::pkg
  cli --> main
  main --> args
  args --> reg
  main --> ask
  ask --> reg
  reg --> catal
  main --> opts
  main --> proj
  proj --> skel
  proj --> tmpl
  main --> write
  main --> state
  main --> runner
  runner --> steps
  steps --> spawn
  main --> finish
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `cli.ts` is the only file that touches the real process. Everything else receives an `InstallerEnvironment`, so tests run the whole installer with fake prompts and fake programs.
2. The **question registry** is the single list of questions. Flags, `--help`, the review screen, the printed "same project without questions" command and `strutvane.json` all come from it.
3. `options.ts` turns raw answers into one validated, frozen `ProjectOptions` object, or lists every conflict at once.
4. Rendering is a pure list of `{ path, content }`. Only `write-files.ts` touches the disk for the first write.
5. The **step engine** runs the setup steps and saves progress after each one.

### 4.1 The questions

Questions have a row number from the blueprint §2.1 table. **Recommended** mode asks only the starred ones (plus ones a previous answer made necessary). **Custom** mode asks everything, group by group. Every unasked question takes its default and is still shown on the review screen.

| Row | Question (flag) | Default | Asked in Recommended |
|---|---|---|---|
| 0 | Recommended or Custom (`--mode`) | recommended | yes |
| 1 | Project name (`--name` or positional) | none (required) | yes |
| 2 | What are you building (`--stack` full or api) | full | yes |
| 3 | Design (`--design` crisp or vivid) | crisp | yes |
| 4 | UI starter (`--ui` admin or blank) | admin | no |
| 5 | Sign-in (`--sign-in` email, magic-link, none) | email | yes |
| 6 | Sign-in security (`--security` 2fa, verification, passkeys, registration) | 2fa, verification | no |
| 7 | Social login (`--social` google, microsoft, github, apple) | none | no |
| 8 | Enterprise SSO (`--sso`) | no | no |
| 9 | API access (`--api` tokens, oauth, none) | tokens | no |
| 10 | Starting roles (`--roles`) | admin-member | no |
| 11 | Teams (`--teams`) | no | yes |
| 12 | How a request picks its team (`--tenant`) | switcher | no |
| 13 | Database (`--db` mysql, postgres, sqlite) | mysql (postgres with teams) | yes |
| 14 | Docker or not (`--docker`) | yes for MySQL and PostgreSQL when Docker is running | yes |
| 15 | Your own server: host, URL, port, name, user, password, socket, TLS, CA | 127.0.0.1, 3306 or 5432, from the name | when not Docker and not SQLite |
| 16 | First admin email and password mode | `admin@<name>.test`, generate | no |
| 17 | Sample data (`--sample-data`) | yes for the admin starter | no |
| 18 | Cache, queue, sessions (`--cache-store`) | database | no |
| 19 | File storage (`--storage` local or s3) | local | no |
| 20 | Production mailer (`--mailer`) | later | no |
| 21 | Language, time zone, currency | en, this computer, USD | no |
| 22 | Extra features and their own questions (`--features`, `--feature-option`) | none | no |
| 23 | Tests (`--testing`) | vitest | no |
| 24 | AI coding assistant files (`--agents`) | yes | yes |
| 25 | git repository and CI workflow (`--git`, `--ci-workflow`) | yes, yes | no |
| 26 | Security profile (`--security-profile`) | standard | no |
| 27 | Activity history (`--activity-log`) | yes with teams | no |
| 28 | AI features and provider (`--ai`, `--ai-provider`) | no | no |
| 29 | MCP server (`--mcp-server`) | no | no |
| 30 to 33 | UI languages, appearance, installable app, live updates | en, system, no, no | no |
| 34 | Monitoring (`--monitoring` none or otel) | none | no |
| 35 | Deploy target (`--deploy` later, node, docker) | later | no |
| 36 | Editor setup (`--editor`) and dev container (`--dev-container`) | yes, no | no |
| 37 | Start the dev server now? (`--dev` / `--no-dev`) | asked at the end | yes (terminal only) |

A question that would bring a package which is **not released** is hidden, its default is moved to an available choice, and giving it as a flag is refused with the planned release. `--preview-catalogue` is a developer flag that offers unreleased packages anyway.

## 5. Key flows

### 5.1 `npm create strutvane@latest my-app`, end to end

```mermaid
%% The whole create flow, from the npm command to the running app (not-Docker order shown in the steps).
sequenceDiagram
  autonumber
  actor D as Developer
  participant N as npm
  participant M as main.ts
  participant Q as Questions
  participant R as Renderer
  participant W as write-files.ts
  participant S as Step runner
  participant X as Programs (node, npm, docker, git)
  D->>N: npm create strutvane@latest my-app
  N->>M: runs create-strutvane my-app
  M->>M: parse flags, check Node 24.3+
  M->>X: docker info (only for the Docker default)
  M->>Q: ask missing answers, show review
  Q-->>M: final answers
  M->>M: settleAnswers and resolveOptions
  M->>R: renderProject(options)
  R-->>M: list of files (skeleton + .env + strutvane.json + extras)
  M->>W: write all files, with setup.json
  W-->>M: done, or rolled back
  M->>S: runSteps(state)
  S->>X: secrets, ports
  S->>X: npm ci or install, database, migrate --seed, git commit
  S-->>M: result (complete or unfinished, one-time password)
  M-->>D: Ready box, then offer npm run dev
```

1. The developer types the command. npm downloads `create-strutvane` and runs it. Flags after the name need `--` with `npm create`.
2. npm runs the installer with the positional `my-app`.
3. Flags are parsed strictly. A flag that npm "ate" (because `--` was missing) is detected from `npm_config_*` variables and reported.
4. `docker info` runs only if Docker mode is still undecided and the database is not SQLite.
5. Missing answers are asked in an interactive terminal. With `--yes`, `CI` or no terminal, nothing is asked.
6. The review screen offers Create, Change an answer or Cancel.
7. Defaults that need unreleased packages are moved, then the options are validated together.
8. and 9. The renderer builds the whole file list in memory.
10. and 11. All files are written, or none. The setup state file is part of the same write.
12. to 15. Steps run one at a time and record progress.
16. The summary shows the URL, the database, the admin and a one-time password if one was made. Secrets are printed only to an interactive terminal.

### 5.2 Docker mode setup

```mermaid
%% Docker mode: start containers first, then install inside the app container.
sequenceDiagram
  autonumber
  participant S as Step runner
  participant DB as databaseStep
  participant L as docker-leftovers.ts
  participant D as docker compose
  participant I as installStep
  participant M as migrateStep
  S->>DB: run (every run in Docker mode)
  DB->>D: docker --version, info, compose version
  DB->>L: claimComposeName
  L->>D: list containers and volumes under COMPOSE_PROJECT_NAME
  alt data from another project is found
    L-->>DB: rename the project (never delete without asking)
  end
  DB->>D: compose up -d --wait
  alt a published port is taken
    DB->>DB: move to another port, save in .env, retry (5 tries)
  end
  S->>I: npm ci inside the app container
  S->>M: node strut migrate --seed inside the app container
```

1. In Docker mode the database step runs on every resumed setup, because containers can have stopped.
2. Docker, its engine, Linux containers and Compose v2 are checked first, each with its own message.
3. and 4. A brand-new `.env` marks the project name as unclaimed. The installer then looks for leftover containers and volumes under that name.
5. It asks to use another name, remove the data, or stop. Without a terminal it renames. Data that another folder owns is never removed.
6. and 7. The containers start and wait for health checks. Taken ports are moved.
8. and 9. Everything else runs inside the `app` container, so the host needs only Node.

### 5.3 Resume: `npm run setup`

```mermaid
%% Resuming an unfinished or freshly cloned project.
sequenceDiagram
  autonumber
  actor D as Developer
  participant ST as strut.js setup
  participant M as main.ts resume
  participant F as setup-state.ts
  participant S as Step runner
  D->>ST: npm run setup
  ST->>M: create-strutvane --resume (same version)
  M->>F: loadState
  alt setup.json exists
    F-->>M: progress
  else fresh clone
    F-->>M: state built from strutvane.json
  end
  M->>M: restore missing .env and docker files
  M->>M: recheck secrets in .env
  M->>S: runSteps (done steps are skipped)
  S-->>D: Ready, or what is still unfinished
```

1. and 2. `strut.js` runs the saved installer command, or downloads the exact version recorded in `strutvane.json` with `npm pack` and runs that tarball.
3. to 6. `setup.json` is local and git-ignored. A fresh clone has only `strutvane.json`, which holds the answers but no secrets.
7. and 8. Git-ignored files are written again only if missing. Existing files are never overwritten. A `done` secrets step is not trusted.
9. and 10. Steps already done are not run again, except where `stillDone` or `everyRun` says so (see §9).

### 5.4 The install steps as states

```mermaid
%% The life of one setup step, as recorded in setup.json.
stateDiagram-v2
  [*] --> pending
  pending --> done : step succeeded or not chosen
  pending --> failed : step failed
  pending --> skipped : user chose Skip, or git missing
  failed --> pending : npm run setup
  skipped --> pending : npm run setup
  done --> pending : stillDone check says it is gone
  done --> done : everyRun step runs again
```

1. All steps start as `pending`. `files` is marked `done` by the same write that creates the project.
2. A step that does not apply (git with `--no-git`) is marked `done` with note "not chosen".
3. A resume runs every step that is not `done`.
4. `install` and `migrate` are re-checked: if `node_modules` or the database was emptied, they go back to `pending`.

### 5.5 The order of the steps

```mermaid
%% Step order differs: your own database needs the installed driver before it can be checked.
flowchart LR
  subgraph dockerOrder ["Docker mode"]
    a1["secrets"]:::pkg --> a2["ports"]:::pkg --> a3["database<br/>(containers)"]:::pkg --> a4["install"]:::pkg --> a5["migrate"]:::pkg --> a6["git"]:::pkg
  end
  subgraph hostOrder ["Without Docker"]
    b1["secrets"]:::pkg --> b2["ports"]:::pkg --> b3["install"]:::pkg --> b4["database<br/>(check or create file)"]:::pkg --> b5["migrate"]:::pkg --> b6["git"]:::pkg
  end
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. In Docker mode the containers must exist before npm can run inside them.
2. Without Docker, your own server is checked with `node strut migrate:status`, which needs the installed driver.

### 5.6 What you see at the end

```mermaid
%% The end of a run: the outcome decides the box and the exit code.
flowchart TB
  r["runSteps result"]:::pkg
  c{"all steps done?"}:::pkg
  ready["'Ready' box: URL, database, admin, next commands"]:::app
  nf["'Setup is not finished' box + npm run setup"]:::app
  dev{"start dev server?"}:::actor
  e0["exit 0"]:::pkg
  e2["exit 2"]:::pkg
  r --> c
  c -- "yes" --> ready --> dev
  dev -- "yes or no" --> e0
  c -- "no" --> nf --> e2
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The "Ready" box also prints the same project as one command without questions, and the `npm run setup` line for teammates.
2. A one-time admin password appears only in an interactive terminal. In CI the box says how to set one.
3. "Yes" starts `npm run dev` in the new folder and keeps the terminal attached.

## 6. Data it owns

The installer owns no database tables. It owns files. These are its state files inside a project:

| File | Committed | Holds |
|---|---|---|
| `strutvane.json` | yes | every answer except secrets, installer version, framework range, package list |
| `.strutvane/local/setup.json` | no | step states, resume command, options |
| `.strutvane/local/docker-name-unclaimed` | no | marker: check Docker leftovers before first `up` |
| `.strutvane/local/docker-name.json` | no | which folder uses which Docker project name |
| `.strutvane/local/logs/setup-<time>.log` | no | output of programs the installer ran, with secrets redacted |

The tables in the new app (`users`, `cache`, `jobs`, auth tables) come from the framework and auth migrations, not from the installer.

## 7. Configuration

The installer is configured by answers, not by a config file. Environment variables it reads:

| Variable | Purpose |
|---|---|
| `STRUT_DB_PASSWORD` | Your own database password when there is no terminal |
| `STRUT_DB_URL` | A full connection URL (holds a password, so never a flag) |
| `STRUT_ADMIN_PASSWORD` | A typed first-admin password in CI (at least 12 characters) |
| `STRUT_CONTAINER_CLI` | Another container program instead of `docker` |
| `STRUT_LOCAL_PACKAGES` | A folder of local packages used instead of npm (testing unreleased code) |
| `CI` | Turns off questions |

What goes into the new app's `.env` is listed in the [skeleton HLD](../skeleton/HLD.md) §7 and in the [LLD](LLD.md) §5.

## 8. Security

| Threat | Protection in the code |
|---|---|
| A secret in shell history or CI logs | No secret flags. Secrets come from a masked prompt or environment variables. |
| A secret printed or logged | Spawned commands get a `redact` list. The admin password is shown once and only interactively. |
| A secret committed to git | `.env` is written with mode `0600`. The first commit is guarded: `.gitignore` is verified, then staged files are checked. |
| A `git.exe` or `npm.cmd` planted in the current folder | Programs are resolved from absolute PATH entries only. `.cmd`, `.bat` and `.ps1` are refused. No shell is ever used. |
| A hostile dependency install script | `npm ... --ignore-scripts`, then rebuild only packages on the `allowScripts` list. The new app's `.npmrc` adds more guards. |
| Weak database roles | Docker PostgreSQL creates a non-superuser owner role and a separate app role with no `BYPASSRLS`. |
| Open database ports | Every published Docker port is bound to `127.0.0.1`. |
| Touching another project's data | Docker names carry a random code; leftovers are detected before the first `up`. |
| A hostile catalogue file | It is parsed as untrusted input: size cap, strict shapes, no control characters, no questions that ask for secrets. |
| A forged or damaged state file | State is re-validated through the same option rules, and secrets are re-checked in `.env`. |
| Public sign-up by accident | `registration` is off by default. |

## 9. Failure handling

| What goes wrong | What happens |
|---|---|
| A file cannot be written | Everything written is removed. An existing folder keeps what it had (only `.git` is allowed there). |
| Ctrl+C during questions | Exit 130, nothing written |
| Docker missing, stopped, or Windows containers | A menu: own server, start Docker, SQLite, retry, skip, stop |
| Database login refused | Edit the connection details and try again. Without a terminal: stop with exit 2. |
| Database does not exist | The SQL for an administrator is printed. The installer never creates a database on your server. |
| npm network or file lock error | One automatic retry, then a specific hint |
| An old cached package is installed | `install` moves the core packages up to the minimum versions, or says how to delete `node_modules` |
| The same error twice | The message says retrying alone will not help and points to the log and `node strut doctor` |
| Failure without a terminal | Stop at the first failure, save state, exit 2 |

## 10. Install and enable

Nothing to install: `npm create strutvane@latest <name>` downloads and runs it. There is no `node strut install:` command for the installer. After creation, more packages are added with `node strut add <name>`.

## 11. Decisions and references

- [Blueprint §2 and §2.1](../../18-v2-blueprint.md): the flow and the question table
- [ADR-0006](../../adr/0006-docker-local-only.md) and [ADR-0021](../../adr/0021-generated-apps-may-commit-production-docker-files.md): Docker files
- [ADR-0022](../../adr/0022-laravel-style-log-channels.md): log channels from `.env`
- [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md): row-level security rules for PostgreSQL
- [Integration map](../../17-integration-map.md)
- [Production readiness](../../19-production-readiness.md)
- [skeleton](../skeleton/HLD.md), [npx](../npx/HLD.md), [tooling](../tooling/HLD.md)

Where the docs and the code differ:

1. The skeleton's `INSTALLER.md` is written as a plan ("the change is done later"). The code already vendors the skeleton. It also says there is no database cache store, but the installer creates cache and queue tables.
2. The installer's vendored skeleton is pinned to the commit in `skeleton/vendor.json`, which can be older than the skeleton's `main`. The installer overwrites the Strutvane version ranges with its own `CORE_RANGES`.
3. `queueConnection()` always returns `database`, even when the cache answer is Redis.
