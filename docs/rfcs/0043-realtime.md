# RFC-0043: `@strutvane/realtime` 0.1, live events to authorized channels (Server-Sent Events first, WebSockets next)

- **Status:** Draft
- **Created:** 2026-12-29
- **Affects:**
  - new add-on `@strutvane/realtime` (repo vishwajit-vm/strutvane-realtime, which holds only `LICENSE` and `README.md` today; npm name reserved as `0.0.0-reserved.0`);
  - `@strutvane/framework`: three small seams 0.1 needs (§13.2: RT-4 a "server closing" signal, RT-5 passive long-lived routes with credential deadlines, RT-6 two exports), proposed for RFC-0042's later batch; everything else is existing API or an RFC-0042 batch-1 seam;
  - `@strutvane/auth`: honours RT-5 (no session touch on a passive route; exposes the session's idle and absolute deadlines) and keeps the event payloads §4.5 reads.
- **Blueprint:** hub package checklist item 36 (phase 6, "WebSocket server, channels and live tables"), `docs/18-v2-blueprint.md` catalogue item 33 ("Live updates: tables refresh when others change data").
- **Related:** framework `src/notifications/broadcast.ts` and `src/notifications/channels/broadcast.ts` (the `broadcast` notification channel and its contract, framework 0.5.9); [RFC-0038](0038-notification-channels.md) §5.4; [RFC-0037](0037-resource-views.md) §2 (live board updates deferred to this package); [RFC-0042](0042-addon-seams-0-7.md) (draft, hub#108: E1, T1, X1); [RFC-0029](0029-framework-extension-points.md) (`ModelCatalogToken`); [RFC-0016](0016-admin-screens-from-manifest.md); ADR-0007, ADR-0008, ADR-0022; framework#91 (`<model>.*` events on the v2 ORM).
- **Amends on acceptance:** docs/17 §3, §5, §6 and §7 (rows added in this PR, marked *planned*).

All claims about framework code were read on 2026-12-29 from framework `origin/main` `c9af499` (the 0.5.9 release merge), and about auth from auth `origin/main` `103703d`. Third-party facts carry the date they were read and their source; anything not read from a primary source is marked *(unverified)*.

## 1. Summary

Laravel's broadcasting (`ShouldBroadcast` events, `routes/channels.php`), Reverb (its WebSocket server) and Echo (its browser client), rebuilt for Strutvane's rules: deny by default, tenant-scoped, ids instead of data.

```ts
// app/channels.ts — every channel a browser may subscribe to is declared here (deny by default)
import { defineChannels, recordChannel } from '@strutvane/realtime'
import { Invoice } from './models/invoice.model.ts'

export default defineChannels({
  // invoices.{id}: allowed when the policy the API serves Invoice under allows `view` on this record
  ...recordChannel(Invoice),
  // a custom rule: only `true` allows (ADR-0008); a throw, a timeout or any other value denies
  'support.queue': { authorize: ({ actor, can }) => can(actor, 'tickets.viewAny') },
})
```

```ts
// server code, inside the request's tenant
import { realtime } from '@strutvane/realtime'
await realtime().to('invoices.42').emit('invoice.paid', { id: '42', status: 'paid' })
```

```ts
// config/realtime.ts — domain events become broadcasts without code; only listed fields travel
events: { 'invoice.paid': { channel: 'invoices.{invoiceId}', fields: ['invoiceId', 'status'] } }
```

```ts
// the browser (no dependency): one stream per tab, every channel multiplexed on it
import { connect } from '@strutvane/realtime/client'
const rt = connect()                                    // GET <api prefix>/_realtime/stream, same origin
rt.subscribe('invoices.42', (m) => { if (m.event === 'invoice.paid') refetch() })
```

```text
node strut install:realtime        # config, app/channels.ts, provider, migration (database driver)
node strut realtime:channels       # lists the declared channels and how each is authorized
```

**Defaults that keep it safe:** an undeclared channel is denied; the server, never the client, chooses the tenant of every channel; list-level model hints carry no ids and record hints carry only `{ table, id, action }`, so the browser re-reads through the CRUD API under its own policy and row filters; payloads go through the framework's own broadcast checks (plain JSON, size, depth, sensitive keys); cookie-authenticated streams must come from a trusted origin; a stream never outlives its session's idle or absolute deadline nor `maxStreamSeconds`, and is re-authorized on every reconnect; revocation events from auth close streams on every process; slow clients are disconnected, never buffered without bound; messages at rest are sealed per tenant.

## 2. Motivation

- **B2B use cases:** support queues and dispatch boards that update as agents work; dashboards that refresh when data changes; job progress (imports, exports, PDF renders) without polling; the notification bell; "someone else just edited this invoice"; approval and workflow status; Kanban boards (resource-views) that move when a colleague moves a card.
- **The framework already expects it.** Framework 0.5.9 ships the `broadcast` notification channel and its contract (`NotificationBroadcaster`, `NotificationBroadcasterToken`). Its module comment says the framework ships no broadcaster: "WebSockets, Server-Sent Events or a hosted service (Pusher, Ably) belong to an add-on". Until one is bound, `via(['broadcast'])` fails closed with `notification_broadcaster_not_configured`, and the bell polls.
- **Laravel parity** (Laravel 12.x docs "Broadcasting" and "Reverb", from memory, *unverified on 2026-12-29*):

  | Laravel | Here |
  |---|---|
  | `ShouldBroadcast` event, `broadcastOn()`, `broadcastWith()` | `config/realtime.ts` `events` (name → channel template + field allow-list), or `realtime().to(…).emit(…)` |
  | `routes/channels.php`, `Broadcast::channel('orders.{id}', fn ($user, $id) => …)` | `app/channels.ts`, `defineChannels({ 'orders.{id}': { authorize } })`; `recordChannel(Model)` uses the served policy |
  | private channels | every declared channel is private unless it says `members: true` or `public: true` (§4.2) |
  | presence channels | 0.2 (§3) |
  | `toOthers()` (`X-Socket-ID`) | `.except(streamId)` with the `X-Realtime-Stream` header (§5.4) |
  | Reverb (WebSocket server, Pusher protocol) | 0.1: Server-Sent Events on the app's own port; 0.2: `node strut realtime:serve` (open question 2) |
  | Echo | `@strutvane/realtime/client` |
  | broadcast notifications | the framework's `broadcast` channel, delivered by this package (§6) |

- **Why not a plugin?** (rfcs/README rule.) Channel authorization, tenant isolation, revocation and the notification broadcaster are security boundaries every app with live features needs, and hand-rolled versions routinely get one wrong (a channel without an authorization callback, a tenant id taken from the client, a payload that copies the whole record). The catalogue (item 33) and the framework's broadcaster seam already assume a first-party package.

## 3. Scope

| In 0.1 | How |
|---|---|
| Server-Sent Events on the app's own port | `GET <api prefix>/_realtime/stream`, one stream per tab, channels multiplexed (§5) |
| Channel declarations, deny by default | `app/channels.ts`; `recordChannel(Model)` and `modelChannel(Model)` on served policies (§4) |
| Server publishing API | `realtime().to(channel).emit(event, data)`; `realtime().global(channel)`; after commit inside a transaction; `.except(streamId)` (§5.4) |
| The framework's `broadcast` notification channel works | binds `NotificationBroadcasterToken` (§6) |
| Fan-out between processes, short replay | drivers `memory` (one process, publish only from that process) and `database` (a polled table on all four engines, payloads sealed) (§7) |
| Reconnect with a signed cursor | replays messages still in the window after re-authorization; otherwise `realtime.reset` (§7.3) |
| Limits and backpressure | per-process caps, an anonymous pool, a process-wide queued-bytes budget, publish counters per tenant (§8) |
| Revocation | eleven auth events close the affected streams on every process; a polling outage fails closed (§4.5) |
| Browser client | `@strutvane/realtime/client` (§9) |
| Commands, installer | `realtime:channels`, `realtime:prune` (scheduled), `realtime:test`; `node strut install:realtime` (§10) |

**In 0.1.x, without a release, once the framework provides it:** model change hints (§5.6) switch on when the framework emits `<model>.created/updated/deleted` to add-ons (framework#91, PR framework#105, held for 0.6.0).

**Behind a flag in 0.1, on by default only after review feedback (open question 9):** the domain-event bridge (§5.5).

**Not in 0.1 (0.2 or later):** WebSockets (`node strut realtime:serve`, a separate process like Reverb; `ws`) and client-to-server events, off by default even then; presence channels; PostgreSQL `LISTEN/NOTIFY` and Redis drivers (Redis lives in `@strutvane/redis`, which this package may not import: RT-1); hosted services (Pusher Channels, Ably); ui live tables and a live bell (RT-3); an admin screen; one stream per browser through `BroadcastChannel` leader election in the client.

## 4. Channels and authorization

### 4.1 Names

- A channel name is dot-separated segments: the first `^[a-z][a-z0-9_-]{0,31}$`, the rest `^[A-Za-z0-9_-]{1,64}$`, at most six segments and 200 characters. **Names are case-sensitive and never normalised**: `invoices.AbC` and `invoices.abc` are two channels (ULID and nanoid ids work; lower-casing would merge two users' channels). A declaration may use `{param}` segments: `invoices.{id}`, `projects.{projectId}.tasks`.
- Channels are stored and routed as the tuple `(tenant key, name)` (a map of maps), never a joined string.
- **Reserved prefixes:** `notifications.` (§6), `models.` (§5.6), `realtime.`. An app declaration that uses one stops the boot (`realtime_reserved_channel`). Neither `to()` nor a bridge template may target a reserved channel: only the package's own code publishes there.
- **The event namespace `realtime.` is reserved** for control events (§5.1). `emit`, the bridge and the broadcaster refuse it (`realtime_reserved_event`), so a notification's `toBroadcast()` can't make every client reset.
- Two declarations that could match one name (`a.{x}` and `a.b`) stop the boot (`realtime_ambiguous_channel`).

### 4.2 Declarations

```ts
export interface ChannelDefinition<P extends string> {
  /**
   * Decide whether this actor may receive this channel's messages. Only `true` allows. A throw, a
   * timeout (authorizeTimeoutMs, default 2 s, passed as `signal`), or any other value denies
   * (ADR-0008, two-valued). Runs when a stream opens and on every reconnect; never per message
   * unless `recheckSeconds` is set.
   */
  readonly authorize?: (input: ChannelAuthorizeInput<P>) => boolean | Promise<boolean>
  /** Any signed-in member of the stream's tenant, the lowest role included. Tenant-scoped. */
  readonly members?: true
  /** Anyone, signed in or not. Only with scope 'global'; the data must be public. */
  readonly public?: true
  /** 'tenant' (default in tenancy apps) or 'global' (one channel for the whole app, §4.3). */
  readonly scope?: 'tenant' | 'global'
  /** Re-run authorize for open streams every N seconds (≥ 60), for sensitive record channels. */
  readonly recheckSeconds?: number
}

export interface ChannelAuthorizeInput<P extends string> {
  readonly actor: Actor | null
  readonly tenantId: string | undefined
  readonly params: Readonly<Record<P, string>>
  /**
   * PermissionProvider.can() for this request, through the same guard the CRUD API uses (so a bearer
   * token's abilities apply). True only when the Decision has `allowed === true`; denies when no
   * provider is bound. `resource` is a ResourceRef ({ type, id }), never a bare id.
   */
  readonly can: (actor: Actor | null, permission: string, resource?: ResourceRef) => Promise<boolean>
  readonly signal: AbortSignal
}

export function defineChannels<const T extends Record<string, ChannelDefinition<string>>>(channels: T): T
/** `<table>.{id}`: allowed when the served policy allows `view` on that record. */
export function recordChannel(model: ModelClass, options?: { readonly recheckSeconds?: number }): Record<string, ChannelDefinition<'id'>>
/** `models.<table>`: allowed when the served policy allows `viewAny`. Carries no ids by default (§5.6). */
export function modelChannel(model: ModelClass, options?: { readonly ids?: 'per-recipient' }): Record<string, ChannelDefinition<never>>
```

- A declaration has exactly one of `authorize`, `members: true`, `public: true`; anything else stops the boot (`realtime_invalid_channel`). There is no default allow. `public: true` without `scope: 'global'` stops the boot: in a tenancy app an anonymous request has no tenant, so a "public" tenant channel would really mean "members", and the two are kept apart by name.
- **`recordChannel` / `modelChannel` use the policy the API serves the table under**, from `ModelCatalogToken.forTable(table)` (RFC-0029 G: "the class and the policy the API itself serves that table under, and add-ons authorize with that policy only"), evaluated the way the CRUD controller does it (`allows(policy, 'view' | 'viewAny', user, record)`), and refused for a bearer token that lacks `realtime.subscribe` (checked through `can`). If the evaluation helper isn't public at implementation time, that is RT-6 (§13.2), and until it ships the two helpers are **off** (boot error in `local`, warning elsewhere). `forTable` is async and throws before boot, so declarations are resolved in the provider's `boot()`; a table the catalog doesn't answer for, or answers with another class, switches the declaration off with a warning (a boot error in `local`).
- Records are loaded inside the stream's tenant through the ORM, so tenant scope and RLS apply (ADR-0007). A record that doesn't exist and one the actor may not view give the same denial.
- **Bearer-token streams** need the ability `realtime.subscribe` (and `notifications.view` for `notifications.*`), checked through `can`, which auth combines with the token's abilities. A CI token limited to `post.view` can't read live notifications.

### 4.3 Tenant isolation

- **The server keys every channel by tenant:** `(tenant id, name)`, or `('-', name)` for global channels and apps without tenancy. The client sends names only; the tenant is the stream request's tenant as resolved by the auth hook.
- **Tenant channels:** in a tenancy app, a stream request without a tenant is refused (`403 realtime_tenant_required`) unless every requested channel is global.
- **Global channels are authorized outside any tenant**: `authorize` gets `tenantId: undefined` and `can` evaluates in platform scope, so with auth a tenant role (which matches `*.viewAny` inside its tenant) never grants a global channel. `recordChannel` and `modelChannel` can't be global (boot error). Publishing to a global channel needs `realtime().global(name)`, so code running in a tenant can't feed a platform channel by accident.
- **Publishing** to a tenant channel uses the current tenant. `realtime().to(name)` inside `runWithTenant(id)` publishes to `(id, name)`; outside a tenant in a tenancy app it throws `realtime_tenant_required`. Code acting for several tenants loops with `runWithTenant` (the rule RFC-0042 E1 sets for events).
- The database driver's tables are **global** (`{ internal: true, global: true }`, like the framework's cache and schedule-lock tables), because one process routes every tenant's messages. Each row carries its tenant key, every read filters by it, rows expire within minutes, and **payloads are sealed per tenant** (§7.2), so a raw read of the table, a backup or a row moved to another tenant key reveals nothing.

### 4.4 Authorization lifetime

- Authorization runs when the stream opens and on every reconnect (and every `recheckSeconds` for declarations that set it). A stream's grant lasts until the **earliest** of:
  - `maxStreamSeconds` (default 900, jittered ±10 % so streams opened by one deploy don't expire together);
  - the session's idle deadline and absolute expiry, or the bearer token's expiry (RT-5: the auth context exposes them);
  then the server sends `realtime.reconnect` and closes.
- **The stream never keeps a session alive.** The stream route is *passive* (RT-5): auth authenticates it but doesn't refresh `lastSeenAt` (auth refreshes it on authenticated requests at most once a minute, `src/engine/core/sessions.ts`), so an unattended tab doesn't defeat the idle timeout. The client also reconnects only while the page is visible (Page Visibility API). Until RT-5 ships, realtime can't be installed with auth's idle timeout on (boot error naming RT-5), because the alternative silently weakens a security control.
- A denied channel is reported in `realtime.ready` as `denied` with no reason: unknown, undeclared and not allowed look the same. All channels are authorized in parallel and `ready` is sent after the whole phase, so per-channel timing isn't observable on its own.

### 4.5 Revocation

The provider listens (docs/17 mechanism 4, by name) to these auth events (names and payloads read from auth `src/events.ts` and `src/engine/ports/events.ts` at `103703d`) and publishes a **control message** through the backend, so every process acts:

| Event | Payload used | Closes |
|---|---|---|
| `auth.session.revoked` | `userId` (it carries `{ userId, count }`, no session id) | all of that user's streams |
| `auth.logout`, `auth.lockout`, `auth.password.changed` | `userId` | all of that user's streams (the credentials epoch ends sessions on their next request; an open stream makes none) |
| `auth.token.revoked` | `userId`, token id | that token's streams (each stream records its credential kind and id) |
| `auth.role.assigned`, `auth.impersonation.stopped`, `tenant.switched` | `userId` (+ tenant) | that user's streams (in that tenant) |
| `tenant.member.changed` | **`memberId`** (the affected member; `userId` is the acting admin) + the event's `tenantId` | the member's streams in that tenant |

- Closing sends `realtime.reconnect`; reconnecting re-runs every check, so access ends within one poll interval.
- **Control messages** bypass the publish counters, are never coalesced or dropped, and are dispatched before data rows in each poll.
- **Fail closed on backend trouble:** if a process can't poll for `maxPollOutageSeconds` (default 30), it closes its streams with a jittered `realtime.reconnect`, because it can no longer receive revocations.
- Without these events (no auth, or another identity system) access ends at the §4.4 deadlines; §3 says "revocation on these events, otherwise at most the stream's lifetime".
- **Cross-RFC note for RFC-0042 E1:** auth's CLI paths emit `tenant.member.changed` with an explicit `tenantId` inside `runWithoutTenant` (`src/engine/services/system.ts`), which E1's mismatch rule would throw on (and auth's sink would swallow). E1's "before acceptance" checklist must cover it, or CLI removals never reach this package.

## 5. Server side

### 5.1 The stream endpoint and wire protocol (version 1)

`GET <api prefix>/_realtime/stream?channel=<name>&channel=<name>[&lastEventId=<cursor>]`, added with `app.addRoutes(…, { group: 'api' })` under the app's API prefix (read from the router, not hard-coded). `HEAD` and every other method answer `405`.

- **Order of checks** (each before any slot is taken or any record loaded): origin (§5.2, in the route's own middleware, first) → query shape (≤ 50 `channel` values, valid names, no duplicates; `lastEventId` as §7.3; unknown parameters and any `token` / `access_token` parameter refused: `400 realtime_invalid_query`) → tenant (§4.3) → limits (§8) → authorization of every channel in parallel (bounded concurrency 8, a total deadline of 5 s, an `AbortSignal` passed to `authorize` and to record loads). If the client disconnects meanwhile, nothing is registered and every slot is released (`finally`).
- **Headers are sent only after authorization**, inside the app's request timeout: the framework's request timeout bounds the time to the response headers and never cuts a started stream (`src/http/request-timeout.ts`), so no per-route timeout is needed. A test proves a stream outlives Node's 130 s request timeout.
- **Nothing granted:** `403 realtime_no_channels` (an RFC 9457 problem with the denied indices). A non-200 answer makes `EventSource` stop reconnecting *(WHATWG HTML §9.2, as remembered, unverified on 2026-12-29)*; the client library backs off itself (§9).
- **Response:** `200`, `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: private, no-store, no-transform`, `X-Accel-Buffering: no`, `X-Content-Type-Options: nosniff`, no compression. First `retry: <ms>` (3,000 + 0–2,000 jitter), then `event: realtime.ready` with `{ protocol: 1, streamId, cursor, granted: [...], denied: [...] }`.
- **Message envelope (frozen, so ui can speak it over mechanism 6 without importing the client):**
  ```text
  id: <signed cursor>
  event: <event name>
  data: {"channel":"invoices.42","data":{…}}
  ```
  built only by the server (one line of `JSON.stringify` output). **Control events** (`realtime.ready`, `realtime.reconnect`, `realtime.reset`, `realtime.closed { reason: 'replaced' | 'limit' | 'shutdown' }`) carry no `channel`, and the client routes them only when they arrive that way. A comment line `: ping` every 25 s keeps proxies from closing an idle stream.
- **Logging:** the stream URL is logged without its query string (channel names hold record and user ids).

### 5.2 Origin checks (cross-site stream hijacking)

- **Any request carrying a `Cookie` header** must have `Sec-Fetch-Site: same-origin`, or an `Origin` that is the `APP_URL` origin or one of the framework's trusted origins (`csrf.origins`, compared with the framework's `exactOrigin`), unless the actor was authenticated by an `Authorization` header. Otherwise `403 realtime_origin_refused`. The rule doesn't depend on one cookie name, so another identity adapter's cookie is covered too.
- A present `Origin` that doesn't match is refused whatever the credential.
- The package keeps no origin list of its own and never sends CORS headers.

Browser behaviour this relies on (`Sec-Fetch-Site` on every request in current Chromium, Firefox and Safari; `EventSource` requests in CORS mode) is from MDN and the Fetch Metadata spec as remembered, *unverified on 2026-12-29*; the cookie and `Origin` rules are the protection that doesn't depend on it, and §12's tests send forged and missing headers.

### 5.3 Payloads

- `emit(event, data)` checks `data` with the framework's exported `checkNotificationData` (plain JSON, ≤ `maxMessageBytes`, default 16 KiB, depth ≤ 8, **sensitive keys refused** through the logger's redaction list plus the keys the app registers), and the link rule the framework applies to `toBroadcast()` (`checkNotificationLinks`, not exported today: RT-6). The framework's `NotificationError` is wrapped as `realtime_payload_refused` with the original as `cause`. **There is no second list in this package**: an extra key belongs in the framework's sensitive-key registry.
- Values aren't inspected; the docs warn that signed URLs (`?signature=`) are bearer credentials and must not be broadcast.
- Payloads are never logged: log lines carry the declaration pattern (`invoices.{id}`), the event, the tenant id, the size and the outcome.
- **Ids, not records.** A broadcast goes to everyone authorized for the channel, and field-level read rules (`resource.serialize`) are not applied to it. The docs say: send ids and states; let clients read records through the API.

### 5.4 The publishing API (app code)

```ts
export interface Realtime {
  /** A tenant channel by its concrete name (`invoices.42`); validated against the declarations. */
  to(name: string): Publisher
  /** A global channel (scope 'global' declarations only). */
  global(name: string): Publisher
}
export interface Publisher {
  /** Leave out one stream (the sender's tab), like Laravel's toOthers(). */
  except(streamId: string | undefined): Publisher
  /**
   * Validate, count and publish. Outside a transaction: resolves once the backend accepted it.
   * Inside a transaction: validation, size and the publish counter run now, the message is queued
   * with Connection.afterCommit, and the promise resolves once queued (it never waits for the
   * commit); a backend failure after commit is logged and counted, never thrown; a rollback drops it.
   */
  emit(event: string, data: NotificationData): Promise<void>
}
export function realtime(): Realtime                                  // realtime_not_installed without the provider
export function streamIdFrom(request: Request): string | undefined    // X-Realtime-Stream, only when it matches ^[0-9a-f]{32}$
export const RealtimeToken: Token<Realtime>                           // app code only (§11)
```

- `to(name)` refuses a name that matches no declaration or a reserved one (`realtime_unknown_channel`).
- `except` applies only when the excluded stream's actor is the publishing request's actor. A stream id is 128 random bits, sent only to its own stream.
- Delivery is **at most once, best effort.** Realtime is a hint channel, never a source of truth: a missed message is repaired by replay (§7.3) or by re-fetching after `realtime.reset`.

### 5.5 Domain events bridged by configuration (behind `bridge: true`)

```ts
events: { 'invoice.paid': { channel: 'invoices.{invoiceId}', fields: ['invoiceId', 'status'] } }
```

- The provider listens on `EventBusToken` for listed names only; listing an event is the app's statement that its listed fields are browser-safe. Templates are checked against the declarations at boot and may not use reserved prefixes.
- Placeholders are filled from top-level payload fields that match the parameter rule; a missing or invalid value drops the message (debug line). Only the listed `fields` travel, then §5.3 applies.
- **Tenant:** the event's explicit `tenantId` when present, else `currentTenant()` (listeners run synchronously in the emitter's async context, `src/core/events.ts`); when both exist they must be equal, or the message is dropped with a warning (RFC-0042 E1's rule, applied before 0.7). No tenant: only global templates are published.
- Names starting with `auth.`, `tenant.`, `webhooks.`, `oauth.`, `privacy.`, `settings.`, `backup.`, `mail.` or `realtime.` can't be listed (`realtime_event_not_bridgeable`).
- Until RFC-0006's outbox, the event bus is in-process and at most once (docs/17 §5); so is the bridge.

### 5.6 Model change hints (live tables; 0.1.x)

With `models: ['invoices', …]` and a framework that emits `<model>.created/updated/deleted` to add-ons:

- **`models.<table>`** (`modelChannel`, policy `viewAny`) gets `model.changed` with `{ table, action: 'changed' }`, **no id**, coalesced per `(tenant, table)` within `coalesceMs` (250). `viewAny` usually comes with a row filter (`filterFor`, `own` grants), so an id would reveal records the reader can't list (existence, volume, deletions). Clients re-list through the CRUD API, which applies the filter.
- `modelChannel(Model, { ids: 'per-recipient' })` adds `{ id, action }`, but each hint is checked per stream with the served policy's `view` on the record before delivery, within a per-stream budget (10 checks a second; over it, the stream gets an id-less hint instead).
- **`<table>.<id>`** (`recordChannel`, policy `view`) gets `{ table, id, action }`, coalesced per record.
- Never field values. On a framework without those events the setting is ignored with one boot note.

## 6. The notification broadcaster

The provider binds `NotificationBroadcasterToken` unless `notifications: false` (an app that binds its own broadcaster sets it: package providers are appended after the app's and the last binding wins, `src/devkit/app-patcher.ts`, `src/core/container.ts`). The framework's `broadcast` channel has already checked the payload and passes `{ id, type, channel, event, data, notifiable, tenantId }`.

- The broadcaster publishes to `(tenantId ?? '-', notifications.<type>.<id>)`. A notifiable key outside the §4.1 grammar (the framework allows types such as `App.Team` and any visible ASCII id up to 64 characters, `src/notifications/notifiable.ts`) throws `realtime_unroutable_notifiable`, naming the fix (a simpler notifiable type name); never a silent drop.
- **Authorization of `notifications.*` is built in and structural:** the subscription is accepted only when `NotifiableKey.type` equals config `notifiable` (default `users`) and `NotifiableKey.id === String(actor.id)`, compared from the key, not by splitting the name; bearer tokens also need `notifications.view`. A stream in a tenant also receives the same notifiable's tenant-less notifications (`'-'` key), since they are the user's own.
- Nobody else, an administrator included, receives another user's notifications; impersonation streams close on `auth.impersonation.stopped` (§4.5).

## 7. Backends, ordering and replay

### 7.1 Drivers

| Driver | For | Fan-out | Replay window |
|---|---|---|---|
| `memory` | one process that serves streams **and** is the only publisher (small single-node apps, tests) | in process | last 1,000 messages within 120 s |
| `database` (default whenever a database is configured, development included) | everything else | every serving process polls one table | 120 s |

- With `memory`, publishing from a process that serves no streams (a queue worker running the `broadcast` channel, the scheduler, `realtime:test`, an import job) throws `realtime_driver_single_process`, naming the `database` driver: messages would otherwise vanish silently, in development too (`node strut dev` and `queue:work` are separate processes).
- `REALTIME_DRIVER` chooses; an unknown name stops the boot (`realtime_invalid_config`).

### 7.2 The database driver

Migration `create_realtime_tables` (both `{ internal: true, global: true }`):

- **`realtime_messages`**: `seq` (auto-increment with no reuse: `AUTOINCREMENT` on SQLite, identity/auto-increment elsewhere, as the framework's `t.id()` emits), `tenant_key` string(64), `channel` string(200), `event` string(64), `kind` (`data` \| `control`), `sealed` text, `except_stream` string(32) nullable, `created_at`, `expires_at`; index on `expires_at`.
- **`realtime_meta`**: one row, the backend `epoch` (random, written by the migration and rewritten by `realtime:reset-epoch`).
- **Sealed payloads:** `sealed` is the JSON `{ data, actor }` encrypted with `EncrypterToken` under the purpose `realtime|<tenant_key>|<channel>|<event>`, so a row read raw, copied into a backup, or moved to another tenant key doesn't open. The table is internal: never served, and not part of the backup or privacy add-ons' exports (they export app and their own tables).
- **Polling:** each serving process reads `WHERE seq > :cursor ORDER BY seq LIMIT 500` every `pollMs` (500), and **keeps reading while a batch comes back full**. Control rows are dispatched first. Each process exports its lag (newest `seq` seen minus newest dispatched, and age) to the log once a minute, and when its lag exceeds the replay window it closes its streams with `realtime.reset`.
- **Commit order is not `seq` order.** The poller remembers holes for `gapWaitMs` (2,000) and re-reads them; at most 1,000 holes are tracked (beyond that the oldest are given up). A message committed inside the wait is delivered late; clients de-duplicate by id and nothing relies on cross-message order.
- **A sequence that goes backwards** (`max(seq) < cursor`: a truncated or recreated table) is treated as a new epoch: cursors move, clients get `realtime.reset`.
- Writes are one `INSERT` (inside a transaction only through `afterCommit`). `realtime:prune` deletes expired rows in batches of 1,000 every minute (scheduled by the provider, on one server through the scheduler lock).
- Load and when to move to the 0.2 drivers: the README gives the arithmetic (one indexed range read per serving process per poll).

### 7.3 Reconnect and replay

- A **cursor** is `<epoch>.<seq>.<mac>`, where `mac` is an HMAC (`KeyringToken.derive('realtime.cursor')`) over epoch, seq, the stream's actor id, credential id and tenant. It arrives in `ready` and as each message's `id`. On reconnect it is read from `Last-Event-ID` (the browser's own reconnects) or `lastEventId` (the client's reopen, §9; the header wins when both are present), pattern `^[0-9a-z]{1,16}\.[0-9]{1,19}\.[0-9A-Za-z_-]{22}$`.
- A cursor that fails the MAC, belongs to another actor, credential or tenant, or comes from another epoch is **ignored**: the stream starts at the head (with `realtime.reset` if the client had one). So a forged `<epoch>.0` can't replay history, in particular messages from before the actor was granted a channel.
- A valid cursor replays, after re-authorization, messages with a larger `seq` **for this stream's tenant and granted channels**, within the window, up to 500; otherwise `realtime.reset`.

## 8. Limits and backpressure

All concurrent-stream caps are **per process** in 0.1 (shared caps need shared state; 0.2).

| Limit | Default | Over it |
|---|---|---|
| streams per process (`maxStreams`) | 500 (the server accepts 1,024 connections by default, `src/runtime/server-limits.ts`; leave room for requests) | `503 realtime_unavailable` + `Retry-After` |
| streams per tenant per process | 25 % of `maxStreams` (125) | `429 realtime_too_many_streams` |
| anonymous streams (global `public` channels only) per process | 10 % of `maxStreams`, 5 per address | `429 realtime_too_many_streams` |
| streams per user per process | 6 | the oldest gets `realtime.closed { reason: 'replaced' }` |
| streams per client address (`ipBucket`, RFC-0042 X1) | 50, **only when** the framework's `trustProxy` is set or `limits.perAddress` is set explicitly (behind a proxy without `trustProxy` every client has the proxy's address; boot warns) | `429 realtime_too_many_streams` |
| unknown client address (`clientAddress` undefined) | refused for anonymous streams; allowed for signed-in ones (other caps apply) | `403 realtime_address_unknown` |
| connection attempts per user | 30 a minute (fixed-window counter in `RateLimitStoreToken`) | `429 realtime_rate_limited` + `Retry-After` |
| channels per stream | 50 | `400 realtime_invalid_query` |
| message size | 16 KiB | `realtime_payload_refused` |
| per-stream queue | 256 messages or 256 KiB | the stream is closed; the client reconnects and replays or resets |
| queued bytes per process | 64 MiB | the largest queues are closed first |
| publishes per tenant | 100 a second (fixed-window counter; a database-backed store costs one write per `emit`) | `emit` rejects with retryable `realtime_rate_limited`; the bridge drops and counts; control messages exempt |
| stream lifetime | min(900 s ± 10 %, session/token deadlines) | `realtime.reconnect` |

- **A slow client is disconnected, never buffered without bound:** the serve adapter stops pulling the response stream when the socket doesn't drain (`src/runtime/serve.ts`), the queue fills, the stream closes.
- Counters without a shared rate-limit store are per process; boot warns.
- **Shutdown:** on 0.5.9 the server closes before providers shut down (`server.close()` then `app.shutdown()`), and `close()` waits up to 8 s for in-flight responses, then cuts them. So without RT-4 every deploy waits the full grace period and clients see a cut socket, not `realtime.closed`; they still reconnect with the jittered `retry:` and the client's backoff. RT-4 (a "server closing" signal before the drain) lets the provider end streams politely with `realtime.closed { reason: 'shutdown' }`; it is a 0.1 prerequisite for the R4 shutdown gate.
- HTTP/1.1 browsers allow about six connections per origin *(unverified, MDN as remembered)*: one stream per tab, and the README recommends HTTP/2 at the proxy.

## 9. The browser client (`@strutvane/realtime/client`)

```ts
export interface RealtimeClient {
  subscribe(channel: string, listener: (message: { readonly id: string; readonly event: string; readonly data: unknown }) => void): () => void
  onReset(listener: () => void): () => void      // missed messages: re-fetch
  readonly streamId: string | undefined           // send as X-Realtime-Stream on your own writes (except())
  close(): void
}
export function connect(options?: {
  readonly url?: string                           // default: '<api prefix>/_realtime/stream'
  readonly token?: () => string | Promise<string> // bearer auth: fetch streaming with an Authorization header
}): RealtimeClient
```

- Cookie sessions use `EventSource` (same origin); bearer tokens use `fetch` with a streaming body and the `Authorization` header, never a query parameter.
- **Changing subscriptions reopens the stream** after a 50 ms debounce, passing the last cursor as `lastEventId` (a new `EventSource` can't set `Last-Event-ID`; only the browser's own reconnects send it). Open question 3 weighs a subscription endpoint instead.
- Reconnects use the server's `retry` plus exponential backoff with full jitter (1 s → 30 s); after `403`, `realtime.closed { replaced | limit }` or a non-200 answer the client **stops until the tab becomes visible or focused again**, so seven tabs can't evict each other in a loop; while the page is hidden it doesn't reconnect at all (§4.4).
- Listeners get `JSON.parse` output, frozen; nothing is evaluated. Zero dependencies, ESM, its own `exports` subpath.

## 10. Config, `.env`, installer and commands

```ts
// config/realtime.ts (key `realtime` in config/index.ts; plain data plus env reads; unknown keys stop the boot)
export default defineConfig((env) => ({
  driver: env.string('REALTIME_DRIVER', 'database'),     // 'memory' | 'database'
  notifications: true,                                   // bind NotificationBroadcasterToken
  notifiable: 'users',
  bridge: false, events: {},                             // §5.5
  models: [],                                            // §5.6
  limits: { maxStreams: 500, perUser: 6, perTenantShare: 0.25, anonymousShare: 0.1, perAddress: undefined,
            channelsPerStream: 50, maxMessageBytes: 16_384, queueMessages: 256, queueBytes: 262_144,
            processQueuedBytes: 67_108_864, publishPerTenantPerSecond: 100, connectsPerUserPerMinute: 30 },
  maxStreamSeconds: 900, heartbeatSeconds: 25, authorizeTimeoutMs: 2_000, maxPollOutageSeconds: 30,
  replay: { seconds: 120, maxMessages: 1_000 },
  database: { pollMs: 500, gapWaitMs: 2_000 },
  coalesceMs: 250,
}))
```

- `.env` / `.env.example`: `REALTIME_DRIVER=database` (or `memory`, as the installer chose). No secrets; trusted origins come from the framework's `csrf.origins`.
- `node strut install:realtime [--driver memory|database]`: writes `config/realtime.ts` and `app/channels.ts` (empty `defineChannels({})` with a commented example), never overwriting; with the database driver, writes `create_realtime_tables` (a fixed name; refuses when an app table already uses one of the names); adds `.env` keys (existing values kept; `.env.example` gets names and comments); lists `RealtimeServiceProvider` in `bootstrap/providers.ts` and `realtime` in `config/index.ts` through the devkit's `AppPatcher`. Idempotent and order-independent; uninstall keeps files, migrations and tables. `app/channels.ts` is imported from the app root at boot; a file that fails to load stops the boot (fail closed).
- Commands (through `ctx.out`, never `console`): `realtime:channels`; `realtime:prune`; `realtime:test <channel> [--tenant=<id>]`; `realtime:reset-epoch`.

## 11. How it connects (only the six allowed connections)

| # | Mechanism | Use |
|---|---|---|
| 1 | Contracts | `Actor`, `Problem`, `ResourceRef`, `Decision` (`/contracts`); `NotificationBroadcast`, `NotificationBroadcaster`, `NotificationData` (framework root exports) |
| 2 | Container tokens | **Provided:** `NotificationBroadcasterToken` (a framework token; the framework's `broadcast` channel consumes it). **Consumed:** `EventBusToken`, `PermissionProviderToken` (through `can`), `ModelCatalogToken`, `DatabaseConnectionToken` (`afterCommit`), `EncrypterToken`, `KeyringToken`, `RateLimitStoreToken`, `SessionCookieToken`, `LoggerToken`, `ClockToken`. `RealtimeToken` is app-facing API, not a connection: no add-on may consume it until a broadcasting capability exists in `/contracts` + `/core` |
| 3 | Hooks | none, beyond `errors.register` |
| 4 | Domain events | **Consumed:** app events listed in `events` (with `bridge: true`); `<model>.created/updated/deleted` (framework#91); auth's eleven events of §4.5. **Emitted:** none |
| 5 | package.json contributions | `strutvane.installer`, `strutvane.commands` |
| 6 | HTTP + manifest | the SSE stream and its frozen protocol v1 (§5.1). No manifest member in 0.1 (RT-3) |

Dependencies: `@strutvane/framework` as peer + dev only; no other add-on imported. **docs/17 rows in this PR** (marked *planned, RFC-0043 Draft*): §3 `NotificationBroadcaster`, the realtime use of `ModelCatalog`, `RateLimitStore`, `DatabaseConnectionToken`, `Encrypter`, `Keyring`; §5 the consumed auth and model events; §6 `realtime | framework`, `realtime | auth`, `realtime | ui`; §7 a scenario row.

**Overlap (decided here):** notification-channels' `web-push` reaches a closed browser; this package reaches an open tab. webhooks delivers signed events to servers a team registers; this package delivers hints to signed-in browsers. None imports another.

## 12. Threat model and security defaults

| Threat | Mitigation | Tested by |
|---|---|---|
| **Subscribing without authorization** | undeclared denied; exactly one of `authorize` / `members` / `public`; only `true` allows; a `Decision` is unwrapped to `allowed === true` (a truthy object never allows); `resource` typed `ResourceRef` (a bare id doesn't compile); re-authorized on reconnect | `channels.test.ts`, type tests, attack suite |
| **List hints revealing rows outside the reader's filter** | `models.<table>` carries no id by default; per-recipient `view` checks when ids are opted in; reserved channels can't be targeted by `to()` or the bridge | `models.test.ts` (a reader with an `own` grant sees no foreign ids) |
| **Tenant grants opening global channels** | global channels authorized in platform scope; record/model helpers can't be global; `global()` required to publish | `global.test.ts` (a tenant member holding the permission as a tenant role is denied) |
| **Cross-tenant leakage** (a client naming a tenant, a publisher in the wrong tenant, the bridge trusting an emitter, replay across tenants) | server-chosen tenant; publishing outside a tenant refused; bridge tenant = explicit id or current tenant, equal when both; replay filtered by tenant; cursor MAC binds tenant | `tenancy.test.ts` on SQLite and PGlite (non-owner role), identical channel names in two tenants |
| **Payloads at rest across tenants** | sealed per tenant, channel and event; internal table excluded from exports | `sealing.test.ts` (a row moved to another tenant key doesn't open) |
| **A stream keeping an idle session alive, or outliving its credential** | passive route (RT-5); lifetime ≤ session idle/absolute deadline and token expiry; no reconnects while hidden | `lifetime.test.ts` |
| **Revoked access kept on an open stream** | eleven auth events, keyed correctly (`memberId` for membership changes); control messages exempt and first; polling outage closes streams | `revocation.test.ts` (two processes) |
| **Token abilities bypassed on built-in channels** | `realtime.subscribe` and `notifications.view` for bearer streams, through the provider's guard | `tokens.test.ts` (a narrowly scoped token) |
| **Case-folding collisions** | case-sensitive names, tuple routing, structural `notifications.*` match | `names.test.ts` (`users.AbC` vs `users.abc`) |
| **Enumerating records through channel names or timing** | identical denials; `ready` after the whole parallel phase | `channels.test.ts` |
| **Cross-site stream hijacking** | origin rule on any `Cookie` request unless `Authorization` authenticated it; framework trusted origins; no CORS; `HEAD` 405 | `origin.test.ts` (forged, missing, mismatched; custom cookie names) |
| **Spoofed control events** | `realtime.` events reserved; server-built envelope; control events carry no channel | `envelope.test.ts` (a notification whose `toBroadcast()` names `realtime.reset` is refused) |
| **Secrets or PII in payloads** | framework checks (one sensitive-key list); listed bridge fields; id-only hints; payloads never logged; URLs logged without queries | `payload.test.ts`, `logging.test.ts` |
| **Credentials in URLs** | `token` / `access_token` refused; bearer in a header | `stream.test.ts` |
| **Memory exhaustion and slot exhaustion** | per-stream and per-process queue budgets; per-tenant share; anonymous pool; unknown-address refusal for anonymous streams | `backpressure.test.ts`, soak (R4) |
| **Authorization amplification** (50 channels × record loads per connect) | parallelism 8, a 5 s total deadline, aborts propagated; connect counter per user | `limits.test.ts` |
| **Reconnect loops and storms** | `403` for nothing granted; client stops on `replaced`/`limit` until visible; lifetime jitter; jittered `retry` | `client.test.ts` |
| **Publish floods** | per-tenant counter; coalescing; bridge drops and counts | `rate-limit.test.ts` |
| **Replay abuse** | HMAC cursor bound to actor, credential, tenant, epoch; window and count caps | `replay.test.ts` (property test over random and foreign cursors) |
| **Sequence regression and backlog** (database driver) | no-reuse auto-increment; epoch row; regression detection; read until a short batch; lag-based reset | `database-driver.test.ts` (five engines, concurrent writers committing out of order) |
| **Stream-format injection** | event names pattern-checked; data is one line of `JSON.stringify`; ids generated | `format.test.ts`, fuzzing |
| **`except` misuse** | header pattern-checked; applied only for the same actor | `publisher.test.ts` |

### 12.1 Fuzzing and real engines

- Fuzzed (fast-check, ≥ 10,000 runs in CI, a corpus checked in): channel-name and declaration parsing, the query parser, the cursor parser (`Last-Event-ID` and `lastEventId`), the client's SSE line parser (arbitrary chunk boundaries, CR/LF/CRLF, BOM, long lines), and the payload wrapper.
- The database driver runs against real SQLite, PGlite, PostgreSQL, MySQL 8.4 and MariaDB, including two processes on one database.
- End to end: a real `serve()` server and HTTP client; browsers through the skeleton's Playwright suite (one Chromium run per CI job); a test that no middleware buffers the stream body.

## 13. Framework seams

### 13.1 Reused

| Seam | Where | Used for |
|---|---|---|
| `NotificationBroadcasterToken`, `checkNotificationData`, `NotificationData` | framework 0.5.9 root | §5.3, §6 |
| `Connection.afterCommit`, `EncrypterToken`, `KeyringToken`, `SessionCookieToken`, `RateLimitStoreToken`, `EventBusToken`, `ClockToken`, `exactOrigin`, `csrf.origins` | 0.5.9 | §5–§8 |
| streaming `serve` with backpressure and abort on disconnect; the request timeout bounding only the headers | 0.5.9 | §5.1 |
| `ModelCatalogToken` | RFC-0029 G (framework#76, 0.6.0) | `recordChannel`, `modelChannel` |
| **E1** events carry the current tenant | RFC-0042 §10.1 | the bridge (§5.5); before 0.7 the bridge applies the same rule itself |
| **T1** `tenantContext()` | RFC-0042 §3 | refusing tenant publishes in `'none'`. Before 0.7, `currentTenant() === undefined` in a tenancy app counts as `'none'` (T1 itself can't be copied: it reads ORM internals) |
| **X1** `ipBucket` | RFC-0042 §12 | per-address cap; before 0.7 a time-boxed copy with a parity test (the RFC-0029 §4.4 rule) |
| `<model>.*` events for add-ons | framework#91 (PR framework#105, 0.6.0) | §5.6 |

### 13.2 Needed (proposed for RFC-0042's later batch, §13 there)

| # | Need | Direction | Rules it must keep | When |
|---|---|---|---|---|
| RT-4 | **A "server closing" signal** before the drain (today `server.close()` runs before `app.shutdown()`, and open streams hold the 8 s grace) | an `app.onServerClosing(fn)` (or a provider `serverClosing()` step) awaited before `RunningServer.close()` begins its grace period | bounded (part of the grace period); a failing handler doesn't stop shutdown | **0.1 prerequisite** (R4); degraded behaviour documented in §8 until then |
| RT-5 | **Passive long-lived routes, with credential deadlines** | a route option (`passive: true`) the auth hook honours by authenticating without refreshing the session; the request context exposes the session's idle and absolute deadlines (or a token's expiry) | never trusted from the client; a passive request can't extend any credential | **0.1 prerequisite**; until then realtime refuses to boot with auth's idle timeout on |
| RT-6 | **Two exports** | `checkNotificationLinks` (internal at `src/notifications/links.ts`) and, if not already public, the served-policy evaluation helper add-ons use with `ModelCatalogToken` | exported as they are, with type tests | 0.1 (or time-boxed copies with parity tests, deleted on adoption) |
| RT-1 | **A pub/sub driver registry** so `@strutvane/redis` can provide a backend without realtime importing it | `PubSubDriverRegistryToken`, shaped like `CacheDriverRegistryToken`; docs/17 §3 row | messages carry their tenant key; drivers never authorize; unknown names stop the boot | realtime 0.2 |
| RT-2 | **WebSocket upgrades on the app's port** | an `upgrade` registration on `serve()` (today only the dev UI attaches, via `prepare(server)`) with mandatory `Origin` checks, frame caps and the connection limit | the auth hook runs on the upgrade request | not needed for 0.2 (separate process, open question 2) |
| RT-3 | **ui learns that a stream exists** | an optional manifest member (`realtime: { stream, protocol: 1 }`) served when a provider binds an endpoint token; ui speaks protocol v1 itself | served to signed-in actors only; ui still re-reads records through the API | own RFC with ui (amends the manifest, RFC-0016) |

None adds a connection type; RT-1 and RT-3 each add one docs/17 row through mechanisms 2 and 6.

## 14. Dependencies

| Package | Version | License | Use | Source and date |
|---|---|---|---|---|
| `@strutvane/framework` | `^0.6.0` peer + dev (with RT-4/5/6: the framework release that ships them; widened to `^0.6.0 \|\| ^0.7.0` per RFC-0042 §15 when applicable) | MIT | everything | — |

0.1 has no other runtime dependency: SSE is plain HTTP through the framework's `serve` on `node:http`. For 0.2, `ws` 8.23.4 (MIT; npm registry `npm view ws`, read 2026-12-29, last modified 2026-12-18, no install scripts; its optional native peers `bufferutil` and `utf-8-validate` would not be installed under the synced `.npmrc`) is the expected WebSocket server. The SSE format is the WHATWG HTML Living Standard §9.2 *(as remembered, unverified on 2026-12-29)*; the tests pin the parts used.

## 15. Failure scenarios

| Scenario | Behaviour |
|---|---|
| Database down (database driver) | `emit` rejects with retryable `realtime_unavailable`; pollers back off (0.5 s → 10 s); after `maxPollOutageSeconds` streams are closed (fail closed for revocation); on recovery cursors outside the window get `realtime.reset` |
| Tables missing | boot warns; the endpoint answers `503 realtime_unavailable`; `emit` rejects |
| No auth | `can` denies (no `PermissionProvider`), so only `members` (needs an actor), global `public` and custom rules work; revocation falls back to lifetimes |
| `ModelCatalogToken` missing (framework < 0.6) or RT-6 not shipped | record and model helpers off, with a boot warning (error in `local`) |
| An `authorize` that throws or hangs | denied at `authorizeTimeoutMs`, aborted; logged with the declaration pattern only |
| A process crashes | its streams drop; clients reconnect elsewhere and replay from the window |
| Client offline beyond the window | `realtime.reset`; the app re-fetches |
| A burst of model changes | coalesced; over the counter, hints dropped and repaired on reset |
| Poller falls behind | read-until-short batches; lag logged; reset beyond the window |
| `APP_KEY` rotated | sealed rows open with `APP_PREVIOUS_KEYS`; rows expire within minutes anyway |

## 16. Test plan

- **Unit and type tests:** names and declarations; ambiguity and reserved refusals; `defineChannels` param types (`params.missing` fails to compile); `can` typing; payload wrapping; publisher rules; client backoff and visibility.
- **Attack suite (R3):** every row of §12 against a real server.
- **Real engines:** the database driver on five engines; two processes for fan-out, revocation, gaps, regression.
- **Tenancy:** PGlite with RLS and a non-owner role; SQLite with ORM scoping.
- **Soak (R4):** 2,000 streams on one process for 10 minutes at 50 messages a second with 5 % slow readers: RSS and handles flat, no unhandled rejections; a deploy-style shutdown with RT-4.
- **Integration (R6):** installs alone and with auth, ui and notification-channels in any order, identical results; the framework's `broadcast` channel end to end (a notification reaches its notifiable's stream and no one else's).
- **Health (R9):** a readiness check reports poller lag.
- Coverage 90/90/85/90; the gate three times in a row.

## 17. Errors (RFC-0003; catalog `realtime.*`, registered with `app.addMessages`)

| Code | Status | Retryable | When |
|---|---|---|---|
| `realtime_invalid_query` | 400 | no | bad channel list, cursor, unknown or credential parameters |
| `realtime_origin_refused` | 403 | no | §5.2 |
| `realtime_tenant_required` | 403 / thrown | no | §4.3 |
| `realtime_no_channels` | 403 | no | nothing granted |
| `realtime_address_unknown` | 403 | no | anonymous stream without a client address |
| `realtime_too_many_streams` | 429 | yes | per-tenant, anonymous or per-address caps |
| `realtime_rate_limited` | 429 / thrown | yes | connection or publish counters |
| `realtime_unavailable` | 503 / thrown | yes | process cap, backend down, tables missing |
| `realtime_payload_refused`, `realtime_reserved_event`, `realtime_unknown_channel`, `realtime_unroutable_notifiable`, `realtime_driver_single_process`, `realtime_not_installed` | thrown (app code) | no | §5.3, §4.1, §5.4, §6, §7.1 |
| `realtime_invalid_config`, `realtime_invalid_channel`, `realtime_reserved_channel`, `realtime_ambiguous_channel`, `realtime_event_not_bridgeable` | boot | no | §4, §5.5, §7.1 |

Messages say how to fix the problem and never echo input.

## 18. Alternatives considered

| Alternative | Pro | Con | Verdict |
|---|---|---|---|
| WebSockets in 0.1 | two-way; the Laravel shape | an upgrade seam or a second process; a frame parser; Origin-only CSRF protection | rejected for 0.1 (open question 1) |
| The Pusher protocol (Echo, `pusher-js`) | existing clients | HMAC channel-auth tokens from a second endpoint; its own naming and app keys | deferred to the 0.2 RFC (open question 2) |
| Long polling | works everywhere | a request per burst | rejected |
| Records in model events | no re-fetch | bypasses field rules and row filters | rejected |
| Ids on list hints by default | finer client updates | reveals rows outside `viewAny`'s row filter | rejected; opt-in with per-recipient checks |
| Authorization per message | instant revocation | a policy call per message per stream | rejected: per stream, lifetimes, revocation events, optional `recheckSeconds` |
| Client-chosen tenant in names | explicit | one forgotten check exposes a tenant | rejected |
| Plain-text payloads in the table | simpler | every tenant's recent payloads readable in one table and its backups | rejected: sealed per tenant |
| Unsigned cursors | simpler | replays history from before a grant | rejected: HMAC cursors |
| Redis-only backend | fast | hard dependency; can't import `@strutvane/redis` | rejected for 0.1; RT-1 |
| PostgreSQL `LISTEN/NOTIFY` in 0.1 | instant | PostgreSQL only; a dedicated connection outside the pool; payload limit 8,000 bytes *(PostgreSQL docs, unverified on 2026-12-29)* | 0.2 |
| A hosted service only | nothing to run | a third party sees every payload; still needs our authorization | later, optional |
| A subscription endpoint instead of reopening | no reconnect on change | cross-process subscription state; CSRF and stream binding | open question 3 |
| An origin list of the package's own | independent | drifts from `csrf.origins` | rejected: reuse |
| A secret-key list of the package's own | explicit | drifts from the framework's matcher | rejected: one list |

## 19. Open questions (each with a recommended answer)

1. **SSE as the only 0.1 transport?** *Recommended:* yes: no new protocol parser, works through `serve`, proxies and HTTP/2, reuses the session and the auth hook, one GET endpoint.
2. **0.2 WebSockets: our own protocol or Pusher's (like Reverb)?** *Recommended:* our own minimal JSON protocol over `ws` in a separate process (`node strut realtime:serve`) with authorization through `app/channels.ts`; a Pusher adapter only on demand (its HMAC channel auth would be a second authorization path).
3. **Reopen on subscription changes, or a subscription endpoint?** *Recommended:* reopen with a 50 ms debounce and the signed cursor in 0.1; revisit with WebSockets.
4. **Default driver?** *Recommended:* `database` whenever a database is configured, development included (`memory` refuses cross-process publishing).
5. **`maxStreamSeconds`?** *Recommended:* 900 s ± 10 %, plus the credential deadlines and revocation events.
6. **Model hints before framework#91 ships?** *Recommended:* ship the code behind detection, so live tables start working when the framework release lands.
7. **Public channels?** *Recommended:* only global and explicit (`public: true` + `scope: 'global'`); tenant-wide "anyone in the team" is `members: true`.
8. **Bridge fields: allow-list or whole payloads?** *Recommended:* allow-list required.
9. **Ship the bridge in 0.1 on by default?** *Recommended:* ship it behind `bridge: false` in 0.1 (the plan's realtime budget is tight, docs/21), switch the default after the first app feedback.
10. **RT-4 and RT-5 as hard prerequisites?** *Recommended:* yes. Without RT-5 the stream defeats auth's idle timeout (a security control); without RT-4 the R4 shutdown gate can't pass. Both are small, and the framework minor that carries RFC-0042 batch 1 can carry them.

## 20. Phasing

| Version | Content | Depends on |
|---|---|---|
| **0.1** | SSE, channels, publishing, notification broadcaster, `memory` and `database` drivers, signed replay, limits, revocation, client, installer; bridge behind a flag | framework 0.6.0 (`ModelCatalogToken`) + RT-4, RT-5, RT-6 (with RFC-0042 batch 1); auth honouring RT-5 |
| 0.1.x | model hints switch on when framework#91 is published; bridge on by default | framework 0.6.0 |
| **0.2** | WebSockets (`realtime:serve`), presence, client events (off by default), Redis and `LISTEN/NOTIFY` drivers, shared stream caps, one stream per browser | RT-1; its own RFC |
| 0.3 | ui live tables and bell; hosted drivers; observability spans | RT-3 (with ui); RFC-0042 N1 |

## Review log

- **2026-12-29:** draft written against framework `c9af499` (0.5.9) and auth `103703d`; library facts from the npm registry on 2026-12-29.
- **2026-12-29, architecture review** (architecture-reviewer agent; "approve with changes", 3 blockers). Folded in:
  - **B1 revocation:** `tenant.member.changed` keyed on `memberId` (the draft keyed on the acting admin); `auth.session.revoked` has no session id, so it closes all of the user's streams; added `auth.token.revoked`, `auth.impersonation.stopped`, `auth.password.changed`, `auth.role.assigned`, `tenant.switched`; the E1 CLI note for RFC-0042.
  - **B2 served policy:** `recordChannel` / `modelChannel` evaluate the served policy from `ModelCatalogToken` the way the controller does; the evaluation helper's export is RT-6; helpers off until it exists.
  - **B3 reopen:** a new `EventSource` can't send `Last-Event-ID`; added the `lastEventId` parameter.
  - **Should-fix:** `checkNotificationLinks` is internal (RT-6); `JsonObject` replaced by `NotificationData`; header no longer claims "no framework change"; the package's own secret list dropped in favour of `checkNotificationData`'s; RT-4 answered from the code (server closes before providers) and made a prerequisite; the `requestTimeout(0)` claim removed (the timeout only bounds headers); provider binding order corrected (`notifications: false`); `emit` inside transactions specified; the memory driver refuses cross-process publishing; the bridge's tenant uses the current tenant before 0.7; fixed-window counters, per-process caps, the per-address cap tied to `trustProxy`; an error table; trusted origins reused (and `env.list` removed); protocol v1 frozen for ui; tenant-less notifications reach the notifiable's stream.
  - **Nits:** token and contract names in §11; the API prefix read from the router; `app/channels.ts` loading and `boot()` resolution; `ws` moved out of the 0.1 table; a lag health check; the bridge behind a flag (scope).
- **2026-12-29, security review** (security-reviewer agent; 0 critical, 4 high, 10 medium, 8 low). Folded in:
  - **H1** list hints without ids by default, per-recipient checks when opted in, reserved channels untargetable; **H2** global channels authorized in platform scope, `global()` to publish, helpers can't be global; **H3** passive route and credential deadlines (RT-5), visible-page reconnects; **H4** the full event list, control-message priority, fail closed on polling outages, `recheckSeconds`.
  - **Medium:** bearer abilities (`realtime.subscribe`, `notifications.view`); `can` typed with `ResourceRef` and `allowed === true`; case-sensitive grammar, structural notification matching, tuple routing; origin rule on any `Cookie`, before limits, `HEAD` 405, framework origins; sealed payloads at rest; the frozen envelope and reserved `realtime.` events; authorization concurrency, deadline and aborts, `403` for nothing granted, client stop on `replaced`, lifetime jitter; process-wide queue budget, per-tenant share below `maxStreams`, anonymous pool, unknown-address rule; no-reuse `seq`, epoch row, regression detection, gap cap, read-until-short, lag reset; bridge tenant checks and more non-bridgeable prefixes.
  - **Low:** HMAC cursors; `lastEventId`; parallel authorization before `ready`; abort and slot release; URLs logged without queries, `X-Realtime-Stream` pattern and same-actor rule; one sensitive-key list and the signed-URL warning; `Cache-Control: private, no-store, no-transform`; `public` split into `members` and global `public`.
