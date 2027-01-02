# RFC-0049: Scheduled work once per tenant (`eachTenant()`), and auth's tenant directory

- **Status:** Draft
- **Created:** 2027-01-02
- **Affects:**
  - `@strutvane/framework`: the scheduler (`src/schedule/`): a new task option `eachTenant()`, a `tenant` member on `TaskContext`, a `tenants` summary on `TaskOutcome`, three scheduler error codes with catalog messages, and `schedule:list` / `schedule:run` output. Additive; a minor release (0.9.0).
  - `@strutvane/auth`: binds `TenantDirectoryToken` over its teams (§6). The token and contract already exist (framework 0.6.0, [RFC-0029](0029-framework-extension-points.md) §8); auth has not bound them yet.
  - `@strutvane/activity-log`, `@strutvane/privacy`: switch their scheduled entries to `eachTenant()` once both of the above ship (§7).
- **Amends (on acceptance):** [RFC-0006](0006-queues-and-background-work.md) §12 (the scheduler: one more task option), [RFC-0029](0029-framework-extension-points.md) §8 (a framework consumer of `TenantDirectory`; auth's binding made concrete), and [docs/17](../17-integration-map.md) (the `TenantDirectory` row: the scheduler as a consumer).
- **Refs:** framework#210 (the issue this answers).
- **Related:** ADR-0007 (tenancy rules), RFC-0003 (error codes and catalogs), RFC-0017 (activity-log), RFC-0023 (privacy).
- **Read against:** framework `origin/main` `55f7112` (0.8.0), auth `origin/main` `8164579` (0.5.11), activity-log and privacy `origin/main` of 2027-01-02.

## Summary

In a PostgreSQL teams app with row-level security, the runtime role sees one tenant per transaction (ADR-0007 rules 3–4). A scheduled command that runs without a tenant therefore sees no tenant's rows. Today:

- `activity:prune` (scheduled daily by activity-log) warns that RLS hides every tenant and exits 0;
- `privacy:prune` (scheduled daily by privacy) covers global sources only, prints "Pruned 0…" and exits 0; `privacy:process` is not scheduled at all in a teams app.

So personal data can outlive its retention period without any error. The only workaround is one hand-written schedule entry per command per team (300+ in the 100-branch hospital test app), and every new team needs a code change.

This RFC adds one scheduler option:

```ts
// routes/console.ts, or an add-on's provider
schedule.command('activity:prune').daily().eachTenant()
schedule.call('prune-drafts', async ({ tenant, signal }) => { … }).hourly().eachTenant()
schedule.job(PruneTokens.with({})).daily().eachTenant()
```

An `eachTenant()` task runs once per tenant that the `TenantDirectory` lists, each run inside that tenant's context, so RLS applies to every statement. One tenant failing never stops the others; the sweep then fails as a whole, `schedule:run` exits 1, and the log names the tenants that failed. In a single-tenant app the option changes nothing: the task runs once, as before. In a tenancy app with no directory bound, the task fails with a fix-it message, never a silent no-op.

## 1. Evidence

- **The framework:** `TenantDirectory` (`src/contracts/tenant-directory.ts`) and `TenantDirectoryToken` (`src/core/tokens.ts:71`) exist since 0.6.0. Nothing in the framework consumes them, and the scheduler (`src/schedule/scheduler.ts`) runs every task exactly once, outside any tenant.
- **auth:** nothing binds `TenantDirectoryToken` (no match in `src/` at `8164579`). The teams store (`src/engine/ports/store.ts`) has `findTeam(id)` and per-user listings, but no way to list every team.
- **activity-log** `src/commands.ts:5–13, 75–77`: without `--tenant`, under RLS, the prune deletes nothing and only warns (the framework's `tenant_bypass_blocked_by_rls` refusal from framework#188 is caught on purpose, so the daily run doesn't fail every day).
- **privacy** `src/commands.ts:11–13`: `--tenant=<uuid>` (repeatable) is required in a tenancy app; its README tells the app to schedule one entry per team.

## 2. Design: `eachTenant()`

### 2.1 API

```ts
// src/schedule/task.ts
class ScheduledTask {
  /**
   * Run the task once per tenant of the app's TenantDirectory, each run inside that tenant
   * (runWithTenant), so row-level security applies to every statement. A single-tenant app runs
   * the task once, as without it.
   */
  eachTenant(): this
  /** Whether eachTenant() is on. */
  get runsEachTenant(): boolean
}

interface TaskContext {
  // …existing members
  /** The tenant this run works in: set for eachTenant() tasks in a tenancy app. */
  readonly tenant?: string
}

interface TaskOutcome {
  // …existing members
  /** eachTenant() tasks in a tenancy app: what happened per tenant. */
  readonly tenants?: TenantSweepSummary
}

/** One eachTenant() sweep. */
interface TenantSweepSummary {
  /** Tenants the sweep started a run for. */
  readonly visited: number
  readonly succeeded: number
  /** Each failed tenant with its error code and message. */
  readonly failed: readonly { readonly tenant: string; readonly code: string; readonly message: string }[]
  /** Tenants skipped because their previous run still holds its lock (§3.3). */
  readonly skipped: readonly string[]
  /** `false` when the directory failed part-way, so some tenants were never visited. */
  readonly complete: boolean
}
```

No options in this first version (see open question 3 for concurrency).

### 2.2 What one tenant run is, per task kind

| Kind | Per tenant |
|---|---|
| `command` | A child `node strut <name> <args…> --tenant=<id>`, as today without a shell. The command must accept a `--tenant` flag, the convention activity-log and privacy already follow. A command that doesn't fails each run with the CLI's `unknown_flag` error: loud, never silent. `eachTenant()` refuses a task whose arguments already name `--tenant` (`invalid_schedule_option`). |
| `call` | `runWithTenant(id, () => callback({ app, signal, log, tenant: id }))`. `log` carries the tenant id. |
| `job` | `runWithTenant(id, () => job.dispatch())`. The queue already records the current tenant at dispatch (`src/queue/manager.ts:635`), so the worker runs the job inside that tenant. |
| `exec` | Refused at definition time (`invalid_schedule_option`): an external program has no tenant context to run in. |

Why the flag for commands, and not an environment variable the console reads: the flag is visible in `ps`, in the logs and in `schedule:list`; both consumers already accept it; and an operator's exported variable could never silently scope every command they run.

### 2.3 Which tenants, and when there is no directory

| App | `eachTenant()` does |
|---|---|
| Single-tenant (`tenantColumn()` is `undefined`) | Runs the task once, with no tenant, exactly like a task without the option. A debug line says so. This lets an add-on declare `eachTenant()` unconditionally. |
| Tenancy on, `TenantDirectoryToken` bound | Reads the directory a page at a time (100 ids per page), and runs the task once per id, in the directory's order, one after another. |
| Tenancy on, no directory bound | The task **fails** with `schedule_tenant_directory_missing`, before anything runs: "This app has tenancy, and nothing lists its tenants, so `<task>` can't run once per tenant." Hint: "Install or upgrade @strutvane/auth (it lists its teams), or bind TenantDirectoryToken in a provider (RFC-0029 §8)." `schedule:run` exits 1. |
| Tenancy not known yet (a `Scheduler` built outside a booted app) | Fails with the ORM's own `tenancy_unknown` (fail closed, never a guessed "single-tenant"). |

The directory is resolved from the container when the task runs, not when the schedule is built, so a provider that binds it late still counts.

### 2.4 Order and hooks

- The sweep is one scheduler run: it goes through the same gates as any task (environment, maintenance mode, `when`/`skip`, `onOneServer`, `withoutOverlapping`), once for the whole sweep.
- `before`, `after`, `onSuccess` and `onFailure` hooks run once per sweep, with the aggregate outcome (its `tenants` summary lists every failure).
- `runInBackground()` puts the whole sweep in the background.
- Tenants run one at a time. A 100-tenant `command` sweep starts 100 child processes in turn (about 1–2 s each on the hospital test app, *unmeasured estimate*); see open question 4.

## 3. Failure semantics (fail closed, never silent)

### 3.1 A tenant fails

- A child that exits non-zero, a callback that throws or times out, a dispatch that fails: that tenant is recorded as failed (its code and message), logged at `error` with the tenant id, and the sweep **goes on** with the next tenant.
- When the sweep ends with at least one failed tenant, the task's outcome is `failed` with code `schedule_tenant_runs_failed`: "`<n>` of `<m>` tenants failed: `<id>`, `<id>`, …" (the first 20 ids; the log record carries up to 50 in `failedTenants`, and the summary has them all). `schedule:run` exits 1, as for any failed task.
- Every per-tenant step must be idempotent, so the next sweep (or a manual `--tenant=<id>` run) simply repeats it. Both current consumers are: a prune deletes by age, and `privacy:process` claims each request with a conditional update.

### 3.2 The directory fails

Per RFC-0029 §8.3, a directory problem stops the sweep; it never skips ahead:

- `list()` throws, or returns something that is not a page (no `ids` array, a `nextCursor` that isn't a string) → the sweep stops, with code `schedule_tenant_directory_failed`. Tenants already run keep their results; the summary says `complete: false`.
- An id that is not a valid tenant id (not a UUID, ADR-0007 rule 5) → the same. The bad value is **not** logged (it might be anything a broken store returned); the message gives its position in the page.
- A cursor that repeats (a directory that would loop forever) → the same.
- An id already visited in this sweep is not run twice (the paging promise says "exactly once"; a directory that breaks it must not double the work).

### 3.3 Timeouts and locks

- **Timeout:** `.timeout(seconds)` on an `eachTenant()` task is **per tenant**: each tenant's child is stopped (SIGTERM, then SIGKILL after the grace), or each callback's signal is aborted, after that long. That tenant fails with `schedule_task_timeout`; the sweep goes on.
- **Sweep lock:** `withoutOverlapping()` and `onOneServer()` lock the sweep as a whole, under the task's identity, as today. Two sweeps of the same task never run at once, and the lock is released when the sweep ends.
- **Per-tenant lock:** with `withoutOverlapping()`, each tenant run also holds `<task id>:tenant:<id>` for the lock lifetime. It matters for one case: a `call()` callback that times out and ignores its signal keeps running. Its tenant lock stays held until it settles (or expires), so the next sweep **skips that tenant** (listed in `skipped`, logged at `warn`) instead of running a second copy beside it. The sweep lock itself is released at the end, so one stuck tenant never blocks the other 99.
- **No lock store:** as today, a task that asks for a lock and can't get one fails with `schedule_locks_unavailable` and never runs unlocked.

### 3.4 Codes and messages

Three new `ScheduleErrorCode`s. Their texts come from a scheduler catalog (`src/schedule/catalog.ts`, keys `schedule.error.<code>` and `schedule.hint.<code>`, core's `{param}` syntax, RFC-0003 §2), not from inline strings:

| Code | When |
|---|---|
| `schedule_tenant_directory_missing` | Tenancy is on and no `TenantDirectoryToken` is bound (§2.3) |
| `schedule_tenant_directory_failed` | The directory threw, returned a malformed page, an invalid id, or a repeating cursor (§3.2) |
| `schedule_tenant_runs_failed` | At least one tenant's run failed (§3.1) |

Scheduler errors are developer-facing (logs and the console); they are never HTTP problem codes, so RFC-0003's problem registry is unchanged.

## 4. Audit logging

Through the framework logger, with the task's fields bound (`task`, `id`):

| Level | Message | Fields |
|---|---|---|
| `info` | Scheduled task started (existing) | + `eachTenant: true` |
| `debug` | Scheduled tenant run finished | `tenant`, `durationMs` |
| `error` | Scheduled tenant run failed | `tenant`, `code`, `message` (capped at 2 000 characters, as today) |
| `warn` | Scheduled tenant run skipped | `tenant`, `reason: 'overlapping'` |
| `info` / `error` | Scheduled task finished / failed (existing) | + `tenants: { visited, succeeded, failed, skipped, complete }`, and on failure `failedTenants` (up to 50 ids) |

Child output reaches the logs only with `.logOutput()`, per tenant, as today. Tenant ids are logged because an operator needs them to re-run a tenant; they are ids only (no names), and they are never put in the same record as output that could hold secrets unless the task opted in with `.logOutput()`. Redaction stays on for every record.

## 5. RLS interplay (ADR-0007)

- **Rule 3 (transaction-local tenant):** every statement of a tenant run executes inside `runWithTenant(id, …)` (call, job) or in a child started with `--tenant=<id>`, which the command turns into `runWithTenant` (the consumer's existing code). Nothing widens what the runtime role sees.
- **Rule 4 (non-owner runtime role, no `BYPASSRLS`):** the scheduler needs no extra privilege. The directory (auth's teams table) is global data, read as the runtime role (§6). The `schedule_locks` table is a shared framework table, never tenant-scoped.
- **Rule 5 (validated tenant ids):** every id from the directory is checked before it is used (§3.2).
- **framework#188:** a cross-tenant statement with no tenant still raises `tenant_bypass_blocked_by_rls`. `eachTenant()` is the supported way to do such work; it does not weaken that refusal.

## 6. auth binds the directory (specified here, built in auth)

auth 0.6.x (its next minor, which needs framework ≥ 0.6 for the token; auth's peer range then drops `^0.5.6`):

- **Store port:** a new `listTeamIds({ after?: string, limit: number }): Promise<readonly string[]>` on `AuthStore`, implemented by the memory, PostgreSQL and MySQL/MariaDB stores: `SELECT id FROM teams WHERE id > $after ORDER BY id LIMIT $limit`. Keyset paging on the primary key keeps RFC-0029's paging promise (every team that exists for the whole sweep is seen exactly once; teams created meanwhile may or may not be).
- **Binding:** in the provider's `register()`, only when tenancy is on and the `teams` feature is served: `app.container.value(TenantDirectoryToken, { list })`, where `list({ cursor, limit })` caps `limit` at 500 (default 100), calls `listTeamIds`, and sets `nextCursor` to the last id when the page is full. With tenancy off, auth binds nothing (the scheduler then runs `eachTenant()` tasks once).
- **Under RLS:** the teams table is global data (marked `{ global: true }`, not tenant-scoped), so the runtime role reads it without a bypass. The RFC-0029 §8.6 contract suite (`src/testing/tenant-directory-contract.ts`) runs against each store, and an integration test lists every team as the non-owner, non-`BYPASSRLS` runtime role on PostgreSQL.
- **Never over HTTP:** no route serves the list.

This is auth's work, not the framework's, and it can be built against a local framework tarball before the framework release, but only tested there: auth's CI installs the published framework.

## 7. How add-ons adopt it

Once framework 0.9.0 and the auth release in §6 are out:

- **activity-log:** its scheduled entry becomes `schedule.command('activity:prune').daily().eachTenant()`. The command keeps `--tenant` (the scheduler passes it). The "RLS hides every tenant" warning stays for a manual run without `--tenant`.
- **privacy:** `privacy:prune` daily and `privacy:process` every 15 minutes, both `.eachTenant().withoutOverlapping()`. How its global (non-tenant) sources are pruned in a teams app stays privacy's own decision in that release; today a run without `--tenant` covers them. Its README drops the per-team schedule advice.
- **Peer ranges:** both move to framework `^0.9.0` in the release that adopts it. An app that upgrades them before auth gets a failing, logged sweep (`schedule_tenant_directory_missing`), not silence; their upgrade notes say to upgrade auth too.
- **Other add-ons** with per-tenant maintenance (media-library's `media:clean`, workflows' `workflows:prune`) adopt it the same way when they are next released; nothing forces them.

## 8. Compatibility and migration

- Additive: a new method, optional members on `TaskContext` and `TaskOutcome`, new codes. No existing task changes behaviour.
- `schedule:list` marks such tasks "(each tenant)" and `schedule:run --json` includes the `tenants` summary.
- `schedule:test` runs an `eachTenant()` task as a full sweep (the same code path).
- Framework release: 0.9.0 (minor, new public API).

## 9. Alternatives considered

1. **Each add-on loops over `TenantDirectory` inside its own command** (RFC-0029 §8's plan). Still allowed, but as the only answer it repeats the loop, the failure rules, the locks and the logging in every add-on, and an app's own tasks get nothing. One scheduler option gives one behaviour, one exit code and one log shape.
2. **An environment variable (`STRUT_TENANT`) that the console turns into a tenant scope.** Rejected: invisible in `ps` and `schedule:list`, and an operator who exported it once would silently scope every command afterwards.
3. **A maintenance role with `BYPASSRLS`.** Rejected by ADR-0007 rule 4; a bypass is exactly what RLS exists to prevent.
4. **A framework-owned tenants table.** Rejected in RFC-0029 §8: auth owns tenants; a second table is a second source of truth.
5. **One child process for the whole sweep** (a generic `--each-tenant` flag every command would implement). Rejected: every command would repeat the loop, and the failure rules would differ per command.
6. **Flag known no-op package tasks in `schedule:list`** (the issue's interim idea). Not needed once this ships; it would be a per-package list in the framework.
7. **Run tenants in parallel.** Deferred (open question 3): it multiplies database connections and makes logs harder to read; sequential is enough for daily and 15-minute work at today's sizes.

## 10. Security notes and threat model

- **No cross-tenant leakage:** each run sees only its tenant (§5); a callback's context carries one tenant id; the job envelope carries the tenant the queue recorded. The per-run `log` child carries the tenant id so records of two tenants are never confused.
- **Tenant ids are cross-tenant metadata:** the directory stays console- and queue-only, never served over HTTP (RFC-0029 §8.5). The scheduler logs ids, never names, and never the value of an invalid id.
- **Secrets:** tenant ids are never logged beside child output unless the task opted in with `.logOutput()`; redaction stays on.
- **Argument injection:** children start without a shell, the id is validated as a UUID before it becomes `--tenant=<id>`, and it is one argument, so it can't add flags.
- **Resource exhaustion:** a directory that loops (repeating cursor, repeated ids) is stopped (§3.2); tenants run one at a time; each run has the task's timeout.
- **Fail closed:** no directory in a tenancy app, an unknown tenancy, a lock that can't be taken, or a broken directory each fail the task with a code; none degrades to "ran without a tenant".

## 11. Tests required

- **Unit (scheduler, memory locks, fake directory):** single-tenant runs once; each kind runs per tenant with the right context / `--tenant` argument; `exec` and a duplicate `--tenant` are refused; one failing tenant doesn't stop the rest and the outcome is `schedule_tenant_runs_failed` listing it; per-tenant timeout; a stuck callback's tenant is skipped by the next sweep while the others run; every directory failure of §3.2; no directory → `schedule_tenant_directory_missing`; hooks once per sweep; the catalog has every new code.
- **Real PostgreSQL with RLS (Docker test server, non-owner `NOBYPASSRLS` role, no SQL mocks):** a sweep prunes each tenant's old rows and keeps the rest; a failing tenant doesn't block the others and the run reports failure; without a directory nothing is touched and the task fails.
- **`schedule:run`:** exits 1 when a tenant failed, and its `--json` carries the summary.
- **Type tests:** `eachTenant()` chains; `TaskContext.tenant` is `string | undefined`.

## 12. Open questions for the lead

1. **Should `eachTenant()` imply `withoutOverlapping()`?** Recommended: no. Locks need the `schedule_locks` table (`schedule:table`), which many apps don't have; the add-ons' entries add `withoutOverlapping()` themselves.
2. **An invalid id from the directory: stop the sweep (RFC-0029 §8.3, as proposed) or fail only that id and go on?** Stopping is consistent with the accepted RFC; going on would keep pruning the other tenants if one row is corrupt. Recommended: stop (it can only happen with a broken directory).
3. **Concurrency** (`eachTenant({ concurrency: n })`): add later, when a real app needs it?
4. **Cost of command sweeps:** one child process per tenant. Accept for 0.9, or run commands in-process for `eachTenant()` (faster, but a crash or a leak in one tenant's run would affect the others)? Recommended: accept child processes for 0.9.
5. **Release order:** framework 0.9.0 → auth 0.6.0 (binds the directory) → activity-log and privacy. Agreed?

## Review log

- **2027-01-02:** draft written against framework 0.8.0 (`55f7112`) for framework#210. Implementation on framework branch `feat/schedule-each-tenant`, held for acceptance.
