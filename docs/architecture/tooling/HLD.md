# tooling: High-Level Design

> **npm name:** none (private, not published) · **Version read:** no released version · **Code read from:** `main` (snapshot `snap/tooling/`) · **Laravel equivalent:** none (the role of Laravel's shared CI and coding standards) · **Status:** in use
>
> Function-level detail is in the [LLD](LLD.md). Back to the [architecture index](../README.md).

## 1. At a glance

Strutvane keeps one repository per package. Tooling stops those repositories from drifting apart. It holds the **canonical** config files and workflows, **copies** them into each repository, and **checks** that nobody changed a copy.

| Question | Answer |
|---|---|
| Why copy instead of publishing config packages? | A repo builds on its own: no dependency on tooling at install, build or CI time. Each change is a visible diff. |
| What is synced? | Editor and git settings, `.npmrc` guards, TypeScript, Biome and Vitest bases, CI, release, Scorecard, Dependabot, check scripts, shared Claude memory |
| How is drift found? | `npm run sync:check` exits 1 |
| How are releases made? | On `main`, CI **stages** the new version on npm; a maintainer approves it with 2FA |
| Where does it run? | In the local umbrella folder where repos sit side by side |

## 2. Where it sits

```mermaid
%% Tooling copies files into every repo; the repos never depend on it at run time.
flowchart LR
  canon["canonical/<br/>+ manifest.json"]:::pkg
  sync["scripts/sync.mjs"]:::pkg
  repos["package repos<br/>(framework, auth, ui, add-ons)"]:::pkg
  app["app-template repo<br/>(skeleton)"]:::app
  site["docs repo"]:::pkg
  hub["hub repo"]:::pkg
  gh[("GitHub Actions")]:::ext
  npmr[("npm registry, staged")]:::ext
  who(["Maintainer"]):::actor
  %% Copying files is not one of the six package connections.
  canon --> sync
  sync -- "file copy" --> repos
  sync -- "file copy" --> app
  sync -- "file copy" --> site
  sync -- "file copy" --> hub
  repos -- "push to main" --> gh
  gh -- "stages version (OIDC)" --> npmr
  who -- "approves with 2FA" --> npmr
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A maintainer edits a file in `canonical/`.
2. `sync.mjs` writes it into every repo whose profile takes it.
3. Each repo commits its copy and runs its own CI.
4. CI stages; only a person can make a version live.

## 3. Responsibilities and non-goals

| It does | It does not |
|---|---|
| Hold the standards once | Publish anything itself |
| Sync by profile, with per-profile variants | Delete files (retired files are only reported) |
| Provide the CI gates R1, R2, R3, R5 and the release flow | Replace human review, R3 security review or R7 docs |
| Refuse local or non-registry dependencies | Manage repository settings (branch rules, secrets, variables) |

## 4. Building blocks

```mermaid
%% The pieces of tooling.
flowchart TB
  man["manifest.json<br/>targets, files, retired"]:::pkg
  c1["canonical/ configs<br/>tsconfig, biome, vitest, npmrc"]:::pkg
  c2["canonical/.github/workflows<br/>ci, release, scorecard"]:::pkg
  c3["canonical/.github/scripts<br/>check-deps, check-code-rules,<br/>check-package, publish-if-new"]:::pkg
  c4["canonical/.claude<br/>ecosystem memory, agent, skill"]:::pkg
  eng["scripts/sync.mjs"]:::pkg
  tst["scripts/*.test.mjs"]:::pkg
  man --> eng
  c1 --> eng
  c2 --> eng
  c3 --> eng
  c4 --> eng
  tst --> eng
  tst --> c2
  tst --> c3
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `manifest.json` says which repo has which **profile** and which files each profile gets.
2. The tests guard the engine, the manifest, the workflows and the check scripts.

### 4.1 Profiles

| Profile | For | Gets |
|---|---|---|
| `library` | published package repos | everything, including release and `RELEASE-READINESS.md` |
| `app-template` | the skeleton | npm guards, Biome, its own tsconfig, `.gitignore` and CI, code rules; no release, publint or attw |
| `site` | the docs site | editor, git, Claude files and Dependabot |
| `meta` | hub and tooling | editor, git, Claude files, Dependabot and Scorecard |

## 5. Key flows

### 5.1 Changing a shared config

```mermaid
%% From one edit to every repo.
sequenceDiagram
  autonumber
  actor M as Maintainer
  participant T as tooling
  participant R as package repo
  M->>T: edit canonical file and explain why
  M->>T: npm run sync dry run
  T-->>M: list of files that would change
  M->>T: npm run sync
  T->>R: write files
  M->>R: npm ci and npm run ci
  M->>R: commit sync and open a pull request
  M->>T: pull request linking the repo commits
```

1. to 3. The dry run shows the blast radius first.
4. and 5. Sync writes only listed files, and only where the content differs.
6. to 8. Each repo proves it still passes before committing.

### 5.2 Push to main, to a live version

```mermaid
%% The release path, including the human gate.
sequenceDiagram
  autonumber
  actor M as Maintainer
  participant G as GitHub Actions
  participant CI as ci.yml jobs
  participant P as publish-if-new.mjs
  participant N as npm
  M->>G: push chore release commit to main
  G->>G: RELEASE_ENABLED is true
  G->>CI: call ci.yml (verify, repeat, security, package-check, integration)
  CI-->>G: all green
  G->>G: npm ci, audit signatures, npm run ci
  G->>P: run
  P->>N: view versions and staged list
  alt version is new
    P->>N: stage publish with provenance
  else already there
    P-->>G: skip
  end
  M->>N: approve staged version with 2FA
  N-->>M: version is live
```

1. The version was set earlier with `npx changeset version` (ADR-0016).
2. Without the repo variable the workflow is skipped.
3. and 4. One red job stages nothing, because `release` `needs` the `ci` job.
5. The build that is staged is gated again on this runner.
6. to 10. Placeholders and pending changesets are skipped; otherwise the version is staged if new.
11. and 12. The only way to go live is a person with 2FA (ADR-0018).

### 5.3 The life of a version

```mermaid
%% States of one package version.
stateDiagram-v2
  [*] --> Changeset : contributor adds a changeset
  Changeset --> Versioned : npx changeset version, commit
  Versioned --> Gated : push to main, ci.yml runs
  Gated --> Failed : a gate is red
  Gated --> Staged : npm stage publish
  Staged --> Live : maintainer approves
  Failed --> Versioned : fix and push
  Live --> [*]
```

1. Nothing reaches `Live` without both CI and a person.

### 5.4 The gates in one table

| Gate | Checked by |
|---|---|
| R1 code | `verify` job: lint, type check, `check-code-rules` |
| R2 tests | `verify` matrix, `repeat`, `integration` |
| R3 security | `security` job (the written review is done by people and agents) |
| R4 resilience | repo test suites, not a tooling job |
| R5 packaging | `package-check` job |
| R6 to R9 | people, the hub and the release flow; tooling provides `RELEASE-READINESS.md` for evidence |

## 6. Data it owns

None: no database. Its data is `manifest.json` and the canonical files.

## 7. Configuration

| Setting | Where | Effect |
|---|---|---|
| Targets and files | `manifest.json` | what is synced where |
| `RELEASE_ENABLED` | GitHub repo variable | turns releases on |
| `strutvane.allowConsole` | a repo's `package.json` | exact `src/` files that may print |
| `allowScripts` | a repo's `package.json` | install scripts that may run |
| Trusted publisher | npmjs.com settings | workflow `release.yml`, no environment, publish and dist-tag unticked |

There are no `.env` keys.

## 8. Security

| Threat | Protection |
|---|---|
| Malicious dependency install script | `strict-allow-scripts=true` |
| Brand-new malicious release | `min-release-age=1` (own packages excluded) |
| Git dependencies | `allow-git=none`, plus `check-deps.mjs` lockfile check |
| Stolen npm token | there is none: trusted publishing with OIDC |
| Compromised CI publishing | staged only; human 2FA approval |
| Moved GitHub Action tags | actions pinned to full commit SHAs |
| Secrets in history | TruffleHog with pinned image digest |
| Vulnerable runtime dependency | `npm audit --omit=dev --audit-level=high` |
| Registry tampering | `npm audit signatures` |
| Leaking files in a tarball | `check-package.mjs` |
| Path traversal in the manifest | `parseManifest` refuses `..` and absolute paths |
| Too much token power | workflow `permissions: contents: read`; `id-token: write` only on the release job |

## 9. Failure handling

| Failure | Behaviour |
|---|---|
| Broken manifest | sync stops before writing (exit 2) |
| Target repo not cloned | listed with `?`, never fails the check |
| Repo still has a retired file | `--check` fails until it is deleted |
| Staged list cannot be read | warning; staging may still succeed or hit 409 |
| npm answers 409 | skip only if the published integrity equals this build's; else fail |
| Registry lookup fails (not 404) | the release job fails |
| Flaky test | the `repeat` job fails |

## 10. Install and enable

No `node strut` command. To use it, clone it next to the other repos and run `npm ci`, then `npm run sync`. To add a repo, add a target to `manifest.json`. To enable releases, set up the trusted publisher and the variable.

## 11. Decisions and references

- [ADR-0006](../../adr/0006-docker-local-only.md), [ADR-0016](../../adr/0016-release-flow-version-on-main.md), [ADR-0018](../../adr/0018-staged-npm-publishing.md), [ADR-0020](../../adr/0020-versioning-branches-and-support-policy.md) (proposed)
- [Production readiness, gates R1 to R9](../../19-production-readiness.md)
- [skeleton](../skeleton/HLD.md), [docs-site](../docs-site/HLD.md), [create-strutvane](../create-strutvane/HLD.md)

Where the docs differ from the code:

1. ADR-0020 is still "Proposed"; its version branches and `release` environment are not in `release.yml`.
2. The R5 and R6 gates are partly outside tooling: docs/19 names a nightly ecosystem job that no canonical file defines.
3. Comments in `tsconfig.base.json` and `vitest.shared.ts` say `pnpm sync`; the project uses `npm run sync`.
4. The manifest has no target for some repos that have feature branches (for example `tags`, `comments`, `privacy`, `backup`, `api-explorer`).
