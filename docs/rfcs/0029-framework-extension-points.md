# RFC-0029: Framework extension points for add-ons (tenancy reads, one tenant error, redaction profiles, model catalog, database settings, process trees, private disks, tenant directory, package-table models)

- **Status:** Accepted, all items A–L (by the project lead on 2026-12-28; decision #153). Nothing here is implemented yet.
- **Created:** 2026-12-27
- **Revised:** 2026-12-27, after the architecture review (see the review log at the end)
- **Affects:**
  - `@strutvane/framework`: `/database`, `/core`, `/log`, `/contracts`, `/devkit`, the root entry, the local storage driver, the console generators (§2.3);
  - `@strutvane/auth`: provides one new token (§8) and deletes its own copy of `databaseEnv` (§5.1);
  - the add-ons that delete their copies: activity-log, agent-tools, backup, comments, privacy, settings and tags; plus the already released inspector, queue-dashboard and observability (redaction only, §4).
- **Amends:**
  - [docs/17 §3](../17-integration-map.md#3-container-tokens-who-provides-what-who-uses-it-and-what-happens-if-its-missing): two token rows and one sentence (§12);
  - [RFC-0001](0001-contracts-v0.md): one contract type, `TenantDirectory`;
  - [RFC-0002](0002-file-storage-and-uploads.md): `StorageDisk.exposure`;
  - [RFC-0003](0003-errors-and-messages.md): new codes (§12).
- **Related:**
  - ADR-0007 (tenancy and RLS), ADR-0022 (logging and redaction);
  - RFC-0004 §6 (one matcher), RFC-0010 §7 (the v2 OpenAPI generator), RFC-0014 (aggregates), RFC-0027 (`ResourceCatalog`);
  - the add-on RFCs 0017–0019 and 0021–0024 (drafts, hub#49).
- **Read against (the published code is the truth):**
  - framework **v0.5.8**, `origin/main` `d4cbe72` (npm `latest`);
  - add-on branches `feat/<name>-0.1`: activity-log `0cdc2a4`, agent-tools `1d0f74e`, api-explorer `e564d55`, backup `30fb67e`, comments `fa96ad0`, privacy `e45d710`, settings `ada5c87`, tags `6d681a7`;
  - `main` of auth `077a441`, inspector `9090eab`, queue-dashboard `fbd6647`, observability `2e46eaa`.

## Summary

Eight add-ons built on framework 0.4.2–0.5.8 each list "framework gaps", and work around them by copying framework internals. Copies drift: this RFC found copies that already disagree with the framework they copied.

It proposes the smallest public framework API that lets each copy be deleted:

| # | Gap (as reported) | Verdict | Proposed API (where) | Release |
|---|---|---|---|---|
| 1 | Tenant column helper internal | **Confirmed**: 5 runtime copies, 5 installer copies, plus a console reader with its own rules | `tenantColumn()`, `tenantMode(table)` (`/database`); `readAppTenancy()` (`/devkit`) | 0.6.0 |
| 2 | Two `TenantRequiredError` classes | **Confirmed** | one class; the root entry re-exports the ORM's | 0.6.0 |
| 3 | Redaction copies | **Confirmed, premise corrected**: `redactString` and `createSanitizer` are already public in `/log`. Four copies can go now; one needs a profile | now: use `/log` as it is; 0.6.0: a closed `profile` (`'strict'` \| `'records'`) replaces the public `disable` and `redact: false` | patches now; 0.6.0 |
| 4 | Backup copies `databaseEnv` and `killTree`; storage needs | **Confirmed in part** (auth copies `databaseEnv` too) | `app.databaseEnv()` (root); `killProcessTree()` (root); `StorageDisk.exposure` (`/contracts`) + `StorageManager.isPrivate()` (root); a prefix-scoped local walk (no API). Ranged reads: **not proposed** | 0.6.0; the walk in 0.5.9 |
| 5 | No table-to-model registry | **Confirmed** | `ModelCatalogToken`, with an async `forTable(table)` and `register(model)` (root) | 0.6.0 |
| 6 | No server-side OpenAPI on v2 | **Confirmed, deferred** | none here: it belongs to the v2 OpenAPI RFC (RFC-0010 §7) | — |
| 7 | No tenant listing; no database store for used signed links | **Tenant listing confirmed. The store is not an add-on gap** | `TenantDirectory` contract + `TenantDirectoryToken` (auth provides). No database `UsedSignatureStore` here | 0.6.0, then auth 0.6.x |
| 8 | Aggregates in comments | **An add-on change.** The framework gap behind it is different: four add-ons cast `Model` to an untyped type for their own tables | `packageModel(table)` (`/database`). Comments switches to `aggregate()` on its own | 0.6.0 |

**The design rule throughout:** strict, small contracts between packages, and a plain API for app developers. A public API is proposed only where two or more real packages need it, or where a copy is a security risk. No new subpaths, no interface per class, no speculative layers.

**Each item can be accepted or deferred on its own** (§11.1). Rejecting one item, `ModelCatalog` for example, doesn't hold up the others.

## 1. Motivation

- **Copies drift, and drift is where tenancy and redaction bugs come from.** Examples found while writing this RFC; each one is detailed in its section:
  - **Tenancy:** there are four different rules for "is tenancy on, and which column":
    - the runtime reads the `tenancy` config key, else imports `config/tenancy.ts`;
    - five add-ons read the config key only;
    - the console generators parse the file as text, treating a computed value as off;
    - five installers each parse it with their own regular expressions (§2).
  - **Database settings:** the framework maps ten `config/database.ts` keys plus `test_database` over `DB_*`. Backup's copy maps nine (no `password`) and has no test-database switch; auth has a third copy (§5.1).
  - **Redaction:** five add-ons carry hand-copied free-text secret patterns, each slightly different from the framework's (§4).
  - **Public disks:** privacy and backup each decide whether a disk is public, with different rules (§5.3).
- **`instanceof` is broken across one error** (`TenantRequiredError`), so four add-ons match it by name and code strings (§3).
- **The engineering standard forbids casts**, yet four add-ons need `Model as unknown as UntypedModel` to use the ORM on their own tables (§10).
- **Every copy is reviewed again by every security review.** One framework implementation is reviewed once, and tested once against real engines.

## 2. Gap 1: the app's tenancy, read the way the ORM reads it

### 2.1 Evidence

- **Framework, runtime:**
  - `tenantColumn()` (`src/database/orm/tenant-scope.ts:63`) and `tenantMode(table)` (`:82`, which calls `tenantColumn()`) are exported from their module, but not from `/database`. The public entry `src/entries/database.ts` re-exports `src/database/index.ts`, whose line 109 exports only `runWithoutTenant`, `TenantScopeMissingError` and `unsafeRaw` from that module.
  - The app sets the ORM's tenancy at kernel boot: `configureTenancy()` (`src/foundation/database.ts:267`, called at `src/foundation/application.ts:1043`) reads the `tenancy` config key, **else** imports the plain-data `config/tenancy.ts` (CONSISTENCY #90).
  - Before that step the ORM's default is `tenancy: false`. Providers' `register()` runs before it; their `boot()` runs after it (the kernel provider boots first).
- **Framework, console:** the generators read `config/tenancy.ts` as **text**, never running it. A computed value (`enabled: env(…)`) counts as off: `appTenancy()` and `tenancyFromSource()` in `src/console/make/app-tenancy.ts`, used by `src/console/commands/make.ts:426`, `:612`, `:1040` and others.
- **Add-on runtime copies.** Each reads `repository.has('tenancy')` only, so each can disagree with the runtime when the key is absent and the file is present:
  - activity-log `src/provider.ts:136` (`tenantColumnOf`);
  - backup `src/provider.ts:133` (`tenancyOf`);
  - privacy `src/provider.ts:268`;
  - settings `src/provider.ts:96` (`tenancyOf`);
  - tags `src/provider.ts:134`.

  privacy also reads each table's tenant column from the schema snapshot (`src/audit.ts:123`, `requireTenantColumn`).
- **Add-on installer copies.** Each parses `config/tenancy.ts` with its own regular expressions:
  - activity-log `src/installer.ts:104`;
  - comments `src/installer.ts:102`;
  - privacy `src/installer.ts:123`;
  - tags `src/installer.ts:86`;
  - settings `src/install/stubs.ts:167`, named `tenancyFromSource` like the console's own.

### 2.2 API

```ts
// @strutvane/framework/database (exported from src/entries/database.ts)
/**
 * The app's tenant column (`'tenant_id'`, `'team_id'`), or `undefined` for a single-tenant app.
 * Exactly the value the ORM's statement guard enforces. Read it from a provider's boot(), a
 * request, a job or a command. It throws before tenancy has been set (see §2.3).
 */
export function tenantColumn(): string | undefined

/** How the ORM treats `table`: `scoped` (has the tenant column), `global` or `unscopable`. Same guard. */
export function tenantMode(table: string): 'scoped' | 'global' | 'unscopable'
```

```ts
// @strutvane/framework/devkit
/**
 * The tenancy an app declares, read as text and never run (installers and generators must not
 * execute app code). `undefined` when tenancy is off or config/tenancy.ts is missing. Throws when
 * the answer can't be read with certainty (§2.3).
 */
export function readAppTenancy(fs: ReadableAppFs): Promise<{ readonly column: string } | undefined>
```

- `ReadableAppFs` is the read half (`exists`, `read`) of the installer's staged file system, so a dry run sees staged edits. The console passes a disk-backed one.
- **Why `/database`:** tenancy is an ORM setting (`configureOrm({ tenancy })`). The functions read the live ORM config, so an add-on and the statement guard can never disagree. `/database` is a framework module that depends on contracts and core only; nothing new is imported.
- **Why not an `app.tenancy` getter:** the stores that need the column (settings' `SettingsStore`, comments' and privacy's stores) run in requests and jobs, where the ORM is the authority, not the `Application`. One function, one answer.
- **Why a standalone `/devkit` function:** installers and generators run before the app can boot, so they can't ask the ORM.
  - The console's reader moves to devkit. The console may import devkit, but devkit may not import the console.
  - The console's generators then use the same function, which replaces five installer parsers and the console's own.
  - It is a function, not a method on `AppPatcher`, for two reasons: `AppPatcher` is documented as never throwing for an unfamiliar file, and adding a method to that exported interface would break add-ons' test fakes.
- **Integration map:** none. These are an add-on's imports of the published framework (ECOSYSTEM §4.1), not a connection between product packages.

### 2.3 Failure behaviour (fail closed)

- **Before tenancy is known, both `/database` functions throw** `OrmUsageError('tenancy_unknown')`: "Tenancy is set when the app boots. Read tenantColumn() from a provider's boot(), a request, a job or a command, or call configureOrm({ tenancy }) first in a script."
  - Today a provider calling either function in `register()` would read "single-tenant" (or `'global'`) in a teams app. That answer must be impossible.
  - The ORM records whether tenancy was ever set. `configureTenancy()` sets it in **every** branch, including "the app has no tenancy setting", so single-tenant apps don't throw.
  - The guard's own internal reads stay unchecked.
- `tenantMode(table)` keeps its existing refusal: `tenancy_not_configured` for a table built with `t.tenant()` while tenancy is off. `unscopable` is a value callers must refuse.
- **`readAppTenancy()` never guesses "off".** It throws an install error ("pass --tenancy or --no-tenancy") when:
  - `config/tenancy.ts` exists, but `enabled` or `column` isn't a literal (for example `enabled: env(…)`);
  - `config/index.ts` gives the `tenancy` key something other than the skeleton's import of `./tenancy.ts`. That key is what the runtime would read instead of the file.
- **This changes the generators:** where `make:*` treats a computed `enabled` as off today, it will stop and ask for the flag instead. The changeset lists this.
- An explicit `--tenancy` / `--no-tenancy` answer stays each installer's own flag, and wins.

### 2.4 Change impact

Additive for `/database`. The generators' behaviour change is described in §2.3. Migration per package:

| Package | Deletes |
|---|---|
| framework console | `src/console/make/app-tenancy.ts` (moved to devkit) |
| activity-log | `tenantColumnOf` (`src/provider.ts:136`), installer `tenancyOf` |
| backup | `tenancyOf` (`src/provider.ts:133`) |
| comments | installer `tenancyOf` |
| privacy | the provider's tenancy check (`src/provider.ts:268`); the snapshot read in `requireTenantColumn` (uses `tenantMode`); installer `tenancyOf` |
| settings | `tenancyOf` in the provider; `tenancyFromSource` (`src/install/stubs.ts:167`) |
| tags | the provider's tenancy check (`src/provider.ts:134`), installer `tenancyOf` |

### 2.5 Security notes (ADR-0007)

- Rule 5 (the tenant helper is robust) extends to *reading* tenancy: one reader at runtime, one at install time, and neither can answer "off" before it knows.
- These functions describe tenancy; they never widen it. An add-on that writes its own SQL still goes through `unsafeRaw(reason, …)` and its audit event; this RFC adds no quieter path (see §13, "scoped raw SQL").
- `ResourceCatalog.describe(type).tenantColumn` (RFC-0027) is a second public answer. A test keeps it equal to `tenantColumn()`.

### 2.6 Tests required

- **`tenantColumn()` and `tenantMode()`:** both throw `tenancy_unknown` in a provider's `register()` and answer in `boot()`, for three setups:
  - tenancy in the config tree;
  - tenancy only in `config/tenancy.ts`;
  - no tenancy setting at all (`undefined` / `'global'`, no throw).
- **The add-on view equals the guard:** a property test that, for random configs, `tenantColumn()` equals the column the guard requires in a rendered statement, and `ResourceCatalog`'s `tenantColumn` equals it too.
- **`readAppTenancy()`:**
  - the skeleton's two files;
  - `column: 'team_id'`;
  - comments that mention `enabled: true`;
  - a computed `enabled` (throws);
  - a foreign `tenancy` value in `config/index.ts` (throws);
  - a missing file;
  - a staged (dry-run) edit.
  - The console generators pass through the same cases.
- **Type test:** `tenantMode()` returns the three-member union.

## 3. Gap 2: one `TenantRequiredError`

### 3.1 Evidence

- **The root entry exports v1's class:** `src/data/repository.ts:128` (`extends StrutvaneError`, no arguments), via `src/index.ts:111`.
- **`/database` exports the ORM's:** `src/database/orm/errors.ts:101` (`extends OrmError extends Error`, with table, source and the B-26 hint), via `src/database/index.ts:88`. The ORM's class is also the one used by:
  - the HTTP error mapping (`src/http/errors.ts:38`, `:247`);
  - the notification store (`src/notifications/store.ts:25`).
- **Add-on copies** match it by `name`/`code` strings (`isTenantRequired`):
  - activity-log `src/errors.ts:133`;
  - comments `src/errors.ts:144`;
  - privacy `src/errors.ts:159`;
  - tags `src/errors.ts:221`.

### 3.2 API

- One class, the ORM's. The root entry re-exports it, and v1's repository throws it (`new TenantRequiredError(table)`). No new name.
- **Integration map:** none.
- **Failure behaviour:** `tenant_required`, 403 through the HTTP mapping, on the v1 and v2 paths.
- **A hook handler that throws it:** `unwrapHookError` (`src/http/errors.ts:49`) unwraps only `StrutvaneError` causes, so it answers 500. That is fail-closed, but a different status.
  - The fix: `unwrapHookError` also unwraps the ORM errors the mapping knows, so the client gets 403 `tenant_required` in every path.

### 3.3 Change impact

- **A small break, so 0.6.0, not a patch.** Code like this must change:
  - code that reads `.status` on the root class;
  - code that calls `new TenantRequiredError()` without a table.
- Add-ons delete `isTenantRequired`, and use `error instanceof TenantRequiredError` from `/database`.

### 3.4 Tests required

- **Identity, on the built package (`dist/`, not only the sources):**
  - `import { TenantRequiredError } from '@strutvane/framework'` and the one from `'/database'` are the same constructor;
  - the ORM's module state isn't duplicated across bundle chunks: `tenantColumn()` read through `/database` sees what the root `Application` configured.
- **Who throws it:** the v1 repository and the ORM both throw it. Both HTTP paths, and a hook-wrapped throw, answer 403 `tenant_required`.
- **Type test:** the old no-argument constructor no longer compiles.

## 4. Gap 3: one redactor, with a profile instead of copies

### 4.1 Evidence

- **What `/log` already makes public:**
  - `redactString(value, options)` (`src/core/logger/redact-patterns.ts:189`);
  - `createSanitizer(options: Partial<SanitizeOptions>)`, `SanitizeOptions`, `DEFAULT_SANITIZE` and `PatternRule` (`src/logging/redact.ts:66–118`, exported at `src/logging/index.ts:195–207`).
  - `redactString` has been public since 0.3.0.
- **`SanitizeOptions` already lets any caller weaken redaction:** `disable: ReadonlySet<PatternRule>` (documented as "only meant for tests") and `redact: false`. ECOSYSTEM §4 rule 4 says redaction is always on.
- **The `bearer` rule** (`redact-patterns.ts:74–76`) matches `Bearer|Basic|Token` followed by 8 or more token characters. So "Basic subscription" is redacted to "Basic [REDACTED]".
- **Copies,** each a hand-copied set of free-text patterns:
  - activity-log `src/redact.ts:71–94`: deliberately **without** `Basic` and `Token`, because business data says "Basic subscription";
  - agent-tools `src/redact.ts:78`;
  - inspector `src/redact.ts:72`;
  - queue-dashboard `src/redact.ts:68`;
  - observability `src/redact.ts:70`.
- **The copies' comments are out of date.** They say `redactString` "is not exported from `/core` yet", but it is exported, from `/log`.
  - Inspector, queue-dashboard, observability and agent-tools need nothing new: their rules match the framework's default. They can switch now.
  - Only activity-log needs a narrower set of rules.

### 4.2 API

**Now, with no framework change:** the four add-ons whose rules match the default use `/log`'s `redactString` as it is (§4.4).

**0.6.0:**

```ts
// @strutvane/framework/log
/**
 * Which built-in rules apply.
 * - 'strict' (default): every rule. For logs, errors and anything leaving the machine.
 * - 'records': every rule except the bare scheme words `Basic …` and `Token …`. For business
 *   data stored as records, where those words are ordinary text ("Basic subscription").
 *   `Bearer …`, URL credentials, JWTs, keys and every other rule stay on.
 */
export type RedactionProfile = 'strict' | 'records'

export interface RedactOptions {
  readonly profile?: RedactionProfile
  /** Extra patterns; every match becomes `[REDACTED]`. */
  readonly extraPatterns?: readonly RegExp[]
}

export function redactString(value: string, options?: RedactOptions): string
// createSanitizer(options): `profile` replaces `disable` and `redact` in the public SanitizeOptions.
```

- **Internals:** the `bearer` rule splits into `bearer`, `basicAuth` and `tokenAuth`, and the `records` profile skips the last two. `disable` and `redact: false` become internal (test-only) and leave the public types.
- **Why a closed profile, not a rule list:** a profile is one decision, with a name and a test. A free rule list, which is what the public `disable` is today, lets a caller turn off URL credentials or JWTs. Adding a profile needs an RFC change, so the set stays small.
- **The rule of three:** the profile has one consumer (activity-log). It is proposed under the security-risk exception, because the alternative is a hand-maintained redactor for a permanent audit table.
- **Why `/log`:** the patterns live in core (one matcher for core's fallback logger and the pipeline, RFC-0004 §6), and `/log` is where they are already public. No new subpath, and no second redactor.
- **Integration map:** none.

### 4.3 Failure behaviour (fail closed)

- An unknown profile throws `invalid_redaction_profile`, naming the two profiles: at creation (`createSanitizer`) or on the call (`redactString`). It never falls back silently to a weaker set.
- Redaction itself never throws (unchanged).

### 4.4 Change impact

- **Now:**
  - inspector, queue-dashboard, observability and agent-tools replace their pattern copies with `/log`'s `redactString` in **patches**. Their `^0.5` peer range doesn't change.
  - Each switch happens only after the parity corpus (below) shows that the framework hides everything the copy hides.
  - agent-tools keeps its known-secrets layer, which is specific to `.env` values.
- **0.6.0, breaking for type users:**
  - `SanitizeOptions.disable` and `redact` leave the public types;
  - `PatternRule` gains two members, and `'bearer'` no longer covers `Basic`/`Token`.
  - The default behaviour (`'strict'`) is unchanged.
- **activity-log** uses `profile: 'records'` once it moves to `^0.6`. It deletes its patterns and their scanner from `src/redact.ts`, and keeps its structure walker and attribute-name rules, which are its own.
- **Parity first, then delete:** before any add-on deletes its patterns, its existing redaction tests run against the framework's function with its profile. Every secret the copy hides and the framework doesn't becomes a framework rule (in core, tested once), never a reason to keep the copy.

### 4.5 Security notes

- `records` is the only relaxation, and it is narrow: two scheme words. Each add-on that uses it says why in its RFC (activity-log §5).
- Logs, the error page and anything shown to an agent or a person use `strict`. Each add-on's threat model says which profile each surface uses.
- Removing `disable` and `redact: false` from the public types closes the existing ways to weaken redaction by accident.

### 4.6 Tests required

- **Tripwires:** a test per rule pins each profile (on or off), so a refactor can't change what a profile hides. Another tripwire proves that the public `createSanitizer` and `redactString` options can't weaken redaction except through a named profile.
- **The parity corpus:** the union of the five add-ons' redaction tests, run against both profiles, in the framework's own suite.
- **Property test:** random secrets of every rule inside random text. `records` hides all of them except a bare `Basic …` / `Token …`.
- **Type tests:** `{ disable: … }` and `{ redact: false }` don't compile against the public options, and an unknown profile literal doesn't compile.

## 5. Gap 4: what backup copies, and what it needs from storage

### 5.1 The app's database values: `app.databaseEnv()`

**Evidence.**
- `databaseEnv(config, env, environment)` (`src/foundation/database.ts:80`) works in three steps:
  1. it starts from the app's whole env;
  2. it maps ten `config/database.ts` keys (`:60–71`) over `DB_*`;
  3. it applies `test_database` when `APP_ENV=testing`.
- It is exported from its file, but from no public entry. The root exports only `DatabaseConnectionToken` from that file (`src/index.ts:160`).
- **Copies:**
  - backup: `CONFIG_KEYS` (`src/database/target.ts:56`) and `mergedEnv` (`:253`). It maps nine of the ten keys (no `password`) and has no test-database switch;
  - auth: `src/identity/app-database.ts:37` (`CONFIG_KEYS`, with its own `test_database` handling).
- **Why this matters for safety:** a test-database mapping that differs from the app's can back up, restore or migrate the wrong database.

**API.**

```ts
// @strutvane/framework (root), on Application
/**
 * The env the app's database connection is built from: the merged environment, then
 * config/database.ts over the DB_* keys, then the test database when APP_ENV=testing. It holds
 * every secret app.env() holds (DB_PASSWORD, APP_KEY): never log it; describeDatabase() is the
 * safe form. Throws before boot.
 */
databaseEnv(): Readonly<Record<string, string | undefined>>
```

- Backup then calls the public `databaseSettings(app.databaseEnv(), app.basePath, { prefix: 'BACKUP_DB_' })`. It needs the whole env for this, because the `BACKUP_DB_*` keys inherit `DB_*`. TLS, host checks and prefix inheritance stay the framework's.
- **Why the `Application`:** the value depends on the app's config, env and environment, which only the application holds. `/database` must not import the application (dependency direction).
- **Failure behaviour:** it throws `not_booted` before boot, like `app.env()`. The values are exactly the ones the app's own connection used.
- **Impact:** additive.
  - Backup deletes `CONFIG_KEYS`, the DB part of `ENV_KEYS`, and `mergedEnv`.
  - Auth deletes its `CONFIG_KEYS` mapping, where it runs inside the app.
- **Security:** no new exposure, because `app.env()` already returns the same values to any provider. The doc comment names the secret, for reviewers.
- **Tests:**
  - it equals what the default connection used (the same path as `bindDatabase`);
  - config overrides `.env`;
  - a `password` set only in `config/database.ts` is used;
  - `APP_ENV=testing` switches to the test database.

### 5.2 Ending a process tree: `killProcessTree()`

**Evidence.**
- The scheduler's `killTree` (`src/schedule/runner.ts:222`, with its grace timer at `:206–208`) is private.
- Backup has its own (`src/process.ts:147`), and so does agent-tools (`src/project/strut.ts:109`, `:145`).
- That makes three implementations of the same logic: signal the POSIX process group, or run `taskkill /T /F` on Windows.

**API.**

```ts
// @strutvane/framework (root); implemented in src/support/process-tree.ts
/**
 * Stop `child` and everything it started: POSIX signals the process group (spawn it with
 * `detached: true`); Windows runs taskkill /T /F from the system folder. SIGTERM, then SIGKILL
 * after `graceMs` (default 5000) if it is still running. Never throws; resolves when the child
 * has exited or the grace period is over.
 */
export function killProcessTree(
  child: ChildProcess,
  options?: { readonly graceMs?: number },
): Promise<void>
```

- **Where it lives:** in a `src/support/` leaf (Node built-ins only, which every layer may use). It is exported from the root entry, like other framework helpers. `/core` stays free of `node:child_process`.
- **The implementation** is backup's version (absolute `taskkill.exe` path, falling back to the direct child).
  - The scheduler switches to it.
  - Its `killGraceMs` option becomes `graceMs`, so there is one timer, not two.
- **Failure behaviour:** best effort and idempotent. A child that has already exited is not an error. Callers keep their own timeouts.
- **Impact:** additive.
  - Backup deletes `killTree`.
  - agent-tools deletes its kill block.
- **Tests:**
  - a child that spawns a grandchild which ignores SIGTERM is gone after `graceMs`, on Linux, macOS and Windows CI;
  - calling it twice is safe;
  - a child that never started resolves;
  - the scheduler's timeout tests pass unchanged.

### 5.3 Is a disk private? `StorageDisk.exposure` and `StorageManager.isPrivate(name)`

**Evidence.**
- `StorageDisk` (`src/contracts/storage.ts:59`, RFC-0002) has no exposure of its own.
- `StorageManager` (`src/storage/manager.ts:11`, a framework module) and `StorageManagerToken` (`src/tokens.ts:21`) are exported from the **root** entry (`src/index.ts:695`, `:722`).
- `createStorageManager` receives disks only, not config. Only the code that reads `config/filesystems.ts` knows a disk's `url` and `visibility`.
- So privacy (`src/provider.ts:280–301`) and backup (`src/provider.ts:120`, `src/manager.ts:1056`) each read `config/filesystems.ts` themselves, with different rules. Neither can judge a disk added with `extend()`.

**API.**

```ts
// @strutvane/framework/contracts (RFC-0002)
interface StorageDisk {
  // …existing members…
  /** 'private' only when no file is reachable without the app. Absent: unknown. */
  readonly exposure?: 'private' | 'public'
}

// @strutvane/framework (root)
interface StorageManager {
  // …existing members…
  /** True only when the disk says `exposure: 'private'`. Unknown names throw, as disk() does. */
  isPrivate(name: string): boolean
}
```

- **Where the answer comes from:** the framework sets `exposure` on the disks it builds from `config/filesystems.ts`, at the point where it reads that config:
  - a disk with a `url`, with `visibility: 'public'`, or served under `/storage` is `'public'`;
  - otherwise the disk is `'private'`.
- Disks added with `extend()` declare their own `exposure`. `forTenant()` forwards its parent's.
- One source of truth: there is no name-based rule, and no second reading of the config.
- **Why this shape:** add-ons ask one question, "may I put private data here?", and the method answers exactly that. The safe default (no declaration) is "not provably private". The default visibility of new files (`PutOptions.visibility`) is unchanged.
- **Integration map:** the `StorageManager` row in §3 gains one sentence.
- **Failure behaviour:** `false` for anything unproven. An unknown name throws.
- **Impact:**
  - An optional contract member, and a new method on an exported interface. The method breaks anyone who implements `StorageManager` themselves, so the changeset lists it.
  - `@strutvane/storage` declares `exposure` on its cloud drivers in its next release. Until then its disks answer `false`, and privacy or backup refuse them with a message naming the fix.
  - Privacy and backup delete their config readers.
- **Tests:**
  - each config rule: `url`, `visibility`, a served mount;
  - `extend()` with and without the declaration;
  - `forTenant()` forwarding;
  - an unknown name.

### 5.4 Listing a prefix without walking the disk (no API)

**Evidence.** The local driver's `list()` (`src/storage/local-disk.ts:204`) walks the whole disk on every page, then filters by prefix and sorts in memory.

**Change.**
- Walk from the prefix's own folder, and stop after `limit` keys past the cursor.
- The contract already has `prefix`, `cursor` and `limit`, and ordering and cursors are unchanged.
- This is a **0.5.9** patch, because nothing public changes.

**Tests:**
- results identical to the current implementation on a random tree (property test);
- a timing test showing that listing a small folder in a large tree no longer scales with the tree.

### 5.5 Not proposed: ranged reads

- Backup is the only consumer: it wants to show an archive's key id in `backup:list`.
- `get()` already streams, so reading the header and cancelling the stream works with every driver.
- By the rule of three, ranged reads stay out until a second package needs them.

## 6. Gap 5: a model catalog by table

### 6.1 Evidence

- **The framework already knows each served model, privately.** `#collectServedPolicies` (`src/foundation/application.ts:1786–1822`) builds a model → policy map from the route table (`controller.resourceModel()`).
  - It is built lazily on first use, and asynchronously (`registry.discover`).
  - It maps a model to `null` (admins only) when two controllers disagree, or when any serving route has a `can:` gate.
- **The v1 `ModelRegistry`** (`src/model/registry.ts:14`) is for `defineModel`, not for ORM classes.
- **Copies:**
  - comments asks the app to bind `SubjectResolverToken` with `modelResolver({ invoices: Invoice })` (`src/subjects.ts:52`, `:74`);
  - tags has its own `register(Post)` (`src/service.ts:197`);
  - activity-log falls back to a generic class over the table (`src/http/handlers.ts:94`, `:155`). So global scopes, accessors and the `connection` option don't apply, and a policy that calls the app class's methods fails closed (404).

### 6.2 API

```ts
// @strutvane/framework (root), next to DatabaseConnectionToken and DatabaseManagerToken
export interface ModelCatalog {
  /**
   * The app's model class for `table`, with the policy the API serves it under. `undefined` when
   * no class is known, when two classes claim the table, or when the API serves it to admins only
   * (a route gate, or controllers that disagree).
   */
  forTable(table: string): Promise<{ readonly model: AnyModelClass } | undefined>
  /** Add a model no route serves. App code only, in a provider's register(). */
  register(model: AnyModelClass): void
}
export const ModelCatalogToken: Token<ModelCatalog>
```

- **`AnyModelClass`** is the `/database` type of any class built with `Model(…)` or `packageModel(…)`. The implementation PR names it; there is no such public type today.
- **Sources:**
  - every model a `ResourceController` serves, read from the **same lazy promise** the related-policy check uses, so authorization and the catalog can't disagree;
  - `register()` calls.
- **Async on purpose:** building the served map instantiates controllers, which the framework deliberately does on first use, not at boot. `forTable()` shares that one promise. A failed build is not kept, as today.
- **Binding:** the token is bound before providers register, like `ScreenRegistryToken`. It exists on the v2 `Application` only, not on the v1 runtime.
- **App developers** only touch it for a model no route serves: `app.make(ModelCatalogToken).register(Invoice)` in one of the app's providers.
- **Add-ons only read it.** An add-on that registered models another add-on resolves would be an add-on-to-add-on connection; the docs/17 row forbids it.
- **Why the root entry:** the value is an ORM class, which `/contracts` and `/core` can't name. The framework already exports framework-owned tokens from the root (`DatabaseConnectionToken`, `DatabaseManagerToken`).
- **Integration map:** a §3 row: the framework provides the token, and comments, tags and activity-log consume it.

### 6.3 Failure behaviour (fail closed)

- `forTable()` throws `not_booted` before boot. `register()` after boot throws `model_catalog_frozen`, so one check can't see one class and a later check another.
- **These cases answer `undefined`:**
  - **ambiguity:** two different classes for one table (two served, or a registered one that differs from a served one). The first build logs one warning naming both classes, like the existing ambiguous-resource warning;
  - **route gates:** a model the API serves to admins only. An add-on must not authorize a polymorphic subject under the class's own policy when the API restricts it.
- **What add-ons do with `undefined`:** refuse the table (comments and tags: 404, or a boot error naming the fix). None falls back to a generic class unless the app opted in (comments' `plainRows`).

### 6.4 Change impact

Additive.
- Comments deletes `SubjectResolverToken` and `modelResolver`, or keeps the token only as an override; its choice.
- Tags deletes `register()`.
- activity-log deletes its generic-class fallback for registered or served tables.

### 6.5 Security notes

- The catalog decides which class's policy and global scopes guard a polymorphic subject, so it must be the class, and the restriction, that the API itself uses. Deriving it from the served-policy map is what makes that true.
- Code running in the process can rebind the token, but that code can already do anything the app can. This is the same trust note as for `ResourceCatalogToken`.

### 6.6 Tests required

- **Lookups:**
  - a served model is found;
  - a registered model is found;
  - two classes for one table answer `undefined`, with one warning;
  - a route-gated model answers `undefined`;
  - `register()` after boot throws;
  - `forTable()` before boot throws;
  - concurrent first calls share one build.
- **End to end on PGlite with RLS:** comments on a model with a global scope hides a scoped-out record (404). A generic class would have shown it.

## 7. Gap 6: server-side OpenAPI (deferred)

### 7.1 Evidence

- Only v1's `createHttpApp` serves `/openapi.json` (`src/http/create-http-app.ts:466–472`; `buildOpenApiDocument` is exported at `src/index.ts:589`).
- The v2 `Application` serves no document, and offers no token or hook to read one.
- api-explorer works around this with its `routes` source.

### 7.2 Decision

No API in this RFC:
- RFC-0010 §7 already makes the v2 generator its own RFC and ADR.
- RFC-0010's open question 8 asks whether packages describe their own endpoints through an `openapi.build` hook.
- A read seam without a generator would be speculative, and api-explorer is the only consumer (the rule of three).

**Recommendation for that RFC:** model the seam on `manifest.build` (a framework-owned hook with a per-actor payload, docs/17 §4). Then api-explorer can filter on the server without serving a second document.

## 8. Gap 7a: listing tenants for maintenance (`TenantDirectory`)

### 8.1 Evidence

- **Why commands can't list tenants:**
  - under PostgreSQL RLS, the runtime role sees one tenant per transaction (ADR-0007 rules 3–4);
  - the framework has no list of tenants: no such token in `src/core/tokens.ts`.
  - docs/17 §3's `TenantResolver` row is stale. No such token exists; tenants are resolved through the `http.onRequest` hook.
- **Who needs it:**
  - privacy's `privacy:prune`, `privacy:process` and `privacy:audit-verify` need `--tenant` in a tenancy app (privacy RFC §11 gap 6);
  - activity-log's `activity:prune` can't enumerate tenants (`src/commands.ts:5–9`, activity-log RFC §9 gap 4).
- **Who owns tenants:** auth's teams store (`src/engine/services/teams.ts`).

### 8.2 API

```ts
// @strutvane/framework/contracts
/**
 * Lists every tenant id, for maintenance work that visits each tenant in turn. Ids only, in a
 * stable order, a page at a time. Every id is a value runWithTenant() accepts.
 */
export interface TenantDirectory {
  list(options?: { readonly cursor?: string; readonly limit?: number }): Promise<{
    readonly ids: readonly string[]
    readonly nextCursor?: string
  }>
}
// @strutvane/framework/core
export const TenantDirectoryToken: Token<TenantDirectory>
```

- A maintenance command runs `runWithTenant(id, work)` per id. RLS holds for every iteration, and no role needs `BYPASSRLS`.
- **Why contracts + core:** the provider (auth) and the consumers (privacy, activity-log) are different add-ons. So the shape must be a contract and the live service a token (docs/17 mechanisms 1 and 2). This is the same pattern as `PermissionProvider` and `ResourceCatalog`.
- **Apps without auth** may bind their own directory: an L2 override, a few lines in a provider.
- **Integration map:** a §3 row:
  - auth provides it; privacy and activity-log use it;
  - with no provider, commands that need every tenant require `--tenant` (today's behaviour) and say so.

### 8.3 Failure behaviour (fail closed)

- **No provider:** commands refuse to run without `--tenant` in a tenancy app. They never fall back to "what the connection can see".
- **A failing `list()`** stops the command: before any tenant is touched, or after the current tenant finishes. It never skips to the next page.
- **An id that `runWithTenant()` rejects** (ADR-0007 rule 5 validates ids) stops the command. It is never skipped.
- **Idempotent steps:** every per-tenant step must be idempotent, so a re-run after a failure is safe. The command prints the last finished tenant, for `--resume-after`.
- **Paging promise:** every tenant that existed when the first page was read, and still exists, is visited exactly once. Tenants created during the run may or may not be included.

### 8.4 Change impact

- Additive.
- auth implements it over its teams store in its next minor.
- privacy and activity-log loop over it, and keep `--tenant` as a filter.
- privacy's `PrivacyTenantsToken` answers a different question (the tenants of one *user*), so it stays (open question 3).

### 8.5 Security notes

- **Tenant ids are cross-tenant metadata.** The directory returns ids only (no names), is meant for console and queue work, and must never be served over HTTP. The docs/17 row says so.
- **It widens nothing:** each tenant's data is still read inside that tenant's transaction-local setting (ADR-0007 rule 3).

### 8.6 Tests required

- **Contract tests that any provider passes:**
  - stable order;
  - the paging promise of §8.3 under concurrent inserts and deletes;
  - ids only, each one accepted by `runWithTenant`.
- **auth:**
  - lists every team and nothing else;
  - runs as the non-owner, non-`BYPASSRLS` runtime role on PostgreSQL (rule 4), with the teams table read as global data, not through a bypass.
- **privacy and activity-log on PGlite, with a non-owner role:**
  - a prune visits every tenant and removes only each tenant's own rows;
  - without a provider, the command refuses.

## 9. Gap 7b: a database store for used signed links (not proposed here)

**Evidence.**
- `UsedSignatureStore` (`src/security/signer.ts:105`) has a per-process default: `MemoryUsedSignatureStore` (`:134`), bound at `src/foundation/application.ts:1255`.
- `@strutvane/redis` provides a shared store (`RedisUsedSignatureStore`).
- There is no database store.

**Decision.** This is not an add-on gap:
- privacy is the only add-on with one-time links. It claims a download with a conditional `UPDATE` on its own request row. That is atomic across servers and binds the link to the request, so privacy doesn't need a store.
- A database driver for apps without Redis (like the cache's `database` driver) is a framework feature in its own right. It is open question 4, not designed here.

## 10. Gap 8: aggregates in comments, and the real gap behind it

### 10.1 Evidence

- **The switch is an add-on change.** `Builder.aggregate({ by, values })` (RFC-0014, `src/database/orm/builder.ts:979`) groups and counts, scoped exactly like `get()` (tenant, soft deletes, global scopes). It covers comments' reaction counts, which today are one grouped `SELECT` through `unsafeRaw` (`src/store.ts:283–296`). The comments RFC (§10 gap 6) already plans the switch for 0.2, with its PGlite RLS suite.
- **The framework gap that makes such switches awkward:** `Model(table)` is typed against the app's `TableRegistry` (`src/database/orm/model.ts:1390`). A package can't add its own tables to the registry without clashing with the app's generated types. So four add-ons cast `Model as unknown as UntypedModel`:
  - comments `src/orm.ts:64`;
  - tags `src/orm.ts:108`;
  - privacy `src/orm.ts:81`;
  - activity-log `src/orm.ts:62`.

  Settings avoids the ORM, and writes SQL for the same reason (settings RFC gap 2).

### 10.2 API

```ts
// @strutvane/framework/database (exported from src/entries/database.ts)
/**
 * A model class for a table your package owns. Rows are `Readonly<Record<string, unknown>>`
 * (validate what you read); everything else is the ORM: tenant scope, events, soft deletes,
 * transactions, aggregates.
 */
export function packageModel(table: string, options?: PackageModelOptions): AnyModelClass
```

- `PackageModelOptions` is `ModelOptions` without the column-typed members; `fillable` becomes `readonly string[]`.
- **Why `/database`:** it is the ORM's `Model` with an untyped table parameter. No new layer.
- **Failure behaviour:** everything the ORM enforces still applies (the tenant guard, unknown-option checks, identifier checks). The only thing lost is compile-time column checking, which the package's own tests cover.

### 10.3 Change impact

- Additive.
- Comments, tags, privacy and activity-log delete their `UntypedModel` casts and `RowModel` interfaces.
- Settings may move from SQL to the ORM; its choice.
- Comments then swaps its grouped count for `aggregate()` in its 0.2, with its own review and RLS tests.

### 10.4 Tests required

- **Type tests:**
  - `packageModel('x').query().where('anything', 1)` compiles;
  - rows are `Readonly<Record<string, unknown>>`;
  - `Model('x')` for an unregistered table still fails to compile.
- **Runtime:**
  - the tenant guard refuses a `packageModel` query on a tenant table without a tenant (the same tests as `Model`);
  - `aggregate()` works on it on all four engines.

## 11. Order of work and releases

### 11.1 Accept or defer, item by item

| Item | Section | Kind | Depends on |
|---|---|---|---|
| A. One `TenantRequiredError` | §3 | breaking (small) | — |
| B. `tenantColumn()` / `tenantMode()` | §2 | additive | — |
| C. `readAppTenancy()` (devkit) | §2 | additive; generator behaviour change | — |
| D. Redaction: four add-ons switch now | §4.4 | add-on patches | parity corpus |
| E. Redaction profile; `disable` / `redact` leave the public types | §4.2 | breaking (types) | D |
| F. `packageModel()` | §10 | additive | — |
| G. `ModelCatalogToken` | §6 | additive | F (for `AnyModelClass`) |
| H. `app.databaseEnv()` | §5.1 | additive | — |
| I. `killProcessTree()` | §5.2 | additive | — |
| J. `StorageDisk.exposure` + `isPrivate()` | §5.3 | breaking for `StorageManager` implementors | — |
| K. `TenantDirectory` + token | §8 | additive (contract) | auth implements |
| L. Prefix-scoped local walk | §5.4 | internal | — |

**Accepted on 2026-12-28 (decision #153):** the project lead accepted every item, A to L. None is deferred. Accepting item E answers §15 question 2 (yes, the type break is accepted). Questions 1 and 3–6 were not answered with the acceptance and stay open for the lead.

### 11.2 Sequence

1. **Now, against `^0.5`:** item D (inspector, queue-dashboard, observability and agent-tools switch to `/log`'s `redactString` in patches, after the parity corpus).
2. **0.5.9 (patch, no public change):** item L.
3. **0.6.0 (minor; one PR and one changeset per item), in this order:**
   1. A, the smallest; every later tenancy test uses `instanceof`;
   2. B, then C;
   3. F, then G;
   4. E;
   5. H, I and J;
   6. K.
4. **auth 0.6.x:** provides `TenantDirectoryToken`, and switches to `app.databaseEnv()`.
5. **Add-ons** move to `@strutvane/framework` `^0.6` and delete their copies, each in its own release, after the framework is published (ECOSYSTEM §6: published versions only).
6. **Deferred:**
   - §7, with the v2 OpenAPI RFC;
   - §9 and ranged reads (§5.5), until a second consumer exists.

**Why a minor:** A, E and J break some code, so 0.6.0 is the honest version. Every add-on, including those that use none of these APIs, then needs a release that widens its peer range and its `strutvane.compat` (lesson of 2026-12-06). Open question 1 weighs that cost.

## 12. Compatibility, codes and integration-map changes

- **Breaking in 0.6.0 (listed in the changesets):**
  - the root `TenantRequiredError` (§3);
  - the public `SanitizeOptions.disable` and `redact` removed, and `PatternRule` split (§4);
  - `StorageManager.isPrivate` added to an exported interface (§5.3);
  - the generators stop on a computed `enabled` (§2.3).
- **New error codes (RFC-0003):** `tenancy_unknown`, `invalid_redaction_profile`, `model_catalog_frozen`. Each has a catalog message that says how to fix the problem.
- **Contracts:** `TenantDirectory`, new (RFC-0001); `StorageDisk.exposure`, optional and additive (RFC-0002).
- **docs/17 §3:**
  - **`ModelCatalogToken`:** framework → comments, tags, activity-log. v2 `Application` only; absent on v1. Only app code registers.
  - **`TenantDirectoryToken`:** auth → privacy, activity-log. If missing, `--tenant` is required. Never served over HTTP.
  - **`StorageManager`:** one sentence on `isPrivate`.
  - The stale `TenantResolver` row gets a note.
  - Each row lands in the implementation PR that adds the connection (D23).

## 13. Not in this RFC (found in the same gap lists)

These repeated gaps meet the rule of three but need their own design. They are listed here so they aren't lost:

| Gap | Packages | Note |
|---|---|---|
| A string-ability gate (`Gate.define('settings.update', fn)`) | comments, settings, api-explorer, inspector | non-model checks today go through the `PermissionProvider` only |
| Scoped raw SQL / bulk writes with the tenant scope | privacy, settings, comments | today `unsafeRaw` reports an "unsafe" event even for statements that pin the tenant |
| An actor resolver (an `AuthUser` for a user id) | comments, privacy | auth would provide it |
| The request locale in route handlers | comments, privacy | `ctx.locale()` |
| Devkit helpers for the `bootstrap/providers.ts` / `config/index.ts` patches | settings, dashboards, charts | partly covered by `AppPatcher` |

## 14. Alternatives considered

- **Export the internals as they are** (`databaseEnv(config, env, environment)`, the private `killTree`, `tenantColumn()` without the boot guard).
  - Pro: the smallest diff.
  - Con: it publishes internal shapes, and keeps the "single-tenant before boot" answer.
  - Rejected for the guard alone.
- **An `app.tenancy` getter instead of `/database` functions.** It works for providers, but not for stores that run in requests and jobs, so there would be two readers again. Rejected.
- **A method on `AppPatcher` for install-time tenancy.**
  - `AppPatcher` never throws, by contract, while the reader must throw.
  - A new method on an exported interface breaks add-ons' fakes.
  - Rejected for a standalone devkit function.
- **Keep the public `disable` list and add `'records'` beside it.** That leaves today's way to switch off any rule. Rejected for a closed profile set.
- **A synchronous `ModelCatalog` built eagerly at boot.** It would instantiate every controller at boot, which the framework avoids today. Rejected for an async lookup on the existing lazy map.
- **A generic plugin registry** (one token where packages register "capabilities"). A speculative layer with no second use. Rejected.
- **Put `ModelCatalog` in `/contracts`.** Contracts can't name ORM classes, so it would be typed `unknown` and every consumer would cast. Rejected.
- **A framework-owned tenants table behind `TenantDirectory`.** The framework doesn't own tenants (auth does), so this would add a table and a second source of truth. Rejected.
- **Keep the copies, and share them through a new "add-on kit" package.** Add-ons may not import each other, and a kit would be a second framework. Rejected.

## 15. Open questions for the lead

1. **One minor, or several patches?** This RFC proposes one 0.6.0, because items A, E and J break some code, and RFC-0027's review asked not to widen the surface in patches. The cost is a peer-range release in every add-on. Is 0.6.0 acceptable, or should the additive items (B, C, F, G, H, I, K) ship as 0.5.x patches, with A, E and J held for 0.6.0?
2. **Removing `disable` and `redact: false`** from the public redaction options (§4): accept the type break in 0.6.0? ECOSYSTEM §4 already says redaction is always on.
3. **`TenantDirectory` scope:**
   - Ids only, every tenant?
   - auth has no suspension concept today: should the contract say anything about suspended or deleted tenants now?
   - Should "tenants of a user" (privacy's `PrivacyTenantsToken`) join the contract now, with one consumer, or wait?
4. **A database `UsedSignatureStore`** for apps without Redis (§9): a framework item for 0.6, or later?
5. **Names:** the redaction profile `'records'`, `packageModel(table)` and `readAppTenancy()`. Keep them, or do you prefer others?
6. **§13 items:** which of them should get the next RFC?

## Review log

- **2026-12-27:** draft written against framework v0.5.8 and the add-on branches above.
- **2026-12-27, architecture review** (architecture-reviewer agent; verdict "approve with changes", no blockers). Its claims were re-checked against `origin/main` before these changes:
  - **§4 redaction:** the premise was wrong. `SanitizeOptions.disable` and `redact: false` are already public in `/log`. Four add-ons can switch now in patches. The profile is justified under the security-risk exception, the split moves from 0.5.9 into 0.6.0, the type removals are listed as breaking, and the example changed to one that really matches ("Basic subscription").
  - **§5.3 storage:**
    - `StorageManager` lives on the root entry, not `/core`;
    - the framework sets `exposure` where it reads the config;
    - the name-based rule is gone;
    - `forTenant` forwards the value;
    - Amends now lists RFC-0002.
  - **§2.3 tenancy:** `tenantMode()` goes through the boot guard too.
  - **§2 install time:**
    - the console's existing text reader (`src/console/make/app-tenancy.ts`) is moved to devkit, not duplicated;
    - one fail-closed rule, which also refuses a foreign `tenancy` value in `config/index.ts`;
    - a standalone function instead of an `AppPatcher` method;
    - the generator behaviour change is listed.
  - **§6 model catalog:**
    - `forTable()` is async, on the existing lazy served-policy map;
    - route-gated and ambiguous tables answer `undefined`;
    - the token is bound before providers register, v2 only;
    - only app code registers;
    - `AnyModelClass` is named as a type to add.
  - **§5.1 `databaseEnv()`:**
    - auth's copy added as rule-of-three evidence;
    - the doc comment now says it returns the whole env;
    - backup's key count corrected (nine of ten, no `password`) and made the same in §1.
  - **§5.2:** `killProcessTree` lives in a `src/support/` leaf, exported from the root (not `/core`). The unsupported "console needs it" claim was dropped, and the scheduler's grace timer is mapped to `graceMs`.
  - **§8 `TenantDirectory`:**
    - the `TenantResolver` precedent replaced (no such token exists; the stale docs/17 row is flagged);
    - paging promise defined;
    - invalid ids stop the command;
    - auth test as the non-owner runtime role;
    - the suspended-tenant point moved to an open question;
    - apps without auth may bind their own.
  - **§3:** a hook-wrapped throw would answer 500, so `unwrapHookError` learns the ORM errors. The identity test covers the ORM's module state in `dist/`.
  - **Release plan:** a per-item accept/defer table (§11.1), an honest breaking list (§12), and the peer-range cost added to open question 1.
  - **Fixes:** the Affects section reference (§8, not §9), and the `/database` entry file is cited.
