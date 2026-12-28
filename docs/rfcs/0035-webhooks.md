# RFC-0035: `@strutvane/webhooks` 0.1, signed outgoing webhooks with retries, and incoming verification

- **Status:** Accepted (2026-12-29, delegated by the project lead). Accepted with the amendments of the architecture review folded in (decision #167); the implementation changes they need are listed in §18.
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/webhooks` only (repo `vishwajit-vm/strutvane-webhooks`, branch `feat/webhooks-0.1`). No framework change; the framework gaps it found are listed in §11 (framework#96 and #97 filed). It adds docs/17 rows in §3, §5, §6 and §7 (§12).
- **Blueprint:** hub package checklist item 32, phase 5 ("signed outgoing webhooks with retries; incoming verification"), `docs/research/2026-11-14-package-checklist.md`; integration map §5 already names "webhooks *(future)*" as a consumer of `<model>.created` / `.updated` / `.deleted`.
- **Related:** ADR-0007 (tenancy and RLS), ADR-0008 (policy semantics), RFC-0003 (problem codes and catalogs), RFC-0006 (queues), RFC-0016 (admin screens), RFC-0029 (framework extension points), integration map §2–5.
- **External standard:** [Standard Webhooks](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md) specification version 1.0.0 (read 2026-12-28; the page carries no publication date). Every format in §5 follows it.

## 1. Summary

Laravel has no first-party webhooks; the ecosystem uses `spatie/laravel-webhook-server` (sending) and `spatie/laravel-webhook-client` (receiving), and SaaS products use Svix, Hookdeck or Convoy. This add-on gives a Strutvane app both halves, built on the framework's queue, encrypter, SSRF-guarded HTTP client and event bus:

```ts
// config/webhooks.ts (written by the installer): the events a team may subscribe to
events: {
  'invoice.paid': { description: 'An invoice was paid' },
  'post.created': { fields: ['id', 'title', 'created_at'] },   // a model event: only these fields go out
}
```

```ts
import { webhooks } from '@strutvane/webhooks'
await webhooks().send('invoice.paid', { id: invoice.id, total: invoice.total }, { idempotencyKey: `invoice-paid:${invoice.id}` })
// inside the transaction that marks the invoice paid: guaranteed (§3). Listed events emitted on the
// app's event bus are also delivered by themselves, at most once until the framework outbox ships
```

```text
POST   /api/_webhooks/endpoints          { url, events }  → the endpoint and its secret (shown once)
POST   /api/_webhooks/endpoints/<uuid>/rotate             → a new secret; the old one still signs for 24 h (or revoke at once)
GET    /api/_webhooks/deliveries?endpoint=<uuid>          → the delivery log
```

```ts
// Receiving: verify a signed webhook from another system
router.post('/hooks/billing', verifiedWebhook('billing', async (webhook, ctx) => {
  await handle(webhook.payload)               // signature, timestamp and replay already checked
  return new Response(null, { status: 204 })  // or return nothing: 200 { received: true }
}))
```

Defaults that keep it safe: endpoints are **per team** and the admin API is **deny by default** (policy target `WebhookEndpoint`); every delivery goes through the framework's `HttpClient` (a client of the package's own, never the app's `HttpClientToken`), which **resolves DNS once with a deadline, refuses private, loopback, link-local and metadata addresses and ports other than the allowed ones, and connects to the checked address**, on every attempt, with **no redirects**; secrets are **encrypted at rest** with the app's encrypter and shown only once; incoming webhooks are checked in **constant time**, within a **timestamp tolerance**, and a message id is accepted **once**.

## 2. Scope of 0.1

| In | How |
|---|---|
| endpoints per tenant: URL, subscribed events, description, enabled | `webhook_endpoints` (§4), `{ internal: true }` |
| an event catalogue: only listed events can be subscribed to or sent | `events` in `config/webhooks.ts` (§3) |
| subscribing endpoints to domain events | the package listens on `EventBusToken` for every listed event; app code can also call `webhooks().send()` |
| Standard Webhooks signatures: HMAC-SHA256 over `id.timestamp.body`, `v1,` signatures | §5 |
| delivery through the framework queue, exponential backoff with jitter, max attempts, `Retry-After` | the `webhooks.deliver` job (§6) |
| delivery log: one row per delivery, one per attempt | `webhook_deliveries`, `webhook_attempts` (§4) |
| secret rotation with overlap: both signatures sent while the old secret is still valid | `POST …/rotate` (§5.3) |
| disabling an endpoint after repeated failures, on `410 Gone`, or when its address is blocked | §6.4 |
| incoming: a verifier and a route wrapper (constant-time compare, tolerance, replay store) | §7 |
| admin API and two admin screens through the ui manifest | §8, §9 |
| commands | `webhooks:retry` (re-queue due work), `webhooks:prune` (log and receipts retention), both scheduled |
| installer | `node strut install:webhooks` (§10) |

**Not in 0.1:** asymmetric signatures (`v2a`, ed25519); per-endpoint custom headers; per-endpoint rate limits (throttling beyond `Retry-After`); payload transformations; fan-out batching; a form screen to create endpoints in the admin (the `table-timeline` screen type only lists; gap 6); an endpoint "verify ownership" handshake; filtering events by payload; replay of a whole time range; OpenAPI for the admin API.

**Why not a plugin (RFC process rule):** webhooks need tables with tenant isolation, a queue job, an admin API, admin screens and an installer, and they must hold secrets: that is a first-party package with its own threat model, not app code. It still uses only the framework's public seams.

## 3. Events: the catalogue

`config/webhooks.ts` `events` lists the event names an endpoint may subscribe to. An endpoint's `events` must be names from it (1–50, no duplicates); a name that isn't listed is a validation issue. Names whose first segment is `webhook`, `webhooks` or starts with `webhook_` (the reserved `webhook.ping`, the package's own events and model events of its tables) are refused in the catalogue, so a delivery can never trigger another one. `webhooks().send()` with an unlisted name throws `webhooks_unknown_event`.

| Key | Meaning |
|---|---|
| name (the key) | `^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,3}$` (`invoice.paid`, `post.created`), at most 128 characters |
| `description` | shown in the admin event list (plain text, ≤ 200 characters) |
| `fields` | the payload's top-level keys that go out; for a framework model event (`{ table, key, record }`), the `record` keys. Without `fields`, a custom event's payload goes out as is and a model event sends only `{ id }` |
| `listen` | default `true`: the package subscribes to this name on the app's event bus |
| `permission` | optional permission name (`post.viewAny`, `invoices.export`). Subscribing an endpoint to the event (create, or a PATCH that adds it) requires `PermissionProvider.can(actor, permission)`; `GET /events` lists only the events the actor may subscribe to. With no `PermissionProvider`, an event that names a permission can't be subscribed to |
| `tenant` | `'event'` (default) or `'context'`: where a custom event's tenant comes from (below) |

**Payloads bypass row and field rules.** Subscribing gives the endpoint's team every listed field of every row of the event in the tenant, for as long as the endpoint exists, whatever its creator may later lose: a subscription is a tenant-wide data export. Name a `permission` for any event whose fields some members may not read; the policy stub says that `create` is this power.

**Why an allow-list:** the event bus carries internal facts (model events carry the record's serialised columns, security events). Nothing leaves the app unless the app named it, and a model event sends only the fields it listed: a new `password_hash` column never starts leaking because a model event carries it.

The event `webhook.ping` is always available and sent only by `POST …/endpoints/{id}/ping`.

**Bridged events:** for every listed name with `listen: true`, the provider subscribes on `EventBusToken` (integration map §5). Bridged events are **at-most-once** until the RFC-0006 outbox ships (docs/17 §5): an event emitted after a commit is lost if the process dies before the listener's insert commits. **For guaranteed delivery, the app calls `webhooks().send()` inside the transaction that makes the change**: the delivery rows commit or roll back with it, and the jobs are dispatched after commit.

- **Message id:** derived from `event.idempotencyKey` (equal to `event.id` unless the emitter set one): `msg_` + its hex when it is a UUID, else `msg_` + the first 32 hex characters of its SHA-256. An emitter's retry with the same key creates no second delivery (unique `(endpoint_id, message_id)`); `occurredAt` becomes the payload timestamp.
- **Tenant:** a custom event is delivered only when `event.tenantId` is set, unless its catalogue entry says `tenant: 'context'` (then the tenant the emitting code runs in; the bus doesn't copy it, gap 11). When `event.tenantId` and the context tenant differ, the event is not delivered and a warning is logged (names only). The listener switches with `runWithTenant` while no transaction is open. In a tenancy app an event with no tenant is not delivered (endpoints belong to teams), logged at debug level.
- **Model events** come from `save()`, `delete()`, `forceDelete()` and `restore()` only; query-builder writes emit nothing, so subscribers never hear of them. Whether model events are an add-on seam is the open framework#91 (docs/17 §5); the bridge treats them like any listed event. Their payload is `{ table, model, key, record, changed?, soft? }`; the delivered `data` is `record` picked to `fields`, plus `changed` filtered to `fields` and `soft`; without `fields`, `{ id: key }`.
- **Cost on hot models:** the listener does one indexed query per event, behind a per-process cache of tenant → subscribed events (TTL ≤ 30 s, cleared when this process writes an endpoint), so a tenant with no subscription costs no query; the bus awaits listeners, so the listener's budget is 50 ms before it logs a warning.
- Listener errors are caught and logged (name and code only): a webhook failure never breaks the request that emitted the event.

**`send(event, payload, { idempotencyKey?, tenantId? })`:** `idempotencyKey` gives the message id (as above), so an app's own retry doesn't deliver twice; without it the id is a fresh UUIDv7. Outside a tenant in a tenancy app, `send()` throws `webhooks_tenant_required` unless a valid `tenantId` is given.

**Payload** (Standard Webhooks §"Payload structure"): `{ "type": "invoice.paid", "timestamp": "<ISO 8601 occurredAt>", "data": { … } }`. The stored payload string is sent as the body with an explicit `content-type: application/json`, so the signed bytes are the sent bytes. Delivery order is not guaranteed; receivers use the timestamp. The body must be plain JSON data and at most `delivery.maxPayloadBytes` (default 65,536; the spec recommends under 20 KB): a larger one is refused when it is sent (`webhooks_payload_too_large`), never truncated.

## 4. Storage (migration `create_webhook_tables`, all `{ internal: true }`)

Times are epoch milliseconds (`BIGINT`) from the app's clock, in the package's own columns (`registered_at`, `changed_at`, `queued_at`: the ORM manages `created_at` / `updated_at` itself and refuses them in `forceCreate`, gap 12); with tenancy on, `webhook_endpoints`, `webhook_deliveries` and `webhook_attempts` get the tenant column (ORM scope, ADR-0007 RLS on PostgreSQL, composite foreign keys).

**`webhook_endpoints`**: `id` (internal); `uuid` string(36) unique (UUIDv7: the id in every URL, so auto-increment ids never show a team's volume); tenant; `url` string(2048); `description` string(255) default `''` (plain text: control and bidi characters refused); `events` text (JSON array); `secret` text (encrypted, §5.3); `previous_secret` text nullable (encrypted); `previous_secret_until` bigint nullable; `disabled_reason` string(32) nullable (`failures`, `gone`, `address_blocked`, `secret_unreadable`, `manual`; **an endpoint is enabled while it is `NULL`**, so raw statements never compare booleans across engines); `consecutive_failures` integer; `last_success_at`, `last_failure_at` bigint nullable; `registered_at`, `changed_at` bigint; `slot` integer NOT NULL, unique per tenant (§6.7). Indexes lead with the tenant column in a tenancy app.

**`webhook_deliveries`**: `id` (internal); `uuid` string(36) unique; tenant; `endpoint_id` (`foreignId`, constrained, cascade); `event` string(128); `message_id` string(64); `payload` text (the exact JSON body that is signed); `status` string(16) (`pending`, `sending`, `succeeded`, `failed`, `cancelled`); `attempts` integer; `next_attempt_at` bigint nullable; `claimed_until` bigint nullable; `deferred_at` bigint nullable (set while the delivery waits for its tenant's in-flight cap, §6.6); `last_status` integer nullable; `last_error` string(32) nullable; `queued_at`, `finished_at` bigint. Unique `(endpoint_id, message_id)` (with the tenant first in a tenancy app); indexes `(status, next_attempt_at)`, `(tenant, status, claimed_until)` for the in-flight count, and `(tenant, endpoint_id, id)` for the per-endpoint log. `payload` is nulled for finished deliveries after `payloadRetentionDays` (default 7), before the row itself is pruned.

**`webhook_attempts`**: `id`; tenant; `delivery_id` (constrained, cascade); `attempt` integer; `started_at` bigint; `duration_ms` integer; `status_code` integer nullable; `outcome` string(16) (`succeeded`, `failed`); `error` string(32) nullable. Unique `(delivery_id, attempt)`. **No response body is stored**: it is a third party's content and may echo the payload.

**`webhook_receipts`** (incoming replay store, §7.3): `id`; `source` string(64); `message_id` string(128); `expires_at` bigint; unique `(source, message_id)`. Global (`{ global: true }` in a tenancy app): verification runs before any tenant is known.

**`webhook_tenants`** (global): `id`; `tenant_key` string(64) unique; `registered_at`; `next_due_at` bigint nullable. The tenants that registered an endpoint, written before the endpoint insert (idempotent). `next_due_at` is set to `MIN(existing, due)` in the same transaction as any delivery insert, reschedule or deferral, and cleared by the sweep when the tenant has nothing due, so `webhooks:retry` visits only tenants with due work; `webhooks:prune` visits all daily. Every `tenant_key` is validated as a UUID before `runWithTenant` (ADR-0007 rule 5). The list is the right design even after `TenantDirectoryToken` ships (gap 4): it names exactly the tenants with endpoints. It reveals which tenants use webhooks (§13 residual risks).

**Why direct statements for state changes:** the ORM on 0.5.8 has no conditional bulk update (§11 gap 2). Claiming a delivery must be atomic (`UPDATE … SET status = 'sending', attempts = attempts + 1, claimed_until = ? WHERE id = ? AND (status = 'pending' AND next_attempt_at <= ? OR status = 'sending' AND claimed_until < ?)`), so a redelivered job, the sweeper and a second worker can never send the same attempt twice. These statements use the framework's `sql` tag (identifiers through `sql.id`, values bound), are marked `unsafeRaw` with a reason, name their tenant explicitly and run with it set for the transaction, so PostgreSQL's row-level security sees it (the pattern `@strutvane/privacy` uses). Reads and inserts go through the ORM.

## 5. Signatures (Standard Webhooks 1.0.0)

### 5.1 Headers on every delivery

| Header | Value |
|---|---|
| `webhook-id` | the message id: `msg_` + the event's UUID without dashes (a non-UUID event id: `msg_` + the first 32 hex characters of its SHA-256); the same for every attempt and every endpoint |
| `webhook-timestamp` | integer Unix seconds at the moment of this attempt (so receivers' tolerance windows hold for retries) |
| `webhook-signature` | space-delimited `v1,<base64>` signatures: the current secret's, then the previous secret's while it is still valid |
| `content-type` | `application/json` |
| `user-agent` | `Strutvane-Webhooks/0.1` |

### 5.2 What is signed

`HMAC-SHA256(key, "<webhook-id>.<webhook-timestamp>.<body>")`, base64 (standard alphabet, padded), where `key` is the base64-decoded part of the secret after `whsec_` and `body` is the exact bytes sent.

### 5.3 Secrets

- Generated as `whsec_` + base64 of 32 random bytes (the spec allows 24–64). Never chosen by a client.
- **Stored encrypted** with the framework's `Encrypter` (`EncrypterToken`, keyed by `APP_KEY`, purpose `webhooks.endpoint-secret:<endpoint uuid>`, so a sealed value can't be moved to another row). Hashing is impossible (an HMAC key must be recoverable). Without an encrypter the provider refuses to boot (fail closed). An `APP_KEY` rotation keeps working through the framework keyring's previous keys while the old key is kept; `node strut webhooks:reseal` (per tenant, idempotent) re-seals every secret with the current key and belongs in the key-rotation steps (the framework can't report which key opened a value, so a lazy re-seal isn't possible yet).
- **Rotation is conditional** on the secret it read: of two rotations at the same moment, the second answers `409 webhooks_conflict` instead of returning a secret that was overwritten.
- Returned **once**: in the create and rotate responses (with `cache-control: no-store`). Never in lists, show, logs, events or the delivery log.
- **Rotation** (`POST …/rotate`): a new secret; the old one moves to `previous_secret` until `now + secrets.overlapHours` (default 24, 0–168). During the overlap both signatures are sent, so a receiver can switch keys without a gap (spec: multiple signatures for zero-downtime rotation). Rotating again during an overlap replaces the previous secret with the current one (only two at a time). `POST …/rotate { "keepPrevious": false }` revokes the old secret at once (for a leaked secret).
- Create, rotate, delete, URL change and enable/disable are logged through the framework logger with the actor id and the endpoint uuid, never the secret or the URL.

## 6. Delivery

### 6.1 Flow

1. `send(event, payload)` (or a bridged event) builds the body once, then inserts one `pending` delivery per enabled endpoint of the current tenant subscribed to the event (every one: the event filter runs before any limit), in one transaction. Each insert runs in a nested transaction (a SAVEPOINT): on PostgreSQL a duplicate `(endpoint_id, message_id)` would otherwise abort the whole transaction and the other endpoints' inserts with it.
2. After commit, jobs are dispatched on the framework queue (`delivery.connection` / `delivery.queue`, default `'webhooks'`, so slow receivers hold only webhook workers; `afterCommit`) **only for the tenant's free in-flight capacity**; the other deliveries are inserted with `deferred_at` set and are handed on as attempts finish (§6.6). A job payload holds only `{ deliveryId, tenantId }`, never the body, URL or secret. A dispatch that fails leaves the delivery `pending`: `webhooks:retry` picks it up.
3. The job claims the delivery atomically (§4), checks the endpoint is still enabled (else `cancelled`), signs and sends through the package's HTTP client. **Never the app's `HttpClientToken`:** its allow list is for the app's own integrations, and a request's `allow()` adds to the client's list, so using it would give every team the app's internal allow list. The package's client is `new HttpClient({ allow: endpoints.allow, timeoutMs: delivery.timeoutMs, maxBytes: delivery.maxResponseBytes, maxRedirects: 0, resolver })`, with:
   - **its own resolver:** `dns.promises.Resolver` (c-ares, off the libuv threadpool) with a timeout ≤ min(5 s, `delivery.timeoutMs` / 3) and `tries: 1`, querying A and AAAA. The whole attempt (DNS, connect, TLS, response) is bounded by `delivery.timeoutMs` (default 15 s; spec: 15–30 s), and the claim lease of `timeoutMs + 60 s` is correct only because of that bound;
   - **ports:** only `endpoints.ports` (default `[443]`, plus `80` when `allowHttp`), checked again at send time;
   - **refused addresses:** the framework's set plus the package's short list of extra cloud host addresses (until the framework adds them, gap 16), and the app's own host (`APP_URL`) unless it is in `endpoints.allow`;
   - TLS verification is never relaxed, and proxy environment variables are not used.

   `WebhookHttpClientToken` lets the app bind a client (a fake in tests); the package still applies `maxRedirects(0)`, its ports and its own `allow` on every request. `maxBytes` (default 1 MiB) bounds the body, which is read only to bound it, never stored.
4. The attempt is recorded; the delivery becomes `succeeded`, `failed`, or `pending` with `next_attempt_at`, and the next attempt is dispatched with that delay.

The job itself has `tries: 1`: the package schedules retries, not the queue, because only the package knows the endpoint's state (disabled endpoints stop), the `Retry-After` header, and the per-delivery attempt count it must log. On the `sync` connection (development) delayed dispatch is impossible, so retries wait for `webhooks:retry` (scheduled every minute).

### 6.2 Outcomes

| Response | Outcome |
|---|---|
| `2xx` | succeeded; the endpoint's `consecutive_failures` resets to 0 |
| `410 Gone` | failed for good; the endpoint is disabled (`gone`) (spec) |
| `3xx` | failure, retried (redirects are never followed; spec: update the URL instead). With a `Location` header the client stops with `too_many_redirects` and `status_code` is null; without one it is `http_status` |
| `429`, `502`, `503`, `504` with `Retry-After` (seconds or HTTP date) | failure; the next attempt waits at least that long (capped at 24 h) |
| other status, timeout, connection error, DNS failure, response too large (also a large `2xx`: the client can't report the status once the cap is passed, gap 10) | failure, retried |
| the endpoint's secret can't be decrypted (`secret_unreadable`) | failure, retried and logged at error level for the operator (most likely a worker with another `APP_KEY`); the endpoint is disabled with this reason only at the failure threshold |
| `ssrf_blocked` (the URL resolves to a blocked address) | failed for good; the endpoint is disabled (`address_blocked`) |
| `invalid_url`, `invalid_header` | failed for good |

The attempt row keeps the status code, the outcome, an error code (the client's codes: `timeout`, `connection_failed`, `dns_failed`, `response_too_large`, `too_many_redirects`, `ssrf_blocked`, `http_status`) and the duration; never the response body, headers, or the resolved address.

### 6.3 Backoff

`delivery.backoff` lists the delay in seconds after attempt 1, 2, …; the last value repeats. Default: the spec's example schedule `[5, 300, 1800, 7200, 18000, 36000, 50400, 72000, 86400]` with `delivery.maxAttempts` 10 (about three days). Each delay gets ±10 % jitter. `Retry-After` can only lengthen a delay.

### 6.4 Disabling

An endpoint is disabled (`disabled_reason` set) when:
- `consecutive_failures` reaches `endpoints.disableAfterFailures` (default 30) **and** at least `endpoints.disableAfterHours` (default 24) have passed since `max(last_success_at, registered_at)`, reason `failures` (attempts alone would disable a busy endpoint after a minute of downtime);
- it answers `410 Gone` (`gone`) or its address is blocked (`address_blocked`);
- an admin sets `enabled: false` (`manual`);
- the failure threshold is reached while the secret can't be decrypted (`secret_unreadable`; rotating gives it a new secret and enables it again).

Disabling cancels its `pending` deliveries and emits `webhooks.endpoint.disabled` (`{ endpointId, reason }`, in the tenant) on the event bus, so the app can tell the team. Re-enabling (`PATCH { enabled: true }`) resets the counter; cancelled deliveries can be retried one by one.

### 6.5 Idempotency and crashes

- The job id and the delivery id are stable; claiming is atomic; a second job for the same delivery finds nothing to claim and returns.
- A worker that dies mid-send leaves the delivery `sending` with `claimed_until` (timeout + 60 s) in the past: the next claim (the retry command, or a later job) takes it again and counts the attempt. Receivers deduplicate on `webhook-id` (the spec's at-least-once rule).
- A claim that loses a lock race (MySQL deadlock, PostgreSQL serialization failure) is tried once more, then counts as "not claimed": the delivery stays due for the next job or sweep.

### 6.6 Per-tenant in-flight cap

`delivery.maxInFlightPerTenant` (0–1000; default 10 with tenancy, no cap without, where one app-wide cap would let one slow endpoint hold every slot) bounds the attempts one tenant has in flight, so one team's slow receivers can't hold every shared queue worker.

- **Claim:** the claim statement counts the tenant's live claims (`sending` with `claimed_until` not passed) in the same `UPDATE`, in a derived table (MySQL error 1093 otherwise). Expired claims (a crashed worker) don't count.
- **Over the cap:** the delivery is *deferred*: back to `pending` with `deferred_at` set and `next_attempt_at` 60–120 s ahead. No attempt is counted, nothing is dropped, and no job is queued for it: a job per waiting delivery would flood the shared queue.
- **Hand-off:** each finished attempt takes the tenant's oldest deferred delivery (clearing its mark) and queues one job for it, so a backlog drains at the cap's pace, oldest first.
- **At creation:** only the free capacity gets jobs (§6.1 step 2); a burst never puts more than a cap's worth of jobs on the queue per tenant.
- **Backstop:** with a queue that holds delayed jobs, `webhooks:retry` queues the due deliveries and at most a cap's worth of deferred ones per run. On the sync connection it sends inline, and deferred deliveries wait for it.
- **Precision:** exact on SQLite (one writer). On PostgreSQL (read committed) and MySQL, a burst of simultaneous claims can pass the cap by a few attempts. It is a fairness bound, not a security boundary.
- There is no per-endpoint cap in 0.1: inside one team, one slow endpoint can use the team's whole budget (follow-up).

### 6.7 Endpoint cap under concurrency

Each endpoint takes the lowest free `slot` from 1 to `endpoints.maxPerTenant`, and `(tenant, slot)` is unique. Of two concurrent creates that pick the same slot, one insert fails on the index (recognised by the engine's code, PostgreSQL 23505, MySQL 1062, SQLite `SQLITE_CONSTRAINT_UNIQUE`, **and** the index name, so no other error is swallowed) (in a nested transaction, so it doesn't abort an outer one on PostgreSQL) and looks again, up to 5 rounds, then `409 webhooks_conflict`. With every slot taken: `409 webhooks_limit_reached`. This works the same on SQLite, PostgreSQL and MySQL, without locks. Deleting an endpoint frees its slot. Lowering the cap keeps a team's existing endpoints above it. Without tenancy, `maxPerTenant` is one app-wide cap.

## 7. Incoming verification

### 7.1 API

```ts
import { createWebhookVerifier, verifiedWebhook } from '@strutvane/webhooks'

const verifier = createWebhookVerifier({ secrets: [env.string('BILLING_WEBHOOK_SECRET', '')], toleranceSeconds: 300, receipts })
const webhook = await verifier.verify(request)   // { id, timestamp, raw, payload }, or throws WebhooksError

// config/webhooks.ts: incoming: { billing: { secrets: [env.string('BILLING_WEBHOOK_SECRET', '')] } }
router.post('/hooks/billing', verifiedWebhook('billing', handler))   // uses webhooks().verifier('billing')
```

### 7.2 Checks, in order

1. `webhook-id` (1–128 visible ASCII), `webhook-timestamp` (digits only, ≤ 12) and `webhook-signature` (≤ 4,096 characters, at most 10 entries) present and well-formed; else `401 webhooks_signature_invalid`.
2. The timestamp within `toleranceSeconds` (default 300, 1–3600) of the app clock, both directions; else `401 webhooks_signature_invalid` (one code for every signature failure: no oracle).
3. The body read with a cap (`maxBytes`, default 1 MiB; `Content-Length` checked first, then the stream counted); over it: `413 webhooks_payload_too_large`.
4. For every configured secret and every `v1` entry: the expected HMAC computed and compared with `crypto.timingSafeEqual` on equal-length buffers; any match accepts. Entries of other versions are ignored (a receiver may get `v2a` too).
5. Only after a valid signature: the id is recorded in the receipt store for `2 × tolerance` plus one second (a replay outside that window already fails step 2). An id already recorded is a replay: `verify` throws `webhooks_replayed` (409); `verifiedWebhook` answers `200 { "received": true, "duplicate": true }` without calling the handler, because a legitimate sender retrying a delivered message should stop.
6. The body parsed as JSON; keys `__proto__`, `constructor`, `prototype` are refused (`400 webhooks_invalid_payload`), as is nesting deeper than 32.

If the handler throws, `verifiedWebhook` removes the receipt before answering 500, so the sender's retry is processed. A duplicate that arrives while the first copy's handler is still running answers 200 too; handlers must be idempotent (documented). `verifiedWebhook` routes belong outside the `api` group's throttle (it keys on the sender's address) and need no session (no CSRF: no cookie). Secrets must be `whsec_` + base64 of 24–64 bytes; an invalid or empty one stops the boot (`webhooks_invalid_config`) when it is in `config/webhooks.ts`, and `createWebhookVerifier` throws for it.

### 7.3 Receipt stores

`ReceiptStore { remember(source, id, expiresAt, now): Promise<boolean>; forget(source, id): Promise<void>; prune(now): Promise<number> }` (`ReceiptStoreToken`). The provider binds a `DatabaseReceiptStore` over `webhook_receipts` (an insert in a nested transaction that settles on the unique index, so two concurrent deliveries of one id record it once and a replay inside an app transaction doesn't abort it on PostgreSQL; an expired id is taken over by a conditional `UPDATE`); `MemoryReceiptStore` is for tests and single-process apps. Expired rows are removed by `webhooks:prune`.

## 8. HTTP API (admin)

Under `path` (default `/api/_webhooks`) in the `api` middleware group (CSRF on unsafe methods for cookie sessions, `throttle:api`). Policy target `{ name: 'WebhookEndpoint' }` (`app/policies/webhook-endpoint.policy.ts`, written denying everything, with a comment that `create` is a tenant-wide data-export power, §3). An app with its own `WebhookEndpoint` model must rename one of the two (the registry is keyed by name; documented). Only a literal `true` allows; a policy that throws denies. `{id}` in every route is the uuid; list endpoints answer the framework's `ListResult` (`meta.page`).

| Route | Needs |
|---|---|
| `GET /events` | `viewAny`; the catalogue (names, descriptions) |
| `GET /endpoints?cursor=&limit=` | `viewAny` (keyset cursor, newest first) |
| `POST /endpoints` `{ url, events, description? }` | `create` on the would-be endpoint `{ url, events }`; `201` with `secret` once |
| `GET /endpoints/{id}` | `viewAny`; another team's or a missing one is the same `404` |
| `PATCH /endpoints/{id}` `{ url?, events?, description?, enabled? }` | `update` (403); when `url` or `events` change, also `create` on the endpoint as it would become (so rules the app wrote for drafts can't be bypassed by an update) |
| `DELETE /endpoints/{id}` | `delete` (403); its deliveries and attempts are deleted with it (explicit statements) |
| `POST /endpoints/{id}/rotate` `{ keepPrevious? }` | `update` (403); `secret` once; `409` for a concurrent rotation |
| `POST /endpoints/{id}/ping` | `update` (403); one `webhook.ping` delivery, at most one a minute per endpoint, kept in a column of the endpoint row (`429 webhooks_rate_limited`) |
| `GET /deliveries?endpoint=&status=&event=&cursor=&limit=` | `viewAny` (the admin screen's list) |
| `GET /deliveries/{id}` | `viewAny`; with its payload and attempts |
| `POST /deliveries/{id}/retry` | `update` (403) on its endpoint; a `failed` or `cancelled` delivery gets one new series of `maxAttempts` (attempt numbers continue, so `(delivery_id, attempt)` stays unique; `next_attempt_at = now`) on an enabled endpoint, else `409 webhooks_conflict` |

- **URL rules (create and update):** `https:` only (`http:` when `endpoints.allowHttp` is true, default false), no user info, no fragment, at most 2,048 characters, a DNS host name with at least one dot (a trailing dot is removed first; IP literals refused unless `endpoints.allowIpLiterals`), not `localhost` / `*.localhost` / `*.local` / `*.internal`, an explicit port only from `endpoints.ports` (issue `url_port_not_allowed`). The address check itself happens on **every attempt** after DNS resolution (§6.1): a URL that is valid when saved and later resolves to a private address is blocked then, and the endpoint disabled.
- **Order of checks:** `401` without a user → `403 webhooks_tenant_required` without a team → `403` without `viewAny` (before any lookup, so a reader without access learns nothing) → `404` → `403` for the ability. **Same 404, no enumeration:** a missing endpoint and another tenant's answer alike; so do deliveries. (A per-row `view` ability is not in 0.1: endpoints are a team's shared settings.)
- **Mass assignment:** exact key lists; unknown keys (`secret`, `tenant_id`, `__proto__`…) are `422` issue `unknown_key`.
- **Bounds:** at most `endpoints.maxPerTenant` endpoints (default 25), 50 events per endpoint, description ≤ 255 characters.
- **Strict queries:** unknown or repeated parameters, `limit` outside 1–100, malformed cursors and ids are `400 webhooks_invalid_query`.
- **Without a team** in a tenancy app: `403 webhooks_tenant_required` before anything else.
- **Problems** are RFC 9457 with lowercase codes from one catalog: `webhooks_invalid_config` 500, `webhooks_not_installed` 500, `webhooks_invalid_query` 400, `webhooks_validation_failed` 422, `webhooks_unauthenticated` 401, `webhooks_forbidden` 403, `webhooks_tenant_required` 403, `webhooks_not_found` 404, `webhooks_conflict` 409, `webhooks_limit_reached` 409, `webhooks_rate_limited` 429, `webhooks_unknown_event` 500, `webhooks_payload_too_large` 413, `webhooks_signature_invalid` 401, `webhooks_replayed` 409, `webhooks_invalid_payload` 400, `webhooks_unavailable` 503, `webhooks_runs_failed` (command exit only). `invalid_config`, `not_installed` and `unknown_event` are app-code and boot errors, never answers to client input. Issue codes: `unknown_key`, `event_not_listed`, `event_not_permitted`, `url_scheme_not_allowed`, `url_host_not_allowed`, `url_port_not_allowed`, `too_many_events`, `too_long`. Messages never echo input.

## 9. Admin screens (ui manifest, RFC-0016)

Two read-only `table-timeline` screens through `ScreenRegistryToken.for('@strutvane/webhooks')` (only when the token exists), `audience: 'tenant'` in a tenancy app (else `any`), permission `webhooks.view` (configurable: `permissions: { view }`; the framework refuses a tenant screen with only a `visible` check) plus a `visible` check that asks the policy's `viewAny`; the API's own checks still apply. With auth present nothing is written to `config/auth.ts` (decision #149). Paths are under `uiPath` (default `/webhooks`, configurable, because RFC-0016 §3.4 stops the boot when a screen path meets a resource's UI path):
- `webhooks` (`/webhooks`): the endpoints list (URL, events, enabled, failures, last success), detail from `GET /endpoints/{id}`;
- `webhooks.deliveries` (`/webhooks/deliveries`): the delivery log, newest first, tabs by status, filter by event, detail with attempts; a link from an endpoint row to its deliveries.

Labels come from the `webhooks.*` message catalog (`app.addMessages`). Creating, editing and rotating are API calls in 0.1 (no form screen type exists yet: gap 6).

## 10. Config, `.env` and installer

`config/webhooks.ts` (plain data, validated at boot; unknown keys refused):

| Key | Default |
|---|---|
| `events` | `{}` |
| `path`, `routes` | `'/api/_webhooks'`, `true` |
| `delivery.timeoutMs` | 15,000 (1,000–60,000) |
| `delivery.maxAttempts` | 10 (1–50) |
| `delivery.backoff` | §6.3 (1–20 values, each 1–604,800) |
| `delivery.maxPayloadBytes`, `delivery.maxResponseBytes` | 65,536 (1 KiB–1 MiB), 1 MiB (1 KiB–4 MiB) |
| `delivery.connection`, `delivery.queue` | the app's default connection, `'webhooks'` |
| `delivery.maxInFlightPerTenant` | 10 with tenancy, 0 (no cap) without (0–1,000) |
| `endpoints.maxPerTenant`, `endpoints.disableAfterFailures`, `endpoints.disableAfterHours` | 25 (1–1,000), 30 (1–1,000), 24 (1–720) |
| `endpoints.allowHttp`, `endpoints.allowIpLiterals` | `false`, `false` (a boot warning when `allowHttp` is true outside `local`) |
| `endpoints.ports` | `[443]`, plus `80` when `allowHttp` |
| `uiPath`, `permissions.view` | `'/webhooks'`, `'webhooks.view'` |
| `endpoints.allow` | `[]`: CIDR ranges or host names deliveries may reach despite the SSRF guard. **Every team's endpoints can reach what is listed**: list only receivers meant for all of them |
| `secrets.overlapHours` | 24 (0–168) |
| `retentionDays`, `payloadRetentionDays` | 30 (1–3,650): deliveries finished longer ago are pruned; 7 (1–`retentionDays`): their payloads are nulled sooner |
| `incoming` | `{}`: `{ <source>: { secrets: string[], toleranceSeconds?: number, maxBytes?: number } }` |

**`.env`:** the package itself reads none. Incoming secrets are app keys the app names (`BILLING_WEBHOOK_SECRET`), added to `.env` and `.env.example` by the app; the config stub shows the pattern in a comment.

`node strut install:webhooks [--tenancy | --no-tenancy]`: writes `config/webhooks.ts` and `app/policies/webhook-endpoint.policy.ts` (never overwriting); writes `create_webhook_tables` (fixed name; idempotent) with the tenant column when tenancy is on; lists `WebhooksServiceProvider` in `bootstrap/providers.ts` and `webhooks` in `config/index.ts` (devkit `AppPatcher`); refuses when an app table already uses one of the package's table names. Uninstall removes the provider and the config entry and keeps the files and tables.

The provider schedules `webhooks:retry` every minute and `webhooks:prune` daily, both `withoutOverlapping()` and `onOneServer()`. In a tenancy app, without `--tenant`, both visit every tenant on the package's `webhook_tenants` list (§4; no framework tenant directory yet, gap 4) inside that tenant (RLS applies):
- the starting tenant rotates by the minute;
- a retry run stops visiting after 45 s;
- **retry** is an availability sweep, a stated deviation from RFC-0029 §8.3: one tenant's failure is logged and the rest still run (so one tenant can't block every other's deliveries), the command then fails with `webhooks_runs_failed`, and after three failed tenants in a row the run stops with one summary line;
- **prune** follows RFC-0029 §8.3: a failure stops the command, which prints the last finished tenant for `--resume-after`.

`--tenant=<uuid>` (repeatable) limits a run to the named tenants.

## 11. Framework gaps found (0.5.8)

| # | Gap | Effect on 0.1 | Proposed seam |
|---|---|---|---|
| 1 | No exported "check this URL without sending" (the client's address classifier and allow-list parser are internal) | URLs are checked syntactically when saved; the address check runs on each attempt (which is required anyway, for DNS changes) | `HttpClient.check(url): Promise<void>` throwing `ssrf_blocked` |
| 2 | No conditional bulk update in the ORM | claims and transitions are direct `UPDATE`s (§4) | `Builder.update(values)` returning affected rows |
| 3 | The tenant column helper is internal (RFC-0029 gap 1) | read from the schema snapshot, as privacy does | `tenantColumn()` from `/database` |
| 4 | *(not a gap after review)* | the package's own `webhook_tenants` list names exactly the tenants with endpoints, which suits these commands better than a full tenant directory | — |
| 5 | No exported safe JSON parser (`parseJsonSafely` is internal) | incoming payloads use a small reviver that refuses prototype keys and deep nesting | export it from `/core` |
| 6 | No form screen type in RFC-0016 | endpoints are created and edited through the API | a `form` screen type |
| 7 | Two `TenantRequiredError` classes (RFC-0029 gap 2) | matched by name and code | one class |
| 8 | Model classes over package tables need an untyped cast (RFC-0029 gap 8) | one audited cast in `src/orm.ts` | `packageModel(table)` |
| 9 | The `sync` queue connection ignores delays | retries wait for `webhooks:retry` | run delayed sync jobs from the scheduler, or say so in `QueueManager` |
| 10 | `HttpClient` can't report the status when the response passes `maxBytes` | a large `2xx` counts as a retryable failure | report the status with `response_too_large` |
| 11 | `bus.emit` does not copy the context's tenant onto the event | the bridge falls back to `currentTenant()` | default `tenantId` to the current tenant |
| 12 | `created_at` / `updated_at` are managed by the ORM and refused in `forceCreate` | the tables use their own time columns from the injected clock | let `forceCreate` set timestamps, or take them from `ClockToken` |
| 13 | The `HttpClient` deadline does not cover DNS resolution, and the default resolver runs on the libuv threadpool | the package passes its own c-ares resolver with a timeout (§6.1) | bound DNS by the deadline in the client, on a resolver off the threadpool |
| 14 | No outbox (RFC-0006) | bridged events are at-most-once; `send()` inside the app's transaction is the guaranteed path | the outbox |
| 15 | No port allow-list option in the client | the package checks ports itself | a `ports` option |
| 16 | The framework's refused set lacks one cloud host-agent address | the package adds it | add it to the framework's set |
| 17 | The client pins the first checked address and has no fallback | a receiver with one broken address family always fails | try the other checked addresses on connect failure |
| 18 | The encrypter can't report that a value was opened with a previous key | re-sealing is an explicit command | report it, for a lazy re-seal |

## 12. Connections used and integration map change

| # | Mechanism | Use |
|---|---|---|
| 1 | Contracts | `Actor`, `Problem`, `ValidationIssue`, `ListResult`, `DomainEvent`, `ScreenRegistration` |
| 2 | Container tokens | consumed: `EncrypterToken`, `QueueManagerToken`, `EventBusToken`, `PolicyRegistryToken`, `ScreenRegistryToken` (through `for('@strutvane/webhooks')`), `LoggerToken`, `ClockToken`, `IdGeneratorToken`; `PermissionProvider` for per-event permissions (and the screens, through the framework). **Never `HttpClientToken`.** Provided, all owned by the package and **app code only**: `WebhookServiceToken` (`webhooks()`; without the provider it throws `webhooks_not_installed`), `ReceiptStoreToken`, `WebhookHttpClientToken` |
| 3 | Hooks | none beyond registering its problem catalog |
| 4 | Domain events | consumes the events listed in `config/webhooks.ts`; emits `webhooks.endpoint.disabled` |
| 5 | package.json contributions | `strutvane.installer` (`install:webhooks`), `strutvane.commands` (`webhooks:retry`, `webhooks:prune`, `webhooks:reseal`; output through the command, never `console`) |
| 6 | HTTP + manifest | `/api/_webhooks` in the `api` group; two screens in the manifest's `screens` member |

Dependencies: `@strutvane/framework` as peer + dev only; no other add-on is imported. docs/17 rows added with this RFC's acceptance: §3 (the users of `PolicyRegistry`, `ScreenRegistry`, `QueueManagerToken` and `PermissionProvider`; new `Encrypter`, `WebhookServiceToken`, `ReceiptStoreToken` and `WebhookHttpClientToken` rows), §5 (the bridged events and `webhooks.endpoint.disabled`), §6 and §7.

**Overlap (decided, #167):** the framework's `slack` log channel is operator-set, one URL, unsigned; notification-channels sends to notifiables (Slack, Teams, SMS), not tenant-subscribed signed events; observability exports OTLP, not events; a form-builder submission event joins the catalogue once the outbox ships (RFC-0040 §14 Q9). None of them imports another. Standard Webhooks signing is a candidate framework helper once a second package signs.

## 13. Threat model

| Threat | Mitigation | Tested by |
|---|---|---|
| **SSRF** via an endpoint URL (internal services, cloud metadata, `localhost`, IPv6 loopback, IPv4-mapped/NAT64/6to4 forms, decimal/hex IP forms, single-label names, the app's own host, DNS names resolving to private ranges, other ports) | syntax and port rules when saved (§8); on every attempt the client resolves once with a deadline, refuses any blocked address or port and connects to the checked one; endpoint disabled on `ssrf_blocked` | `test/ssrf.test.ts` (injected resolver, real client) |
| **DNS rebinding** (public when saved, private when sent; or between check and connect) | the client pins the checked address for the socket; the check repeats on every attempt | `test/ssrf.test.ts` |
| **Redirect to a private range** | `maxRedirects(0)`: a 3xx is a failure, never followed | `test/ssrf.test.ts`, `test/delivery.test.ts` |
| **Secret disclosure** (database dump, logs, API, events, queue backends) | encrypted at rest (purpose bound to the row), shown once with `no-store`, never logged, never in events, jobs or the delivery log; immediate revocation on rotate; endpoint URLs treated as credentials (never logged: endpoint uuid and host only) | `test/delivery.test.ts`, `test/http.test.ts` |
| **Forged incoming webhooks** | HMAC-SHA256 over id, timestamp and the raw body; constant-time compare; secrets validated at boot | `test/verifier.test.ts` |
| **Replay** of a captured incoming webhook | timestamp tolerance + receipt store keyed by `(source, id)`, recorded only after a valid signature; atomic on the unique index | `test/verifier.test.ts` |
| **Timing attacks** on signature checks | `timingSafeEqual` on fixed-length digests; every secret and entry checked (no early length leak) | `test/verifier.test.ts` |
| **Resource exhaustion** (huge incoming bodies, long signature headers, slow or huge receiver responses) | body caps, header caps, at most 10 signatures, response `maxBytes`, request timeout | `test/verifier.test.ts`, `test/delivery.test.ts` |
| **Cross-tenant access** (another team's endpoints, deliveries, secrets; a delivery to another team's endpoint) | tenant column + ORM scope; direct statements name the tenant; RLS on PostgreSQL; same 404 | `test/http.test.ts`, `test/tenancy.test.ts` (SQLite scope, PGlite RLS as a non-owner role) |
| **Data leakage through events** (internal model columns sent out) | event catalogue allow-list; model events send only listed `fields` |
| **Over-disclosure inside a team** (a member subscribing to rows or fields they can't read) | per-event `permission` at subscribe time; `fields` allow-list; the standing grant documented; the policy stub's comment | `test/http.test.ts` |
| **Slow DNS** (a nameserver that never answers) | the package's own resolver off the threadpool, with a timeout; the whole attempt bounded | `test/ssrf.test.ts` | `test/delivery.test.ts`, `test/units.test.ts` |
| **Header injection** via event names or ids | names and ids match fixed patterns; the client refuses control characters | `test/units.test.ts` |
| **Double sending / lost deliveries** (redelivered jobs, crashed workers) | atomic claims with a lease; durable `pending` rows swept by `webhooks:retry` | `test/delivery.test.ts` |
| **Mass assignment and prototype pollution** in the admin API | exact key lists, the framework's safe body parser | `test/http.test.ts` |
| **Enumeration** of endpoints or deliveries | same 404 for missing, foreign and hidden | `test/http.test.ts` |
| **Abuse as a request cannon** (a team pointing many endpoints at a victim) | per-tenant endpoint cap, `api` rate limits on the admin API, one ping a minute per endpoint, disabling after failures; receivers' 429 honoured | `test/http.test.ts`, `test/delivery.test.ts`, `test/hardening.test.ts` |
| **One team starving others** (slow receivers holding every queue worker; a backlog flooding the queue) | a dedicated `webhooks` queue by default; jobs only for free capacity at creation; per-tenant in-flight cap with deferral and slot hand-off (§6.6); retry runs on one server, without overlap, with a time budget | `test/limits.test.ts` (SQLite, PGlite RLS) |
| **Endpoint cap race** (concurrent creates passing the cap) | unique `(tenant, slot)` index (§6.7) | `test/limits.test.ts` |
| **The app's allow list reaching teams** (internal hosts the app allows for its own integrations) | deliveries never use the app's `HttpClientToken`; only `endpoints.allow` applies | `test/ssrf.test.ts` |
| **Policy bypass by update** (a PATCH to a URL or events the `create` rule refuses) | `create` is asked again on the resulting draft | `test/hardening.test.ts` |

**Residual risks (documented):** bridged events are at-most-once until the outbox; the global `webhook_tenants` table reveals which tenants use webhooks and when work is due; payload copies in the delivery log (until `payloadRetentionDays`) can't be erased by the privacy add-on; a subscription keeps delivering after its creator loses access, until a member with `update` removes it.

## 14. Failure scenarios

- **Invalid `config/webhooks.ts`** (unknown key, bad event name, bad incoming secret): boot fails naming the setting.
- **No encrypter** (no `APP_KEY`): creating an endpoint fails; nothing is sent unsigned.
- **No queue manager**: deliveries stay `pending` and `webhooks:retry` sends them; one boot warning.
- **Tables missing**: the API answers `503 webhooks_unavailable`; `send()` throws it; bridged events log it.
- **Tenancy on, tables without a tenant column**: every request, send and delivery fails closed with `webhooks_unavailable`.
- **A secret that no longer decrypts** (`APP_KEY` replaced without keeping the old key, or one worker with another key): nothing is sent; the attempt fails with `secret_unreadable` and is retried, logged at error level; at the failure threshold the endpoint is disabled (`secret_unreadable`), and rotating gives it a new secret.
- **Receiver down for days**: retries per §6.3, then `failed`; the endpoint disabled after `disableAfterFailures`.
- **A tenant at its in-flight cap**: its new deliveries are deferred (§6.6) and handed on as attempts finish; a lost hand-off job is picked up by `webhooks:retry`.
- **The database down during `webhooks:retry`**: each tenant's failure is logged, the run stops after three in a row, and the command fails (`webhooks_runs_failed`).

## 15. Test plan

SQLite (`node:sqlite`), PGlite and MySQL 8.4 in CI (or MySQL marked unsupported in the 0.1 README; the claim SQL, the derived table and the slot race need it), through the framework's real migration sandbox and migrator, with a real booted `Application`: endpoint CRUD and policies (deny by default, same 404, tenancy on both engines, RLS as a non-owner role on PGlite); signing vectors (a fixed secret, id, timestamp and body against an independently computed HMAC); rotation overlap (two signatures, then one); delivery outcomes against the faked `HttpClient` (2xx, 410, 3xx, 429 with `Retry-After`, timeouts, oversized responses, `ssrf_blocked`); backoff and jitter bounds; claims under concurrency (two attempts at once send once); the retry sweep; disabling and its event; event bridging (fields allow-list, tenants, duplicates); the verifier (good, tampered body, wrong secret, old timestamp, future timestamp, replay, oversized body, malformed headers, prototype keys) with a fuzzed header parser; SSRF with the real client and an injected resolver (private, loopback, link-local, metadata, IPv6, mixed answers, ports, single-label and own-origin hosts, a resolver that never answers); per-event permissions; the burst dispatch bound; the installer through the devkit kit; type-level tests for the public API. Coverage 90/90/85/90.

## 16. Open questions (decided at acceptance, 2026-12-29)

1. **Retry ownership: package or queue?** Recommended: the package (`tries: 1`, its own delayed re-dispatch), for `Retry-After`, endpoint state and the per-attempt log (§6.1).
   - **Decision:** the package. **Why:** only it knows the endpoint state, `Retry-After` and the attempt count it logs.
2. **Duplicate incoming id: 200 or 409?** Recommended: `verifiedWebhook` answers 200 `duplicate: true` (the sender should stop); `verify()` throws `webhooks_replayed` for apps that want to decide.
   - **Decision:** as recommended; handlers must be idempotent (§7.2). **Why:** a sender retrying a delivered message should stop; a `processing` state is a 0.2 candidate.
3. **Disable threshold:** 30 consecutive failed attempts, or a time window? Recommended: attempts in 0.1.
   - **Decision:** both: 30 failed attempts **and** at least 24 h since the last success (§6.4). **Why:** attempts alone disable a busy endpoint after a minute of downtime.
4. **IP-literal endpoints:** refused by default? Recommended: yes (`allowIpLiterals: false`).
   - **Decision:** as recommended. **Why:** secure by default; the per-attempt guard blocks private ones either way.
5. **Response excerpts in the log:** recommended not in 0.1.
   - **Decision:** none. **Why:** third-party content that may echo the payload.
6. **`http:` endpoints:** recommended refused by default; allowed by config for development.
   - **Decision:** as recommended, with a boot warning when allowed outside `local`. **Why:** signatures don't hide the payload on the wire.

## 17. Scope

`docs/21-delivery-plan.md` places webhooks in 1.x. They are built now as part of the lead's delegated batch of add-ons (RFC-0032 to RFC-0041, decisions #166 and #167) and never take core-train gate capacity.

## 18. Follow-ups

**Package (strutvane-webhooks#1, before 0.1.0 is released).** The acceptance amended this RFC; the implementation adopts each amendment with its tests:

1. The client (§6.1): a c-ares resolver with a timeout and the whole attempt bounded; `endpoints.ports`; the extra refused addresses; the app's own host; single-label and trailing-dot hosts; the rules re-applied to an app-bound client.
2. Per-event `permission` at subscribe time and in `GET /events`; the policy stub comment (§3).
3. At-most-once wording; message id from `idempotencyKey`; `send(…, { idempotencyKey, tenantId })`; the tenant rule for custom events; the model-event `data` shape; the per-process subscription cache (§3).
4. Jobs only for free capacity at creation; the default queue `'webhooks'`; ids-only job payloads (§6.1, §6.6).
5. Indexes; `slot` NOT NULL and unique-violation detection by code and index name; `next_due_at` on `webhook_tenants` with UUID validation; prune per RFC-0029 §8.3 (§4, §6.7, §10).
6. Secrets: purpose bound to the endpoint uuid; `keepPrevious: false`; `webhooks:reseal`; audit log lines without URL or secret (§5.3).
7. The disable rule with `disableAfterHours`; manual retry grants a new series; 3xx semantics (§6.2, §6.4, §8).
8. UUIDv7 public ids; `ListResult`; status per problem code; issue codes; `webhooks_runs_failed` (§4, §8).
9. Screens: `webhooks.view`, `uiPath`, `for()` (§9). `maxResponseBytes` 1 MiB; `payloadRetentionDays` (§10).
10. The installer writes the provider to `bootstrap/providers.ts` and refuses taken table names (§10).
11. MySQL in CI, or a README note (§15).

**Framework:** framework#96 (gaps 1, 10, 13, 15, 17: the client for user-supplied URLs) and framework#97 (gaps 2, 5, 9, 11, 12, 18); gap 16 is reported to the framework maintainers directly. Gaps 3, 7 and 8 are RFC-0029 work. Gap 6 shares RFC-0040's form-screen need. Gap 14 is RFC-0006. framework#91 covers model events as an add-on seam.
