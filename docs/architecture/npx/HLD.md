# npx (`strutvane`): High-Level Design

> **npm name:** `strutvane` · **Version read:** 0.2.1 · **Code read from:** `main` (snapshot `snap/npx/`) · **Laravel equivalent:** the global `laravel` command (only its "find the project" part) · **Status:** released
>
> Function-level detail is in the [LLD](LLD.md). Back to the [architecture index](../README.md).

## 1. At a glance

`npx strutvane <command>` is a small **guard**. Inside a Strutvane project it runs exactly what `node strut <command>` runs, with the project's own framework. Outside a project it only prints help, the version or how to create an app. It never installs or downloads anything.

| Fact | Value |
|---|---|
| Runtime dependencies | none, and no install scripts |
| Node | 24.3 or newer |
| Exposed exports | only `./package.json`; the product is one bin, `strutvane` |
| Why it exists | a friendly, safe first command; `npx` users do not need to know about `strut.js` |
| Safety idea | it runs code from a folder, so it checks that folder very carefully first |

One important fact: the framework **also** declares a `strutvane` program. Inside a project with dependencies installed, `npx strutvane` resolves to `node_modules/.bin/strutvane`, which is the framework's, not this package. This package therefore runs mainly outside a project, before `npm install`, or with `npx strutvane@<version>`.

## 2. Where it sits

```mermaid
%% The guard and what it may start.
flowchart LR
  dev(["Developer"]):::actor
  g["strutvane (npx guard)"]:::pkg
  strut["project strut.js"]:::app
  fwbin["project framework<br/>strutvane program"]:::pkg
  cs["create-strutvane"]:::pkg
  npmreg[("npm registry")]:::ext
  dev -- "npx strutvane args" --> g
  g -- "node strut.js args (child process)" --> strut
  g -- "or node framework bin args (no strut.js)" --> fwbin
  g -. "prints the command, never runs it" .-> cs
  %% npm downloads the guard itself; the guard downloads nothing.
  npmreg -- "npx fetches the guard" --> g
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The developer runs the command anywhere.
2. Inside a project the guard starts a child Node process. It does not import the project.
3. It never calls another package's API, so none of the six allowed connections of the [integration map](../../17-integration-map.md) applies. It only reads the project's `package.json` to decide whether to trust it.
4. Outside a project it prints the `npm create strutvane@latest` command.

## 3. Responsibilities and non-goals

| It does | It does not |
|---|---|
| Find the nearest project above the working folder | Search above the home folder, temp folder or drive root |
| Verify trust and real paths | Run code through links |
| Run with no shell and pass exit codes and signals | Parse or change your arguments |
| Print short, safe messages | Install, download or update anything |
| Stop recursive loops | Replace `node strut` in Docker mode (it only runs what `strut.js` runs) |

## 4. Building blocks

```mermaid
%% The files of the guard.
flowchart TB
  bin["bin.ts<br/>process wiring"]:::pkg
  main["main.ts<br/>the decision"]:::pkg
  proj["project.ts<br/>find project"]:::pkg
  bound["boundary.ts<br/>which folders are allowed"]:::pkg
  man["manifest.ts<br/>untrusted JSON"]:::pkg
  tgt["target.ts<br/>what to run"]:::pkg
  child["child.ts<br/>spawn and signals"]:::pkg
  msg["messages.ts<br/>all texts"]:::pkg
  ver["version.ts"]:::pkg
  bin --> main
  main --> proj
  proj --> bound
  proj --> man
  main --> tgt
  tgt --> bound
  tgt --> man
  main --> child
  main --> msg
  main --> ver
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Only `bin.ts` may use `console`.
2. `main.ts` receives every process fact as an argument, so it is fully testable.

## 5. Key flows

### 5.1 Inside a project

```mermaid
%% A command inside a project.
sequenceDiagram
  autonumber
  actor D as Developer
  participant G as main.ts
  participant P as findProject
  participant T as resolveTarget
  participant C as runChild
  participant S as strut.js
  D->>G: npx strutvane migrate
  G->>G: check Node and loop depth
  G->>P: find project from cwd
  P-->>G: trusted project root
  G->>T: what to run
  T-->>G: real path of strut.js
  G->>C: node strut.js migrate
  C->>S: spawn without a shell
  S-->>C: exit code or signal
  C-->>D: same exit code or signal
```

1. The developer runs a command.
2. Old Node or a loop ends here with exit 1.
3. and 4. The first folder upwards with `strut.js` or the framework in `package.json` decides.
5. and 6. Without `strut.js` the framework's own program is chosen instead.
7. to 10. The child inherits the terminal. Its result comes back unchanged.

### 5.2 Outside a project

```mermaid
%% Outside a project the guard only prints.
flowchart TB
  a["argv"]:::actor
  h{"none, help, -h, --help?"}:::pkg
  v{"--version, -v, -V?"}:::pkg
  n{"new, create, init?"}:::pkg
  p1["help text, exit 0"]:::pkg
  p2["strutvane version, exit 0"]:::pkg
  p3["npm create command, exit 2"]:::pkg
  p4["needs a project, exit 2"]:::pkg
  a --> h
  h -- "yes" --> p1
  h -- "no" --> v
  v -- "yes" --> p2
  v -- "no" --> n
  n -- "yes" --> p3
  n -- "no" --> p4
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Exit 0 is for information. Exit 2 means nothing was done.

### 5.3 Refusals

```mermaid
%% Every way the guard says no.
stateDiagram-v2
  [*] --> Checks
  Checks --> TooOld : Node below 24.3
  Checks --> Loop : started by itself
  Checks --> Untrusted : candidate not trusted
  Checks --> Refused : path or framework check failed
  Checks --> Running : everything passes
  TooOld --> [*] : exit 1
  Loop --> [*] : exit 1
  Untrusted --> [*] : exit 1
  Refused --> [*] : exit 1
  Running --> [*] : child exit code
```

1. Each refusal prints what happened and how to fix it. Nothing runs.

### 5.4 What a user sees

| You are | You type | You get |
|---|---|---|
| in an empty folder | `npx strutvane` | the version line, "no project found", and `npm create strutvane@latest my-app` |
| in a project | `npx strutvane list` | the same list as `node strut list` |
| in another user's project (Linux or macOS) | any command | "it belongs to another user" and how to fix it |
| in a linked project folder | any command | the real folder to open instead |

Every refusal message says what happened and how to fix it, in plain words. Paths are cleaned of control characters before printing.

## 6. Data it owns

None: the guard stores nothing. It only reads `package.json` files (at most 1 MiB each).

## 7. Configuration

None: there are no config files or `.env` keys. Two environment variables matter:

| Variable | Role |
|---|---|
| `STRUTVANE_NPX_DEPTH` | set by the guard on the child to stop loops |
| `STRUTVANE_IN_CONTAINER` | when `1`, a root-owned project folder is accepted (the app's Docker container) |

On Windows the child also gets `NoDefaultCurrentDirectoryInExePath=1`.

## 8. Security

| Threat | Protection |
|---|---|
| A `strut.js` planted in a folder | It is trusted only if `package.json` lists `@strutvane/framework` |
| A project planted higher up | Search stops at the drive root, temp folder and above home; the nearest candidate wins |
| Another user's folder (POSIX) | Ownership must match, except the root-owned case inside the dev container |
| A link leading elsewhere | A linked project root or `strut.js` is refused; real paths must stay inside |
| A hostile framework package | It must be named correctly, with a plain relative script in `bin`, inside the package |
| Shell injection | `spawn` with `shell: false` and an argument array |
| Terminal escape tricks | All outside text has control characters removed and is length-capped |
| A planted program on Windows | `NoDefaultCurrentDirectoryInExePath` |
| Supply chain | no dependencies, no install scripts, provenance on publish |

## 9. Failure handling

| Failure | Result |
|---|---|
| Unreadable or odd `package.json` | treated as "no manifest" |
| Project folder disappears | `root-unreadable`, exit 1 |
| Dependencies missing and no `strut.js` | `framework-missing` with the `npm install` hint |
| Child cannot start | message, exit 1 |
| Signal to the guard | forwarded when correct (see [LLD](LLD.md) §4.3); the guard never exits before the child |

## 10. Install and enable

Do **not** add it to a project. Use it through `npx` only. A project already has the `strutvane` program from the framework; `node strut doctor` reports this package as absorbed if it is installed in an app.

## 11. Decisions and references

- [Blueprint](../../18-v2-blueprint.md): "`npx strutvane` also works"
- [Production readiness](../../19-production-readiness.md), [ADR-0018](../../adr/0018-staged-npm-publishing.md)
- [create-strutvane](../create-strutvane/HLD.md), [skeleton](../skeleton/HLD.md), [framework](../framework/HLD.md)

Where the docs differ from the code: the README says `npx strutvane migrate` does the same as `node strut migrate`, but inside an installed project the framework's own program is what npx finds (see §1). `NEXT.md` mentions `@next` and `0.2.0-next.0`; the code always suggests `@latest` and the version read is 0.2.1.
