# Strutvane architecture: HLD and LLD for the whole ecosystem and every package

> **What this folder is.** A complete, diagram-first description of how Strutvane is built, written from the code itself, not from plans. Every package has a folder with two files:
>
> - **`HLD.md`, the High-Level Design:** what the package is for, where it sits in the ecosystem, its building blocks, the main flows end to end, the data it owns, and how it stays secure and fails safely. Read it to *understand* a package.
> - **`LLD.md`, the Low-Level Design:** the source layout file by file, the public API, each module's classes and functions, every flow step by step with the file and function that does it, schemas, state machines, error codes, configuration and tests. Read it to *change* a package.
>
> Start with [`00-ecosystem/HLD.md`](00-ecosystem/HLD.md): it shows how all the packages fit together. To read everything with the diagrams drawn, open [`index.html`](index.html) in a browser (it works offline).

- **Snapshot date:** 2026-12-22.
- **Code read:** each repo's `main` on GitHub as last fetched to this computer. The framework was read at 0.5.8 (merged, waiting for npm approval), and the packages not yet merged were read from their feature branches, as the table below says.
- **Accuracy rule:** where the code and a blueprint doc disagree, these files describe **the code** and say that the doc differs. If something is planned but not built, it is marked *(planned)*.

## 1. How to read the diagrams

Every diagram is [Mermaid](https://mermaid.js.org/), which draws from text, so the diagrams live in the same file as the words and change in the same commit. They render on GitHub, in VS Code (with the built-in Markdown preview plus the "Markdown Preview Mermaid Support" extension), and in [`index.html`](index.html).

| Diagram | Mermaid type | Used for |
|---|---|---|
| Context / container / component | `flowchart` | What talks to what (C4-style boxes and arrows) |
| Flow over time | `sequenceDiagram` | A request, a command or a job, step by step, with numbered steps |
| Classes and types | `classDiagram` | The main classes, interfaces and who owns whom |
| Tables | `erDiagram` | Database tables, keys and relations |
| Lifecycles | `stateDiagram-v2` | Anything with states (a job, a session, a release) |

**Shared legend** (all flowcharts use the same shapes and colours):

```mermaid
flowchart LR
  %% The legend: the same shapes mean the same thing in every diagram in this folder.
  pkg["📦 A Strutvane package"]:::pkg
  app["🧩 The developer's app (generated, owned code)"]:::app
  ext[("🗄️ External system: database, Redis, S3, SMTP")]:::ext
  user(["👤 A person: developer, admin, end user"]):::actor
  planned["⏳ Planned, not built yet"]:::planned
  pkg -- "solid arrow: a call or an import" --> app
  app -. "dotted arrow: an event, a hook or HTTP at run time" .-> ext
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

- In sequence diagrams, `autonumber` numbers every step, and the text under each diagram explains the steps by number.
- `%%` lines inside a diagram are comments: they explain the diagram to whoever edits it, and they are not drawn.

## 2. The folders

| Folder | Package (npm) | Version read | Code read from | Role in one line |
|---|---|---|---|---|
| [00-ecosystem](00-ecosystem/HLD.md) | (all of them) | — | — | How every package connects: the six connections, dependency rules, request, install and release flows |
| [framework](framework/HLD.md) | `@strutvane/framework` | 0.5.8 | `fix/0.5.8-cli-errors-v2` (= merged `main`) | Laravel's `laravel/framework`: app kernel, HTTP, ORM, migrations, CRUD API, queues, mail, cache, scheduler, logging, CLI |
| [auth](auth/HLD.md) | `@strutvane/auth` | 0.5.6 | `main` | Sign-in, sessions, tokens, 2FA, passkeys, roles, policies, teams, tenancy |
| [social-login](social-login/HLD.md) | `@strutvane/social-login` | 0.3.2 | `main` | Sign in with Google, GitHub and others (OAuth 2 / OIDC) |
| [ui](ui/HLD.md) | `@strutvane/ui` | 0.5.0 | `main` | The React admin: screens drawn from the server's manifest |
| [design-crisp](design-crisp/HLD.md) | `@strutvane/design-crisp` | 0.5.0 | `main` | The dense, data-first look |
| [design-vivid](design-vivid/HLD.md) | `@strutvane/design-vivid` | 0.5.0 | `main` | The colourful look |
| [design-strata](design-strata/HLD.md) | `@strutvane/design-strata` | 0.4.0 → 0.5.0 | `feat/strata-0.1` (PR open) | The bold paper-and-ink look; the planned default |
| [create-strutvane](create-strutvane/HLD.md) | `create-strutvane` | 0.5.5 | `main` | `npm create strutvane`: the installer |
| [skeleton](skeleton/HLD.md) | (not published) | 0.3.0 | `main` | The app template the installer copies |
| [npx](npx/HLD.md) | `strutvane` | 0.2.1 | `main` | `npx strutvane`: finds the app's own CLI |
| [tooling](tooling/HLD.md) | (not published) | — | `main` | Shared configs, CI and release workflows, sync with drift check |
| [docs-site](docs-site/HLD.md) | (not published) | — | `main` | The public documentation website |
| [files](files/HLD.md) | `@strutvane/files` | 0.1.0 | `main` | Uploads, cloud disks, image variants, secure downloads |
| [redis](redis/HLD.md) | `@strutvane/redis` | 0.2.1 | `main` | Redis drivers for cache, queue and locks |
| [health](health/HLD.md) | `@strutvane/health` | 0.2.1 | `main` | Health and readiness checks |
| [search](search/HLD.md) | `@strutvane/search` | 0.1.1 | `main` | Full-text search over models |
| [import-export](import-export/HLD.md) | `@strutvane/import-export` | 0.1.0 | `main` | CSV and Excel import and export |
| [charts](charts/HLD.md) | `@strutvane/charts` | 0.1.2 | `main` | Chart data endpoints |
| [log-viewer](log-viewer/HLD.md) | `@strutvane/log-viewer` (repo `strutvane-logs`) | 0.1.1 | `main` | The log viewer screen |
| [inspector](inspector/HLD.md) | `@strutvane/inspector` | 0.2.1 | `main` | Telescope-style request, query and job inspector |
| [dashboards](dashboards/HLD.md) | `@strutvane/dashboards` | 0.2.1 | `main` | Configurable dashboards and widgets |
| [observability](observability/HLD.md) | `@strutvane/observability` | 0.1.2 | `main` | OpenTelemetry traces and metrics, Prometheus endpoint |
| [queue-dashboard](queue-dashboard/HLD.md) | `@strutvane/queue-dashboard` | 0.1.0 | `main` | Horizon-style queue monitor |
| [activity-log](activity-log/HLD.md) | `@strutvane/activity-log` | 0.0.0 | `feat/activity-log-0.1` | Who changed what, when (not released) |
| [agent-tools](agent-tools/HLD.md) | `@strutvane/agent-tools` | 0.0.0 | `feat/agent-tools-0.1` | Tools for AI agents over the app's API (not released) |
| [api-explorer](api-explorer/HLD.md) | `@strutvane/api-explorer` | 0.0.0 | `feat/api-explorer-0.1` | Interactive API docs page (not released) |
| [backup](backup/HLD.md) | `@strutvane/backup` | 0.0.0 | `feat/backup-0.1` | Database and file backups (not released) |
| [comments](comments/HLD.md) | `@strutvane/comments` | 0.0.0 | `feat/comments-0.1` | Comments on any record (not released) |
| [privacy](privacy/HLD.md) | `@strutvane/privacy` | 0.0.0 | `feat/privacy-0.1` | Data export and erasure requests (not released) |
| [settings](settings/HLD.md) | `@strutvane/settings` | 0.0.0 | `feat/settings-0.1` | App and user settings (not released) |
| [tags](tags/HLD.md) | `@strutvane/tags` | 0.0.0 | `feat/tags-0.1` | Tags on any record (not released) |

**Not given their own folder:** `strutvane-contracts`, `strutvane-core`, `strutvane-devkit` and `strutvane-cli` are archived. Their code now lives inside the framework as `@strutvane/framework/contracts`, `/core`, `/devkit` and `/console`, and is described in the framework's HLD and LLD.

## 3. What every package's files contain

Every `HLD.md` has these sections, in this order, so you can jump to the same place in any package:

1. **At a glance**: what, why, Laravel equivalent, version, status.
2. **Where it sits**: a diagram of the package among its neighbours, with every connection labelled by which of the six allowed mechanisms it uses.
3. **Responsibilities and non-goals.**
4. **Building blocks**: a component diagram of the package's insides.
5. **Key flows**: sequence diagrams, numbered, with the steps explained.
6. **Data it owns**: an ER diagram of its tables (or "none").
7. **Configuration**: `config/*.ts` and `.env` keys, and their defaults.
8. **Security**: what it protects and how (secure defaults, fail closed).
9. **Failure handling**: what can go wrong and what happens then.
10. **Install and enable**: what `node strut install:<name>` adds.
11. **Decisions and references**: the ADRs, RFCs and blueprint sections behind it.

Every `LLD.md` has:

1. **Source layout**: the `src/` tree, with a comment on every file.
2. **Public API**: every export, by subpath, with its signature.
3. **Module by module**: classes and functions, with class diagrams.
4. **Flows in detail**: each HLD flow again, at function level (`file.ts` → `function()`).
5. **Types and schemas**: the important types, table columns and indexes.
6. **State machines**, where something has states.
7. **Errors**: every error code it can return, with its HTTP status and meaning.
8. **Configuration resolution**: how a setting is read, validated and defaulted.
9. **Extension points**: what an app or another package may hook into.
10. **Tests**: how the package is tested, and where.
11. **Limits and open items**: what is known not to work yet.
