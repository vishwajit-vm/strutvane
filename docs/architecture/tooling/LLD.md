# tooling: Low-Level Design

> **npm name:** none (private) · **Version read:** no released version · **Code read from:** `main` (snapshot `snap/tooling/`) · **Status:** in use
>
> Overview: [HLD](HLD.md). Back to the [architecture index](../README.md).

## 1. Source layout

```text
strutvane-tooling/
  manifest.json                    # targets, files, retired files
  package.json                     # scripts: sync, sync:check, sync:dry, ci
  scripts/sync.mjs                 # the sync engine (Node built-ins only)
  scripts/sync.test.mjs            # engine tests
  scripts/manifest.test.mjs        # the real manifest and canonical tree
  scripts/workflows.test.mjs       # YAML, npm only, pinned actions, permissions
  scripts/check-deps.test.mjs      # tests of the dependency check
  scripts/check-code-rules.test.mjs# tests of the code rules
  scripts/check-package.test.mjs   # tests of the tarball check
  scripts/publish-if-new.test.mjs  # tests of the release script with a fake npm
  canonical/.editorconfig          # whitespace
  canonical/.gitattributes         # LF endings
  canonical/.gitignore             # secrets, Docker files, build output
  canonical/.npmrc                 # npm supply-chain guards
  canonical/tsconfig.base.json     # strict TypeScript for libraries
  canonical/biome.base.json        # lint and format
  canonical/vitest.shared.ts       # test defaults and coverage thresholds
  canonical/vitest.perf.config.ts  # performance tests only
  canonical/RELEASE-READINESS.md   # R1 to R9 table, created once
  canonical/.github/workflows/ci.yml         # the gates
  canonical/.github/workflows/release.yml    # staged publishing
  canonical/.github/workflows/scorecard.yml  # weekly OpenSSF check
  canonical/.github/dependabot.yml           # weekly grouped updates
  canonical/.github/scripts/check-deps.mjs        # registry-only dependencies
  canonical/.github/scripts/check-code-rules.mjs  # no console, TODO names an issue
  canonical/.github/scripts/check-package.mjs     # tarball contents and engines
  canonical/.github/scripts/publish-if-new.mjs    # stage if new
  canonical/.claude/                             # shared memory, agent, skill
  canonical/app-template/{.gitignore,tsconfig.base.json,.github/workflows/ci.yml}  # variants
```

## 2. Public API

Nothing is published. The command line and the exported functions that tests use are the API.

```bash
node scripts/sync.mjs [--check] [--dry-run] [--repo <name>]... [--root <folder>]
```

| `sync.mjs` export | Signature |
|---|---|
| `normalize(text)` | LF line endings, exactly one final newline |
| `parseManifest(value)` | returns `Manifest` or throws |
| `planSync({canonicalDir, rootDir, manifest, repos})` | list of `Action`; reads only |
| `applySync(actions)` | writes `create` and `update`; returns the count |
| `parseArgs(argv)` | options |
| `formatReport(actions, mode)` | text report |
| `DRIFT` | `create`, `update`, `retired` |

Exit codes: 0 in sync or done, 1 drift in `--check`, 2 error.

## 3. Module by module

### 3.1 The manifest model

```mermaid
%% Types used by sync.mjs.
classDiagram
  class Manifest {
    +targets List~Target~
    +files List~ManifestFile~
    +retired List~RetiredFile~
  }
  class Target {
    +name string
    +dir string
    +profile Profile
    +note string
  }
  class ManifestFile {
    +path string
    +source string
    +when When
    +profiles List~Profile~
    +once boolean
  }
  class RetiredFile {
    +path string
    +reason string
    +profiles List~Profile~
  }
  class Action {
    +repo string
    +path string
    +status Status
    +target string
  }
  Manifest *-- Target
  Manifest *-- ManifestFile
  Manifest *-- RetiredFile
  Manifest ..> Action : planSync produces
```

1. `When` is `always` or `hasPackageJson`. `source` defaults to `path`.
2. `Status` is `create`, `update`, `unchanged`, `kept`, `retired` or one of the three `skipped-` values.

Validation in `parseManifest`: non-empty targets and files; unique target names; names match `[a-z0-9-]+`; `dir` is a name or `..` (the hub); relative paths without `..`; no two entries with the same path for one profile; a retired path cannot also be active; `retired.reason` required.

### 3.2 Targets

Targets include `framework`, `auth`, `ui`, `create-strutvane`, `logs`, `files`, `docs` (site), `tooling` and `hub` (meta), `design-crisp`, `design-vivid`, `npx`, `skeleton` (app-template), `social-login`, `search`, `import-export`, `redis`, `health`, `charts`, `queue-dashboard`, `inspector`, `dashboards`, `observability`, `activity-log`, `settings`, `agent-tools`. Retired: `.github/scripts/workspace-packages.mjs`.

### 3.3 `planSync` algorithm

```mermaid
%% Deciding what to do for one file in one repo.
flowchart TB
  f["manifest file x target repo"]:::pkg
  p{"profile takes it?"}:::pkg
  r{"repo folder exists?"}:::pkg
  j{"needs package.json and has none?"}:::pkg
  e{"copy exists?"}:::pkg
  o{"once?"}:::pkg
  s{"same after normalize?"}:::pkg
  a1["skipped-profile"]:::pkg
  a2["skipped-missing-repo"]:::pkg
  a3["skipped-no-package-json"]:::pkg
  a4["create"]:::app
  a5["kept"]:::pkg
  a6["unchanged"]:::pkg
  a7["update"]:::app
  f --> p
  p -- "no" --> a1
  p -- "yes" --> r
  r -- "no" --> a2
  r -- "yes" --> j
  j -- "yes" --> a3
  j -- "no" --> e
  e -- "no" --> a4
  e -- "yes" --> o
  o -- "yes" --> a5
  o -- "no" --> s
  s -- "yes" --> a6
  s -- "no" --> a7
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `create` and `update` are written by `applySync`.
2. After all files, each retired path that still exists is reported.
3. A canonical source file that is missing throws.

### 3.4 The CI workflow (`ci.yml`)

Triggers: push to `main`, pull requests, manual, and `workflow_call`. `permissions: contents: read`. `NODE_OPTIONS=--unhandled-rejections=strict`. Concurrency cancels superseded pull-request runs only.

| Job | Gate | Steps |
|---|---|---|
| `verify` | R1, R2 | Matrix Ubuntu, Windows, macOS x Node 24, 26; npm 11.19.0; `check-deps`; `check-code-rules`; `npm ci`; `npm audit signatures`; `npm run ci` |
| `repeat` | R2 | build once, then `npm test` three times in a row |
| `security` | R3 | full history checkout; `npm audit --omit=dev --audit-level=high`; TruffleHog with `--results=verified,unknown` |
| `package-check` | R5 | build; `check-package`; `npm pack --ignore-scripts`; `publint --strict` 0.3.25; `attw --profile esm-only` 0.18.5 |
| `integration` | R2 | runs `npm run test:integration` only if the script exists; `STRUTVANE_TEST_DOCKER=require` |

The `app-template` variant keeps `verify` and `security`, runs `repeat` without a build and has no `package-check` or `workflow_call`.

### 3.5 The release workflow (`release.yml`)

```mermaid
%% Jobs and their dependency.
flowchart LR
  t["push to main or manual"]:::actor
  g{"owner is vishwajit-vm and<br/>RELEASE_ENABLED is true"}:::pkg
  ci["job ci<br/>(calls ci.yml)"]:::pkg
  rel["job release<br/>needs ci, id-token write"]:::pkg
  none["skipped"]:::planned
  t --> g
  g -- "no" --> none
  g -- "yes" --> ci --> rel
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Concurrency group `release-<repo>` never cancels a run in progress.
2. The release job installs npm 11.19.0, runs `check-deps`, `npm ci`, `npm audit signatures`, `npm run ci` and `publish-if-new.mjs`.

### 3.6 The canonical configs, setting by setting

| File | Key settings | Why |
|---|---|---|
| `tsconfig.base.json` | `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `isolatedDeclarations`, `NodeNext`, `ES2024`, `noEmit` | each removes a class of bugs; files can be compiled one by one |
| `biome.base.json` | 2 spaces, 100 columns, LF, single quotes, no semicolons, trailing commas; `noExplicitAny`, `noNonNullAssertion`, `noConsole` (allows warn and error), `noFocusedTests` | one style, fewer mistakes |
| `vitest.shared.ts` | `passWithNoTests: false`, `allowOnly: false`, restore mocks, unstub env and globals, type tests `*.test-d.ts`, coverage 90/90/85/90 | no silent passes |
| `vitest.perf.config.ts` | only `*.perf.test.ts`, one file at a time | timings must not make the gate flaky |
| `.npmrc` | `strict-allow-scripts`, `min-release-age=1` with `@strutvane/*`, `strutvane`, `create-strutvane` excluded, `prefer-online`, `allow-git=none`, `engine-strict` | supply-chain guards |
| `.gitignore` | env files, keys, Docker files, `/logs/`, build output | no secrets or Docker files in git |
| `.gitattributes` | LF for all text, binary rules | Windows checkouts stay clean |
| `dependabot.yml` | weekly, grouped, TypeScript majors ignored | TypeScript 6 is pinned on purpose |

The `biome` `noConsole` rule allows `warn` and `error`, but `check-code-rules.mjs` forbids every `console` call in `src/`, so the stricter script decides.

### 3.7 The shared Claude memory

`canonical/.claude/ECOSYSTEM.md` is imported by every repo's `CLAUDE.md`, so a person or an AI who clones one repo gets the repository map, rules and workflow. Two helpers are synced with it: the `strutvane-ecosystem-guardian` agent (checks a change against the rules) and the `strutvane-contribute` skill (the contribution workflow). `scorecard.yml` runs the OpenSSF Scorecard weekly and on pushes to `main`, and uploads the result to code scanning.

```mermaid
%% Who reads the synced files.
flowchart LR
  e["canonical/.claude/ECOSYSTEM.md"]:::pkg
  c["each repo CLAUDE.md<br/>imports it"]:::pkg
  h(["Contributor or AI session"]):::actor
  e -- "sync" --> c
  c --> h
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. One edit reaches every repository after the next sync and commit.

## 4. Flows in detail

### 4.1 `publish-if-new.mjs`

```mermaid
%% main() of the release script.
sequenceDiagram
  autonumber
  participant M as main
  participant L as local files
  participant N as npm
  M->>L: read package.json
  M->>M: releaseTarget (private or workspaces)
  M->>L: readPendingChangesets
  M->>M: unversionedReason
  alt placeholder or pending
    M-->>M: skip
  else
    M->>N: view versions and dist-tags
    M->>N: stage list
    M->>M: decide
    alt stage
      M->>N: stage publish --provenance --tag
      opt conflict 409
        M->>N: pack dry run and view integrity
        M->>M: resolveConflict
      end
    else skip
      M-->>M: skip
    end
  end
```

1. and 2. A private package publishes nothing. A repo with workspaces fails.
3. and 4. Version `0.0.0` or `0.0.0-*`, or pending `.md` changesets (not `README.md`, not ids listed in `pre.json`), is a skip. An unreadable `pre.json` consumes nothing, so it also skips.
5. and 6. A 404 means never published.
7. `decide` returns stage with a tag, or skip.
8. to 10. On a conflict: published with the same integrity skips; different or unknown integrity fails; only staged skips and prints the integrity to compare.

Functions: `distTagFor` (stable and `next` go to `latest`, `canary` to `canary`, other ids to themselves, `latest` as an id refused), `comparePrecedence`, `compareStable`, `isPlaceholderVersion`, `pendingChangesets`, `unversionedReason`, `decide` (refuses to move `latest` backwards), `stagedVersions`, `isPublishConflict`, `resolveConflict`, `releaseTarget`, `declaresWorkspaces`, `readPendingChangesets`.

Note: on Windows the script runs `npm.cmd` through a shell; the arguments come only from the script and `package.json`.

### 4.2 `check-code-rules.mjs`

- `findConsoleUses`: any `console.<method>` or `console[` outside comment lines in `src/`.
- `findUntrackedTodos`: `TODO` or `FIXME` in `src/` or `test/` without `(#n)` or an issues URL.
- `parseAllowConsole`: exact paths under `src/`, no globs, no `..`; an entry that no longer uses the console or does not exist is itself an error.

### 4.3 `check-deps.mjs`

- `findLocalDeps`: `link:`, `file:`, `workspace:`, `portal:`, relative and absolute paths in all dependency fields, nested `overrides` and a `pnpm-workspace.yaml`.
- `findLockfileProblems`: lockfile version 3 `packages` map; every entry except the root and bundled ones must resolve from `https://registry.npmjs.org/`; links are refused.

### 4.4 `check-package.mjs`

Fails on test, fixture or coverage folders, test files, `.env*` except the example, `.npmrc`, key and certificate files, a missing README or LICENSE, `engines.node` below `>=24.3`, a source map with absolute local paths, and a repo without `CHANGELOG.md`. Private packages are skipped.

## 5. Types and schemas

`manifest.json` entry:

```json
{ "path": "tsconfig.base.json", "source": "app-template/tsconfig.base.json", "when": "hasPackageJson", "profiles": ["app-template"] }
```

`RELEASE-READINESS.md` has one row per gate: what must be true, who checks, status, evidence, date.

## 6. State machines

The version lifecycle is in the [HLD](HLD.md) §5.3. The sync has no state: each run reads the repositories again.

## 7. Errors

| Message kind | Where |
|---|---|
| `sync failed: ...` (exit 2) | bad manifest, unknown repo, unknown argument, missing canonical file |
| drift list with `+`, `~`, `!`, `?` marks | `formatReport` |
| `publish failed: ...` | invalid version, `latest` going backwards, workspaces, registry error |
| `Code rules (production readiness R1...)` | code rules |
| `Local-only or non-registry dependencies...` | check-deps |
| `Package contents (production readiness R5...)` | check-package |

## 8. Configuration resolution

- `--root` default is the parent folder of tooling; each target's `dir` is joined to it.
- A file entry without `profiles` goes to every profile.
- Version tags come from the version string only; no config overrides them.

## 9. Extension points

| Need | How |
|---|---|
| New repo | add a target with a profile |
| New shared file | add to `canonical/` and `files` |
| Variant for a profile | add it under `canonical/<profile>/` and name it with `source` |
| Create-once file | set `once: true` |
| Stop syncing a file | move it to `retired` with a reason |

## 10. Tests

`npm ci` then `npm run ci` runs Biome and `node --test` over the seven test files listed in §1. Workflow tests read the YAML and require pinned SHAs, npm only and minimal permissions; they also compare the app-template CI with the library CI so they cannot drift apart.

## 11. Limits and open items

- ADR-0020 (version branches) is proposed, not implemented.
- The JSON shape of `npm stage list` is not documented, so the script reads it defensively.
- Branch protection, repo variables and trusted publishers are set by hand.
- After a tooling change, each repo still needs its own commit and CI run.
