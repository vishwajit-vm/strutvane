# RFC-0042: Add-on seams for framework 0.7 (vetted fetch, tenancy context, safe writes, request locale, secret helpers, event tenant, one clock, query timing, small exports)

- **Status:** Accepted (2026-12-29, by the coordinator on the project lead's delegation; decision #174). All ten questions of §17 are resolved with the recommended answers.
- **Status 2027-01-01 (what the 0.7.0 train holds):** the summary table and §13.2 place all nine batch-1 items in 0.7.0. The 0.7.0 integration PR, [framework#176](https://github.com/vishwajit-vm/strutvane-framework/pull/176) (open, not yet merged), holds only five of them: X1 (#121), K1 (#122), O1 (#120), E2 (#123) and N1 (#147). The other four move to a later train:
  - **W1** ([framework#150](https://github.com/vishwajit-vm/strutvane-framework/pull/150)) is held. Its CI is red, the real-server run required for a tenancy-critical change has not happened, and the findings of a security review of its diff must be resolved before it ships.
  - **T1, L1 and E1** have no implementation PR yet.
  - The queue-table boot error (§3.4) is not in the train either, so a queue table with a tenant column still only warns.

  The design in this RFC is unchanged. Only the release each item ships in has moved. Also left out of 0.7.0, though not an item of this RFC: the devkit `installTenancy` helper ([framework#167](https://github.com/vishwajit-vm/strutvane-framework/pull/167), framework#151), which needs rework on top of 0.6.0's `readAppTenancy`.
- **Created:** 2026-12-29
- **Affects:**
  - `@strutvane/framework`: the root entry (`HttpClient`, `safeFetch`, `Encrypter`, `HttpContext`, storage and throttle helpers, the bound event bus), `/database` (ORM builder, tenancy reads, `QueryEvent`), `/core`, `/devkit`, the queue worker, and two optional app config files (`config/http.ts`, `locales` in `config/app.ts`);
  - the add-ons that delete their copies once they adopt 0.7: webhooks, notification-channels, form-builder, workflows, mail-templates, media-library, tags, translations, pdf, comments, privacy, inspector, log-viewer, observability.
- **Later batches** (§13) will amend RFC-0001 (contracts), RFC-0006 (jobs, outbox) and RFC-0016 (screens), each in its own RFC.
- **Related:**
  - [RFC-0029](0029-framework-extension-points.md) (accepted, decision #153; implemented in framework#76, not released): the precedent and the rules this RFC follows. Nothing here repeats it (§1.2);
  - ADR-0007 (tenancy and RLS), ADR-0008 (two-valued NULL semantics), ADR-0022 (logging);
  - the add-on RFCs whose "framework gaps" sections are the input: [0032](0032-pdf.md) §10, [0035](0035-webhooks.md) §11, [0036](0036-mail-templates.md) §10, [0038](0038-notification-channels.md) §11, [0039](0039-translations.md) §11, [0040](0040-form-builder.md) §11, [0041](0041-workflows.md) §11, plus [0015](0015-observability.md), [0017](0017-activity-log.md), [0022](0022-tags.md), [0026](0026-dev-tool-access-tokens.md) and [0033](0033-media-library.md);
  - [RFC-0006](0006-queues-and-background-work.md) §9 (the job envelope), which T1 amends (§3.3).
- **Amends (on acceptance; the text lands in the implementation PRs, D23):** docs/17 §3 (`DatabaseConnectionToken` row, O1) and §5 (the meaning of `tenantId`, E1); RFC-0006 §9 (jobs without a tenant, T1); RFC-0003 (new codes, §14).
- **Input issues** (strutvane-framework): #95 (form-builder), #96 (HTTP client), #97 (webhooks), #98 (notification-channels), #99 (translations), #101 (workflows), #102 (pdf), #106 (mail-templates), #45 (activity-log), #43 (tracing), #40 (observability hooks), #92 (image probe), #87 (secret helpers).
- **Read against (the published code is the truth):** framework **v0.5.9**, `origin/main` `c9af499`; RFC-0029 as implemented on framework#76 head `2edf343`. File and line references below are to `c9af499`.

## Summary

Seven add-ons built in December 2026 each listed "framework gaps" and work around them inside the package. The thirteen issues above hold about seventy items. This RFC sorts them by theme, removes what is already planned elsewhere, and proposes **a small first batch for 0.7.0**: nine items, each additive or a narrow, listed behaviour change, each with two or more consumers or a security reason.

| # | Seam (theme) | Consumers today | Where | Kind | Release |
|---|---|---|---|---|---|
| N1 | **A vetted fetch for user-supplied URLs:** one deadline over name resolution, a bounded resolver, a `ports` list, fallback across checked addresses, `check(url)`, exported types, the status on `response_too_large` (§2) | webhooks, notification-channels, the framework's log webhook channel | root (`HttpClient`, `safeFetch`) | additive + one default narrowed | **0.7.0** |
| T1 | **Tenancy context reads:** `tenantContext()` and `isTenantKey()`; jobs without a tenant run under the same tenant-free rules as HTTP requests (§3) | pdf; media-library and form-builder (expected) | `/database`; root | additive + one behaviour change | **0.7.0** |
| W1 | **Safe writes:** `Builder.update(values)` (affected rows) and `Builder.lockForUpdate()` (§4) | webhooks, workflows, form-builder, mail-templates, media-library, tags | `/database` | additive | **0.7.0** |
| L1 | **A configurable list of negotiable locales,** and `ctx.locale` on v2 handlers (§6) | comments, privacy, mail-templates, translations | root (`HttpContext`), `config/app.ts` | additive | **0.7.0** |
| K1 | **Secret helpers:** `compareSecret()`, `replaceEnvSecret()`, `Encrypter.decryptStringWithKeyInfo()` (§9) | observability, inspector, log-viewer; webhooks | `/core`, `/devkit`, root | additive | **0.7.0** |
| E1 | **Domain events carry the current tenant** by default; a mismatch is refused (§10) | webhooks, workflows, feature-flags, every listener | root (bound bus), `/core` option | behaviour change | **0.7.0** |
| E2 | **One clock:** ORM timestamps from `ClockToken` (§10) | webhooks, workflows | `/database` | behaviour change (tests only) | **0.7.0** |
| O1 | **Query timing:** `QueryEvent.startedAt` and `connection` (§11) | observability, inspector | `/database` | additive (fields) | **0.7.0** |
| X1 | **Exports of existing helpers:** `parseJsonSafely`, `ipBucket`, `relationSingular` (§12) | webhooks, translations, form-builder, tags | root, `/database` | additive | **0.7.0** |

Three **fixes** need no new API and go into a 0.6.x patch (§2.7, §3.4, §8.3): the refused-address table gains the range RFC-0035 §11 gap 16 adds, the queue's tables become global framework tables under tenancy, and multipart files keep request order.

Everything else is **sketched for a later batch** (§5, §7, §8, §10–§11, §13), each with the problem, a direction, the security rules it must keep, and what its own RFC must decide. The biggest of these (resource actions, editable screens, message overrides, the HTML sanitiser, the image probe, the notification gate, tracing context) are real needs, but each touches ui, contracts or a parser and deserves its own review.

**The design rule (as RFC-0029):** strict, small contracts between packages, a plain API for app developers, a public API only where two or more real packages need it or where a copy is a security risk. T1 (pdf today) and the key-status read of K1 (webhooks today) qualify through the security clause, not through two consumers. No new subpaths, no new connection types, no speculative layers. **Each item can be accepted or deferred on its own** (§13.1).

## 1. Motivation and scope

### 1.1 Why now

- **Copies of security-relevant code are growing again.** Since RFC-0029, the seven new add-ons each carry their own versions of: a DNS resolver with a timeout and a port check (webhooks, notification-channels), a prototype-safe JSON reader (webhooks, translations), IPv6 address grouping for rate limits (form-builder), a constant-time secret comparison (observability today; inspector and log-viewer under RFC-0026), and hand-written `UPDATE … WHERE` claims (webhooks, workflows). Copies drift, and RFC-0029 §1 showed that drift is where tenancy and redaction bugs come from.
- **Some workarounds are weaker than the framework could make them.** Concurrent publishes settled by a unique index and one retry (form-builder), a version cap that may briefly exceed its limit (mail-templates), a soft `maxFiles` limit (media-library): each wants a row lock or a compare-and-set update that keeps the tenant scope.
- **Each copy is reviewed again by every security review.** One framework implementation is reviewed once and tested once against real engines.

### 1.2 What is already planned elsewhere (not repeated here)

| Request | Issue item | Already covered by |
|---|---|---|
| `tenantColumn()` / `tenantMode()`, `readAppTenancy()` | #45.7, #102 (pdf gap 5–6), #101 | RFC-0029 B, C (framework#76) |
| One `TenantRequiredError` | #45.8 | RFC-0029 A |
| `redactString` exported, redaction profiles | #40, #45.5 | RFC-0029 D, E (already public in `/log`) |
| Table → model registry | #45.6 | RFC-0029 G (`ModelCatalogToken`) |
| Tenant directory | #45.4 | RFC-0029 K (`TenantDirectoryToken`) |
| `StorageManager.isPrivate()` | pdf gap 1, form-builder gap 5 | RFC-0029 J |
| `packageModel(table)` | many | RFC-0029 F |
| `<model>.deleted` for add-ons on the v2 ORM | #45.1, workflows gap 12 | framework#91 (PR framework#105) |
| HEIC/AVIF told apart from MP4 | — | framework#90 (PR framework#100) |
| Outbox for domain events, mailable queueing, job payload encryption | #101.4, #106.4, #98.7 | RFC-0006 (§8 outbox, §14 mailable registry, Q1 payload encryption) |
| Server-side OpenAPI on v2 | — | RFC-0010 §7 (its own RFC) |
| Resource read hooks on the v2 controller | #45.1 (related #44) | framework PR #93 |

### 1.3 What counts as a seam here

A seam is a public framework API an add-on imports from the **published** `@strutvane/framework` (ECOSYSTEM §4.1), or one of the six connections of docs/17 §2. **Batch 1 adds no container token, hook or event between packages**, so it adds no docs/17 row and no connection type; it changes the wording of two existing sections (§14). The later items that do add a row say which mechanism they use; none needs a seventh.

## 2. N1: a vetted fetch for user-supplied URLs

### 2.1 The problem

- `safeFetch` and `HttpClient` (`src/security/http-client.ts:248`, `src/security/http.ts:376`) already resolve once, check every address against the refused ranges, pin the checked address, cap the body and follow redirects by hand. That is the right core, and webhooks and notification-channels both build on it.
- **What add-ons that send to user-supplied URLs still add themselves** (webhooks RFC-0035 §6.1 and §11 gaps 1, 10, 13, 15, 17; notification-channels RFC-0038 §4.1 and §11 gaps 10, 13):
  1. one deadline that bounds the whole exchange, **name resolution included**, on a resolver that can't tie up the process's shared worker pool;
  2. a port allow-list;
  3. fallback to the other checked addresses when one address family is broken;
  4. a way to check a URL when it is saved, without sending (the classifier and allow-list parser are internal);
  5. the HTTP status when a response passes `maxBytes`, so a large `2xx` isn't counted as a failed delivery;
  6. the option and resolver types, which are not exported (notification-channels restates `Resolver` as `DnsResolver`).
- The framework's own log webhook channel (`src/logging/net/webhook.ts`) already caps its lookup on its own: a third copy.

### 2.2 API (root entry; `src/security/http.ts`, `src/security/http-client.ts`)

```ts
/**
 * How host names are resolved for a guarded request.
 * - 'system' (default): the OS resolver (hosts file, mDNS), raced against the request deadline.
 * - 'dns': DNS servers only (c-ares), with a per-query timeout and one try, A and AAAA in parallel.
 *   Recommended for URLs that users supply: no hosts-file names, no shared worker-pool use.
 * - a function: tests and custom resolvers.
 */
export type DnsResolver = (hostname: string, signal: AbortSignal) => Promise<readonly string[]>
export type ResolverSetting = 'system' | 'dns' | DnsResolver

export interface HttpClientOptions {
  readonly resolver?: ResolverSetting           // was: Resolver (function only)
  readonly allow?: readonly string[]
  /**
   * Ports a request may reach. Default [80, 443]. 'any' turns the check off. Targets named by an
   * exact allow-list host or a range keep every port; wildcard entries don't (§2.3).
   */
  readonly ports?: readonly number[] | 'any'
  /** The whole exchange: resolution, every connect attempt, every redirect. Default 10 s. */
  readonly timeoutMs?: number
  readonly maxBytes?: number
  readonly maxRedirects?: number
}

export class HttpClient {
  // …existing members…
  /**
   * Check a URL the way a request would (scheme, host, port, every resolved address), without
   * sending anything. Resolves, or throws HttpClientError: 'invalid_url', 'ssrf_blocked',
   * 'port_not_allowed', 'dns_failed', 'timeout'. Advisory: every request checks again (§2.3).
   */
  check(url: string | URL, options?: { readonly timeoutMs?: number }): Promise<void>
}

export class PendingRequest {
  // …existing members…
  /** Narrow (or widen, with 'any') the ports for this request. */
  ports(ports: readonly number[] | 'any'): PendingRequest
  /** check() with this request's allow list, ports, resolver and timeout. */
  check(url: string | URL): Promise<void>
}

export class HttpClientError extends Error {
  readonly code: HttpClientErrorCode            // + 'port_not_allowed'
  /** The response status, when headers arrived before the failure ('response_too_large'). */
  readonly status?: number
}

// Also exported from the root (types only): SafeFetchOptions, SafeResponse, HttpClientErrorCode.
```

- `SafeFetchOptions` gains `resolver: ResolverSetting` and `ports`, with the same defaults.
- **App configuration (DX level L1).** Today the `Application` binds `new HttpClient()` with no options (`src/foundation/application.ts:1273`). 0.7 reads an optional `config/http.ts` (`allow`, `ports`, `resolver: 'system' | 'dns'`, `timeoutMs`, `maxBytes`) into that binding; the skeleton gains a commented file. An invalid value stops the boot (`invalid_http_config`, naming the key). Binding your own client stays possible, as today.
- **The type is named `DnsResolver`.** The module already exports a function type called `Resolver` (`src/security/http-client.ts:63`), which reads like the container's `Resolver` in `/core` (`src/core/container.ts:41`); the new name says what it resolves and takes the deadline's `AbortSignal`. `Resolver` stays as a deprecated alias for one minor. Every function resolver, old shape or new, is raced against the deadline (the two shapes can't be told apart at run time).
- **Fallback (part 3).** After resolving and checking **every** address (unchanged), the client connects to the checked addresses in RFC 8305 order (families interleaved, *IETF, December 2017*). It moves to the next address **only** on a TCP connect failure (refused, unreachable, or the per-attempt slice of the deadline), before any request byte is written. It never resolves again, so no unchecked address can enter between attempts. A TLS or HTTP failure is final, so certificate errors stay visible. At most four attempts, all inside the one deadline. The implementation may instead return every checked address from the pinned `lookup` and let Node's family auto-selection do the attempts (§16), if the same tests pass.
- **Why the root entry:** `HttpClient`, `HttpClientToken` and `safeFetch` are already exported there (`src/index.ts:676–677`). No new subpath.
- **Integration map:** none; these are an add-on's imports of the framework. The later `http.client` hook (O5, §11) is where docs/17 changes.

### 2.3 Security model

- **Fail closed.** Unknown resolver setting, a port outside the list, an address in a refused range, a resolver that doesn't answer in time: the request is refused. Nothing is sent before every check has passed.
- **`ports` narrows the default to `[80, 443]`** (a listed break, §15). Exact allow-list hosts and ranges are deliberate targets (`AllowList` docs, `http-client.ts:21–31`), so they keep every port: `allow(['billing.internal'])` still reaches `http://billing.internal:8080`. Wildcard entries stay limited to the `ports` list, because whoever controls DNS under the suffix chooses the target. Redirect hops are checked against the same rule, and faked requests run the port check too, so tests and real requests agree.
- **`check()` is advisory.** DNS can change between saving a URL and sending to it, so every request checks again. Docs and TSDoc say so; webhooks already re-checks on every attempt (RFC-0035 §6.1).
- **The `'dns'` resolver never reads the hosts file.** For user-supplied URLs this is the safer choice; for an app's own internal names it would surprise, which is why it isn't the default (§17 Q2).
- **One rule for every `HttpClientError` message:** it carries the URL's host and the reason; addresses and the underlying socket error stay in `cause`. Add-ons store and show messages (delivery logs, admin screens), so a message should never describe a network. This is a listed message change (§15).
- **The refused-range table stays one framework table.** An add-on that needs an address refused gets it added to the framework's table (§2.7), never a copy of its own.
- **The deadline is one budget.** Resolution, connect attempts, TLS, redirects and the body all draw from it; a slow resolver can't extend it, and an abandoned `'system'` lookup is left to finish in the background without holding the request.

### 2.4 Failure scenarios

| Scenario | Result |
|---|---|
| Resolver never answers | `timeout` at `timeoutMs` (± scheduler jitter), nothing sent |
| One family refuses connections, the other works | the request succeeds on the second checked address |
| Every checked address refuses | `connection_failed`, after at most four attempts inside the deadline |
| Connection drops after the request body was written | `connection_failed`; no fallback, so a POST is never sent twice |
| A redirect to a port outside the list | `port_not_allowed`, credentials already dropped by the existing cross-origin rule |
| Body exceeds `maxBytes` on a `200` | `response_too_large` with `status: 200` |
| A deprecated function resolver (no signal) | works; raced against the deadline like `'system'` |

### 2.5 Tests required

- A resolver that never resolves: `timeout` within `timeoutMs + 50 ms` on all three CI OSes; no socket opened.
- `'dns'` against a local UDP DNS stub in the test (A only, AAAA only, both, slow, `SERVFAIL`), never touching the network.
- Ports: default, `'any'`, a list, `PendingRequest.ports()`, an exact allow entry on port 8080 (allowed), a wildcard entry on port 8080 (refused), a redirect hop to another port, the same answers with fakes on; `config/http.ts` read into the bound client, and an invalid value stops boot.
- Messages: no `HttpClientError` message holds a resolved address, only the host as written in the URL (a property test over refused and failing targets); the address is in `cause`.
- Fallback: two checked addresses with one refusing; an address added by the stub after the first check is never tried; a reset after the body was written is not retried; four-attempt cap.
- **Parity property test:** for random URLs and stub answers, `check(url)` throws exactly when the request would throw before sending.
- `response_too_large` carries the status; a type test that `status` is optional.
- Type tests: `ResolverSetting` rejects other strings; the root exports compile.
- The log webhook channel switches to the shared resolver and its tests pass unchanged.

### 2.6 Change impact

- webhooks deletes its resolver, port check and save-time classifier; notification-channels deletes `DnsResolver` and its resolver; the log webhook channel uses `resolver: 'dns'`. Their docs/17 rows (`WebhookHttpClientToken`, `NcFetcherToken`) are reworded in those add-ons' releases.
- **Breaks (§15):**
  - `ports` defaults to `[80, 443]`. An app or package that calls a public host on another port sets `ports` (in `config/http.ts`, per request, or an exact allow entry). Of the published packages, `@strutvane/health` calls the framework client with URLs the app configures (`src/check.ts`, `src/notify/channels.ts`), so its docs gain a note; social-login uses its own fetch-based client and is not affected.
  - Name resolution now counts against the deadline, so a slow lookup ends in `timeout` sooner, where it might have ended in `dns_failed` later.
  - `HttpClientErrorCode` gains `port_not_allowed`, which breaks exhaustive `switch` statements at compile time.
  - Messages no longer carry addresses (they move to `cause`).

### 2.7 Fix in a 0.6.x patch: one more refused range

webhooks adds one address range to the refused set itself (RFC-0035 §11 gap 16). The range moves into the framework's table (`src/security/ip.ts`), with a test, so every guarded request refuses it and webhooks deletes its addition. No API change.

## 3. T1: tenancy context reads, and the queue tables under tenancy

### 3.1 The problem

- **"Unscoped on purpose" and "no tenant" look the same.** In a tenancy app, code inside `runWithoutTenant(reason, …)` (`src/database/orm/tenant-scope.ts:206`) and code that simply has no tenant both see `currentTenant() === undefined` (`src/database/orm/tenancy.ts:76`). pdf (RFC-0032 §10 gap 6, #102 item 4) must require a tenant before it writes a tenant's file, unless the caller opted out explicitly.
- **The tenants' root folder is not exported.** Tenant storage lives under `tenantPrefix(id)` (`src/storage/tenant-disk.ts:17`, root entry). An add-on that refuses keys naming another team's folder derives the root by calling `tenantPrefix()` and trimming it (#102 item 2).

### 3.2 API

```ts
// @strutvane/framework/database, next to currentTenant() and runWithoutTenant()
/**
 * Why there is or isn't a current tenant:
 * - 'tenant': inside runWithTenant(id, …);
 * - 'unscoped': inside runWithoutTenant(reason, …), an explicit, audited opt-out;
 * - 'none': neither (a single-tenant app, a script, or code that forgot its tenant).
 * Pair it with tenantColumn() (RFC-0029 §2) to know whether tenancy is on.
 */
export function tenantContext(): 'tenant' | 'unscoped' | 'none'

// @strutvane/framework (root), next to tenantPrefix() and tenantDisk()
/** True when `key` lies under the tenants' root folder that tenantPrefix() builds, for any tenant. */
export function isTenantKey(key: string): boolean
```

- **Rule for add-ons that write tenant data:** when `tenantColumn()` is defined, `'none'` is refused (the add-on's own `*_tenant_required` error, or the framework's `TenantRequiredError`), `'unscoped'` is allowed only where the add-on documents it (maintenance commands), and `'tenant'` writes under `tenantPrefix(currentTenant())`. Outside a tenant, any key for which `isTenantKey()` is true is refused.
- **What each context answers** (the contract the tests pin):

  | Where the code runs | `tenantContext()` |
  |---|---|
  | an HTTP request with a tenant, or a job whose envelope names a tenant | `'tenant'` |
  | an HTTP request without a tenant | `'none'` (requests already leave any tenant-free scope, `leaveTenantFreeScope`, `src/database/orm/tenancy.ts:56`) |
  | **a job without a tenant** | `'none'` (**changed in 0.7.0**, below) |
  | a console or scheduled command (`node strut <name>` runs inside `runWithoutTenant`, `src/foundation/application.ts:732–746`) | `'unscoped'` |
  | `runWithoutTenant(reason, …)` called by app or package code | `'unscoped'` |
  | `runWithTenant(id, …)` inside any of the above | `'tenant'` |

- **Jobs without a tenant run under the same tenant-free rules as HTTP requests (0.7.0).** Today a job whose envelope has no tenant runs in whatever scope the worker process has (`src/queue/manager.ts:967–972`), and the worker is itself a console command. So such a job would answer `'unscoped'`, and the "explicit opt-out" would mean nothing. In 0.7.0 the worker runs each job without a tenant inside `leaveTenantFreeScope`, as the kernel does for requests. A job that must run tenant-free on purpose says so in its definition, and the worker enters `runWithoutTenant(<job name>)` for it; the envelope records it, so the decision travels with the signed payload (an RFC-0006 §9 amendment). This is a listed behaviour change (§15).
- **Why `/database` for the first and the root for the second:** the tenant context belongs to the ORM; the folder layout belongs to storage, whose helpers are on the root. No new subpath.

### 3.3 Security, failure and tests

- **Security:** both functions describe; neither widens (the RFC-0029 §2.5 principle). `runWithoutTenant` still requires its reason and keeps its audit event. Storage keys are lowercase-only and refuse dot segments (`src/storage/keys.ts`), so `isTenantKey` answers on keys the storage layer would accept; for a key the storage layer refuses it throws the same key error, rather than answering.
- **Failure:** `tenantContext()` never throws (it reads state the ORM already keeps). `isTenantKey()` returns `true` for anything under the root, including a malformed id segment, so a caller that refuses tenant keys refuses those too (fail closed).
- **Tests:** every row of the table above, including nesting (`runWithoutTenant` inside `runWithTenant` and back); a job without a tenant dispatched from a console command answers `'none'`; a job declared tenant-free answers `'unscoped'`, and the flag can't be added to an envelope after signing; `isTenantKey` property test against `tenantPrefix()` for random UUIDs, plus `tenants`, `tenants/`, `tenantsx/…`, and keys with uppercase letters or dot segments (refused with the storage key error).

### 3.4 Fix in a 0.6.x patch: the queue's tables are global framework tables

- **The problem (#101 item 1, RFC-0041 §11 gap 9):** `queueTablesMigration()` (`src/queue/tables.ts:165`) creates the jobs, failed, locks, batches, outbox and completed tables `{ internal: true }` but not `{ global: true }`. In a tenancy app on the database queue, the worker's bookkeeping runs inside the tenant job's tenant, and the tenant guard refuses it (`TenantScopeMissingError`). It fails closed, but tenancy apps can't use the database queue for tenant jobs.
- **Fix (no public API), on the existing path:** the cache and schedule-lock tables are already `{ internal: true, global: true }` (`src/cache/tables.ts:55`, `:63`; `src/schedule/locks.ts:285`), and configured framework table names already reach the schema through `configuredFrameworkTables()` → `withInternalTables()` (`src/foundation/framework-tables.ts:47`, `src/schema/internal-tables.ts:80`). The fix:
  - `queueTablesMigration()` emits `{ internal: true, global: true }`;
  - the configured-names path also marks the queue's tables global, **only** when they are already internal and have no tenant column, so apps migrated before the patch work without re-running `queue:table`;
  - a queue table that has the tenant column is left as it is and logs a boot warning (`queue_table_has_tenant_column`, naming the table and the fix) in the patch; 0.7.0 makes it a boot error (listed, §15).
- **Security:** the rows are keyed by job id and carry no tenant data beyond the payload, which already records the job's tenant; the job itself still runs in that tenant (unchanged). Under RLS the tables have no policy (global data), and the runtime role keeps its rights (ADR-0007 rule 4).
- **Tests:** PGlite and PostgreSQL with RLS and a non-owner runtime role: dispatch from a tenant request, process, complete, fail, retry, batch, unique lock; a queue table with a tenant column warns (patch) and stops the boot (0.7.0); an app migrated before the patch works without re-running `queue:table`.

## 4. W1: safe writes, `Builder.update()` and `Builder.lockForUpdate()`

### 4.1 The problem

`Builder` (`src/database/orm/builder.ts`) reads, counts, aggregates and paginates, but has no conditional update and no row lock. So:

- webhooks claims due deliveries, and workflows advances runs, with direct `UPDATE … WHERE` statements (RFC-0035 §4, RFC-0041 §11 gap 2);
- form-builder settles concurrent publishes with a unique index plus one retry (RFC-0040 §11 gap 9);
- mail-templates' version cap may briefly be exceeded, and its re-reads depend on the engine's isolation level (RFC-0036 §10 gap 8);
- media-library's `maxFiles` is soft under concurrency (RFC-0033 gap 7); tags lists the same need (RFC-0022 gap 11).

Each of those statements is written outside the builder, so each repeats the tenant scope by hand, and `unsafeRaw` reports them as unsafe even when they pin the tenant (RFC-0029 §13).

### 4.2 API (`@strutvane/framework/database`)

```ts
interface Builder<Row> {
  // …existing members…
  /**
   * UPDATE the rows this builder selects, scoped exactly like get() (tenant, global scopes, soft
   * deletes, wherePolicy filters). Returns the number of rows that matched, which makes it a
   * compare-and-set: `update({ state: 'sent' })` on `where('state', 'pending')` returns 0 when
   * someone else won. Sets updated_at from the app clock when the model has timestamps (§10.2).
   * Fires no model events (a query-level write, as Laravel's query builder update).
   */
  update(values: Partial<Row>): Promise<number>

  /**
   * Lock the selected rows until the transaction ends (SELECT … FOR UPDATE). Only inside
   * transaction(); see §4.3 for SQLite.
   */
  lockForUpdate(): this
}
```

- For `Model(table)` classes `values` is typed by the table's columns; for `packageModel()` classes (RFC-0029 F) it is `Readonly<Record<string, unknown>>`, validated at runtime by the identifier checks.
- **Values go through the model's casts and column serialisation** (`cast({ set })`, `json`, `toDatabase`, `src/database/orm/casts.ts`), exactly as `save()` writes them, so an encrypting cast still encrypts and JSON columns still serialise.
- **`fillable` does not apply:** `update()` is server-side code choosing its own columns, as Laravel's query-builder update. Client input still reaches the database only through the resource API and its rules.
- **The lock-then-count pattern** for caps (mail-templates' version cap, media-library's `maxFiles`): lock the **parent** row with `lockForUpdate().first()` inside the transaction, then count and insert. Locking the existing child rows would not stop a concurrent insert. A unique index stays as the backstop where one exists (form-builder's `(form_id, version)`).
- **Why the builder:** both are the ORM's own statements, so the tenant guard, identifier checks, `withSignal()` / `timeout()` and the four-engine tests apply unchanged. No new layer.

### 4.3 Security model and failure behaviour (fail closed)

- **The tenant scope and RLS always apply** (ADR-0007): an update in tenant A can't touch tenant B's row even when the id matches; under PostgreSQL RLS the `WITH CHECK` clause still holds. `unsafeWithoutTenancy()` keeps its existing rules and audit.
- **Refused shapes** (each an `OrmUsageError` naming the fix):
  - `update_without_condition`: no `where` at all (the tenant scope doesn't count), so a missing condition can't rewrite a whole tenant;
  - `update_forbidden_column`: the tenant column, the primary key, or `created_at` / `updated_at` / `deleted_at` in `values` (rows never move between tenants; the ORM owns the time columns, §10.2);
  - `update_unsupported`: `orderBy`, `limit`, `offset`, `with()` or a join on an update (not portable). A `whereHas`-style subquery on the same table is rewritten or refused, because MySQL refuses it (error 1093; *MySQL 8.4 manual, unverified on 2026-12-29*);
  - empty `values`; an unknown column.
- **Policy filters** added with `wherePolicy()` compile with the two-valued, NULL-safe rules of ADR-0008, so a null actor attribute can't match rows the policy excludes; the update can only narrow, never widen, what `get()` would return.
- **Matched, not changed:** `update()` returns the rows that **matched**, so setting a column to its current value returns 1 and the compare-and-set holds. On MySQL and MariaDB this depends on the client's "found rows" flag (`CLIENT_FOUND_ROWS`); the mysql2 driver may already set it by default *(MySQL 8.4 manual and mysql2 docs; unverified on 2026-12-29)*. The implementation checks the driver, sets the flag explicitly if needed, and a test pins the behaviour on both engines.
- **`lockForUpdate()`:**
  - outside a transaction it throws `lock_outside_transaction` (a lock that ends with its own statement protects nothing);
  - combined with `aggregate()`, `count()`, `paginate()`, `cursorPaginate()` or a join it throws `lock_unsupported_query` (`FOR UPDATE` is refused with `GROUP BY` on PostgreSQL, and with a join it would also lock the joined rows; *PostgreSQL docs, "The Locking Clause", unverified on 2026-12-29*). Relations loaded with `with()` are separate queries and are not locked; the TSDoc says so;
  - PostgreSQL, MySQL and MariaDB lock the selected rows (`FOR UPDATE`); the tenant scope means only the tenant's own rows can be locked;
  - **SQLite has no row locks**; a write transaction locks the whole database file. Today the framework's SQLite transactions start with a plain, deferred `BEGIN` (`src/database/db/connection.ts:368`), and the driver runs one statement at a time within a process. So the lock question only arises **across processes** on one file (a web server and a worker). On SQLite, `lockForUpdate()` makes its transaction hold the write lock before it reads (the implementation chooses how: a transaction that calls it starts as `BEGIN IMMEDIATE`, and only such transactions do, §17 Q5; or the reserved lock is taken with a no-op write), with a bounded busy timeout, so a second process waits instead of failing at once with `SQLITE_BUSY`. Where that is impossible, it throws `lock_unsupported`. It never silently does nothing. PGlite runs one connection, so the lock is trivially held.
- **Retries stay idempotent:** a compare-and-set that returns 0 is an answer, not an error; callers decide whether to re-read.

### 4.4 Tests required

- **Real engines** (SQLite, PGlite, PostgreSQL, MySQL, MariaDB): update counts; a value set to itself returns 1 on all five; soft-deleted rows excluded unless `withTrashed()`; global scopes applied.
- **Race test:** two transactions compare-and-set one row; exactly one gets 1, on every engine.
- **Lock test:** a second `lockForUpdate()` on the same row waits until the first commits (PostgreSQL, MySQL, MariaDB, with a statement timeout so the test can't hang); on SQLite, two **processes** on one file: the second waits within the busy timeout.
- **Cap pattern:** lock the parent, count, insert; two concurrent transactions never exceed the cap (all engines).
- **Writes:** an encrypting cast and a JSON column are written through their casts; `updated_at` comes from the app clock; the time columns are refused in `values`.
- **Tenancy:** PGlite with RLS and a non-owner role: an update in tenant A with tenant B's id returns 0; an update without a tenant in a tenancy app throws `TenantRequiredError`.
- **Refused shapes:** each code above; property test that `update()` matches exactly the rows `get()` returns for random filter sets.
- **Type tests:** `update({ unknown: 1 })` fails to compile on a `Model`; compiles on a `packageModel`; `lockForUpdate()` returns the builder type.

### 4.5 Change impact

Additive. webhooks and workflows replace their direct claims; form-builder locks the form row before publishing (keeping its unique index as the backstop); mail-templates and media-library lock the parent row before counting. Each in its own release, with its own RLS tests.

## 5. Resources, actions and screens (later batch; sketches)

These need ui, the manifest and RFC-0016 to change together, so each gets its own RFC.

| # | Need (issues) | Direction | Rules it must keep | Release |
|---|---|---|---|---|
| R1 | **Resource actions in the manifest** (#101.2; workflows gap 1; feature-flags) | a `ResourceActionRegistryToken` (framework, docs/17 mechanism 2) where a provider adds an `ActionDescriptor` for a resource; the framework serves only the actions this actor may run in the manifest's `actions` (mechanism 6); ui draws them | deny by default: an action without a permission is never served; the action's endpoint re-checks; the manifest pass prunes actions whose resource is gone | 0.8, own RFC (amends RFC-0016 and the manifest) |
| R2 | **Editable screens** (#99.3, #99.7; webhooks gap 6, notification-channels gap 5, form-builder gap 1, mail-templates gap 4) | a generic `form` screen type with a declared endpoint, an optional `timeField`, a plain `table` type | screens stay descriptions; every write goes through the add-on's JSON API and its policy | 0.8, RFC-0016 amendment |
| R3 | **Is a column client-writable?** (#101.3) | `writable` per column in `ResourceCatalog.describe()` (RFC-0027) | answers what the generated API would write, never more; `undefined` when unknown | later (one consumer today: workflows) |
| R4 | **Field-level write rules for add-ons** (#99.9) | an optional `PermissionProvider` member, like `filterableFields` | contract change (RFC-0001); absent means today's behaviour | later |
| R5 | **Locale-aware serialisation; includable internal tables** (#99.4; tags gap 3) | a resource serializer step that receives the request locale (L1), or an "includable, not routed" table flag | an included table is still filtered by its policy | later |
| R6 | **Ordering by a related row or subquery** (#99.6) | `orderByRelated()` / ordered `whereHas` | tenant scope inside the subquery; identifier checks | later |

## 6. L1: the request locale on v2 handlers

### 6.1 The problem

- The kernel negotiates a locale from `Accept-Language` against `messages.locales()` (`src/foundation/application.ts:1643`), which includes the catalogs packages register (`src/foundation/package-messages.ts`). The result is on the v1 `RouteContext.locale` (`src/http/route.ts:68`) and, for v2 handlers, on `HttpContext.state.locale` (`src/http/app/request-state.ts:48`), which few add-on authors find.
- **The list of negotiable locales can't be configured.** A locale the app supports through data (translations' database overrides, mail-templates' per-locale versions) but not through a code catalog is never negotiated (#99 item 2, RFC-0039 §11 gap 2), and any package that registers a catalog widens the list for the whole app.
- So comments, privacy, mail-templates and translations each take the locale in a path or query parameter, or parse the header themselves (RFC-0029 §13 "request locale", RFC-0036 §10 gap 9).

### 6.2 API

```ts
// @strutvane/framework (root): HttpContext (v2 controllers and route handlers)
class HttpContext {
  // …existing members…
  /**
   * The request's locale: a canonical BCP 47 tag from the app's supported list. The same value as
   * `state.locale` and the v1 `RouteContext.locale` (a property in both kernels, not a method).
   */
  get locale(): string
}
```

```ts
// config/app.ts (optional key; the skeleton gains a commented example)
export default {
  // …existing keys…
  /** Locales requests may negotiate. Default: every locale with a code catalog (today's rule). */
  locales: ['en', 'de', 'hi-IN'],
}
```

- One negotiation for both kernels: `negotiateLocale(header, supported)` (already in `/core`), where `supported` is `config('app.locales')` when set, else `messages.locales()`. `RouteContext.locale` and `HttpContext.locale` read the same value.
- A negotiated locale with no code catalog still formats framework messages through the existing fallback chain (`localeChain`), so nothing renders empty.
- **Not in this item:** a user's saved preference. Setting the locale from a hook needs a `locale` member on `HttpRequestHookPayload` (a contracts change, RFC-0001); that is L4 in a later batch.

### 6.3 Security, failure and tests

- **Security:** the value is always a member of the supported list, canonicalised, never the raw header, so add-ons may use it in cache keys and lookups without escaping concerns. The header is read with the existing length bound.
- **Failure:** an invalid tag in `app.locales` stops the boot (`invalid_app_locales`, naming the tag). An empty list stops it too, and so does an app locale (`APP_LOCALE`, the fallback) that is not in the list. No match falls back to the app locale (unchanged).
- **Tests:** both kernels see the same value; a configured locale with no catalog is negotiated and formats framework messages in the fallback; with `app.locales` set, a package catalog for another locale no longer widens negotiation; invalid and empty lists, and an `APP_LOCALE` outside the list, stop boot; a 10 KB `Accept-Language` header is bounded.
- **The shape:** RFC-0029 §13 wrote `ctx.locale()`; this RFC makes it a property, matching `RouteContext.locale`.

## 7. Messages and mail templates (later batch; sketches)

| # | Need (issues) | Direction | Rules it must keep | Release |
|---|---|---|---|---|
| L2 | `Messages.keys()`, `resolveExact(key, locale)` (#99.5) | two read members on `Messages` (`src/core/messages/catalog.ts:47`) | additive to an interface others may implement in fakes, so it rides with L3 | 0.8 |
| L3 | **Runtime message overrides** (#99.1; translations gap 1) | a `MessageOverrideProvider` contract (`/contracts`) and token (`/core`), asked by the error handler and validation per request and tenant with a small time budget; docs/17 §3 row | overrides are text only (no markup), validated by the provider; on a slow or failing provider the code catalog wins (the text is never lost or empty); never consulted for log lines | 0.8, own RFC (amends RFC-0003) |
| L4 | Locale from a hook (user preference) | `locale` on `HttpRequestHookPayload` | contracts change (RFC-0001); the value must be a supported locale | 0.8 |
| M1 | **One logic-less template module** (#106.2; mail-templates gap 2) | `/core` renderer with sections and declared variables; the mail renderer (`src/mail/template.ts:144`) moves onto it | no expressions; escaping on by default; fuzzed parser | 0.8, own RFC |
| M2 | **One HTML sanitiser with profiles** (#106.3; catalogue F20) | a framework sanitiser whose first profile is mail-templates' `email` allowlist; comments, cms and form-builder adopt later | allowlist only; refuses (not strips) on save where the add-on asks; fuzzed and differential-tested; independent security review before release | 0.8, own RFC |
| M3 | **Mail template resolver** (#106.1; catalogue F9) | a `MailTemplateResolverToken` the framework's mail rendering asks for `(mailable, locale)` when bound; docs/17 §3 row | a failing or slow resolver falls back to the code default; the resolved template renders through M1 and M2 | after M1 and M2 |
| M4 | Mailable queueing | RFC-0006 §14's mailable registry | — | RFC-0006 |

## 8. Storage and uploads (later batch; sketches; one fix)

### 8.1 F1: a shared image probe and metadata strip (#92)

- **Need:** files and media-library both probe image headers (format, dimensions, frames), bound pixels and frames, and strip metadata (EXIF, GPS, XMP, comments, trailing bytes) losslessly, each with its own copy (RFC-0033 §3, §11 gap 6; hub decision #165 records the copy as a time-boxed exception). form-builder keeps uploaded photos' metadata today (RFC-0040 §11 gap 16).
- **Direction:** `probeImage(head, limits)` and `stripImageMetadata(bytes, limits)` on the **root** entry, next to `detectMime` (`src/storage/mime.ts:20`). There is no `/storage` subpath, and this RFC adds none. Limits shape as both packages: `maxPixels`, `maxDimension`, `maxFrames`.
- **Rules:** header-only probing; every parser fuzzed (ECOSYSTEM §5) with a corpus from both packages; fail closed on anything unparsable; orientation kept; a differential test against both copies before either is deleted (the RFC-0029 §4.4 parity rule).
- **Release:** 0.8, with its own short RFC section (parser specifications and corpus). Not in batch 1 only because the parsers need their own review time.

### 8.2 F2 and F4: a scanner contract; verified addresses

- **F2 (#95.6, form-builder gap 15):** `FileScanner` is owned by files (docs/17 §3), so other add-ons that take uploads can't scan. Direction: the contract moves to `/contracts`, the token to `/core`; files provides it; with no provider, add-ons follow their documented policy (refuse risky types, or accept). 0.8, with a docs/17 row change.
- **F4 (#95.5):** a confirmation-link helper for outside mail addresses. One consumer (form-builder); later.

### 8.3 Fix in a 0.6.x patch: multipart files keep request order

`MultipartResult.filesIn()` (`src/storage/multipart.ts:290`) lists a field's files in the order they finished uploading (#95.3). The parser records each part's position and `filesIn()` returns request order. No API change. Test: three files of one field whose streams finish in reverse order come back in request order.

## 9. K1: secret helpers

### 9.1 The problem

- observability already compares its metrics token in constant time with its own code; RFC-0026 gives inspector and log-viewer the same kind of token, which would make three copies (#87).
- `inspector:token` and `log-viewer:token` must write a new secret over an existing `.env` key, which the installer API refuses on purpose (`InstallEnv.add` never overwrites).
- webhooks can't tell that a sealed value was opened with a previous key after an `APP_KEY` rotation, so it ships a `webhooks:reseal` command instead of re-sealing lazily (#97 item 1, RFC-0035 §11 gap 18). The encrypter already records the key id in each payload (`src/security/encrypter.ts:52–66`).

### 9.2 API

```ts
// @strutvane/framework/core
/**
 * Compare a presented secret with the expected one in constant time (SHA-256 of both, then
 * timingSafeEqual). False when either is not a string, or when `expected` is empty: an unset
 * token never matches.
 */
export function compareSecret(presented: unknown, expected: string): boolean

// @strutvane/framework/devkit
/**
 * Generate a new random secret (base64url, `bytes` of entropy, default 32), write it over `key`
 * in the app's .env (append the key when the file has none), atomically, and return it so the
 * command can show it once. A missing .env is refused unless `create: true`. Never touches
 * .env.example. Never logs the value.
 */
export function replaceEnvSecret(
  root: string,
  key: string,
  options?: { readonly bytes?: number; readonly create?: boolean },
): Promise<string>

// @strutvane/framework (root)
class Encrypter {
  // …existing members…
  /**
   * decryptString(), plus whether the payload was sealed with a previous key (APP_PREVIOUS_KEYS),
   * so the caller can re-seal it now. The flag is only ever returned for an authenticated payload.
   */
  decryptStringWithKeyInfo(
    payload: string,
    options?: CryptOptions,
  ): { readonly value: string; readonly stale: boolean }
}
```

- **Why these places:** `/core` already uses `node:crypto` (`src/core/uuid.ts:16`) and is where shared, dependency-free helpers live; `.env` editing belongs to devkit with the installer's env helpers (`src/devkit/env-editor.ts`: `envKeys`, `formatEnvValue`), and file safety comes from the shared leaf `src/support/safe-file.ts`; the encrypter is a root export.
- **Why a decrypt variant, not a `needsReseal(payload)` check:** reading the key id without opening the payload would answer for an unauthenticated string, and a two-step "check, then decrypt" invites using the flag alone. One call that opens and reports can't be misused that way.
- **The framework's own constant-time comparisons** of secrets (CSRF token, maintenance bypass) may delegate to `compareSecret` in the same PR; comparisons of equal-length MACs (signed URLs, job payload signatures) keep `timingSafeEqual` directly.
- **Not in this item:** `toolSession` (a path-scoped session cookie and its CSRF token, #87). It is a session design with its own threat model; K4, later, with RFC-0026's packages.

### 9.3 Security, failure and tests

- **`compareSecret`:** hashing first makes the comparison length-independent; non-strings and an empty expected value answer `false`, never throw. Tests: equal, unequal, different lengths, empty expected, non-string inputs; a parity test against observability's copy before it is deleted, and against inspector's and log-viewer's code if theirs lands first.
- **`replaceEnvSecret`:**
  - key must match `^[A-Z][A-Z0-9_]*$` (`invalid_env_key`); `bytes` between 16 and 128;
  - writes a temp file in the same folder and renames it (atomic on one volume), keeping the file's mode; a failure leaves the old file untouched and removes the temp file. On Windows a rename can fail with `EPERM` while a dev watcher holds the file: one short retry, then a clear error naming the file;
  - refuses a `.env` that is a symlink or not a regular file (the `safe-file.ts` checks; `unsafe_env_path`);
  - refuses a missing `.env` unless `create: true`, so a production container without one doesn't gain a secrets file by accident;
  - other lines, comments and order are kept byte for byte;
  - the package's `install:<name>` step still adds the empty placeholder to `.env.example` (installer protocol, unchanged).
  Tests: replace, append, keep comments and CRLF line endings, symlink and non-regular refusal, missing file with and without `create`, a crash between write and rename (old file intact), mode kept on POSIX.
- **`decryptStringWithKeyInfo`:** reveals nothing `decryptString` doesn't; `stale` is computed only after the payload is authenticated. Tests: current key → `stale: false`; previous key → `stale: true`; tampered, malformed and unknown-key payloads → `DecryptError`; after `APP_PREVIOUS_KEYS` drops a key, its payloads throw.

## 10. Events, jobs and the clock

### 10.1 E1: domain events carry the current tenant

- **The problem (#97 item 2, RFC-0035 §11 gap 11):** `bus.emit(type, payload, options)` (`src/core/events.ts:47`) sets `tenantId` only when the emitter passes it. Listeners that need it (webhooks' bridge, workflows, feature-flags' listeners) fall back to `currentTenant()` themselves, which is wrong when the listener runs later or elsewhere.
- **API:**
  - `/core`: `createEventBus({ defaultTenantId?: () => string | undefined })`, a new option, because core can't import the ORM;
  - the framework binds `EventBusToken` with `defaultTenantId: currentTenant`, so an event emitted inside `runWithTenant(id)` carries `tenantId: id`, and one emitted in `runWithoutTenant` or with no tenant carries none.
- **Fail closed: an explicit `tenantId` must equal `currentTenant()`.** Otherwise `emit` throws `event_tenant_mismatch`. That includes code with **no** current tenant (a tenant-less endpoint, a console command): it may not speak for a tenant either, or tenant-less code could announce any tenant's facts. Code that acts for a tenant does so inside `runWithTenant(id)`:
  - a maintenance command loops with `runWithTenant(id)` per tenant;
  - framework re-delivery paths (queued notifications today, the RFC-0006 outbox relay later) run inside `runWithTenant(envelope.tenantId)`;
  - the framework's own notification events, which pass the notification's tenant explicitly (`src/foundation/notifications.ts:105`), are checked against that rule in the implementation PR.
- **Consumers still deduplicate** on `idempotencyKey` (docs/17 §5; unchanged).
- **Before acceptance:** search the published auth and add-ons for `emit(` calls with an explicit `tenantId`, and list any that would throw (the implementation PR's checklist).
- **Behaviour change (0.7.0):** listeners see `tenantId` on events where it was absent before; the mismatch check can break an emitter that passed a tenant other than the current one. Tests: inside a tenant, in `runWithoutTenant`, with no tenant, an explicit equal id, an explicit different id (throws), an explicit id with no current tenant (throws), a queued notification's events in the worker, a listener that runs after the context ended still sees the id.

### 10.2 E2: one clock for ORM timestamps

- **The problem (#101 item 5, #97 item 5):** `created_at`, `updated_at` and `deleted_at` use the wall clock, not `ClockToken`. A test clock then shows two clocks in one view; webhooks and workflows keep their own time columns to stay on the injected clock.
- **API:** `configureOrm({ clock })`; the `Application` passes the bound `ClockToken` at kernel boot. Timestamps (create, save, `Builder.update()`, soft delete, restore) come from it. `forceCreate` keeps refusing manual timestamps: one owner for those columns.
- **Behaviour change:** none in production (the default clock is the system clock); tests with a fake clock see its time in rows.
- **Out of scope:** `Builder.timeout()` deadlines and UUIDv7 keys stay on the system clock (deadlines must be real time; ids must stay unique). `configureOrm` is process-wide, so two test apps in one worker share one ORM clock; the testing docs say so.
- **Tests:** a fake clock's time on each write path; the default clock unchanged; a provider that rebinds `ClockToken` in `register()` is honoured.

### 10.3 Later (sketches)

| # | Need (issues) | Direction | Rules it must keep | Release |
|---|---|---|---|---|
| E3 | **Always-bound job registry** (#102 item 1; pdf gap 4) | a `JobRegistryToken` bound whether or not the app has a queue, so a provider declares jobs in `register()`; the queue picks them up when configured | registering after boot refused; unknown job names refused by the worker (unchanged) | 0.8, with RFC-0006 |
| E4 | **A delivery gate for every notification channel** (#98 item 1; notification-channels gap 1) | a `notification.sending` hook run by the manager before every channel, built-ins included: allow, skip(reason) or defer(seconds); docs/17 §4 row | a failing handler skips the delivery and logs (fail closed for preferences), except notifications marked mandatory (security notices), which a handler can defer but never skip | 0.8, own RFC |
| E5 | Notification jobs: `tries`/`backoff`, `deliverLater()`, a "has loader" check, exported `routeFor()`, `RateLimitStore` saying it is per process (#98 items 2–6) | members on the notification manager and the store; `routeFor` (`src/notifications/notifiable.ts:256`) exported with E4 | retries idempotent by notification id | 0.8, with E4 |
| E6 | Model original values; attaching observers (#45 items 2–3) | an `original` on `<model>.updated` / `.deleted`, redacted like `toJSON()`; `Model.observe(observer)` | after framework#91 lands | later |
| E7 | Delayed jobs on the `sync` connection (#97 item 3) | documented in `QueueManager` first; a scheduler sweep only if a second consumer needs it | — | docs fix in 0.6.x |
| E8 | Events through the outbox (#101 item 4) | RFC-0006 §8 | — | RFC-0006 |

## 11. Observability and tracing

### 11.1 O1: query timing (batch 1)

- **The problem:** `QueryEvent` (`src/database/db/connection.ts:55`) carries `sql`, `params` and `durationMs`. observability computes the start as end − duration (#43 item 3), and inspector can't tell connections apart in an app with several (#40).
- **API:** two fields, always set by the framework:

```ts
export interface QueryEvent {
  readonly sql: string
  readonly params: readonly unknown[]
  readonly durationMs: number
  /** When the statement was sent, epoch ms: performance.timeOrigin + the start mark. Never ClockToken. */
  readonly startedAt: number
  /** The connection's configured name (RFC-0007 named connections), or the name given to a hand-built one. */
  readonly connection: string
}
```

- **Where the name comes from:** `Connection` has no name today (`src/database/db/connection.ts:200`, `constructor(driver)`). The framework passes the configured connection name when it builds a connection (RFC-0007's several connections, decision #132); a hand-built connection takes an optional `{ name }` option, else a fixed placeholder the TSDoc names. The `DB_CONNECTION` values (`'mysql' | 'mariadb' | 'pgsql' | 'sqlite'`, `src/database/config.ts:55`) are drivers, not names, and are not used for this.
- **Why not the app clock:** `durationMs` is measured with `performance.now()`; mixing in a fake `ClockToken` would give a fake start and a real duration.
- **Security:** unchanged. `params` still never reach spans or stored entries unredacted (RFC-0015, RFC-0012); a connection name is configuration, not a secret.
- **Change impact:** required fields on an exported interface break code that builds `QueryEvent` literals (test fakes); listed in the changeset.
- **Tests:** `startedAt + durationMs` within the observed window, also with a fake `ClockToken` bound; names for two configured connections and a hand-built one; the type test.

### 11.2 Later (sketches)

| # | Need (issues) | Direction | Rules it must keep | Release |
|---|---|---|---|---|
| O2 | W3C trace context in the kernel (#43 item 2) | accept `traceparent` under the same trusted-proxy rule as `X-Request-Id`; put the W3C trace id in `RequestContext.traceId` (*W3C Trace Context Recommendation, unverified on 2026-12-29*) | never trusted from an untrusted peer; malformed values ignored | 0.8, own RFC |
| O3 | A request start time before the kernel stages (#43 item 1) | a start timestamp on `RequestContext` | observe-only | 0.8 |
| O4 | Queue envelope metadata (#43 item 4) | a bounded, string-only metadata map a provider may add on dispatch and read on process | size-capped; never secrets; rides with RFC-0006 payload rules | 0.8, with RFC-0006 |
| O5 | Outgoing HTTP spans and `traceparent` injection (#43 item 5) | an observe-only `http.client` hook on N1's client; docs/17 §4 row | handlers can't change the target or headers beyond `traceparent`; fail-soft | 0.8, after N1 |
| O6 | Log-record listener, exception reporters from a provider, mail and cache events (#40) | observe-only hooks or events, each with a docs/17 row | redacted records only; fail-soft; no bodies | later |
| O7 | The same context and `http.onResponse` guarantee in both kernels; the raw socket peer for local-only tooling (#43 item 6, #40) | a fix for the first; the second needs a threat model (a raw peer behind a proxy is the proxy) | — | fix in 0.7.x; peer later |

## 12. X1: exports of existing helpers

### 12.1 What and why

| Helper | Today | Export from | Consumers (copies) | Why |
|---|---|---|---|---|
| `parseJsonSafely(text, limits)`, `JsonLimits`, `JsonLimitError` | `src/security/safe-json.ts:87` (internal) | root | webhooks (incoming payloads), translations (imports) | security: prototype keys and depth limits for untrusted JSON |
| `ipBucket(ip)` | `src/http/app/throttle.ts:141` (internal) | root, next to the throttle and `RateLimitStoreToken` | form-builder; any add-on that rate-limits by address | security: keying on the full IPv6 address lets a client rotate past a limit |
| `relationSingular(table)` | `src/database/orm/relation-methods.ts:298` (internal) | `/database` | tags, translations | one naming rule for relation names |

- **Exported as they are.** Each already has TSDoc and tests; the export adds a type test and an entry in the package-authors docs.
- **`parseJsonSafely` goes on the root, not `/core`** (where #97 proposed it): it lives with the other request-safety code in `src/security`, and moving it into core would move its body-limit defaults with it for no gain.
- **`isInternalTable(name)` is not exported** (tags and translations asked for it). It checks a static list of names (`src/schema/internal-tables.ts:67`), while the framework's real answer also counts configured framework table names and the schema's `internal: true` flag (`withInternalTables`, `:80`). Exporting it would give add-ons a weaker answer than the framework uses. They use `ResourceCatalog.describe()` (already `undefined` for internal tables, docs/17 §3) or `ModelCatalog.forTable()` (RFC-0029 G) instead.
- **Not exported here:** `routeFor` (one consumer; with E5). `escapeHtml` is already public (the root exports one, from the mail module); the other copies (`src/exceptions/debug-page.ts:55`, `src/http/docs-page.ts:22`, and `src/mail/template.ts:75` if it is not the exported one) delegate to it in the X1 PR.

### 12.2 Tests

Type tests for each export; a parity test that each add-on's copy and the export agree on its existing corpus before the copy is deleted.

## 13. Order of work and releases

### 13.1 Accept or defer, item by item

| Item | Section | Kind | Depends on |
|---|---|---|---|
| N1 | §2 | additive; listed breaks (port default, DNS inside the deadline, a new error code, messages without addresses) | — |
| T1 | §3.2 | additive; jobs without a tenant leave the worker's tenant-free scope (behaviour change) | RFC-0029 B (ships in 0.6.0); RFC-0006 §9 amendment |
| W1 | §4 | additive | RFC-0029 F (`packageModel` types, ships in 0.6.0); E2 for `updated_at` |
| L1 | §6 | additive | — |
| K1 | §9 | additive | — |
| E1 | §10.1 | behaviour change | — |
| E2 | §10.2 | behaviour change (tests only) | — |
| O1 | §11.1 | additive fields (listed break for fakes) | — |
| X1 | §12 | additive | — |
| Fix: one more refused range | §2.7 | fix, no API | — |
| Fix: queue tables global | §3.4 | fix, no API (a boot error only from 0.7.0) | — |
| Fix: multipart order | §8.3 | fix, no API | — |

### 13.2 Sequence

1. **0.6.x patch (after 0.6.0 is released):** the three fixes, and the `sync` delay note (E7). No public surface change.
2. **0.7.0 (minor; one PR and one changeset per item), in this order:** X1 and K1 (smallest; parity tests first); T1; E2, then W1; N1; L1; E1; O1; then the queue-table warning becomes an error.
3. **Add-ons** adopt each seam in their own release after 0.7.0 is published (ECOSYSTEM §6: published versions only), and delete their copy only after the parity test passes (the RFC-0029 §4.4 rule).
4. **0.8 candidates, each with its own RFC:** R1 + R2 (one RFC with ui), L2 + L3, M1 → M2 → M3, F1, F2, E3 + O4 (with RFC-0006), E4 + E5, O2, O3, O5.
5. **Later, when a second consumer appears:** R3–R6, F4, K4, E6, O6, the raw-peer half of O7, a schema builder (§17 Q6).

**Why a minor:** N1, T1's job scope, E1 and O1 change behaviour or types that code may rely on, so 0.7.0 is the honest version (§15).

## 14. Integration map (docs/17), codes and contracts

- **No new connection type, and no new row from batch 1.** Every batch-1 item is an add-on's import of the published framework (ECOSYSTEM §4.1), not a new connection between packages.
- **Existing docs/17 text that batch 1 changes** (D23: the RFC names the sections; the text lands in the implementation PR that changes the behaviour, as RFC-0029 §12 did):
  - **§3, `DatabaseConnectionToken` (`Connection.onQuery`):** the payload gains `startedAt` and `connection` (O1);
  - **§5, the paragraph under the events table:** "an event's `tenantId` defaults to the current tenant; an explicit `tenantId` must equal it" (E1);
  - **§3, `WebhookHttpClientToken` and `NcFetcherToken`:** reworded in the webhooks and notification-channels releases that adopt N1 (their own resolvers and port checks go).
- **Later items that will add rows** (each in the implementation PR that adds the connection): R1 `ResourceActionRegistryToken` (§3) and the manifest's served `actions` (§2 mechanism 6); L3 `MessageOverrideProvider` (§3); M3 `MailTemplateResolverToken` (§3, and the "framework mails can't use it" note on `MailTemplateServiceToken` goes); F2 the `FileScanner` row moves to contracts + core; E3 `JobRegistryToken` (§3); E4 `notification.sending` (§4); O5 `http.client` (§4). Each uses one of the six mechanisms.
- **New error codes (RFC-0003), each with a catalog message that says how to fix the problem:** `port_not_allowed` (HTTP client); `invalid_http_config`; `update_without_condition`, `update_forbidden_column`, `update_unsupported`, `lock_outside_transaction`, `lock_unsupported_query`, `lock_unsupported` (ORM); `invalid_app_locales`; `invalid_env_key`, `unsafe_env_path`; `event_tenant_mismatch`; `queue_table_has_tenant_column` (the fix).
- **Contracts:** none changed in batch 1. RFC-0006 §9 (the job envelope's tenant-free flag) is amended by T1.

## 15. Compatibility and migration

- **Breaking or behaviour-changing in 0.7.0 (listed in the changesets and `docs/upgrading.md` "0.6 → 0.7"):**
  - **N1:** `HttpClient` / `safeFetch` refuse ports other than 80 and 443 for targets not named by an exact allow entry or range, unless `ports` says otherwise; name resolution counts against the deadline (a slow lookup ends in `timeout`, where it might have ended in `dns_failed` later); `HttpClientErrorCode` gains `port_not_allowed` (exhaustive `switch` statements stop compiling); error messages no longer carry addresses (they move to `cause`); the function form of `resolver` without a signal is deprecated (still accepted in 0.7);
  - **T1:** a job whose envelope has no tenant runs outside the worker's tenant-free scope, like an HTTP request; a job that must be tenant-free declares it;
  - **E1:** events emitted inside a tenant carry its `tenantId`; an explicit `tenantId` that isn't the current tenant throws, also when there is no current tenant;
  - **O1:** `QueryEvent` gains two required fields (code that builds `QueryEvent` literals, such as test fakes, must add them);
  - **E2:** a fake `ClockToken` now drives ORM timestamps;
  - **§3.4:** a queue table with the tenant column stops the boot (a warning in 0.6.x).
- **Peer ranges for add-ons.** In 0.x, `^0.6.0` excludes 0.7.0, so every add-on needs a release when 0.7.0 ships, even one that uses none of these seams (lesson of 2026-12-06):
  - an add-on that **adopts** a 0.7 seam: `peerDependencies` and `devDependencies` `"@strutvane/framework": "^0.7.0"`, and `strutvane.compat` `"^0.7.0"`;
  - an add-on that **doesn't**: widen to `"^0.6.0 || ^0.7.0"` in both places, after its suite passes against 0.7.0, so apps on either line can install it.
- **Order with RFC-0029:** add-ons first move to `^0.6` for RFC-0029 (deleting those copies), then adopt 0.7 seams. An add-on may do both in one release once 0.7.0 is out.
- **Apps:** no code change unless they call public hosts on other ports (N1; `config/http.ts`), queue jobs that rely on running tenant-free without saying so (T1), emit events with a `tenantId` other than the current tenant (E1), or build `QueryEvent` literals in tests (O1). `config/app.ts` `locales` and `config/http.ts` are optional.
- **Published packages checked for N1:** `@strutvane/health` sends app-configured URLs through the framework client (its docs gain a port note); social-login uses its own fetch-based client and is not affected.

## 16. Alternatives considered

| Alternative | Pro | Con | Verdict |
|---|---|---|---|
| One RFC per issue (thirteen RFCs) | each small | the same item (row lock, safe JSON, request locale) appears in four issues; reviews repeat | rejected: one RFC by theme, items accepted one by one |
| Ship the whole list in 0.7 | add-ons delete every copy at once | ui, contracts and two parsers in one release; review load too high | rejected: a nine-item batch 1, the rest with their own RFCs |
| Additive items as 0.6.x patches | no train-wide peer bump | RFC-0027's review asked not to widen the surface in patches; two release lines of surface | rejected (§17 Q1) |
| N1: switch the default resolver to `'dns'` | safer for user-supplied URLs | hosts-file and mDNS names stop resolving for apps' own integrations | rejected for now (§17 Q2) |
| N1: a separate `UntrustedHttpClient` | clear intent | two clients, two fakes, the same rules twice | rejected: one client, options |
| N1: keep any port by default | no break | a user-supplied URL can reach any port of a public host; add-ons each add a list | rejected: `[80, 443]` with explicit opt-outs |
| N1: exact allow entries limited to `ports` too | one rule | breaks deliberate internal targets on other ports (`billing.internal:8080`) | rejected: exact entries and ranges keep every port |
| N1: a hand-written fallback loop vs returning every checked address from the pinned `lookup` and letting Node's family auto-selection try them (*Node ≥ 20 `autoSelectFamily`, unverified on 2026-12-29*) | the second is less code, and only checked addresses can be returned | relies on Node's attempt timing and error reporting | either is acceptable; the implementation picks the one that passes §2.5's tests, including "no retry after a byte is written" |
| W1: export `unsafeRaw` helpers that pin the tenant | smallest diff | still raw SQL per add-on; no identifier or engine tests | rejected: the builder's own statements |
| W1: optimistic `version` columns only | no locks | doesn't cover the count-then-insert caps (mail-templates, media-library) | rejected as the only tool; still possible with `update()` |
| T1: a `currentTenantOrThrow()` helper | one call | can't express "unscoped on purpose" | rejected |
| T1: narrow `'unscoped'` to scopes app code enters, leaving the worker as it is | no behaviour change | two meanings of "tenant-free" in one process; jobs and requests keep different rules | rejected: jobs follow the request rule |
| L1: keep negotiating against every registered catalog | no config | any package that registers a catalog widens negotiation for the whole app (today's behaviour), and data-only locales can't be negotiated | rejected: an optional app list, with today's rule as the default |
| K1: put `compareSecret` on the root | near the encrypter | not a framework service; core is where dependency-free helpers live | rejected |
| K1: `Encrypter.needsReseal(payload)` | one small method | answers for an unauthenticated payload; invites using the flag without decrypting | rejected: `decryptStringWithKeyInfo()` |
| E1: core's bus reads the ORM tenant | no option | `/core` may not import `/database` (dependency direction) | rejected: a `defaultTenantId` option the framework binds |
| X1: export `isInternalTable(name)` | asked for by two add-ons | a static name list, weaker than the framework's own rule (configured names, `internal: true`) | rejected: `ResourceCatalog.describe()` / `ModelCatalog.forTable()` |
| X1: move `parseJsonSafely` into `/core` (as #97 asks) | one subpath for helpers | moves body-limit defaults into core | rejected: root |
| A generic "capabilities" registry token | one place for every seam | speculative layer, no second use | rejected (as RFC-0029 §14) |

## 17. Resolved questions

Accepted on 2026-12-29 with the recommended answer to every question (decision #174). Each entry keeps the question and records the answer.

1. **One minor, or patches for the additive items?** *Resolved:* one 0.7.0, as for 0.6.0 (RFC-0029 Q1 was answered with a minor). Fixes without public API go in 0.6.x patches.
2. **N1: should the default resolver become `'dns'`?** *Resolved:* no in 0.7. Keep `'system'` raced against the deadline; add-ons that send to user-supplied URLs pass `'dns'`, and the docs say so. Revisit for 1.0 with real app feedback.
3. **N1: default ports `[80, 443]`?** *Resolved:* yes, with exact allow entries and ranges keeping every port, `config/http.ts` and `PendingRequest.ports()` for everything else, and `'any'` as the explicit escape. It is a break, listed in §15.
4. **W1: is `update()` without any `where` refused, or allowed with an explicit `updateAll()`?** *Resolved:* refused in 0.7 (`update_without_condition`); add `updateAll()` only if a consumer needs it.
5. **W1 on SQLite:** start every framework write transaction as `BEGIN IMMEDIATE` (with a bounded busy timeout), or only the ones that call `lockForUpdate()`? Today it is a plain `BEGIN` (`src/database/db/connection.ts:368`), and the lock only matters across processes. *Resolved:* only the transactions that lock, in 0.7 (no change for every other write); revisit for all writes once a cross-process test suite exists.
6. **A schema builder for add-ons (#95 item 1):** re-export `z` from `/core`, or a small Standard Schema builder? *Resolved:* neither in 0.7. Re-exporting Zod ties every add-on to the framework's Zod major; a home-grown builder is a second validation library. form-builder's hand-built Standard Schema V1 validators work (*Standard Schema v1, standardschema.dev, unverified on 2026-12-29*). Revisit when a second add-on needs one.
7. **E1: is a mismatching explicit `tenantId` refused or only warned, and what about code with no current tenant?** *Resolved:* refused in both cases (`event_tenant_mismatch`): an explicit `tenantId` must equal `currentTenant()`, and code that acts for a tenant runs inside `runWithTenant(id)`. A warning would let one tenant's code, or tenant-less code, announce another tenant's facts.
8. **T1: how does a job declare that it runs tenant-free on purpose?** *Resolved:* a `tenantFree: true` flag on the job definition (with a required reason string), recorded in the signed envelope at dispatch; the worker refuses an envelope whose flag doesn't match the definition. The RFC-0006 §9 amendment spells it out.
9. **Problem bodies for add-on errors (#102 item 3):** do `issues` and `hint` of a registered add-on error reach the RFC 9457 body? *Resolved:* the first batch-1 PR answers this with a test (it is a question about existing behaviour, not a seam). If they don't, a provider-registered renderer becomes a 0.8 item.
10. **Which later item gets the next RFC?** *Resolved:* R1 + R2 (resource actions and editable screens), because workflows, feature-flags, webhooks, notification-channels, form-builder, translations and mail-templates all wait on them; then L3 (message overrides), then M2 (sanitiser).

## Review log

- **2026-12-29:** draft written against framework v0.5.9 (`c9af499`) and framework#76 (`2edf343`), from issues #40, #43, #45, #87, #92, #95–#99, #101, #102, #106 and the gap sections of RFC-0032, 0035, 0036, 0038–0041.
- **2026-12-29, architecture review** (architecture-reviewer agent; verdict "approve with changes", 2 blockers). Its claims were re-checked against `c9af499` before these changes:
  - **T1 (blocker):** console commands run inside `runWithoutTenant`, and a job without a tenant inherits the worker's scope, so `tenantContext()` would have answered `'unscoped'` in such jobs. Added the per-context table, the change that jobs without a tenant leave the tenant-free scope (as requests do), a declared tenant-free flag in the envelope (open question 8), and the break in §15.
  - **N1 (blocker):** exact allow entries and ranges keep every port; wildcards follow `ports`; added `config/http.ts` (the bound client had no options), `PendingRequest.ports()` and `.check()`, port checks on faked requests, and the published packages affected (health; social-login not).
  - **N1:** one message rule for every `HttpClientError` (addresses only in `cause`), worded as a rule; the refused-range addition from RFC-0035 §11 gap 16 added as a 0.6.x fix (§2.7); the `DnsResolver` rationale corrected; every function resolver raced against the deadline; the `autoSelectFamily` alternative added; the missing breaks (DNS inside the deadline, the new error code) listed.
  - **W1:** the lock-then-count pattern locks the parent row (the draft said "lock before counting", which contradicted the `count()` refusal); casts and serialisation apply; time columns refused; `fillable` doesn't apply; MySQL 1093 and join locking noted; a separate `lock_unsupported_query` code. SQLite settled from the source (plain `BEGIN`, in-process serialisation, cross-process only; busy timeout); MySQL "found rows" reworded to "check the driver and pin with a test"; open question 5 rewritten.
  - **L1:** the premise corrected (`HttpContext.state.locale` exists; package catalogs already widen negotiation); the gap restated as a configurable list plus a `ctx.locale` property; `APP_LOCALE` must be in the list; the §16 row reworked.
  - **K1:** `needsReseal` replaced by `decryptStringWithKeyInfo()` (no flag for unauthenticated payloads); `replaceEnvSecret` reuses `env-editor.ts` and `safe-file.ts`, refuses a missing `.env` unless `create: true`, notes Windows `EPERM`, and keeps the `.env.example` placeholder in the installer; the framework's own secret comparisons may delegate.
  - **E1:** an explicit `tenantId` with no current tenant is refused; re-delivery paths run inside `runWithTenant`; the framework's own notification events are listed for the implementation PR.
  - **O1:** the connection name comes from configuration (not the driver name, no `'default'`), with a `{ name }` option for hand-built connections; `startedAt` uses `performance.timeOrigin`, never `ClockToken`.
  - **X1:** `isInternalTable` dropped (a weaker answer than the framework's); `ipBucket` moves to the root; `escapeHtml` is already public.
  - **§3.4:** the queue-table fix uses the existing configured-names path and the cache/schedule precedent; a warning in the patch, an error in 0.7.0.
  - **§14:** the docs/17 sections whose text changes are named.
  - **Nits:** E2 scope notes; storage-key answers for `isTenantKey`; the "security clause" note on the design rule; Related list; §17 reference; "ships in 0.6.0".
  - **Not changed:** the reviewer read the framework from a worktree at `c9af499` rather than through git, and could not check issue item numbers; line references the review flagged as approximate were re-checked with `git grep` (the locale negotiation is at `src/foundation/application.ts:1643`).
- **2026-12-29, accepted** by the coordinator on the project lead's delegation (28 Dec: pending decisions delegated; 29 Dec: "approve things and move forward"), decision #174. The ten open questions of §17 became resolved entries with their recommended answers; no other change to the design.
