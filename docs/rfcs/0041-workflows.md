# RFC-0041: `@strutvane/workflows` 0.1, state machines, durable workflows and approvals

- **Status:** Accepted (2026-12-29, delegated by the project lead), decision #170. The architecture review's amendments are folded into §2–§15; the package changes they need are §17. Built ahead of phase 7 as part of the lead's delegated batch of add-ons (RFC-0032 to RFC-0041).
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/workflows` (repo vishwajit-vm/strutvane-workflows, strutvane-workflows#1) and the integration map rows in §9a. Tenancy apps on the database queue need one framework fix (§11 gap 9, framework#101); the other gaps are listed in §11.
- **Blueprint:** hub package checklist item 41, phase 7 ("durable workflows, approvals, timers and state machines"), `docs/18-v2-blueprint.md`.
- **Related:** RFC-0006 (queues: jobs, at-least-once delivery, the completed-job ledger), the framework scheduler (`app.addSchedule`), ADR-0007 (tenancy and RLS), ADR-0008 (policy semantics), ADR-0022 (logging and redaction), RFC-0003 (problem codes), RFC-0016 (admin screens), RFC-0029 (framework extension points: gaps 1, 2, 5, 7a and 8 are met again here), integration map §2–§5.
- **Implementation:** vishwajit-vm/strutvane-workflows branch `feat/workflows-0.1`.

## 1. Summary

Three things B2B apps build by hand, again and again, with the same bugs (a status column anyone can write, approvals anyone can forge, "wait three days" done with `setTimeout`):

1. **State machines over a model** (spatie/laravel-model-states, Symfony Workflow): a typed list of states and named transitions on one column, each transition authorized by the app's policy, optionally guarded by a server-side condition, with hooks and a **history table** that records who moved the record, when, from where to where, and why.
2. **Durable workflows** (laravel-workflow, Temporal's model, kept small): a definition is an ordered list of steps (`step`, `sleep`, `waitForApproval`, `waitForEvent`); each run is a database row advanced by queue jobs, survives worker crashes and deploys, keeps exactly one recorded result per completed step (the step's effect is at-least-once, §5.2), retries steps with backoff, can be cancelled, and keeps the definition version it started with.
3. **Approvals** (ringlesoft/laravel-process-approval, the approval half of every ERP): a request assigned to users or roles, decided once (approve or reject, with a comment) over HTTP or the admin, with a deadline and one escalation. An approval can gate a workflow step or a state-machine transition.

```ts
// app/workflows/invoice-status.ts
import { defineStateMachine } from '@strutvane/workflows'
export const InvoiceStatus = defineStateMachine({
  name: 'invoice-status',
  model: Invoice,                       // the app's model class: its policy, scopes, connection
  column: 'status',
  states: ['draft', 'submitted', 'approved', 'paid', 'void'],
  transitions: {
    submit: { from: 'draft', to: 'submitted' },
    approve: {
      from: 'submitted', to: 'approved',
      approval: { assignees: { roles: ['finance-manager'] }, deadline: '2d', escalate: { to: { roles: ['cfo'] }, deadline: '1d' } },
    },
    pay: { from: 'approved', to: 'paid', guard: ({ record }) => Number(record.total) > 0 },
    void: { from: ['draft', 'submitted'], to: 'void', reason: 'required' },
  },
  after: { pay: async ({ record }) => { await SendReceipt.dispatch({ invoiceId: record.id }) } },
})

// app/workflows/expense-approval.ts
import { defineWorkflow, sleep, step, waitForApproval, waitForEvent } from '@strutvane/workflows'
export const ExpenseApproval = defineWorkflow({
  name: 'expense-approval',
  version: 1,
  steps: [
    step('check-budget', async ({ input }) => ({ withinBudget: Number(input.amount) < 5000 })),
    waitForApproval('manager', ({ input }) => ({
      title: `Expense ${String(input.expenseId)}`,
      assignees: { roles: ['manager'] }, deadline: '2d', escalate: { to: { roles: ['director'] }, deadline: '1d' },
    })),
    waitForEvent('receipt', 'receipt.uploaded', { timeout: '7d' }),
    sleep('cool-off', '1h'),
    step('pay', async ({ input, idempotencyKey }) => payments.pay(input.expenseId, { idempotencyKey }), { tries: 5, backoff: [10, 60, 300] }),
  ],
})

// app/providers/app-service-provider.ts, boot():
workflows().register(InvoiceStatus, ExpenseApproval)

// app code
const run = await workflows().start(ExpenseApproval, { expenseId: 42, amount: 120 })
// later, when the receipt arrives and the run is waiting for it (a signal sent earlier is refused, §5.2):
await workflows().signal(run.id, 'receipt.uploaded', { fileId: 9 })
await workflows().transition(InvoiceStatus, invoice, 'submit', { actor: user })
```

```text
GET  /api/_workflows/machines/invoice-status/42             → state, history, transitions this actor may take
POST /api/_workflows/machines/invoice-status/42/transitions/submit   { "reason": "…" }
GET  /api/_workflows/approvals                              → my pending approvals (inbox)
POST /api/_workflows/approvals/0194…/approve                { "comment": "ok" }
POST /api/_workflows/runs/0194…/cancel
```

**Defaults that keep it safe:** every transition is **denied** unless the app's policy for the model returns a literal `true` for `transition<Name>`; guards run on the server only; approvals are decided only by an assignee, never by the requester, exactly once; runs, approvals and history are **tenant-scoped** (ORM scope, PostgreSQL RLS); run inputs and results are never logged and secret-looking keys are refused; every run has hard limits on steps, sizes, attempts, sleeps and job deliveries, so no definition can loop or wait forever.

## 2. Scope of 0.1

| In | How |
|---|---|
| state machines on any model column | `defineStateMachine` (§4), `workflows().transition()`, HTTP (§7) |
| transition authorization | the app's model policy, ability `transition<Name>` (`transitionSubmit`), deny by default (§4.2) |
| guards, `before`/`after` hooks, required reasons | §4.1 |
| history: who, when, from, to, why | the `workflow_transitions` table (§6) |
| transitions gated by an approval | `approval` on a transition (§5.3) |
| durable runs: `step`, `sleep`, `waitForApproval`, `waitForEvent` | `defineWorkflow` (§5), the `workflow_runs` and `workflow_events` tables, one queue job; exported as `@experimental` in 0.1 (decided at acceptance) |
| one recorded result per completed step (effects at-least-once), idempotency keys, retries with backoff, timeouts | §5.2 |
| cancellation, versioned definitions, crash recovery | §5.4, §5.5, §5.6 |
| approvals: users/roles, approve/reject with comment, deadline, one escalation | the `workflow_approvals` table, HTTP, admin screen (§5.3, §7, §8) |
| a durable timer index and a sweep | `workflow_timers` (global, ids only), `workflows:tick` every minute (§5.6) |
| domain events for apps to react to (notifications) | `workflows.*` events on the app's event bus, after commit (§9) |
| admin screens | two read-only `table-timeline` screens (approvals inbox, runs) via `ScreenRegistryToken` (§8) |
| retention | `workflows:prune --days=N` clears inputs, results and event data of finished runs (§6.1) |
| installer | `node strut install:workflows` (§10) |

**Not in 0.1:** buttons for transitions and approve/reject inside the generated admin (the v2 manifest has no resource actions an add-on can add and table-timeline v1 has no row actions: gap 1, §11; the HTTP API and the inbox screen exist, and the buttons come when the seam does); branching, parallel steps, child workflows, compensation (saga) and loops inside a definition (a definition is a straight line; a step may read earlier results and decide what to do); quorum approvals (n of m) and delegation; starting runs or sending signals over HTTP (app code decides who may, and what goes in); per-state field locking on the model; graph export (Mermaid) of a machine; a visual designer.

**Why "minimal durable runner" is the honest word for (b):** it is durable (database state, idempotent steps, timers that survive restarts, crash recovery) but deliberately not a general replay engine. Runs don't re-execute app code to rebuild state (Temporal's deterministic replay); they move a cursor over a fixed list and keep recorded results. That rules out a whole class of non-determinism bugs at the price of expressiveness (no `if` between steps).

## 3. Laravel and ecosystem equivalents

| Here | Laravel / ecosystem | Difference |
|---|---|---|
| `defineStateMachine` | spatie/laravel-model-states, asantibanez/laravel-eloquent-state-machines, Symfony Workflow | policies per transition and a history table are built in, not opt-in; the history doubles as the concurrency guard (§6.1) |
| `defineWorkflow` | durable-workflow/workflow (laravel-workflow), Temporal, AWS Step Functions | a step list, not replayed generator code (§2) |
| approvals | ringlesoft/laravel-process-approval, eightynine/filament-approvals | one decision per request, separation of duties by default, deadlines with escalation |
| queue job + scheduler | Laravel queues and `schedule:run` | the framework's own (RFC-0006, scheduler) |

## 4. State machines

### 4.1 Definition

```ts
defineStateMachine<const TStates extends readonly string[], TRecord>(config: {
  name: string                       // ^[a-z][a-z0-9-]{0,62}$, unique in the app, part of the URL
  model: ModelClassLike<TRecord>     // the app's class (Invoice): its table, global scopes, connection, policy
  column: string                     // the state column (string column in the app's migration)
  states: TStates                    // 1–50 names, ^[a-z][a-z0-9_-]{0,62}$
  initial?: TStates[number]          // documentation and `initialState()`; the app sets it on create
  transitions: Record<string, {      // 1–100 names, ^[a-z][a-zA-Z0-9]{0,62}$ (they become ability names)
    from: TStates[number] | readonly TStates[number][]
    to: TStates[number]
    guard?: (ctx: TransitionContext<TRecord>) => boolean | Promise<boolean>
    reason?: 'required' | 'optional'          // default 'optional'; at most 500 characters
    approval?: ApprovalSpec | ((ctx) => ApprovalSpec)  // §5.3
    label?: string
  }>
  before?: Partial<Record<string, (ctx: TransitionContext<TRecord>) => void | Promise<void>>>   // in the transaction; a throw aborts
  after?: Partial<Record<string, (ctx: TransitionContext<TRecord>) => void | Promise<void>>>    // after commit; errors logged, never undo
}): StateMachine<TStates, TRecord>
```

`TransitionContext` is `{ record, transition, from, to, actor, reason, machine }`. Definitions are validated when defined (unknown states in `from`/`to`, duplicate names, a transition whose `from` contains its `to` is allowed: a self-transition is still recorded) and refused at `register()` when two machines share a name or a `(table, column)`.

### 4.2 Authorization (deny by default)

A transition `submit` needs, in this order:

1. `view` on the record under the model's policy (else `404 workflows_not_found`, the same as a missing or foreign record);
2. `transitionSubmit` on the record (PascalCase of the transition name; else `403 workflows_forbidden`): only a literal `true` allows, a missing policy or method denies, a throw denies (ADR-0008's spirit, as in tags). A name the machine doesn't define has no ability and gets the same 403, so callers can't list transition names;
3. the current state is in `from` (else `409 workflows_invalid_transition`);
4. a required `reason` is present and clean (else `422 workflows_validation_failed`; checked only after 1–3);
5. `guard` returns a literal `true` (else `409 workflows_transition_blocked`; a throw counts as `false` and is logged by name).

The HTTP API always checks 1–5 for the signed-in actor. App code calling `workflows().transition()` is trusted like the ORM: pass `{ actor }` to run the policy check (recommended, and what the HTTP API does), or `{ actor: null, trusted: true }` for system transitions (recorded with `actor_id` NULL). Guards always run. **The state column must not be writable through any other path:** the generated CRUD API would otherwise accept `{"status":"paid"}` and bypass every rule. `register()` (and, if the schema wasn't loaded yet, the first transition) reads the model's resource metadata and **refuses** a machine whose state column is `fillable`, whose table isn't keyed by `id`, or whose model uses another database connection than the workflow tables (a transition and its history row commit together); the README and installer notes also say to keep the column out of `fillable` and `readOnly` in the resource. A resource field made writable another way can't be detected yet (§11 gap 6).

`register()` (or the first transition, per RFC-0029 §2.3: the ORM is read in `boot()` or at first use, never in `register()`) also refuses: when the app has tenancy, a model whose table is not tenant-scoped (machines on global tables are not supported in 0.1: the history and its compare-and-set are per tenant); and a state column whose database default is not `initial` (when given) or not one of `states`, so a record created through the CRUD API, which can't set the column, starts in a valid state.

**Which class and policy (decided at acceptance).** With `ModelCatalogToken` bound (framework 0.6+), the machine's `model` must be the class `forTable(model.table)` returns, and `view` and `transition<Name>` are asked of the policy the catalog names, the one the API itself serves the table under (RFC-0029 §6.3). When `forTable` answers `undefined` (unknown, ambiguous or admin-only table) or names another class, the machine's HTTP routes answer `404 workflows_not_found` and one warning names the table; the comparison runs at first use, because the catalog can't be read before the kernel boots (as RFC-0033 §18.1). App-code transitions with `{ actor }` follow the same rule. On framework 0.5.8 the definition's class is used with its policy looked up by class name, and the README states that route gates on the model's own API (`role:`, `can:`) are not applied (residual risk, §12); keep `view` as strict as that API. A model decided only by auth's role map (no policy file) gets no transitions over HTTP: every check denies (as RFC-0033 §4).

**The transition write is not a CRUD write.** It does not run the resource's validation, its hooks or auth's field-write rules: `transition<Name>` is the authority over the state column.

### 4.3 Applying a transition

In one transaction, in the caller's tenant: read the record's last history `seq` **first**; then load the record through the app's class (a later statement, so under PostgreSQL's READ COMMITTED it sees every transition committed before that `seq`); check §4.2 3–4; run `before`; insert the history row with the `seq` read first, plus 1; set the column and `save()` through the app's class (its global scopes, casts and connection). Model events reach add-ons once framework#91 ships; until then `workflows.transitioned` is the signal. **The unique index `(machine, record_id, seq)` is the compare-and-set:** two concurrent transitions on one record compute the same `seq`, so the second insert fails, its transaction rolls back and it answers `409 workflows_state_conflict` (retry reads the new state); a deadlock or serialization failure (MySQL 1213, PostgreSQL `40001`) gets the same `409`. The ORM has no `UPDATE … WHERE status = ?` or row lock (gap 2). After commit, `after` runs and `workflows.transitioned` is emitted.

The compare-and-set covers transitions made through this package only. A write to the state column by app code (`record.status = …; save()`) is neither detected nor recorded: app code is trusted like the ORM.

With `approval`, the call does not move the record: it creates an approval (subject `transition`, §5.3) and answers `202` with the approval. When the approval is granted, the transition is applied as the approver (checks 3–4 again, not 1–2, which were checked for the requester; the approver's authority is the assignment). A second request for the same transition while one is pending returns the pending approval (idempotent). A rejected or expired approval leaves the record as it was.

## 5. Durable workflows

### 5.1 Definition

```ts
defineWorkflow<TInput extends JsonObject>(config: {
  name: string                // ^[a-z][a-z0-9-]{0,62}$
  version: number             // integer 1–1,000,000; bump it when steps change
  input?: StandardSchemaV1<unknown, TInput>    // validated at start
  steps: readonly WorkflowStep[]               // 1–50 (config: maxSteps), unique names
}): WorkflowDefinition<TInput>

step(name, (ctx: StepContext<TInput>) => Promise<JsonValue | void>, { tries?: 1–10 (default 3), backoff?: number[] | 'exponential' (default [10, 60, 300]), timeout?: seconds 1–75 (default 30) })
sleep(name, duration)                         // '30s' | '15m' | '2h' | '3d' | seconds; ≤ maxSleep (default 365d)
waitForApproval(name, ApprovalSpec | (ctx) => ApprovalSpec, { onReject?: 'fail' | 'continue' })   // default 'fail' → run status rejected
waitForEvent(name, eventName, { timeout?: duration, onTimeout?: 'fail' | 'continue' })           // default fail
```

`StepContext` is `{ runId, workflow, version, input, results, step, attempt, idempotencyKey, signal, log, tenantId }`: `results` holds every earlier step's recorded result by step name (approvals record `{ decision, by, at, comment }`, events their payload, sleeps nothing). `idempotencyKey` is `wf:<runId>:<step>`, the same on every attempt: pass it to payment APIs, mailers, anything with side effects.

### 5.2 Execution and exactly-once results

A run is a row (`workflow_runs`: status, `cursor` = index of the current step, `seq`, input, results). One queue job, `workflows.advance` (`{ runId }` only, so the queue payload holds no data), moves it:

1. **Claim** (one transaction): read the run; it must be runnable (`running`, or a due `sleeping`/`waiting` one) with no live lease; append event `step_started` with `seq + 1`, attempt and `lease_until = now + timeout + 30 s`; save `seq + 1`. A duplicate delivery racing it loses on the unique `(subject, seq)` of `workflow_events` and ends quietly.
2. **Execute** the step function outside any transaction, with `ctx.signal` aborted at the timeout.
3. **Record** (one transaction): re-read the run; if its `seq` is no longer the claim's (cancelled, or the lease expired and another worker took over), the result is discarded and logged (`workflows.step.superseded`); else append `step_completed` with the result (`seq + 2`), advance `cursor`, merge the result, and dispatch the next `advance` after commit.

So **each completed step has exactly one recorded result, never overwritten**, and a run never *records* two steps at once. An attempt that ignores `ctx.signal` may still be running when the next attempt starts after its lease runs out; `idempotencyKey` covers that. **The effect itself is at-least-once:** a worker that crashes after the effect and before step 3 runs the step again on its next attempt; that is what `idempotencyKey` is for (documented, tested). On failure: `step_failed` is appended; within `tries` the next attempt is scheduled after the backoff delay (a `wake` timer and a delayed job); after the last attempt the run is `failed` with `workflows_step_failed` (the error's name and code only: messages can quote data).

`sleep` sets `wake_at` and status `sleeping`; `waitForApproval` creates the approval and sets status `waiting`; `waitForEvent` sets `waiting_for`. `workflows().signal(runId, event, payload)` records a waiting run's event (once; a signal for an event the run is not waiting for is `409 workflows_not_waiting`, and the event is not buffered in 0.1). Senders signal only once `run.status` is `waiting` for that event, and retry on `409 workflows_not_waiting` (README).

**Clocks.** Leases and due times use the app clock of the machine that writes them. The clocks of workers and of the server running the tick must agree to well within the 30 s lease grace (NTP), as for the queue (RFC-0006 §10).

### 5.3 Approvals

```ts
interface ApprovalSpec {
  title: string                                         // 1–200 characters, plain text
  assignees: { users?: readonly (string | number)[]; roles?: readonly string[] }   // at least one; ≤ 50 each
  deadline?: Duration                                   // none = no deadline
  escalate?: { to: { users?; roles? }; deadline?: Duration }   // once, at the first deadline
  allowSelfApproval?: boolean                           // default false
}
```

An approval is a row (`workflow_approvals`) with subject `run` (a step) or `transition`, status `pending` → `approved` | `rejected` | `expired` | `cancelled`. **Deciding:** the actor must be an assignee (their id in `users`, or one of their roles in `roles`), and must not be the requester unless `allowSelfApproval` (separation of duties). The decision is one transaction with the same `(subject, seq)` compare-and-set as runs, so two approvers racing produce exactly one decision (the other gets `409 workflows_already_decided`). A reject needs a comment by default (`approvals.requireRejectComment`). A deadline takes effect when it passes, not when the sweep reaches it: `decide` first applies an overdue deadline (its own transaction), so the original assignees can't decide after their time is up even when the scheduler is late or down. Approvals are decided by people only (a service or system actor with a user's id is never that user), and actor ids are compared exactly (never truncated). At the deadline: with `escalate` not yet used, the assignees become the escalation's (the original ones keep nothing) and the deadline moves to the escalation's; otherwise the approval is `expired`, which counts as a rejection (fail closed, never an approval). The run step or the transition then continues (§5.2, §4.3).

### 5.4 Cancellation

`workflows().cancel(runId)` or `POST /runs/{id}/cancel` (policy `cancel` on `WorkflowRun`): append `cancelled` with the compare-and-set, set status `cancelled`, cancel its pending approval, drop its timers. A step executing at that moment finishes, and its result is discarded (§5.2 step 3). Cancelling a finished run is `409 workflows_run_finished`.

### 5.5 Versions

A run stores its definition's `name`, `version` and a fingerprint (the ordered step names and kinds). `start()` uses the highest registered version; every later advance looks up the run's own version. Deploying a new version leaves running instances on theirs, **as long as the old definition stays registered** (`register(ExpenseApprovalV1, ExpenseApprovalV2)`). A run whose version is no longer registered, or whose fingerprint changed under the same version (steps edited without a bump), is set to `stalled` with `workflows_definition_missing` / `workflows_definition_changed` and is never run against the wrong steps; the tick resumes it once the definition is registered again.

### 5.6 Timers, crash recovery and the tick

Delayed queue jobs are the fast path for sleeps, retries and deadlines. They are not the only one: a delayed job can be lost (the `sync` and `memory` drivers, a flushed queue), and the framework's completed-job ledger keeps a job from running twice, not from never running. So every timer is also a row in **`workflow_timers`** (`kind`: `wake` (a sleep's end, a retry, a lease running out, an event timeout, a lost job) or `deadline`; `subject_id`; `due_at`; the tenant id as plain text), and `workflows:tick` (scheduled every minute with `onOneServer()` and `withoutOverlapping()`, also runnable by hand) handles at most `tick.batch` (default 100) due rows per run: a due `wake` dispatches `advance` in the row's tenant; a due `deadline` escalates or expires the approval. Duplicates are harmless (§5.2).

`workflow_timers` is a **global** table holding ids, kinds, times and tenant ids only, never data: on PostgreSQL with ADR-0007 RLS a sweep outside a tenant can't see tenant rows, and the framework has no tenant listing yet (RFC-0029 gap 7a). Every action the tick takes runs inside the row's tenant (`runWithTenant`), so RLS applies to the real work. Every timer write is limited to the current tenant's rows, so a request or job in one tenant can never move or delete another tenant's timer whatever id it names; a run that is gone drops its wake timer, and a tenant-less timer in a tenancy app, or one whose tenant key is refused, is logged and dropped. Like `TenantDirectory`, `workflow_timers` is cross-tenant metadata that is never served over HTTP; it stays even once `TenantDirectory` ships, because a per-minute sweep over every tenant would cost one query per tenant.

### 5.7 Limits (no unbounded loops or timers)

| Limit | Default | Config |
|---|---|---|
| steps per definition | 50 | `limits.maxSteps` (≤ 200) |
| run input, JSON | 16 KiB | `limits.maxInputBytes` (≤ 256 KiB) |
| one step result / event payload | 16 KiB | `limits.maxResultBytes` |
| all results of a run | 128 KiB | `limits.maxContextBytes` (≤ 1 MiB) |
| JSON depth | 16 | — |
| attempts per step | 10 | hard cap |
| sleep, deadline, event timeout | 365 days | `limits.maxDuration` |
| changes per run | Σ per step (a `step`: 2 × tries + 2; others: 4) + 20 | hard rule: past it the run fails with `workflows_limit_exceeded` |

Inputs, results and payloads must be plain JSON (no `Date`, class instances, functions, `undefined`, non-finite numbers); keys the framework's `sensitiveKeyMatcher` flags (`password`, `token`, `secret`…) are refused (`workflows_payload_secret`): pass ids and load secrets in the step.

## 6. Storage

The installer writes one migration, `create_workflow_tables` (fixed timestamp; installing twice never writes a second copy). Every table is `{ internal: true }` (never served by the generated CRUD API: the package is the only writer, so every rule above holds), and, when the app has tenancy, carries `t.tenant('<column>')` except `workflow_timers`.

| Table | Columns | Keys |
|---|---|---|
| `workflow_runs` | `id` uuid, tenant, `workflow` (64), `version` int, `fingerprint` (64), `status` (16), `cursor` int, `seq` int, `attempt` int, `advances` int, `input` json, `results` json, `wake_at`, `lease_until`, `waiting_for` (100) nullable, `error_code` (64) nullable, `started_by` (64) nullable, timestamps, `finished_at` nullable | index `(status)`, `(workflow, status)` |
| `workflow_events` | `id`, tenant, `subject` (16: `run`, `approval`, `request`: approval requests per transition take turns through it), `subject_id` uuid, `seq` int, `kind` (32), `step` (64) nullable, `attempt` int nullable, `data` json nullable, `actor_id` (64) nullable, timestamps | **unique `(subject, subject_id, seq)`** (the compare-and-set) |
| `workflow_approvals` | `id` uuid, tenant, `subject` (16), `run_id` uuid nullable, `step` (64) nullable, `machine` (64) nullable, `record_id` (64) nullable, `transition` (64) nullable, `title` (200), `assignee_users` json, `assignee_roles` json, `requested_by` (64) nullable, `allow_self` bool, `status` (16), `seq` int, `deadline_at` nullable, `escalation` json nullable, `escalated_at` nullable, `decided_by` (64) nullable, `decided_at` nullable, `comment` text nullable, timestamps | index `(status)`, `(machine, record_id, transition, status)` |
| `workflow_transitions` | `id`, tenant, `machine` (64), `record_id` (64), `seq` int, `transition` (64), `from_state` (64), `to_state` (64), `actor_id` (64) nullable, `reason` (500) nullable, `approval_id` uuid nullable, timestamps | **unique `(machine, record_id, seq)`**, index `(machine, record_id, created_at)` |
| `workflow_timers` (global) | `id`, `tenant_key` (64) nullable, `kind` (16), `subject_id` uuid, `due_at` | unique `(kind, subject_id)`, index `(due_at)` |

With tenancy on, the schema builder prefixes the unique indexes with the tenant column and PostgreSQL gets the ADR-0007 RESTRICTIVE, `FORCE` policies; the ORM scopes every read and write. Record ids are stored as text so integer and UUID keys work alike. The installer refuses, naming the table, when an app table already uses one of these names. Tenancy is read the runtime's way (the `tenancy` key, else `config/tenancy.ts`; from framework 0.6, `tenantMode()`), decided in `boot()`, and a disagreement between the config and the ORM fails closed.

### 6.1 Retention (decided at acceptance)

`node strut workflows:prune --days=N [--tenant=<uuid>] [--dry-run]` sets `input` and `results` of runs finished before the cutoff, and `data` of their `workflow_events`, to NULL, deletes leftover timers, and clears approval `comment`s of those runs. The rows themselves stay: `workflow_transitions` and the event kinds are the audit trail. In a tenancy app `--tenant` is required until `TenantDirectory` exists. Nothing is pruned unless the app runs or schedules the command.

## 7. HTTP API

`app.addRoutes(…, { prefix: '/api/_workflows', group: 'api' })`: the app's API middleware (CSRF on unsafe methods, session, rate limiting). The last segment starts with `_` (catalogue F12), so it never meets a resource route; `path` moves it.

| Route | Needs |
|---|---|
| `GET /machines/{machine}/{id}` | record `view` (else 404). Answers `{ state, transitions: [{ name, to, label, needsReason, needsApproval }] }`: only transitions this actor may take now (policy, `from`, guard) |
| `GET /machines/{machine}/{id}/history?cursor=&limit=` | record `view` (else 404); newest first |
| `POST /machines/{machine}/{id}/transitions/{transition}` `{ reason? }` | §4.2; `200 { state, history }`, or `202 { approval }` when the transition needs one |
| `GET /approvals?status=&cursor=&limit=` | signed in; lists approvals the actor is an assignee of (default `pending`) |
| `GET /approvals/{id}` | assignee or requester (else 404) |
| `POST /approvals/{id}/approve` `{ comment? }`, `POST /approvals/{id}/reject` `{ comment }` | assignee, not the requester (`403 workflows_self_approval` for a requester who is also an assignee, `403 workflows_forbidden` for a requester or viewer who can't decide; 404 for anyone else); `409 workflows_already_decided` |
| `GET /runs?workflow=&status=&cursor=&limit=` | `viewAny` on `WorkflowRun`; each run also passes `view` |
| `GET /runs/{id}` | `view` on the run (else 404); includes the event log (kinds, steps, times; **not** results unless `viewResults` allows) |
| `POST /runs/{id}/cancel` | `view` (404) and `cancel` (403) |

- **Same 404, no enumeration:** an unknown machine, a malformed id, a missing, foreign or invisible record; a missing, foreign or unassigned approval; a missing, foreign or invisible run: all `404 workflows_not_found`.
- **Tenancy:** without a current tenant in a tenancy app, every route answers `403 workflows_tenant_required` first.
- **Strict parsing:** unknown or repeated query parameters, bad cursors, `limit` outside 1–100 are `400 workflows_invalid_query`; bodies are checked against exact key lists (`unknown_key` for anything else, `__proto__` included); comments ≤ 2,000 and reasons ≤ 500 code points, control and bidi characters refused (they're shown to other people).
- Lists answer the framework's `ListResult` (`{ data, meta: { page: { size, hasMore, nextCursor } } }`), so the admin screens read them as they are.
- **Problems** (RFC 9457, lowercase codes, one catalog in `src/errors.ts`, messages never echo input): `workflows_invalid_config` (500), `workflows_invalid_definition` (500), `workflows_not_installed` (500), `workflows_unknown_definition` (500), `workflows_invalid_query` (400), `workflows_validation_failed` (422, every issue; issue codes `unknown_key`, `invalid_type`, `required`, `empty`, `too_long`, `invalid_characters`, `not_json`, `too_deep`, `too_large`, `secret_key`, `schema`, each with a catalog message), `workflows_unauthenticated` (401), `workflows_forbidden` (403), `workflows_self_approval` (403), `workflows_tenant_required` (403), `workflows_not_found` (404), `workflows_invalid_transition` (409), `workflows_transition_blocked` (409), `workflows_state_conflict` (409), `workflows_already_decided` (409), `workflows_not_waiting` (409), `workflows_run_finished` (409), `workflows_payload_too_large` (413), `workflows_payload_secret` (422), `workflows_limit_exceeded` (422), `workflows_unavailable` (503). Run-level codes stored in `error_code`: `workflows_step_failed`, `workflows_step_timeout`, `workflows_wait_timed_out`, `workflows_definition_missing`, `workflows_definition_changed`, `workflows_limit_exceeded`, `workflows_result_invalid`, `workflows_approval_rejected`. A database or driver failure is `503 workflows_unavailable`; any other error goes to the framework's `500 internal_error`.

## 8. Admin screens

Registered in `boot()` through `ScreenRegistryToken` (RFC-0016) when the framework provides it, namespaced `@strutvane/workflows`; no UI code ships:

- **`workflows.approvals`** (`/workflows/approvals`, table-timeline, permission `workflows.approvals.view`): the actor's approvals, tabs Pending / Decided (a declared `status` filter), detail panel (title, requester, deadline, escalation, comment).
- **`workflows.runs`** (`/workflows/runs`, table-timeline, permission `workflows.runs.view`): runs with status and workflow filters, detail panel with the event log.

The permission is asked of the bound `PermissionProvider` (the framework denies screens when none is bound), and every endpoint checks access again itself. Deciding from the admin needs a row action, which table-timeline v1 lacks (gap 1): the inbox links to the API documentation in its description until then. `screens: false` in the config turns them off.

## 9. Domain events (for apps: notifications, audit)

Emitted on the app's `EventBusToken` **after commit** (never for rolled-back work), payloads ids and names only (never inputs, results or comments). Every payload also carries `version: 1` and a deterministic `idempotencyKey` from the event log's `seq` (`"<subject>:<subjectId>:<seq>"`; for transitions `"transition:<machine>:<recordId>:<seq>"`), so consumers can be idempotent (docs/17 §5):

| Event | Payload |
|---|---|
| `workflows.transitioned` | `machine`, `table`, `recordId`, `transition`, `from`, `to`, `actorId`, `tenantId` |
| `workflows.approval.requested` / `.escalated` | `approvalId`, `subject`, `assignees` (`users`, `roles`), `deadlineAt`, `tenantId` |
| `workflows.approval.decided` | `approvalId`, `decision` (`approved` \| `rejected` \| `expired`), `decidedBy`, `tenantId` |
| `workflows.run.started` / `.completed` / `.failed` / `.cancelled` / `.rejected` / `.stalled` | `runId`, `workflow`, `version`, `errorCode?`, `tenantId` |

The bus is in-process and best effort (a listener error is logged, never undoes the work; a crash between the commit and the listener loses the event): the framework's outbox carries jobs, not add-on domain events (gap 7). For a guaranteed reaction, dispatch the job with `viaOutbox()` from the transition's `before` hook (it runs inside the transaction), or make it a workflow step; `workflow_transitions` and `workflow_events` are the durable record.

## 9a. Connections used (integration map §2; no new mechanism)

| # | Mechanism | Use |
|---|---|---|
| 1 | Contracts | `Logger`, `Problem`, `ValidationIssue`, `PermissionProvider`, `ScreenRegistration` |
| 2 | Container tokens | consumed: `PolicyRegistryToken`, `ModelCatalogToken` (when bound), `QueueManagerToken`, `ScreenRegistryToken`, `EventBusToken`, `LoggerToken`, `ClockToken`; provided: `WorkflowsServiceToken` (app code only) |
| 3 | Hooks | none. Transitions write through the ORM, so `resource.beforeWrite` and field-write rules don't govern the state column (§4.2) |
| 4 | Domain events | emits `workflows.*` (§9); consumes none: `waitForEvent` is fed only by `workflows().signal()` from app code |
| 5 | Installer `enhances` and package.json contributions | `install:workflows`; `workflows:tick` and `workflows:prune` registered by the provider |
| 6 | HTTP + manifest | `/api/_workflows` in the `api` group; two screens |

Docs/17 rows added with this RFC's acceptance: §3 (a new `WorkflowsServiceToken` row; workflows as a user of `PermissionProvider`, `PolicyRegistry`, `ModelCatalog`, `QueueManagerToken`, `ScreenRegistry`, and in the `TenantDirectory` note), §4 (a note), §5 (one events row), §6 (installer rows), §7 (a scenario row).

## 10. Configuration and installer

`config/workflows.ts` (plain data; unknown keys refused at boot, naming the setting):

```ts
export default defineConfig(() => ({
  path: '/api/_workflows',         // last segment starts with _
  routes: true,
  screens: true,
  queue: { connection: null, queue: 'default' },   // null: the app's default connection
  tick: { schedule: true, batch: 100 },
  approvals: { requireRejectComment: true },
  limits: { maxSteps: 50, maxInputBytes: 16384, maxResultBytes: 16384, maxContextBytes: 131072, maxDuration: '365d' },
}))
```

**No `.env` keys:** nothing here differs per environment (queue connections are the framework's `QUEUE_CONNECTION`).

`node strut install:workflows [--tenancy | --no-tenancy]`: writes `config/workflows.ts` and `app/policies/workflow-run.policy.ts` (deny-all, with what each ability guards; never overwriting); writes the `create_workflow_tables` migration (tenant column when `config/tenancy.ts` says a literal `enabled: true`, or the flag; anything else needs `--tenancy` / `--no-tenancy`, RFC-0029 §2.3; a table-name clash is refused); lists `WorkflowsServiceProvider` and the config through the devkit's `AppPatcher`; prints the remaining steps (queue tables `node strut queue:table` if the app uses the database driver, `node strut migrate`, the `schedule:run` cron line, registering definitions, marking state columns `readOnly`). Idempotent and order-independent. Uninstall removes the provider and the config entry and keeps files and tables.

**Boot behaviour:** invalid config stops the boot naming the setting; missing tables give one warning naming the command and the routes answer `503 workflows_unavailable`; a definition registered twice under one name and version stops the boot; without a bound `QueueManagerToken` (always bound in a v2 app) the boot fails with `workflows_invalid_config`, because the tick only dispatches and runs would never move; with tenancy on and the database queue as the workflows connection, the boot warns until the framework's queue tables are global (gap 9, framework#101), and the README says to use another queue driver for `queue.connection` meanwhile.

## 11. Framework gaps found (0.5.8)

| # | Gap | Effect on 0.1 | Proposed seam |
|---|---|---|---|
| 1 | The v2 manifest always sends `actions: []`, add-ons can't add resource actions (`ActionDescriptor`), ui doesn't draw them, and table-timeline v1 screens have no row actions | no Transition / Approve buttons in the admin; HTTP API and read-only screens only | a resource-action registry served in the manifest (permission-checked per actor), and row actions on table-timeline v2 |
| 2 | No compare-and-set update (`UPDATE … WHERE`) or `lockForUpdate` in the query builder (tags gap 11) | optimistic concurrency through append-only logs with a unique `(subject, seq)` | `Builder.lockForUpdate()` and a conditional `update()` returning the affected count (framework#95) |
| 3 | No tenant listing (RFC-0029 gap 7a) | the global `workflow_timers` index for the cross-tenant sweep; it stays once `TenantDirectory` ships (§5.6) | `TenantDirectory` (RFC-0029 §8) for `workflows:prune` |
| 4 | Tenancy read in the provider/installer (RFC-0029 gap 1) | the same small readers as tags | `tenantColumn()`/`readAppTenancy()` |
| 5 | Two `TenantRequiredError` classes (RFC-0029 gap 2) | matched by name and code | one class |
| 6 | No way to ask whether a resource field is client-writable | the state column's protection is the `fillable` check plus a documented rule; `src/model-check.ts` reads the model's metadata | per-column writability in `ResourceCatalog.describe()` (shipped in 0.5.6, RFC-0027) |
| 7 | Add-on domain events have no outbox path | `workflows.*` events are best effort, in process | events through the outbox (RFC-0006 §8) |
| 8 | `Model` is typed against the app's registry (RFC-0029 gap 8) | one audited cast in `src/orm.ts` | `packageModel(table)` |
| 9 | `queueTablesMigration()` creates the queue tables `{ internal: true }` but not `{ global: true }`: in a tenancy app every queue table the worker or a tenant-context dispatch touches is refused by the tenant guard | the tests create them global; tenancy apps on the database queue can't advance runs; boot warning (§10) | create the queue tables `{ global: true }` (bookkeeping keyed by job id), or run the queue stores outside tenant scope |
| 10 | ORM timestamps use the wall clock, not `ClockToken` | a test clock shows two clocks in one view; harmless in production | timestamps from the app clock |
| 11 | Served-policy resolution isn't available to add-ons on framework 0.5.8 | on 0.5.8 record `view` and `transition<Name>` use the model policy by class name; documented | met by RFC-0029 §6 `ModelCatalogToken` (framework#76), adopted in §4.2 |
| 12 | No `<model>.updated` event for add-ons on the v2 ORM | activity-log doesn't see transitions; `workflows.transitioned` is the signal | framework#91 |

Filed: gaps 1, 6, 7, 9 and 10 as framework#101; gap 2 is framework#95; gaps 3, 4, 5, 8 and 11 are RFC-0029 (framework#76); gap 12 is framework#91.

## 12. Threat model

| Threat | Mitigation | Tested by |
|---|---|---|
| **Unauthorized transition** (no policy, wrong user, forged transition name, an admin-only table) | deny by default: record `view` (404), `transition<Name>` literal `true` (403) on the catalog's policy (framework 0.6+), state in `from`, guard on the server; names from the definition only | `test/http-machines.test.ts`, `test/machines.test.ts` |
| **Bypassing the machine** (writing the column through the CRUD API) | `register()` refuses a fillable state column; `readOnly` documented in the installer notes, README and policy stub; history shows every package transition | `test/hardening.test.ts` |
| **Racing transitions / double decisions / double step completion** | unique `(subject, seq)` logs, `seq` read before the record: one winner, `409` for the rest; machines on global tables refused under tenancy | `test/machines.test.ts` (incl. a PGlite race committing between load and insert), `test/approvals.test.ts`, `test/runner.test.ts` (races) |
| **Forged approval** (non-assignee, requester approving own request, CSRF, replayed request, deciding after the deadline, a service actor with a user's id) | assignee check per request, requester refused by default, the `api` group's session and CSRF, one decision per approval, overdue deadlines applied before deciding, people-only decisions | `test/http-approvals.test.ts` |
| **Replay of step results** (duplicate job delivery, a worker resuming after its lease expired) | claim/record with `seq`: a superseded result is discarded; results never overwritten; the queue payload is `{ runId }` only and signed by the framework | `test/runner.test.ts` |
| **Cross-tenant access** (runs, approvals, history, timers) | tenant column + ORM scope + RLS; the tick acts in the timer's tenant; the timers table holds no data | `test/rls.test.ts` (PGlite, non-owner role), `test/http-*.test.ts` |
| **Enumeration** (machines, records, approvals, runs) | the same 404 for missing, foreign and invisible; UUID v7 run and approval ids | `test/http-*.test.ts` |
| **Unbounded loops, timers, storage** | §5.7 limits; durations capped; the delivery budget per run; tick batches bounded | `test/limits.test.ts` |
| **Sensitive data in payloads and logs** | inputs/results never logged (only ids, names, codes); secret-looking keys refused; errors logged by name and code; results hidden from run readers without `viewResults` | `test/runner.test.ts`, `test/http-runs.test.ts` |
| **Oversized or hostile input** (huge comments, deep JSON, `__proto__`, bidi) | exact key lists, size and depth caps, control/bidi characters refused, the framework's body limit and safe JSON parser | `test/http-*.test.ts`, `test/units.test.ts` (fuzzed) |
| **Definition drift** (old runs on new steps) | version + fingerprint; `stalled`, never mis-run | `test/runner.test.ts` |
| **Hook and guard failures** | guard throw = blocked; `before` throw aborts the transaction; `after` errors logged, never undo | `test/machines.test.ts` |
| **Policy errors** | a throw or a non-`true` answer denies | `test/units.test.ts` |
| **Personal data kept forever** | `workflows:prune` clears inputs, results, event data and comments of finished runs (§6.1) | `test/prune.test.ts` |

**Residual risks (documented):** on framework 0.5.8 route gates on a model's own API are not applied to `/api/_workflows` (keep `view` as strict); app code can still write a state column directly (no history); events are at-most-once until the outbox; the approvals inbox filters roles in memory up to a scan cap, so a busy tenant can get short pages (an assignee index table is planned for 0.2).

## 13. Failure scenarios

| Failure | Behaviour |
|---|---|
| worker dies mid-step | the lease expires; the next delivery or the tick claims attempt n+1; the step runs again with the same idempotency key |
| step throws / times out | `step_failed`, retried after backoff within `tries`, then the run is `failed` (`workflows_step_failed` / `workflows_step_timeout`) |
| delayed job lost | the timer row survives; the tick dispatches it |
| database down during record | the result is not recorded; the job has one try, so the lease runs out (step timeout + 30 s) and the run's wake timer makes the tick advance it: attempt n+1, same idempotency key |
| definition removed in a deploy | runs on it become `stalled`, resume when it is back |
| approval deadline passes during an outage | the tick escalates or expires it on its next run (late, never skipped); a decision attempted meanwhile applies it first |
| event bus listener throws | logged; the work stays committed |
| tables missing | boot warning; routes `503 workflows_unavailable`; `start()` throws `workflows_unavailable` |
| no `QueueManagerToken` | boot fails (`workflows_invalid_config`) |
| tenancy on and the database queue | boot warning until framework#101 ships; use another driver for `queue.connection` |

## 14. Test plan

Unit (settings, durations, JSON checks, definitions, fingerprints, policy helpers, parsers: fuzzed with fast-check); real-engine suites on SQLite (`node:sqlite`) and PGlite (real PostgreSQL), migrations replayed through the framework's sandbox; RLS as a non-owner role on PGlite; the queue through the framework's `memory` connection driven with `processNext` and a step clock; races by running two claims/decisions concurrently; MySQL 8.4 in the real-engine suite before 0.1.0 (or the README narrows support to the engines tested); attack-style HTTP suites per route group; installer through the devkit's installer kit; type-level tests (a transition to an undeclared state, a `from` naming an unknown state and a non-JSON step result fail to compile). Coverage 90/90/85/90.

## 15. Open questions (decided at acceptance, 2026-12-29)

1. **Ability names for transitions:** `transition<Name>` methods on the model policy (recommended: discoverable, one method per transition, deny when missing) vs one `transition(user, record, name)` method (the framework's `allows` passes one subject only, so it would need a wrapper). Default: `transition<Name>`.
   - **Decision:** `transition<Name>`, as recommended. **Why:** one discoverable method per transition, denied when missing, and the framework's `allows` passes one subject.
2. **Approver re-check on transitions:** apply an approved transition without the approver holding `transition<Name>` (recommended: the assignment is the authority; requiring both makes approvers need edit rights) vs requiring it. Default: assignment only, checks 3–4 again.
   - **Decision:** as recommended; the record is loaded under the approver's scopes, and a record they can't load leaves the transition not applied (logged). **Why:** approvers must not need edit rights, and the requester's rights were checked when the approval was created.
3. **Expiry semantics:** an expired approval counts as a rejection (recommended, fail closed) vs a configurable auto-approve. Default: rejection, no auto-approve in 0.1.
   - **Decision:** rejection. **Why:** fail closed; time passing must never grant anything.
4. **Signals while not waiting:** refuse (`409`, recommended for 0.1) vs buffer per run. Default: refuse.
   - **Decision:** refuse in 0.1, with the §1 example fixed and the README telling senders to signal once the run waits and to retry on `409`; `defineWorkflow` and its steps are `@experimental` in 0.1. **Why:** a buffer is new stored state with its own limits and ordering rules; it can come in 0.2 without breaking callers.
5. **Results in the runs API:** hidden unless `viewResults` (recommended: results can hold personal data) vs visible with `view`. Default: hidden.
   - **Decision:** hidden unless `viewResults`. **Why:** results can hold personal data.
6. **History retention:** keep `workflow_transitions` and `workflow_events` forever (recommended for 0.1: they are the audit trail; privacy's retention can prune them later) vs a `prune` command now. Default: keep; `workflows:prune --days` is a follow-up.
   - **Decision:** keep the audit rows, and ship `workflows:prune --days` in 0.1 to clear inputs, results, event data and comments of finished runs (§6.1). Overrides the recommendation in part. **Why:** those columns hold personal data, form-builder and webhooks ship prune commands in 0.1, and relying on privacy's retention would be an add-on-to-add-on dependency the map doesn't allow.
7. **Package name of the policy target for runs:** `WorkflowRun` (recommended) vs `Workflow`. Default: `WorkflowRun`.
   - **Decision:** `WorkflowRun`. **Why:** the policy guards run rows, and the name leaves room for definitions later.

## 16. Scope

Package checklist item 41 is phase 7. It is built now as part of the lead's delegated batch of add-ons (RFC-0032 to RFC-0041, decisions #163 onward) and never takes core-train gate capacity. State machines and approvals carry most of the value with little framework dependency; the durable runner is shipped `@experimental` so its API can still change in 0.2 on framework 0.6.

## 17. Follow-ups

**Package (strutvane-workflows#1, before 0.1.0 is released).** The acceptance amended this RFC; the implementation adopts each amendment with its tests:

1. Transition compare-and-set (§4.3): read the last `seq` before loading the record, in `transition` and when an approval applies one; a PGlite race test that commits between load and insert; MySQL 1213 and PostgreSQL `40001` mapped to `409 workflows_state_conflict`.
2. No queue (§10): boot fails without `QueueManagerToken`; the tenancy + database-queue boot warning and README note.
3. `ModelCatalogToken` (§4.2): resolve it when bound, compare classes at first use, authorize with the catalog's policy, refuse on `undefined` or another class.
4. Refuse machines on global tables under tenancy, and a state column whose default isn't a valid state (§4.2).
5. Event payloads (§9): `version: 1` and the deterministic `idempotencyKey`; fix the outbox advice in the README.
6. Signals (§5.2): the README rule (signal once waiting, retry on 409); mark `defineWorkflow`, `step`, `sleep`, `waitForApproval`, `waitForEvent` `@experimental`.
7. `workflows:prune` (§6.1) with tests.
8. Tenancy decided in `boot()` the runtime's way, failing closed on disagreement; drop and log a timer whose tenant key is refused (§5.6, §6).
9. MySQL 8.4 in the real-engine suite, or the README narrows support (§14).
10. Catalog entries for `workflows_invalid_definition`, `workflows_result_invalid`, `workflows_approval_rejected` and the issue codes; `503` only for database and driver failures (§7).
11. Screen permissions `workflows.approvals.view` and `workflows.runs.view` (§8).
12. Installer: refuse table-name clashes and a computed `enabled` (§6, §10).
13. Align `strutvane.compat` with the peer range (`^0.5.8`); rename the local `packageModel` helper so it doesn't shadow RFC-0029's.
14. README: §13's corrected recovery path, clock agreement (NTP), the residual risks in §12.

**Framework:** framework#101 (gaps 1, 6, 7, 9, 10), framework#95 (gap 2), RFC-0029 / framework#76 (gaps 3, 4, 5, 8, 11), framework#91 (gap 12).
