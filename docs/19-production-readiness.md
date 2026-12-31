# 19. Production readiness protocol

- **Status:** Active (project lead, 2026-11-15: "everything must be production ready, ready to deploy on npm")
- **Applies to:**
  - every repo and npm package, both code already built and code in progress;
  - every spike's code once it is ported into a package.
- **Related:** [13 testing strategy](13-testing-strategy.md), [12 security model](12-security-model.md), [17 integration map](17-integration-map.md), [ADR-0018 staged publishing](adr/0018-staged-npm-publishing.md), [ADR-0020 versioning](adr/0020-versioning-branches-and-support-policy.md), [18 blueprint](18-v2-blueprint.md)

## The rule

A package version reaches npm `latest` **as 1.0 or later** only when **every gate below (R1–R9) passes and has evidence**. *(Amended 2026-11-19, decision #131, and confirmed 2026-12-05, decision #140: before 1.0, every approved `0.x` release goes to `latest` so `npm install` gets the newest version, and each one still passes the machine-checked parts in CI. **R1–R9 are the bar for 1.0:** the gates below stay binding for 1.0 and every later version.)* Gates are checked by machines wherever possible, and a failing gate blocks the release. Nothing is "done" because someone says so: it is done when the evidence exists.

- **Spikes** are never published. Their code is ported into a package and then has to pass every gate there.
- **v1 packages** that are already on npm under `next` are held to the same gates before any v2 release.

## Gates

| Gate | What must be true | How it is checked |
|---|---|---|
| **R1 Code** | Strict TypeScript, ESM. No `any`, no non-null assertions, no decorators. Lint clean. No `console.*` in package code (use the `Logger`). No TODO or FIXME without an issue link. A friendly TSDoc block on every export (what, why, example). | CI: `npm run ci` (Biome and `tsc`); a grep check for TODO and `console.` |
| **R2 Tests** | The full gate is green on Node 24 and 26, on Linux, Windows and macOS. Coverage is at least 90/90/85/90. Public types have type-level tests that prove misuse fails to compile. There is no flaky test (3 green runs in a row), no open handles, and no unhandled rejections (`--unhandled-rejections=strict`). | The CI matrix, a repeat job and the hanging-process reporter |
| **R3 Security** | A written threat model for the package's attack surface. Attack-style tests for that surface (tenancy, injection, CSRF, sessions, enumeration, uploads, rate limits, as relevant). Every parser is fuzzed. A security review with **0 open critical or high** findings. `npm audit --omit=dev` shows 0 high or critical. A secrets scan is clean. Every security fix ships with a regression test for its whole class. | The `security-reviewer` agent report; CI audit and secrets jobs |
| **R4 Resilience** | Failure scenarios are named and tested: a dependency down or slow, timeouts, partial failure, shutdown with work in flight, restart. The package fails closed with friendly errors. Retries are idempotent. Every server or long-running process passes a soak test with no growth in heap, handles or connections. | Resilience suites; `npm run test:soak` (outside the default gate, required before release) |
| **R5 Packaging** | `publint` and `@arethetypeswrong/cli` are clean. `npm pack` contents are reviewed: no tests, fixtures, secrets or local source-map paths. Every `exports` path resolves in Node ESM and in TypeScript (node16 and bundler resolution). `engines.node` is `>=24.3`. Peer ranges are correct, and an app ends up with exactly one copy of the framework. LICENSE, README and CHANGELOG are present. A changeset exists. | The CI `package-check` job |
| **R6 Integration** | The package installs alone, and together with every other published package in any order, with identical results. Re-installing changes nothing. `.env.example` lists every env var the code reads and contains no secrets. Boot fails closed on missing or bad config. Only the six allowed connections are used (doc 17). The acceptance app (Northwind Ops, built by the installer) is green with this version. | The hub's nightly ecosystem job ([below](#the-ecosystem-nightly-r6), since 2027-01-01); the installer end-to-end test |
| **R7 Docs** | Every public feature has a page on the versioned docs site, with tested examples. The upgrade guide has an entry for anything that changed. No "Coming in" marker remains on anything announced as shipped. **The same change** also updates the docs site's packages data (status: available, preview, planned, shelved or retired, with the replacement), the "What's new in 0.N" page, the versioning/support table and the deprecation list. That covers every new feature, deprecation, retirement, repo archive or version bump. | Docs site tests (writing guide, links, examples, a packages-data completeness check) |
| **R8 Release** | The version follows ADR-0020. Publishing is staged by CI through trusted publishing with provenance and approved with 2FA by a maintainer (ADR-0018). The dist-tag is correct. There are release notes and a rollback plan (`npm deprecate`, plus moving the dist-tag back). The support table (`versions.json`) is updated. | The release workflow; owner approval |
| **R9 Operations** | Logging goes only through the framework `Logger`, with redaction (ADR-0022). Health and readiness checks are registered where relevant. No debug tool is reachable in production. | Tests plus `security:check` |

## Docs are the spec (project lead, 2026-11-15)

The 0.2.x docs site's sidebar structure is approved and stays in this order:
1. Prologue
2. Getting Started
3. Architecture Concepts
4. The Basics
5. Digging Deeper
6. Security
7. Database
8. ORM
9. Auto CRUD & UI
10. Testing
11. Packages
12. CLI Reference

The project is **built to match the docs**. Each page describes the behaviour, API and output that the code must deliver.
- When code and docs differ, that's a bug in one of them. Fix the code, or change the docs through a recorded decision (`spikes/CONSISTENCY-*.md` or an ADR). Never leave them apart silently.
- A feature is done only when its page has no "Coming in" marker and its examples are tested against the real package.
- New Laravel-equivalent topics get a page in the matching group (see doc 20).

## The ecosystem nightly (R6)

*Added 2027-01-01.* R6 can't be checked inside one package's repo: its CI never installs the sibling packages. The hub's workflow `.github/workflows/ecosystem-nightly.yml` does, from **public npm only**, every night at 01:17 UTC (and on demand: Actions → "Ecosystem nightly" → Run workflow, with an optional create-strutvane version). It also runs on any pull request that changes it. The driver is `scripts/nightly/driver.mjs`; its rules are pure functions in `scripts/nightly/lib.mjs`, unit-tested by `lib.test.mjs` (the hub's `ci.yml` runs every `scripts/**/*.test.mjs` on pull requests).

The matrix has six entries (updated 2027-01-01). The database servers are service containers that the app reaches with the installer's own-server flags:

| Entry | Database | Node | App |
|---|---|---|---|
| `sqlite` | SQLite | 24 | plain |
| `sqlite-node26` | SQLite | 26 | plain |
| `postgres` | PostgreSQL 18 | 24 | plain |
| `postgres-teams` | PostgreSQL 18 | 24 | teams (`--teams --tenant switcher`): row-level security on |
| `mysql` | MySQL 8.4 | 24 | plain |
| `mariadb` | MariaDB 11 | 24 | plain. MariaDB is not a separate installer choice: it is `--db mysql` against a MariaDB server. The job prints the `DB_CONNECTION` setup wrote: `mysql` with create-strutvane 0.5.8 on 2027-01-01, although the installer's env template says it writes `mariadb` for a MariaDB server |

Each entry runs one job:

1. builds an app with `npx create-strutvane@latest nightly-app --db <db> --no-docker --admin-password type --features none --yes` (plus `--teams --tenant switcher` for the teams entry). The admin password is random per run, masked, and passed only through `STRUT_ADMIN_PASSWORD`;
2. lists the `@strutvane` scope on the registry (the source `node strut add` lists too) and installs every **released add-on**: a `latest` that is not a `0.0.0-reserved` placeholder, not deprecated, not a design, not framework/auth/ui, with a `strutvane.installer`. Each is added with `node strut add <id> --yes` in a **seeded random order** (the seed is in the report, so an order can be replayed: "in any order"). An add-on whose `peerDependencies` or `strutvane.compat` excludes the framework the installer gave the app is reported as **incompatible** and fails the night;
3. generates a resource (`node strut make:migration create_widgets_table --seeder` plus a `title` column), runs `node strut migrate`, `node strut doctor` and `node strut build`;
4. boots it with `node strut start`, waits for `/up` = 200, and checks over HTTP: `/api/health`; deny by default (signed-out request 401, wrong password refused); sign-in through `/api/auth/sign-in` and `/api/auth/user` with the admin role; the generated CRUD API end to end (seeded list, a write without the CSRF token refused with 419, create, show, update, delete, 404 after); and every parameterless GET route from `node strut route:list --json` (framework, auth and every add-on) answering below 500. The server runs with `APP_URL` set to the address the checks use, because auth's own routes accept a write only when its Origin matches `APP_URL`.

   In the **teams** app the platform admin belongs to no team, so the admin's resource list must refuse with 403 (`tenant_required` or `forbidden`, fail closed) and the CRUD run moves to team owners. The resource gets the framework's team policy first (`node strut make:policy Widget --template team`, right after `migrate`): without a policy file a generated resource serves platform admins only. Two ordinary accounts are created with `node strut auth:user:create --verified --password-env …` (the run's generated password, never a flag), and each gets a team with `node strut tenant:create`. Then:
   - owner A signs in, switches to team A (`POST /api/auth/teams/<id>/switch`), creates a row and sees it in the list;
   - owner B, switched to team B, must not see that row in the list and gets 403 or 404 when reading or changing it by id;
   - owner A reads it back unchanged, updates it, deletes it, and gets 404 afterwards;
5. commits the app, runs every add-on's installer again and `node strut migrate` again: git must show no change and `.env` must hash the same ("re-installing changes nothing");
6. records `npm ls --depth=0 --json` (a peer problem npm reports fails the night).

**Where the results are:** each run's job summary (verdict, per-add-on table, every check, and the problem `code` of a failed request), the `nightly-<entry>-report` artifact (plan, seed, versions, checks; 30 days) and, on failure, `nightly-<entry>-logs` (command logs with secrets redacted, the app's `storage/logs`; 14 days). A failed scheduled run opens or comments on the hub issue **"Ecosystem nightly failed"**. A package's R6 row in its `RELEASE-READINESS.md` links the green run that included its version.

**Not covered yet:**
- Windows and macOS (Linux only)
- Node 26 on PostgreSQL, MySQL, MariaDB and teams (only SQLite runs on 26)
- teams on MySQL/MariaDB, where isolation is the ORM scope only, without row-level security
- each add-on installed **alone** in its own app
- Docker mode
- the Northwind Ops acceptance app Until those exist, a green nightly is necessary but not sufficient for R6.

## Evidence

Each repo keeps a `RELEASE-READINESS.md` with one row per gate. Each row records:
- pass or fail;
- a link to the evidence (CI run, report or test file);
- the date.

The coordinator re-runs every check before marking a gate as passed, and never accepts an agent's word alone. The project lead approves the staged npm release.

## Order of work

1. Fix every open critical or high finding first, in all repos, built or in progress.
2. Then bring each package through R1–R9, following the phase order (blueprint §10): framework, auth, ui with the designs, create-strutvane and skeleton, log-viewer.
3. A package that isn't needed any more is marked deprecated on npm, with a pointer to its replacement, and its repo is archived (read-only, never deleted). This happens only after the replacement is released, so no user is pointed at a version that doesn't have the code yet.

## Current status (2026-11-15)

| Package | Status |
|---|---|
| `@strutvane/framework` | **Not ready.** v2 consolidation is on a branch, under audit, resilience and packaging review |
| `@strutvane/auth` | **Not ready.** v1 is under audit; v2 core proven in spike 20 |
| `@strutvane/ui` and the designs | **Not ready.** v1 is under audit; the designs are mockups (spikes 17 and 19) |
| `create-strutvane` | **Not ready.** v2 is proven in spike 13 and under audit |
| `@strutvane/logs` → `log-viewer` | **Not ready.** Channels (ADR-0022) are in progress |
| `@strutvane/{core,contracts,cli,devkit}` | **Retired.** Merged into the framework. Deprecate on npm once the framework v2 release exists |
| npm account | Read-only until 2026-11-17 08:35 UTC; nothing can be published or deprecated before then |
