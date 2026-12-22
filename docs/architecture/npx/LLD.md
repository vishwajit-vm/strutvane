# npx (`strutvane`): Low-Level Design

> **npm name:** `strutvane` · **Version read:** 0.2.1 · **Code read from:** `main` (snapshot `snap/npx/`) · **Laravel equivalent:** the global `laravel` command · **Status:** released
>
> Overview: [HLD](HLD.md). Back to the [architecture index](../README.md).

## 1. Source layout

```text
strutvane-npx/
  package.json          # name strutvane, bin dist/bin.mjs, no dependencies, allowConsole src/bin.ts
  tsdown.config.ts      # one entry (bin), ESM, node24, no type declarations
  src/bin.ts            # connects main() to the real process; re-raises signals
  src/main.ts           # the decision: Node, loop, project, target, run or print
  src/project.ts        # nearest project upwards
  src/boundary.ts       # folders that may never be a project; containment; ownership
  src/target.ts         # strut.js or framework bin, checked on real paths
  src/child.ts          # spawn without a shell, exit codes, signal forwarding
  src/manifest.ts       # bounded, forgiving package.json reader
  src/messages.ts       # every printed text, sanitised
  src/version.ts        # MIN_NODE, ownVersion, isNodeSupported
  test/                 # unit, attack and end-to-end tests
```

## 2. Public API

There is **no library API**. The only export is `./package.json`. The public surface is the command:

| Command | Outside a project | Inside a project |
|---|---|---|
| no arguments, `help`, `--help`, `-h` | help, exit 0 | passed to the project |
| `--version`, `-v`, `-V` | version, exit 0 | passed to the project |
| `new`, `create`, `init` | prints the installer command, exit 2 | passed to the project |
| anything else | "needs a project", exit 2 | run by the project |

Exit codes of the guard (`EXIT` in `main.ts`): `OK` 0, `FAILURE` 1, `USAGE` 2. The project's own codes pass through.

## 3. Module by module

### 3.1 `main.ts`

```mermaid
%% Types of main.ts.
classDiagram
  class GuardEnvironment {
    +cwd string
    +env ProcessEnv
    +execPath string
    +platform Platform
    +nodeVersion string
    +version string
    +stdinIsTTY boolean
    +stdout(text) void
    +stderr(text) void
    +boundary BoundaryFacts
    +run ChildRunner
  }
  class Outcome {
    +exitCode number
    +signal Signals
  }
  GuardEnvironment ..> Outcome : main() returns
```

1. `boundary` and `run` are optional; defaults are the real facts and `runChild`.
2. An `Outcome` has a signal only when the child died of one.

| Function | Does |
|---|---|
| `main(argv, env)` | the whole decision; never throws for expected situations |
| `childEnvironment(env, platform, depth)` | user environment plus the depth counter and, on Windows, `NoDefaultCurrentDirectoryInExePath` |
| `depthOf(env)` | reads 1 to 3 digits, else 0 |
| `outside(argv, start, env)` | prints for a folder without a project |

Constants: `EXIT`, `DEPTH_ENV = 'STRUTVANE_NPX_DEPTH'`.

### 3.2 `project.ts` and `boundary.ts`

```mermaid
%% Search results.
classDiagram
  class ProjectSearch {
    +kind string
    +root string
    +dir string
    +reason UntrustedReason
    +start string
  }
  class BoundaryFacts {
    +home string
    +temp string
    +uid number
    +inContainer boolean
  }
  ProjectSearch ..> BoundaryFacts : decided with
```

1. `kind` is `project`, `untrusted` or `none`.
2. `reason` is `strut-without-framework` or `not-owned`.

| Function | Rule |
|---|---|
| `findProject(start, facts)` | walks up; stops at a forbidden folder; the first folder with `strut.js` or the framework is the candidate |
| `isForbiddenProjectDir` | root, temp folder itself, or a strict ancestor of home; checks both the given and real spelling |
| `isInside(parent, child)` | compares whole path segments with `path.relative`, so `/srv/app-evil` is not inside `/srv/app` |
| `isAllowedOwner` | current user; or root when inside the container |
| `isOwnedByCurrentUser` | always true on Windows (no uid) |

Comparisons ignore case on Windows and macOS. These rules mirror the framework's `console/project/boundary.ts` and are copied, not imported, because this package must work with nothing installed.

### 3.3 `target.ts`

```mermaid
%% What can run, or why not.
classDiagram
  class Target {
    +kind string
    +root string
    +script string
    +via string
    +reason RefusalReason
    +path string
    +realPath string
  }
```

1. `kind` is `run` or `refused`; `via` is `strut.js` or `framework`.

| Function | Rule |
|---|---|
| `resolveTarget(root)` | root readable and not a link; `strut.js` a regular file inside the real root; else the framework |
| `frameworkTarget` | the package folder's real path inside the root; name `@strutvane/framework`; safe `bin`; real file inside the package |
| `isSafeBinPath` | not empty, at most 512 characters, no NUL, not absolute on any platform, no drive letter, no `..`, ends `.js`, `.mjs` or `.cjs` |
| `frameworkBin` | string `bin`, or own property `strutvane` |

### 3.4 `child.ts`

`HANDLED_SIGNALS` = `SIGINT`, `SIGTERM`, `SIGHUP`, `SIGBREAK`. `runChild(request)` resolves to `exit`, `signal` or `error` and never rejects. `signalExitCode(signal)` is 128 plus the signal number, or 1.

### 3.5 `manifest.ts`, `version.ts`, `messages.ts`

| Item | Behaviour |
|---|---|
| `readJsonObject` | undefined if missing, not a file, over 1 MiB, invalid JSON or not an object; strips a byte-order mark |
| `declaresFramework` | `dependencies` or `devDependencies` own string property only |
| `ownVersion` | from its own `package.json`, else `0.0.0` |
| `isNodeSupported` | `major.minor.patch` comparison; anything odd is "too old" |
| `printable` | removes control characters and caps length (200 by default) |
| `createCommand` | `npm create strutvane@latest <name>`; only a simple name is echoed back |

## 4. Flows in detail

### 4.1 The decision

```mermaid
%% main(), step by step.
sequenceDiagram
  autonumber
  participant B as bin.ts
  participant M as main
  participant V as isNodeSupported
  participant F as findProject
  participant R as resolveTarget
  participant C as runChild
  B->>M: argv and process facts
  M->>V: nodeVersion
  M->>M: depthOf(env)
  M->>F: cwd and boundary facts
  alt untrusted
    M-->>B: untrustedText, exit 1
  else none
    M-->>B: outside(argv), exit 0 or 2
  else project
    M->>R: root
    alt refused
      M-->>B: refusalText, exit 1
    else run
      M->>C: execPath, script, args, cwd root
      C-->>M: outcome
      M-->>B: exit code or signal
    end
  end
```

1. `bin.ts` passes real process values in.
2. Node older than `MIN_NODE` stops here.
3. A depth of 1 or more means `strut.js` called `npx strutvane` again; stop.
4. The search result drives the three branches.
5. The target is resolved and checked.
6. The script path is the real path, so what was checked is what runs.

### 4.2 The walk up

```mermaid
%% findProject loop.
flowchart TB
  s["start = resolved cwd"]:::pkg
  f{"forbidden folder?"}:::pkg
  none["none"]:::pkg
  m{"strut.js exists, or<br/>framework declared?"}:::pkg
  d{"framework declared?"}:::pkg
  u1["untrusted: strut-without-framework"]:::pkg
  o{"owned?"}:::pkg
  u2["untrusted: not-owned"]:::pkg
  ok["project"]:::app
  up["go to parent"]:::pkg
  s --> f
  f -- "yes" --> none
  f -- "no" --> m
  m -- "no" --> up
  up --> f
  m -- "yes" --> d
  d -- "no" --> u1
  d -- "yes" --> o
  o -- "no" --> u2
  o -- "yes" --> ok
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A `strut.js` that is a folder or a broken link still counts as a marker, so it is refused, not skipped.
2. Reaching the file-system root also ends with `none`.
3. An ancestor above a candidate is never considered.

### 4.3 Signals

| Situation | Forwarded to the child? | Why |
|---|---|---|
| Windows, any signal | no | the console already sends Ctrl+C to all processes; "sending" a signal there kills outright |
| POSIX, `SIGINT` with a terminal | no | the terminal already sent it to the whole group; a second one can mean "force quit" |
| POSIX, `SIGINT` without a terminal | yes | only the guard received it |
| POSIX, `SIGTERM`, `SIGHUP` | yes | only the guard received it |
| Child already exited | no | nothing to signal |

When the child dies of a signal, `bin.ts` calls `process.kill(process.pid, signal)` on POSIX so the parent shell sees the truth; on Windows the exit code is 128 plus the number.

### 4.4 Worked examples

| Situation | What happens |
|---|---|
| `cd shop/app/models` then `npx strutvane migrate` | walks up to `shop`, runs `shop/strut.js migrate` with `cwd` set to `shop` |
| A project made by hand with no `strut.js` | runs the framework's `strutvane` bin from `node_modules` |
| `strut.js` exists, `package.json` does not list the framework | refused with `strut-without-framework`, even if a real project lies above |
| Project opened through a link | refused with `root-is-link`, and the message names the real folder |
| `npx strutvane new shop` in an empty folder | prints `npm create strutvane@latest shop`, exit 2 |
| `npx strutvane new 'a; rm -rf x'` | the name is not echoed; the placeholder `<name>` is shown |
| Fresh clone, no `npm install`, no `strut.js` | `framework-missing` with the install hint |

### 4.5 Why the child runs this way

| Choice | Reason |
|---|---|
| `process.execPath` as the program | the same Node that runs the guard, no PATH lookup |
| arguments after the script path | a flag such as `--require` stays a script argument, not a Node option |
| `shell: false` | characters such as `&`, `$` and `%` arrive as plain text |
| `stdio: inherit` | prompts and colours work as with `node strut` |
| `windowsHide: true` | no console window flashes |
| `cwd` = project root | the same folder `node strut` uses |

```mermaid
%% Exit and signal handling in bin.ts.
flowchart LR
  o["Outcome"]:::pkg
  e["process.exitCode = exitCode"]:::pkg
  q{"signal and not Windows?"}:::pkg
  k["process.kill(process.pid, signal)"]:::pkg
  d["end"]:::actor
  o --> e --> q
  q -- "yes" --> k
  q -- "no" --> d
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The exit code is set first.
2. On POSIX the guard then kills itself with the child's signal, so a shell sees the real reason.

## 5. Types and schemas

No database, no files written. The only schema read is `package.json`: fields `name`, `dependencies`, `devDependencies`, `bin`, `version`.

## 6. State machines

```mermaid
%% The life of one child process.
stateDiagram-v2
  [*] --> Spawning
  Spawning --> Running : started
  Spawning --> Failed : error event
  Running --> Exited : exit code
  Running --> Killed : signal
  Failed --> [*]
  Exited --> [*]
  Killed --> [*]
```

1. `runChild` settles exactly once and then removes its signal listeners.

## 7. Errors

The guard has no error codes; it has reason values, each with a message in `messages.ts`.

| Reason | Meaning |
|---|---|
| `strut-without-framework` | `strut.js` without the framework listed |
| `not-owned` | another user's folder |
| `root-unreadable` | folder gone or unreadable |
| `root-is-link` | the root is a link; the real folder is named |
| `strut-not-file` | link or not a file |
| `strut-outside-root` | really lives elsewhere |
| `framework-missing` | not installed |
| `framework-outside-root` | linked outside the project |
| `framework-invalid` | wrong name or unsafe program |

Other texts: `loopText`, `nodeTooOldText`, `startFailedText`.

## 8. Configuration resolution

There is nothing to resolve. `BoundaryFacts` come from `os.homedir()`, `os.tmpdir()`, `process.getuid` and `STRUTVANE_IN_CONTAINER`.

## 9. Extension points

None on purpose. `GuardEnvironment.boundary` and `run` exist for tests only.

## 10. Tests

| File | Covers |
|---|---|
| `main.test.ts` | outside output, pass-through, refusals, Node floor, loop |
| `project.test.ts` | search rules, planted and linked folders |
| `target.test.ts` | path containment, bin safety, links and junctions |
| `boundary.test.ts` | inside, forbidden, ownership |
| `child.test.ts` | exit codes, signals, no-shell arguments |
| `manifest`, `messages`, `version`, `package` tests | bounded reads, sanitising, package rules |
| `bin.e2e.test.ts` | real process: output, exit codes, quoting |

Attack tests are named `attack:`. File-symlink and POSIX signal tests are skipped on Windows without the needed rights; CI on Linux runs them. `npm run ci` is biome, `tsc`, vitest with coverage, `tsdown`.

## 11. Limits and open items

- Inside an installed project npx runs the framework's `strutvane` program instead (see the [HLD](HLD.md) §1). Changing that needs a decision about the framework's bin name *(planned or open)*.
- On Windows signals are not forwarded.
- The rules are mirrored from the framework; the two copies must be kept in step.
