# RFC-0035: `@strutvane/webhooks` 0.1, signed outgoing webhooks with retries, and incoming verification

- **Status:** Draft
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/webhooks` only (repo `vishwajit-vm/strutvane-webhooks`, branch `feat/webhooks-0.1`). No framework change; the framework gaps it found are listed in §11. It adds one row to the integration map's domain-event table (§12).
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
await webhooks().send('invoice.paid', { id: invoice.id, total: invoice.total })   // current team's endpoints
// or nothing at all: listed events emitted on the app's event bus are delivered by themselves
```

```text
POST   /api/_webhooks/endpoints          { url, events }  → the endpoint and its secret (shown once)
POST   /api/_webhooks/endpoints/7/rotate                  → a new secret; the old one still signs for 24 h
GET    /api/_webhooks/deliveries?endpoint=7               → the delivery log
```

```ts
// Receiving: verify a signed webhook from another system
router.post('/hooks/billing', verifiedWebhook('billing', async (webhook, ctx) => {
  await handle(webhook.payload)               // signature, timestamp and replay already checked
  return new Response(null, { status: 204 })  // or return nothing: 200 { received: true }
}))
```

Defaults that keep it safe: endpoints are **per team** and the admin API is **deny by default** (policy target `WebhookEndpoint`); every delivery goes through the framework's `HttpClient` (a client of the package's own, never the app's `HttpClientToken`), which **resolves DNS once, refuses private, loopback, link-local and metadata addresses and connects to the checked address**, on every attempt, with **no redirects**; secrets are **encrypted at rest** with the app's encrypter and shown only once; incoming webhooks are checked in **constant time**, within a **timestamp tolerance**, and a message id is accepted **once**.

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

`config/webhooks.ts` `events` lists the event names an endpoint may subscribe to. An endpoint's `events` must be names from it (1–50, no duplicates); a name that isn't listed is a validation issue. Names whose first segment is `webhooks` or starts with `webhook_` (the package's own events and model events of its tables) are refused in the catalogue, so a delivery can never trigger another one. `webhooks().send()` with an unlisted name throws `webhooks_unknown_event`.

| Key | Meaning |
|---|---|
| name (the key) | `^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,3}$` (`invoice.paid`, `post.created`), at most 128 characters |
| `description` | shown in the admin event list (plain text, ≤ 200 characters) |
| `fields` | the payload's top-level keys that go out; for a framework model event (`{ table, key, record }`), the `record` keys. Without `fields`, a custom event's payload goes out as is and a model event sends only `{ id }` |
| `listen` | default `true`: the package subscribes to this name on the app's event bus |

**Why an allow-list:** the event bus carries internal facts (model events with every column, security events). Nothing leaves the app unless the app named it, and a model event sends only the fields it listed: a new `password_hash` column never starts leaking because a model event carries it.

The event `webhook.ping` is always available and sent only by `POST …/endpoints/{id}/ping`.

**Bridged events:** for every listed name with `listen: true`, the provider subscribes on `EventBusToken` (integration map §5). The listener runs in the event's tenant: `event.tenantId`, else the tenant the emitting code runs in (the framework's `bus.emit` does not copy the context's tenant onto the event: gap 11); the `DomainEvent.id` becomes the message id (`msg_` + its hex when it is a UUID, else `msg_` + a SHA-256 prefix of it), and `occurredAt` the payload timestamp, so a redelivered event (the bus is at-least-once) creates no second delivery (unique `(endpoint_id, message_id)`). In a tenancy app an event with neither is not delivered (endpoints belong to teams), logged at debug level. Listener errors are caught and logged (name and code only): a webhook failure never breaks the request that emitted the event.

**Payload** (Standard Webhooks §"Payload structure"): `{ "type": "invoice.paid", "timestamp": "<ISO 8601 occurredAt>", "data": { … } }`. The body must be plain JSON data and at most `delivery.maxPayloadBytes` (default 65,536; the spec recommends under 20 KB): a larger one is refused when it is sent (`webhooks_payload_too_large`), never truncated.

## 4. Storage (migration `create_webhook_tables`, all `{ internal: true }`)

Times are epoch milliseconds (`BIGINT`) from the app's clock, in the package's own columns (`registered_at`, `changed_at`, `queued_at`: the ORM manages `created_at` / `updated_at` itself and refuses them in `forceCreate`, gap 12); with tenancy on, `webhook_endpoints`, `webhook_deliveries` and `webhook_attempts` get the tenant column (ORM scope, ADR-0007 RLS on PostgreSQL, composite foreign keys).

**`webhook_endpoints`**: `id`; tenant; `url` string(2048); `description` string(255) default `''`; `events` text (JSON array); `secret` text (encrypted, §5.3); `previous_secret` text nullable (encrypted); `previous_secret_until` bigint nullable; `disabled_reason` string(32) nullable (`failures`, `gone`, `address_blocked`, `secret_unreadable`, `manual`; **an endpoint is enabled while it is `NULL`**, so raw statements never compare booleans across engines); `consecutive_failures` integer; `last_success_at`, `last_failure_at` bigint nullable; `registered_at`, `changed_at` bigint; `slot` integer, unique per tenant (§6.7). Indexes lead with the tenant column in a tenancy app.

**`webhook_deliveries`**: `id`; tenant; `endpoint_id` (`foreignId`, constrained, cascade); `event` string(128); `message_id` string(64); `payload` text (the exact JSON body that is signed); `status` string(16) (`pending`, `sending`, `succeeded`, `failed`, `cancelled`); `attempts` integer; `next_attempt_at` bigint nullable; `claimed_until` bigint nullable; `deferred_at` bigint nullable (set while the delivery waits for its tenant's in-flight cap, §6.6); `last_status` integer nullable; `last_error` string(32) nullable; `queued_at`, `finished_at` bigint. Unique `(endpoint_id, message_id)` (with the tenant first in a tenancy app); index `(status, next_attempt_at)`.

**`webhook_attempts`**: `id`; tenant; `delivery_id` (constrained, cascade); `attempt` integer; `started_at` bigint; `duration_ms` integer; `status_code` integer nullable; `outcome` string(16) (`succeeded`, `failed`); `error` string(32) nullable. Unique `(delivery_id, attempt)`. **No response body is stored**: it is a third party's content and may echo the payload.

**`webhook_receipts`** (incoming replay store, §7.3): `id`; `source` string(64); `message_id` string(128); `expires_at` bigint; unique `(source, message_id)`. Global (`{ global: true }` in a tenancy app): verification runs before any tenant is known.

**`webhook_tenants`** (global): `id`; `tenant_key` string(64) unique; `registered_at`. The tenants that registered an endpoint, written before the endpoint insert (idempotent). `webhooks:retry` and `webhooks:prune` visit each (gap 4); only ids, never removed (a tenant with no work costs two cheap queries).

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
- **Stored encrypted** with the framework's `Encrypter` (`EncrypterToken`, keyed by `APP_KEY`, purpose `webhooks.endpoint-secret`). Hashing is impossible (an HMAC key must be recoverable). Without an encrypter the provider refuses to boot (fail closed). An `APP_KEY` rotation keeps working through the framework keyring's previous keys.
- **Rotation is conditional** on the secret it read: of two rotations at the same moment, the second answers `409 webhooks_conflict` instead of returning a secret that was overwritten.
- Returned **once**: in the create and rotate responses (with `cache-control: no-store`). Never in lists, show, logs, events or the delivery log.
- **Rotation** (`POST …/rotate`): a new secret; the old one moves to `previous_secret` until `now + secrets.overlapHours` (default 24, 0–168). During the overlap both signatures are sent, so a receiver can switch keys without a gap (spec: multiple signatures for zero-downtime rotation). Rotating again during an overlap replaces the previous secret with the current one (only two at a time).

## 6. Delivery

### 6.1 Flow

1. `send(event, payload)` (or a bridged event) builds the body once, then inserts one `pending` delivery per enabled endpoint of the current tenant subscribed to the event (every one: the event filter runs before any limit), in one transaction. Each insert runs in a nested transaction (a SAVEPOINT): on PostgreSQL a duplicate `(endpoint_id, message_id)` would otherwise abort the whole transaction and the other endpoints' inserts with it.
2. After commit, one `webhooks.deliver` job per delivery is dispatched on the framework queue (`delivery.connection` / `delivery.queue`; `afterCommit`). A dispatch that fails leaves the delivery `pending`: `webhooks:retry` picks it up.
3. The job claims the delivery atomically (§4), checks the endpoint is still enabled (else `cancelled`), signs and sends through the package's HTTP client (`WebhookHttpClientToken` when the app binds one, for example a fake in tests; else a client of its own with the framework's defaults). **Never the app's `HttpClientToken`:** its allow list is for the app's own integrations, and in the framework a request's `allow()` adds to the client's list, so every team's endpoints would reach those hosts with `timeout(delivery.timeoutMs)` (default 15 s; spec: 15–30 s), `maxBytes(delivery.maxResponseBytes)` (default 64 KiB: the body is read only to bound it, never stored), `maxRedirects(0)`, and the configured `endpoints.allow` list.
4. The attempt is recorded; the delivery becomes `succeeded`, `failed`, or `pending` with `next_attempt_at`, and the next attempt is dispatched with that delay.

The job itself has `tries: 1`: the package schedules retries, not the queue, because only the package knows the endpoint's state (disabled endpoints stop), the `Retry-After` header, and the per-delivery attempt count it must log. On the `sync` connection (development) delayed dispatch is impossible, so retries wait for `webhooks:retry` (scheduled every minute).

### 6.2 Outcomes

| Response | Outcome |
|---|---|
| `2xx` | succeeded; the endpoint's `consecutive_failures` resets to 0 |
| `410 Gone` | failed for good; the endpoint is disabled (`gone`) (spec) |
| `3xx` | failure (redirects are never followed; spec: update the URL instead) |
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
- `consecutive_failures` reaches `endpoints.disableAfterFailures` (default 30 failed attempts in a row: about a day of a dead receiver across several deliveries), reason `failures`;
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
- **Backstop:** with a queue that holds delayed jobs, `webhooks:retry` queues the due deliveries and at most a cap's worth of deferred ones per run. On the sync connection it sends inline, and deferred deliveries wait for it.
- **Precision:** exact on SQLite (one writer). On PostgreSQL (read committed) and MySQL, a burst of simultaneous claims can pass the cap by a few attempts. It is a fairness bound, not a security boundary.
- There is no per-endpoint cap in 0.1: inside one team, one slow endpoint can use the team's whole budget (follow-up).

### 6.7 Endpoint cap under concurrency

Each endpoint takes the lowest free `slot` from 1 to `endpoints.maxPerTenant`, and `(tenant, slot)` is unique. Of two concurrent creates that pick the same slot, one insert fails on the index (in a nested transaction, so it doesn't abort an outer one on PostgreSQL) and looks again, up to 5 rounds, then `409 webhooks_conflict`. With every slot taken: `409 webhooks_limit_reached`. This works the same on SQLite, PostgreSQL and MySQL, without locks. Deleting an endpoint frees its slot. Lowering the cap keeps a team's existing endpoints above it.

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

If the handler throws, `verifiedWebhook` removes the receipt before answering 500, so the sender's retry is processed. Secrets must be `whsec_` + base64 of 24–64 bytes; an invalid or empty one stops the boot (`webhooks_invalid_config`) when it is in `config/webhooks.ts`, and `createWebhookVerifier` throws for it.

### 7.3 Receipt stores

`ReceiptStore { remember(source, id, expiresAt, now): Promise<boolean>; forget(source, id): Promise<void>; prune(now): Promise<number> }` (`ReceiptStoreToken`). The provider binds a `DatabaseReceiptStore` over `webhook_receipts` (an insert in a nested transaction that settles on the unique index, so two concurrent deliveries of one id record it once and a replay inside an app transaction doesn't abort it on PostgreSQL; an expired id is taken over by a conditional `UPDATE`); `MemoryReceiptStore` is for tests and single-process apps. Expired rows are removed by `webhooks:prune`.

## 8. HTTP API (admin)

Under `path` (default `/api/_webhooks`) in the `api` middleware group (CSRF on unsafe methods for cookie sessions, `throttle:api`). Policy target `{ name: 'WebhookEndpoint' }` (`app/policies/webhook-endpoint.policy.ts`, written denying everything). Only a literal `true` allows; a policy that throws denies.

| Route | Needs |
|---|---|
| `GET /events` | `viewAny`; the catalogue (names, descriptions) |
| `GET /endpoints?cursor=&limit=` | `viewAny` (keyset cursor, newest first) |
| `POST /endpoints` `{ url, events, description? }` | `create` on the would-be endpoint `{ url, events }`; `201` with `secret` once |
| `GET /endpoints/{id}` | `viewAny`; another team's or a missing one is the same `404` |
| `PATCH /endpoints/{id}` `{ url?, events?, description?, enabled? }` | `update` (403); when `url` or `events` change, also `create` on the endpoint as it would become (so rules the app wrote for drafts can't be bypassed by an update) |
| `DELETE /endpoints/{id}` | `delete` (403); its deliveries and attempts are deleted with it (explicit statements) |
| `POST /endpoints/{id}/rotate` | `update` (403); `secret` once; `409` for a concurrent rotation |
| `POST /endpoints/{id}/ping` | `update` (403); one `webhook.ping` delivery, at most one a minute per endpoint (`429 webhooks_rate_limited`) |
| `GET /deliveries?endpoint=&status=&event=&cursor=&limit=` | `viewAny` (the admin screen's list) |
| `GET /deliveries/{id}` | `viewAny`; with its payload and attempts |
| `POST /deliveries/{id}/retry` | `update` (403) on its endpoint; a `failed` or `cancelled` delivery starts a new attempt series (`attempts` kept, `next_attempt_at = now`) on an enabled endpoint, else `409 webhooks_conflict` |

- **URL rules (create and update):** `https:` only (`http:` when `endpoints.allowHttp` is true, default false), no user info, no fragment, at most 2,048 characters, a DNS host name (IP literals refused unless `endpoints.allowIpLiterals`), not `localhost` / `*.localhost` / `*.local` / `*.internal`. The address check itself happens on **every attempt** after DNS resolution (§6.1): a URL that is valid when saved and later resolves to a private address is blocked then, and the endpoint disabled.
- **Order of checks:** `401` without a user → `403 webhooks_tenant_required` without a team → `403` without `viewAny` (before any lookup, so a reader without access learns nothing) → `404` → `403` for the ability. **Same 404, no enumeration:** a missing endpoint and another tenant's answer alike; so do deliveries. (A per-row `view` ability is not in 0.1: endpoints are a team's shared settings.)
- **Mass assignment:** exact key lists; unknown keys (`secret`, `tenant_id`, `__proto__`…) are `422` issue `unknown_key`.
- **Bounds:** at most `endpoints.maxPerTenant` endpoints (default 25), 50 events per endpoint, description ≤ 255 characters.
- **Strict queries:** unknown or repeated parameters, `limit` outside 1–100, malformed cursors and ids are `400 webhooks_invalid_query`.
- **Without a team** in a tenancy app: `403 webhooks_tenant_required` before anything else.
- **Problems** are RFC 9457 with lowercase codes from one catalog: `webhooks_invalid_config`, `webhooks_not_installed`, `webhooks_invalid_query`, `webhooks_validation_failed`, `webhooks_unauthenticated`, `webhooks_forbidden`, `webhooks_tenant_required`, `webhooks_not_found`, `webhooks_conflict`, `webhooks_limit_reached`, `webhooks_rate_limited`, `webhooks_unknown_event`, `webhooks_payload_too_large`, `webhooks_signature_invalid`, `webhooks_replayed`, `webhooks_invalid_payload`, `webhooks_unavailable`. Messages never echo input.

## 9. Admin screens (ui manifest, RFC-0016)

Two `table-timeline` screens through `ScreenRegistryToken` (only when the token exists), `audience: 'tenant'` in a tenancy app (else `any`), permission `webhooks.manage` (the framework refuses a tenant screen with only a `visible` check) plus a `visible` check that asks the policy's `viewAny`; the API's own checks still apply:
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
| `delivery.maxPayloadBytes`, `delivery.maxResponseBytes` | 65,536 (1 KiB–1 MiB), 65,536 (1 KiB–1 MiB) |
| `delivery.connection`, `delivery.queue` | the app's default connection, `'default'` |
| `endpoints.maxPerTenant`, `endpoints.disableAfterFailures` | 25 (1–1,000), 30 (1–1,000) |
| `endpoints.allowHttp`, `endpoints.allowIpLiterals` | `false`, `false` |
| `endpoints.allow` | `[]`: CIDR ranges or host names deliveries may reach despite the SSRF guard. **Every team's endpoints can reach what is listed**: list only receivers meant for all of them |
| `secrets.overlapHours` | 24 (0–168) |
| `retentionDays` | 30 (1–3,650): deliveries finished longer ago are pruned |
| `incoming` | `{}`: `{ <source>: { secrets: string[], toleranceSeconds?: number, maxBytes?: number } }` |

**`.env`:** the package itself reads none. Incoming secrets are app keys the app names (`BILLING_WEBHOOK_SECRET`), added to `.env` and `.env.example` by the app; the config stub shows the pattern in a comment.

`node strut install:webhooks [--tenancy | --no-tenancy]`: writes `config/webhooks.ts` and `app/policies/webhook-endpoint.policy.ts` (never overwriting); writes `create_webhook_tables` (fixed name; idempotent) with the tenant column when tenancy is on; lists `WebhooksServiceProvider` and `webhooks` in `config/index.ts` (devkit `AppPatcher`). Uninstall removes the provider and the config entry and keeps the files and tables.

The provider schedules `webhooks:retry` every minute and `webhooks:prune` daily, both `withoutOverlapping()` and `onOneServer()`. In a tenancy app, without `--tenant`, both visit every tenant on the package's `webhook_tenants` list (§4; no framework tenant directory yet, gap 4) inside that tenant (RLS applies):
- the starting tenant rotates by the minute;
- a retry run stops visiting after 45 s;
- one tenant's failure is logged and the rest still run, and the command then fails with `webhooks_runs_failed`;
- after three failed tenants in a row the run stops with one summary line.

`--tenant=<uuid>` (repeatable) limits a run to the named tenants.

## 11. Framework gaps found (0.5.8)

| # | Gap | Effect on 0.1 | Proposed seam |
|---|---|---|---|
| 1 | No exported "check this URL without sending" (the client's address classifier and allow-list parser are internal) | URLs are checked syntactically when saved; the address check runs on each attempt (which is required anyway, for DNS changes) | `HttpClient.check(url): Promise<void>` throwing `ssrf_blocked` |
| 2 | No conditional bulk update in the ORM | claims and transitions are direct `UPDATE`s (§4) | `Builder.update(values)` returning affected rows |
| 3 | The tenant column helper is internal (RFC-0029 gap 1) | read from the schema snapshot, as privacy does | `tenantColumn()` from `/database` |
| 4 | No tenant listing (RFC-0029 gap 7a) | the package keeps its own `webhook_tenants` list for the retry and prune commands | `TenantDirectoryToken` |
| 5 | No exported safe JSON parser (`parseJsonSafely` is internal) | incoming payloads use a small reviver that refuses prototype keys and deep nesting | export it from `/core` |
| 6 | No form screen type in RFC-0016 | endpoints are created and edited through the API | a `form` screen type |
| 7 | Two `TenantRequiredError` classes (RFC-0029 gap 2) | matched by name and code | one class |
| 8 | Model classes over package tables need an untyped cast (RFC-0029 gap 8) | one audited cast in `src/orm.ts` | `packageModel(table)` |
| 9 | The `sync` queue connection ignores delays | retries wait for `webhooks:retry` | run delayed sync jobs from the scheduler, or say so in `QueueManager` |
| 10 | `HttpClient` can't report the status when the response passes `maxBytes` | a large `2xx` counts as a retryable failure | report the status with `response_too_large` |
| 11 | `bus.emit` does not copy the context's tenant onto the event | the bridge falls back to `currentTenant()` | default `tenantId` to the current tenant |
| 12 | `created_at` / `updated_at` are managed by the ORM and refused in `forceCreate` | the tables use their own time columns from the injected clock | let `forceCreate` set timestamps, or take them from `ClockToken` |
| 13 | The `HttpClient` deadline does not cover DNS resolution | a slow nameserver can hold a delivery past its timeout | race the resolver with the deadline |

## 12. Integration map change (docs/17 §5)

| Event | Emitted by | Reacted to by |
|---|---|---|
| listed events (`<model>.created`, app events) | framework, app | **webhooks** (delivers them to subscribed endpoints) |
| `webhooks.endpoint.disabled` | webhooks | the app (tell the team) |

Connections used: container tokens (`EncrypterToken`, `QueueManagerToken`, `EventBusToken`, `PolicyRegistryToken`, `ScreenRegistryToken`, `LoggerToken`, `ClockToken`; its own `WebhookServiceToken`, `ReceiptStoreToken`, `WebhookHttpClientToken`), domain events, HTTP routes and the manifest's screens, console commands and the schedule, the installer.

## 13. Threat model

| Threat | Mitigation | Tested by |
|---|---|---|
| **SSRF** via an endpoint URL (internal services, cloud metadata `169.254.169.254`, `localhost`, IPv6 loopback, decimal/hex IP forms, DNS names resolving to private ranges) | syntax rules when saved (§8); on every attempt the framework client resolves once, refuses any blocked address and connects to the checked one; endpoint disabled on `ssrf_blocked` | `test/ssrf.test.ts` (injected resolver, real client) |
| **DNS rebinding** (public when saved, private when sent; or between check and connect) | the client pins the checked address for the socket; the check repeats on every attempt | `test/ssrf.test.ts` |
| **Redirect to a private range** | `maxRedirects(0)`: a 3xx is a failure, never followed | `test/ssrf.test.ts`, `test/delivery.test.ts` |
| **Secret disclosure** (database dump, logs, API, events) | encrypted at rest (purpose-bound), shown once with `no-store`, never logged, never in events or the delivery log | `test/delivery.test.ts`, `test/http.test.ts` |
| **Forged incoming webhooks** | HMAC-SHA256 over id, timestamp and the raw body; constant-time compare; secrets validated at boot | `test/verifier.test.ts` |
| **Replay** of a captured incoming webhook | timestamp tolerance + receipt store keyed by `(source, id)`, recorded only after a valid signature; atomic on the unique index | `test/verifier.test.ts` |
| **Timing attacks** on signature checks | `timingSafeEqual` on fixed-length digests; every secret and entry checked (no early length leak) | `test/verifier.test.ts` |
| **Resource exhaustion** (huge incoming bodies, long signature headers, slow or huge receiver responses) | body caps, header caps, at most 10 signatures, response `maxBytes`, request timeout | `test/verifier.test.ts`, `test/delivery.test.ts` |
| **Cross-tenant access** (another team's endpoints, deliveries, secrets; a delivery to another team's endpoint) | tenant column + ORM scope; direct statements name the tenant; RLS on PostgreSQL; same 404 | `test/http.test.ts`, `test/tenancy.test.ts` (SQLite scope, PGlite RLS as a non-owner role) |
| **Data leakage through events** (internal model columns sent out) | event catalogue allow-list; model events send only listed `fields` | `test/delivery.test.ts`, `test/units.test.ts` |
| **Header injection** via event names or ids | names and ids match fixed patterns; the client refuses control characters | `test/units.test.ts` |
| **Double sending / lost deliveries** (redelivered jobs, crashed workers) | atomic claims with a lease; durable `pending` rows swept by `webhooks:retry` | `test/delivery.test.ts` |
| **Mass assignment and prototype pollution** in the admin API | exact key lists, the framework's safe body parser | `test/http.test.ts` |
| **Enumeration** of endpoints or deliveries | same 404 for missing, foreign and hidden | `test/http.test.ts` |
| **Abuse as a request cannon** (a team pointing many endpoints at a victim) | per-tenant endpoint cap, `api` rate limits on the admin API, one ping a minute per endpoint, disabling after failures; receivers' 429 honoured | `test/http.test.ts`, `test/delivery.test.ts`, `test/hardening.test.ts` |
| **One team starving others** (slow receivers holding every queue worker; a backlog flooding the queue) | per-tenant in-flight cap with deferral and slot hand-off (§6.6); retry runs on one server, without overlap, with a time budget | `test/limits.test.ts` (SQLite, PGlite RLS) |
| **Endpoint cap race** (concurrent creates passing the cap) | unique `(tenant, slot)` index (§6.7) | `test/limits.test.ts` |
| **The app's allow list reaching teams** (internal hosts the app allows for its own integrations) | deliveries never use the app's `HttpClientToken`; only `endpoints.allow` applies | `test/ssrf.test.ts` |
| **Policy bypass by update** (a PATCH to a URL or events the `create` rule refuses) | `create` is asked again on the resulting draft | `test/hardening.test.ts` |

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

SQLite (`node:sqlite`) and PGlite in process, through the framework's real migration sandbox and migrator, with a real booted `Application`: endpoint CRUD and policies (deny by default, same 404, tenancy on both engines, RLS as a non-owner role on PGlite); signing vectors (a fixed secret, id, timestamp and body against an independently computed HMAC); rotation overlap (two signatures, then one); delivery outcomes against the faked `HttpClient` (2xx, 410, 3xx, 429 with `Retry-After`, timeouts, oversized responses, `ssrf_blocked`); backoff and jitter bounds; claims under concurrency (two attempts at once send once); the retry sweep; disabling and its event; event bridging (fields allow-list, tenants, duplicates); the verifier (good, tampered body, wrong secret, old timestamp, future timestamp, replay, oversized body, malformed headers, prototype keys) with a fuzzed header parser; SSRF with the real client and an injected resolver (private, loopback, link-local, metadata, IPv6, mixed answers); the installer through the devkit kit; type-level tests for the public API. Coverage 90/90/85/90.

## 16. Open questions (with the recommended default)

1. **Retry ownership: package or queue?** Recommended: the package (`tries: 1`, its own delayed re-dispatch), for `Retry-After`, endpoint state and the per-attempt log (§6.1).
2. **Duplicate incoming id: 200 or 409?** Recommended: `verifiedWebhook` answers 200 `duplicate: true` (the sender should stop); `verify()` throws `webhooks_replayed` for apps that want to decide.
3. **Disable threshold:** 30 consecutive failed attempts, or a time window ("failing for 5 days", as Svix does)? Recommended: attempts in 0.1, a time window later if teams ask.
4. **IP-literal endpoints:** refused by default? Recommended: yes (`allowIpLiterals: false`); the per-attempt guard blocks private ones either way.
5. **Response excerpts in the log:** recommended not in 0.1 (third-party content); status, error code and duration only.
6. **`http:` endpoints:** recommended refused by default; allowed by config for development.
