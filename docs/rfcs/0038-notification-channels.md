# RFC-0038: `@strutvane/notification-channels` 0.1, Slack, Teams, SMS and web push channels with a preference centre

- **Status:** Draft
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/notification-channels` only (repo vishwajit-vm/strutvane-notification-channels, branch `feat/notification-channels-0.1`). No framework change; the framework gaps it found are listed in §11.
- **Blueprint:** hub package checklist item 37, phase 6 ("SMS, Slack, Teams, web push, WhatsApp and a preference centre"), `docs/18-v2-blueprint.md`.
- **Related:** framework `docs/notifications.md` (channels, `NotificationChannelRegistryToken`, queued notifications), ADR-0007 (tenancy and RLS), ADR-0022 (logging), RFC-0003 (problem codes and catalogs), RFC-0016 (admin screens from the manifest), RFC-0029 (extension points), integration map §2–3.

All claims about framework code were read on 2026-12-28 from framework `origin/main` f6b42e0 and checked against the published `@strutvane/framework` 0.5.8 (`dist/*.d.mts`). Third-party facts carry the date they were read and their source; anything not read from a primary source is marked *(unverified)*.

## 1. Summary

Laravel's notification channels beyond mail, plus a preference centre, for Strutvane's notifications. An app keeps writing notifications the framework way, and gains four channels and per-user choices:

```ts
import { Notification } from '@strutvane/framework'
import { SlackMessage, SmsMessage, TeamsMessage, WebPushMessage } from '@strutvane/notification-channels'

export class InvoicePaid extends Notification<{ invoiceId: string; amount: string }> {
  static override readonly type = 'invoice-paid'
  static override readonly queue = { queue: 'notifications' }
  override via(): readonly string[] { return ['database', 'slack', 'sms', 'web-push'] }
  toSlack() { return new SlackMessage().text(`Invoice paid: ${this.data.amount}`).header('Invoice paid').section(`*${this.data.amount}* received.`) }
  toTeams() { return new TeamsMessage().title('Invoice paid').text(`${this.data.amount} received.`) }
  toSms() { return new SmsMessage(`Invoice paid: ${this.data.amount}`) }
  toWebPush() { return new WebPushMessage('Invoice paid').body(`${this.data.amount} received.`).url('/invoices') }
}
```

```text
node strut install:notification-channels     # config, migrations, .env keys, provider
node strut notification-channels:vapid       # prints a VAPID key pair for .env
node strut notification-channels:test slack --to=https://hooks.slack.com/services/…
```

```text
GET  /api/_notification-channels/preferences        → my matrix: every type × channel, effective state
PUT  /api/_notification-channels/preferences        → { preferences: [{ type, channel, enabled }] }
PUT  /api/_notification-channels/quiet-hours        → { start: '22:00', end: '07:00', timezone: 'Asia/Kolkata' }
POST /api/_notification-channels/push-subscriptions → the browser's PushSubscription (mine only)
```

Defaults that keep it safe: every outgoing URL goes through the framework's `safeFetch` (private, loopback, link-local and metadata ranges refused **after** DNS resolution, the checked address pinned, **no redirects**) and must also match the channel's host allow-list; secrets live only in `.env` (the installer writes names with empty values to `.env.example`); logs never carry a message body, a webhook path or a full phone number; a user can only ever read or change **their own** preferences and push subscriptions, in **their own** tenant; each channel has a rate limit.

## 2. Scope of 0.1

| In | How |
|---|---|
| `slack` channel: incoming webhooks, text + Block Kit | `SlackMessage` builder → `POST` JSON to the webhook (§4.2) |
| `teams` channel: Teams Workflows webhooks, Adaptive Cards | `TeamsMessage` builder → Adaptive Card 1.4 in a `message` envelope (§4.3) |
| `sms` channel through a provider interface | `SmsProvider`; drivers `log` (development) and `twilio` (REST, plain `fetch` through `safeFetch`, no SDK) (§4.4) |
| `web-push` channel (VAPID) | RFC 8030/8291/8292 implemented on `node:crypto` (no dependency); subscriptions stored per user (§4.5) |
| preference centre: per user, per notification type, per channel opt-in/out; quiet hours | two tables, a resolver checked by every channel of this package, a helper for the built-in channels (§5) |
| HTTP API for the signed-in user's preferences, quiet hours and push subscriptions | `app.addRoutes` under `/api/_notification-channels` in the `api` group (§6) |
| admin screen | one read-only `table-timeline` screen through the framework's screen registry (RFC-0016) (§7) |
| retries | transient failures retried in process with backoff; queued notifications ride the framework queue (§4.1, §11 gap 2) |
| per-channel rate limits | the framework's `RateLimitStoreToken` store (§4.1) |
| commands | `notification-channels:test`, `notification-channels:vapid` (§8) |
| installer | `node strut install:notification-channels` (§9) |

**Not in 0.1 (deferred to 0.2):**

- **WhatsApp.** The WhatsApp Business Platform (Cloud API) needs a Meta business account, a verified sender number and pre-approved message templates for business-initiated messages before a single message can be sent *(unverified: from Meta's public developer docs as remembered; to be re-read before 0.2)*. That onboarding can't be tested from CI and its template model differs from free-text SMS, so 0.1 ships the `SmsProvider` interface (a WhatsApp driver over Twilio's WhatsApp sender, or a Cloud API channel, fits it) and no WhatsApp channel.
- An editable preference **form** in the admin UI: RFC-0016 has only read-only screen types (`table-timeline`, `widget-grid`); §11 gap 5. Apps build the form on the JSON API (§6) until then.
- Slack's Web API (`chat.postMessage` with a bot token), Teams bots, SMS delivery receipts (status callbacks), inbound SMS, more SMS drivers (Vonage, MessageBird, AWS SNS), push topic/urgency per subscription, admin editing of other users' preferences.

## 3. Laravel and ecosystem equivalents

| Here | Laravel |
|---|---|
| `slack` channel, `SlackMessage` with blocks | `laravel/slack-notification-channel` (`SlackMessage`, Block Kit) |
| `teams` channel | community `laravel-notification-channels/microsoft-teams` |
| `sms` channel, `twilio` driver | `laravel/vonage-notification-channel`, `laravel-notification-channels/twilio` |
| `web-push` channel | `laravel-notification-channels/webpush` (`minishlink/web-push`) |
| preference centre | none in Laravel itself; apps hand-roll `via()` checks (or SaaS such as Knock / Novu) |

## 4. Channels

### 4.1 What every channel of this package does

`register()` of the provider calls `app.make(NotificationChannelRegistryToken).extend(name, factory)` for each enabled channel (`slack`, `teams`, `sms`, `web-push`). The framework then calls `send(notifiable, notification, delivery)`; each channel:

1. **checks preferences** (§5) for `delivery.notifiable` and `delivery.type`: an opt-out is `{ status: 'skipped', reason: 'opted_out' }`, quiet hours `quiet_hours` (or a deferral, §5.3). On-demand notifiables (`Notification.route(…)`) have no preferences and are always delivered.
2. **finds the route**: `routeNotificationFor(channel, notification)` or `routeNotificationFor<Channel>(notification)` on the notifiable, or the on-demand route. None → `{ status: 'skipped', reason: 'no_route' }` (the framework convention). Web push for a keyed notifiable reads the stored subscriptions instead (§4.5).
3. **renders the message** with the framework's `channelMessage(notification, channel, notifiable, ctx)` (`toSlack()`, `toTeams()`, `toSms()`, `toWebPush()`); a plain string is accepted and becomes a text message; anything else that isn't this package's message class is `nc_invalid_message`.
4. **takes a rate-limit token**: `max` sends per `perSeconds` per channel and tenant (and per route for SMS), counted in the framework's `RateLimitStoreToken` store, so it is shared by every process when that store is shared (database, Redis). Over the limit → a retryable `nc_rate_limited` error (a queued delivery is retried later; a direct send reports `failed`). Default `{ max: 60, perSeconds: 60 }`.
5. **sends** through one transport (`src/http/transport.ts`): the framework's `safeFetch` with `maxRedirects: 0`, a deadline (`http.timeoutMs`, default 10 s), a 64 KiB response cap, and up to `http.attempts` tries (default 3) for **transient** failures only: `429` (honouring `Retry-After` up to 30 s), `5xx`, timeouts and connection failures, with 0.5 s then 2 s backoff plus jitter. A `4xx` is permanent and never retried.
6. **reports**: `sent`, `skipped` with a reason, or throws a `ChannelDeliveryError` (`code`, `channel`, `retryable`, the provider's status code; never the response body or the URL).

**Queued notifications.** A notification class with `static queue` is enqueued by the framework one job per channel (`strutvane.notification.send`); the worker calls the same `send()`. A thrown error fails the job, so it is retried as often as the job allows. On framework 0.5.8 that job is defined without `tries`, i.e. **one try** (§11 gap 2): the in-process retries of step 5 are what retries a transient failure in 0.1.

### 4.2 Slack (incoming webhooks)

Read 2026-12-28 from Slack's "Sending messages using incoming webhooks" (docs.slack.dev): a webhook is a secret URL `https://hooks.slack.com/services/T…/B…/…` (GovSlack uses `slack-gov.com`), `POST` JSON with a required `text` and optional `blocks`; errors come as HTTP 400/403/404 with strings such as `invalid_payload`, `no_service`, `channel_is_archived`, `action_prohibited`. The limit of 50 blocks per message and a rate of about one message per second per webhook are *(unverified)*.

```ts
new SlackMessage()
  .text('Invoice paid')                    // the notification text (required; also the fallback)
  .header('Invoice paid')                  // header block (plain text, ≤ 150)
  .section('*12.00* received', { fields: ['Customer\nAcme', 'Due\nToday'] })   // mrkdwn
  .context('Sent by Billing')
  .divider()
  .button('View invoice', 'https://app.example.com/invoices/1')  // actions block, https only
```

- The route is the webhook URL (`routeNotificationForSlack()` returns it). It must be `https:`, have no credentials, no fragment, and its host must match `slack.hosts` (default `hooks.slack.com`, `hooks.slack-gov.com`); then `safeFetch` resolves it and refuses private ranges.
- Limits enforced before sending (`nc_invalid_message`): text ≤ 3,000 characters per block text, ≤ 40,000 for `text`, ≤ 50 blocks, ≤ 10 fields per section, ≤ 25 buttons, button URLs `https:` only (`http:` in local/testing), every string free of control characters other than `\n` and `\t`. The builder escapes `&`, `<`, `>` in text the app passes, so a value can't form `<!channel>` or a link (`.mrkdwn()` is the explicit escape hatch for trusted text).
- Responses: `200` is sent; `404 no_service`, `410 channel_is_archived` and `403` are permanent (`retryable: false`); `429`/`5xx` transient.

### 4.3 Microsoft Teams (Workflows webhooks)

Read 2026-12-28 from Microsoft Learn "Create an Incoming Webhook" (updated 2026-10-28): Office 365 connector webhooks were **retired in May 2026**; webhooks now come from the Teams **Workflows** app ("When a Teams webhook request is received"), which accepts Adaptive Card and MessageCard payloads; messages are limited to **28 KB**; more than four requests a second are throttled (429). The envelope is `{ "type": "message", "attachments": [{ "contentType": "application/vnd.microsoft.card.adaptive", "content": { AdaptiveCard } }] }`. The URL hosts (`*.logic.azure.com`, `*.api.powerplatform.com`) and the `202 Accepted` answer are *(unverified)*: they are the defaults of `teams.hosts` and any `2xx` counts as sent.

```ts
new TeamsMessage()
  .title('Invoice paid')                 // TextBlock, bolder, large
  .text('12.00 received from Acme.')      // TextBlock, wrap; Teams markdown subset
  .facts({ Customer: 'Acme', Due: 'Today' })  // FactSet
  .button('View invoice', 'https://app.example.com/invoices/1')  // Action.OpenUrl, https only
```

- Rendered as an Adaptive Card version 1.4 *(unverified: the highest version the Teams clients render as of 2026)*. Limits: ≤ 28,000 bytes of JSON (`nc_invalid_message` above it), ≤ 30 facts, ≤ 6 buttons, strings without control characters.
- `teams.hosts` (default `*.logic.azure.com`, `*.api.powerplatform.com`) restricts where cards go; the SSRF guard applies on top.

### 4.4 SMS (provider interface; `log` and `twilio` drivers)

```ts
export interface SmsProvider {
  readonly name: string
  /** Send one message; return the provider's message id. Throw a ChannelDeliveryError on failure. */
  send(message: { readonly to: string; readonly from: string | undefined; readonly body: string }, signal: AbortSignal): Promise<{ readonly id: string }>
}
app.make(SmsProvidersToken).extend('vonage', (context) => new VonageProvider(context))  // an app's own driver
```

- The route is a phone number in **E.164** (`+919812345678`: `+`, 8–15 digits, no leading zero); anything else is `nc_invalid_route` (permanent). `SmsMessage(body)` has a body of 1–1,600 characters (Twilio's documented limit, read 2026-12-28) without control characters except `\n`.
- **`log` driver** (the installer's default, `SMS_DRIVER=log`): delivers nothing. It logs the masked number (`+91******5678`), the body's length and segment count, and keeps the last 50 messages in memory (`app.make(SmsProvidersToken).outbox()`) for tests and for `notification-channels:test`, which prints them to the terminal. It refuses to run when `APP_ENV=production` unless `sms.allowLogInProduction` is `true` (a forgotten driver would silently drop every SMS).
- **`twilio` driver**: read 2026-12-28 from Twilio's Message resource docs: `POST https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/Messages.json`, HTTP Basic auth, `application/x-www-form-urlencoded` with `To`, `From` or `MessagingServiceSid`, and `Body` (≤ 1,600 characters). Success is a `2xx` with a JSON `sid`; the error body shape (`code`, `message`) is *(unverified)* and only the numeric `code` is kept. Credentials: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (or an API key pair `TWILIO_API_KEY` / `TWILIO_API_SECRET`), `SMS_FROM` or `TWILIO_MESSAGING_SERVICE_SID`. The account SID must match `^AC[0-9a-f]{32}$` (it is part of the URL path). The host is fixed (`api.twilio.com`), so only configuration chooses where the credentials go.
- Rate limit per channel **and per number** (default 5 per number per hour on top of the channel limit): an SMS flood to one person costs money and is abuse.

### 4.5 Web push (VAPID)

Implemented on `node:crypto` without a dependency (no install scripts, nothing to vet). Sources (IETF RFCs, read 2026-12-28 as published): RFC 8030 *Generic Event Delivery Using HTTP Push* (2016; `TTL`, `Urgency`, `Topic` headers, `201 Created`, `404`/`410` for gone subscriptions), RFC 8291 *Message Encryption for Web Push* (2017; ECDH P-256 + HKDF-SHA-256, `aes128gcm` content coding of RFC 8188, record size 4096), RFC 8292 *VAPID* (2017; an ES256 JWT with `aud` = the push service origin, `exp` ≤ 24 h, `sub` = `mailto:` or `https:` contact, sent as `Authorization: vapid t=<jwt>, k=<public key>`).

```ts
new WebPushMessage('Invoice paid')            // title (required, ≤ 120)
  .body('12.00 received')                     // ≤ 1,000
  .url('/invoices/1')                         // app path or https URL, opened on click by your service worker
  .icon('/icons/bell.png').tag('invoice-1').ttl(3600).urgency('normal')
```

- The payload is JSON `{ title, body, url, icon, tag, data }` that the app's service worker shows (`self.registration.showNotification`); encrypted payloads are ≤ 3,993 bytes of plaintext (RFC 8291 §4: a push message is one aes128gcm record of at most 4,096 octets, so 4,096 − 86 header − 16 tag − 1 padding delimiter; read 2026-12-28 from rfc-editor.org/rfc/rfc8291) — above that `nc_invalid_message`.
- **Subscriptions** (`notification_push_subscriptions`, §5.1) belong to one notifiable (the signed-in user who registered them) in one tenant. A keyed notifiable is sent to each of its subscriptions; an on-demand notifiable's route is one subscription object `{ endpoint, keys: { p256dh, auth } }`.
- **Endpoints are attacker-supplied URLs**, so each must be `https:`, ≤ 2,048 characters, match `webPush.hosts` (default: `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `web.push.apple.com`, `*.notify.windows.com` *(the host list is unverified; apps can extend it)*), and pass `safeFetch`'s private-range check after DNS resolution at every send. Registration checks the shape and the host list only, without a DNS lookup: an answer at registration says nothing about the address at send time (DNS rebinding), and an endpoint that resolves names for any signed-in user is a lookup oracle. The send-time check is the one that protects. Keys must decode to a 65-byte uncompressed P-256 point on the curve and a 16-byte auth secret.
- `404`/`410` from the push service deletes that subscription; `413` is permanent; `429`/`5xx` transient. A user has at most `webPush.maxSubscriptions` (default 10) subscriptions; the oldest is replaced.
- VAPID keys come from `.env` (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` as base64url, `VAPID_SUBJECT`); `node strut notification-channels:vapid` prints a fresh pair. A missing or malformed key pair with `web-push` enabled stops the boot (`nc_invalid_config`), naming the key.

## 5. Preference centre

### 5.1 Storage

Both tables are `{ internal: true }` (never served by the generated CRUD API) and get `t.tenant('<column>')` in tenancy apps, so the ORM scopes every query and PostgreSQL enables the ADR-0007 row-level-security policies.

**`notification_preferences`** (migration `create_notification_preferences_table`):

| Column | |
|---|---|
| `id` | `t.id()` |
| `tenant_id` | in tenancy apps |
| `notifiable_type`, `notifiable_id` | string(64) each: the framework's `NotifiableKey` (`users`, `42`) |
| `notification_type` | string(128): a framework notification type (`invoice-paid`) or `*` (every type) |
| `channel` | string(32): a channel name or `*` (every channel) |
| `enabled` | boolean |
| `created_at`, `updated_at` | |
| unique | `(tenant, notifiable_type, notifiable_id, notification_type, channel)` |

**`notification_quiet_hours`**: `id`, tenant, `notifiable_type`, `notifiable_id` (unique per tenant), `starts_at` and `ends_at` (`HH:MM`, string(5)), `timezone` (IANA, string(64)), timestamps.

**`notification_push_subscriptions`**: `id`, tenant, `notifiable_type`, `notifiable_id`, `endpoint_hash` (SHA-256 hex of the endpoint, unique per tenant: a long URL can't be indexed on MySQL), `endpoint` (text), `p256dh`, `auth` (string(128)), `last_used_at` (nullable), timestamps; index `(tenant, notifiable_type, notifiable_id)`.

The `auth` secret is stored as given: it only lets someone encrypt *to* the browser, not read anything; the endpoint is a bearer capability to push to that browser, so the API never returns it whole (`…` after the origin).

### 5.2 Resolution (decided)

`preferences().decide(key, type, channel, now)` returns `allow`, `skip` (`opted_out`), or `defer(until)` (quiet hours). Precedence, first match wins:

1. a **locked** type (`preferences.types.<type>.locked: true`, for security alerts and receipts) is always allowed, whatever the user chose;
2. the user's row for `(type, channel)`, then `(type, '*')`, then `('*', channel)`, then `('*', '*')`;
3. the type's default in config (`preferences.types.<type>.default`, default `true`), and `channels` there limits which channels a user may switch at all;
4. otherwise allowed (opt-out model).

A type not listed in `preferences.types` can still be opted out of by the user per channel (`*` rows), but the API only offers listed types (so the matrix never reveals types an app didn't choose to show). Rows are read once per delivery (one indexed query); a missing table is treated as "no choices" with one warning at boot, never as a failed send.

### 5.3 Quiet hours

Within the user's window (`22:00`–`07:00` in `Asia/Kolkata`; windows across midnight work; DST gaps resolved by `Intl`), non-urgent deliveries over this package's channels are:

- **deferred** (`preferences.quietHours: 'defer'`, the default) when the notifiable has a key and the framework queue is bound: the channel enqueues the same delivery through the framework's `NotificationQueueToken` with `delaySeconds` until the window ends (same notification id, type, data, tenant and locale, so the worker's redelivery is indistinguishable from a queued one) and reports `{ status: 'skipped', reason: 'deferred_quiet_hours' }`;
- **skipped** (`quiet_hours`) otherwise, or with `preferences.quietHours: 'skip'`.

Types listed in `preferences.urgentTypes`, and locked types, ignore quiet hours. The deferred job needs the notification type registered with the manager and a notifiable loader (`resolveNotifiablesUsing`), exactly like any queued notification; without them the delivery is skipped, never lost silently (it is logged with the reason).

### 5.4 Built-in channels (`mail`, `database`, `broadcast`)

The framework has no delivery hook a package can use to veto built-in channels (§11 gap 1). Apps opt in per notification class:

```ts
import { respectsPreferences } from '@strutvane/notification-channels'
class InvoicePaid extends Notification<…> {
  override shouldSend(notifiable: Notifiable, channel: string) { return respectsPreferences(notifiable, this, channel) }
}
```

`respectsPreferences` applies §5.2 (opt-outs and locks; quiet hours are not applied to built-ins: the bell should still fill). The README says plainly that without it, mail and the bell ignore the matrix.

## 6. HTTP API

Routes are added with `app.addRoutes(…, { prefix: '/api/_notification-channels', group: 'api' })`: the app's API middleware applies (CSRF on unsafe methods, `throttle:api`). The last segment starts with `_`, so it never meets a resource route. Every answer is `no-store` with the defensive headers the other add-ons use.

| Route | |
|---|---|
| `GET /preferences` | the matrix: `{ data: [{ type, label, channel, enabled, locked, source: 'user' \| 'default' \| 'locked' }], meta: { channels, types } }` for listed types × their channels |
| `PUT /preferences` | `{ preferences: [{ type, channel, enabled }] }`, ≤ 100 items; `type` a listed type or `*`, `channel` one the type allows or `*`; changing a locked type is the issue `locked` |
| `DELETE /preferences` | back to the defaults (deletes my rows) |
| `GET /preferences/changes` | my explicit choices, newest first, in `ListResult` shape (the screen's list endpoint, §7) |
| `GET /quiet-hours`, `PUT /quiet-hours`, `DELETE /quiet-hours` | `{ start: 'HH:MM', end: 'HH:MM', timezone }`; `start` ≠ `end`; the timezone must be a valid IANA name (`Intl.supportedValuesOf('timeZone')`) |
| `GET /push-subscriptions` | my subscriptions: `{ id, origin, createdAt, lastUsedAt }` (never the full endpoint or keys) |
| `POST /push-subscriptions` | the browser's `PushSubscription.toJSON()` (`endpoint`, `keys.p256dh`, `keys.auth`, optional `expirationTime`); idempotent by endpoint |
| `DELETE /push-subscriptions/{id}` | delete one of mine |
| `GET /web-push/key` | `{ publicKey }` (the VAPID public key, for `pushManager.subscribe`); 404 when web push is off |

- **Who:** a signed-in actor (401 `nc_unauthenticated`), in a tenant when tenancy is on (403 `nc_tenant_required`, checked before anything else). The subject is **always the actor**: `{ type: preferences.notifiable (default 'users'), id: actor.id }`. There is no way to name another user, so there is nothing to enumerate; another user's subscription id, a missing one and a malformed one are the same `404 nc_not_found`.
- **Ownership is not policy-optional:** managing one's own preferences needs no policy (it is the point of a preference centre), but nothing in 0.1 reads or changes anyone else's. An app that wants to restrict the centre (for example to verified users) sets `preferences.permission`: then `PermissionProvider.can(actor, permission)` must say yes (403 otherwise; deny when no provider is bound).
- **A push subscription already registered by someone else** (same endpoint, another user, same tenant) is **re-assigned to the caller**, and its keys replaced (decided). Refusing it with a `409` would tell the caller that the endpoint belongs to someone, and the endpoint is a capability only the browser holds: whoever presents it *is* that browser (two accounts signing in on one device is the normal case). Re-assigning gives an attacker nothing they don't already hold, and the answer is the same `201` either way.
- **Strict parsing:** exact key lists per body (unknown keys, `__proto__`, `tenant_id`, `notifiable_id` are the issue `unknown_key`), unknown or repeated query parameters are `400 nc_invalid_query`, values reach SQL only as bound parameters.
- **Problems** are RFC 9457 with lowercase `snake_case` codes from one catalog (`src/errors.ts`): `nc_unauthenticated` 401, `nc_forbidden` 403, `nc_tenant_required` 403, `nc_not_found` 404, `nc_invalid_query` 400, `nc_validation_failed` 422 (with `issues`), `nc_unavailable` 503 (tables missing). Messages never echo input.

## 7. Admin screen (through `@strutvane/ui` only)

One screen registered with `ScreenRegistryToken.for('@strutvane/notification-channels')` in `boot()` (skipped with a debug line on a framework without the token):

- id `notification-channels.preferences`, type `table-timeline` v1, path `/notification-preferences`, nav group "Account", icon `bell-cog`;
- list endpoint `GET /api/_notification-channels/preferences/changes` (cursor, limit ≤ 100), columns: changed at, type, channel, state; filter `channel` (enum of enabled channels);
- `audience: 'any'`, `permission: preferences.screenPermission` (default `notification-channels.preferences`): a tenant-facing screen must name a permission (RFC-0016 §8 answer 5), and the default `can` denies, so an app grants it to the roles that should see the page;
- labels are `notification-channels.*` catalog keys registered with `app.addMessages`.

The screen is read-only (RFC-0016 has no form type, §11 gap 5); changing preferences is done through the API, by the app's own page or by a future form screen.

## 8. Commands

- `node strut notification-channels:test <channel> --to=<route> [--message=<text>]`: sends a fixed test notification (`notification-channels.test`) now, through the real channel, to an on-demand route (a webhook URL, an E.164 number, or `--to=me:<user id>` for web push to a user's stored subscriptions). Prints `sent` / `skipped (<reason>)` / the error code and hint; never prints the route back in full. With the `log` SMS driver it prints the outbox entry.
- `node strut notification-channels:vapid`: prints a new P-256 key pair as `VAPID_PUBLIC_KEY=…` / `VAPID_PRIVATE_KEY=…` lines for `.env`. It writes nothing (a key in a file the user didn't choose is a leak).

## 9. Config, `.env` and the installer

`config/notification-channels.ts` (plain data plus `env` reads; unknown keys refused at boot):

```ts
export default defineConfig((env) => ({
  channels: ['slack', 'teams', 'sms', 'web-push'],          // which channels to register
  http: { timeoutMs: 10_000, attempts: 3, allow: [] },       // allow: internal ranges/hosts you trust
  slack: { hosts: ['hooks.slack.com', 'hooks.slack-gov.com'], rateLimit: { max: 60, perSeconds: 60 } },
  teams: { hosts: ['*.logic.azure.com', '*.api.powerplatform.com'], rateLimit: { max: 60, perSeconds: 60 } },
  sms: {
    driver: env.string('SMS_DRIVER', 'log'), from: env.optional('SMS_FROM'),
    twilio: { accountSid: env.optional('TWILIO_ACCOUNT_SID'), authToken: env.optional('TWILIO_AUTH_TOKEN'),
              apiKey: env.optional('TWILIO_API_KEY'), apiSecret: env.optional('TWILIO_API_SECRET'),
              messagingServiceSid: env.optional('TWILIO_MESSAGING_SERVICE_SID') },
    rateLimit: { max: 60, perSeconds: 60 }, perRecipient: { max: 5, perSeconds: 3600 },
  },
  webPush: {
    publicKey: env.optional('VAPID_PUBLIC_KEY'), privateKey: env.optional('VAPID_PRIVATE_KEY'),
    subject: env.optional('VAPID_SUBJECT'), hosts: [ … ], ttlSeconds: 86_400, maxSubscriptions: 10,
    rateLimit: { max: 600, perSeconds: 60 },
  },
  preferences: {
    notifiable: 'users', quietHours: 'defer', urgentTypes: [], permission: null,
    screenPermission: 'notification-channels.preferences',
    types: { /* 'invoice-paid': { label: 'Invoice paid', channels: ['mail', 'slack'], default: true, locked: false } */ },
  },
  path: '/api/_notification-channels',
}))
```

`.env` / `.env.example` keys (names only in `.env.example`; every secret empty): `SMS_DRIVER=log`, `SMS_FROM`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_MESSAGING_SERVICE_SID`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Slack and Teams need none: their webhook URLs are per notifiable (stored by the app, for example on a team row) or on-demand routes, because each is a secret per channel, not per app.

`node strut install:notification-channels [--tenancy | --no-tenancy] [--channels=slack,sms]`:

1. writes `config/notification-channels.ts` (never overwriting yours), with the chosen channels;
2. writes the three migrations (fixed names, so installing twice never adds copies), with the tenant column when `config/tenancy.ts` says `enabled: true` (or `--tenancy`);
3. adds the `.env` keys above (existing keys never overwritten; `.env.example` gets names and comments only);
4. lists `NotificationChannelsServiceProvider` in `bootstrap/providers.ts` and the config in `config/index.ts` through the devkit's `AppPatcher`.

Idempotent and order-independent. Uninstall removes the provider, the config-index entry and the `.env` keys it added, and keeps the config file, the migrations and the tables.

## 10. Public API (TypeScript)

```ts
// channels and messages
export class SlackMessage { text(t: string): this; header(t: string): this; section(t: string, o?: { fields?: readonly string[] }): this; context(t: string): this; divider(): this; button(label: string, url: string): this; mrkdwn(trusted: string): this; toJSON(): SlackPayload }
export class TeamsMessage { title(t: string): this; text(t: string): this; facts(f: Readonly<Record<string, string>>): this; button(label: string, url: string): this; toJSON(): TeamsPayload }
export class SmsMessage { constructor(body: string); readonly body: string }
export class WebPushMessage { constructor(title: string); body(t: string): this; url(u: string): this; icon(u: string): this; tag(t: string): this; ttl(s: number): this; urgency(u: 'very-low' | 'low' | 'normal' | 'high'): this; toJSON(): WebPushPayload }
export interface SmsProvider { readonly name: string; send(message: SmsSend, signal: AbortSignal): Promise<{ readonly id: string }> }
export class ChannelDeliveryError extends Error { readonly code: NcErrorCode; readonly channel: string; readonly retryable: boolean; readonly status: number | undefined }

// preferences
export function preferences(): PreferenceService       // the app's service (bound by the provider)
export interface PreferenceService {
  decide(key: NotifiableKey, type: string, channel: string, now?: number): Promise<Decision>
  matrix(key: NotifiableKey): Promise<readonly PreferenceCell[]>
  set(key: NotifiableKey, changes: readonly PreferenceChange[]): Promise<void>
  reset(key: NotifiableKey): Promise<void>
  quietHours(key: NotifiableKey): Promise<QuietHours | undefined>
  setQuietHours(key: NotifiableKey, hours: QuietHours | undefined): Promise<void>
}
export type Decision = { readonly kind: 'allow' } | { readonly kind: 'skip'; readonly reason: 'opted_out' | 'quiet_hours' } | { readonly kind: 'defer'; readonly until: number }
export function respectsPreferences(notifiable: Notifiable, notification: AnyNotification, channel: string): Promise<boolean>

// tokens
export const PreferenceServiceToken: Token<PreferenceService>
export const SmsProvidersToken: Token<SmsProviders>
export const PushSubscriptionsToken: Token<PushSubscriptionStore>
```

Exports: `.` (messages, services, errors, helpers), `./provider`, `./installer`.

## 11. Framework gaps found (0.5.8)

| # | Gap | Effect on 0.1 | Proposed seam |
|---|---|---|---|
| 1 | No delivery hook (`notification.sending`) through which a package can veto or defer **any** channel | preferences apply automatically only to this package's channels; built-ins need `shouldSend()` + `respectsPreferences` per class (§5.4) | a `notification.sending` hook (or `NotificationGateToken`) run by the manager before every channel, returning allow / skip(reason) / defer(seconds) |
| 2 | The `strutvane.notification.send` job is defined without `tries`/`backoff`, and a notification class can't set them | queued deliveries get one try; this package retries transient failures in process (§4.1) | `static queue = { tries, backoff }` on notification classes, passed to the job |
| 3 | `routeFor()` (route lookup) is not exported | a 15-line copy of the documented lookup order (`routeNotificationFor`, `routeNotificationFor<Channel>`) | export `routeFor` from the root |
| 4 | No way to re-dispatch a delivery later (deferral) except building a `QueuedNotification` by hand for `NotificationQueueToken` | quiet-hours deferral builds the documented job shape itself and depends on it staying stable | `manager.deliverLater(notifiable, notification, channel, { delaySeconds })` |
| 5 | RFC-0016 has no editable screen type (forms, toggles) | the preference screen is read-only; editing is API-only | a `form` (or `settings-matrix`) screen type with a declared `PUT` endpoint |
| 6 | No per-tenant secret store for webhook URLs | Slack/Teams URLs come from the app (a column on its own model) or on-demand routes; the package stores none | an encrypted settings store (the settings add-on's database settings, RFC-0029 §5) |
| 7 | Same tenancy reads as other add-ons (`tenantColumn()`, one `TenantRequiredError`) | the installer reads `config/tenancy.ts` like tags does; errors are matched by name and code | RFC-0029 gaps 1 and 2 (accepted; framework 0.6) |
| 8 | `packageModel(table)` does not exist yet | the one audited `Model` cast, as in tags | RFC-0029 gap 8 |

## 12. Threat model

| Threat | Mitigation | Tested by |
|---|---|---|
| **SSRF through webhook URLs** (Slack/Teams routes pointing at `169.254.169.254`, `localhost`, `10.0.0.5`, a public name resolving to a private address, DNS rebinding, `0x7f.1`, IPv6-mapped IPv4) | per-channel host allow-list first; then `safeFetch` (resolve once, refuse if **any** address is private/loopback/link-local/metadata/unique-local, pin the checked address, no connection reuse); `http.allow` is the only way to reach an internal service and is empty by default | `test/transport.test.ts`, `test/ssrf.test.ts` (real `safeFetch` with an injected resolver) |
| **SSRF through redirects** (an allowed host answering `302 Location: http://127.0.0.1`) | `maxRedirects: 0`: a 3xx is a permanent failure, never followed | `test/ssrf.test.ts` (a real local server) |
| **SSRF / abuse through push endpoints** (attacker registers `https://internal/…` as a "push service") | endpoint allow-list of push services at registration and at every send, plus `safeFetch`'s address check after DNS at every send (§4.5); ≤ 2,048 characters; https only | `test/push-api.test.ts`, `test/web-push.test.ts` |
| **Secrets in code, logs or `.env.example`** (auth tokens, VAPID private key, webhook URLs) | secrets read only from config (`.env`); `.env.example` gets names only (the devkit writes empty values for secret-looking keys, and the installer passes none); logs and errors carry the host at most, never a path, query or header; Twilio auth sent only to `api.twilio.com` | `test/installer.test.ts`, `test/logging.test.ts` |
| **PII in logs** (message bodies, phone numbers, push endpoints) | log fields are fixed: channel, type, notification id, notifiable key, status, reason, provider status code, masked number (`+91******5678`), body length; never the body or the response | `test/logging.test.ts` (asserts on every log entry of a full send) |
| **Managing someone else's preferences or subscriptions** | the subject is always the actor; no id in any route names a user; another user's subscription id is the same 404 as a missing one; every query is scoped by actor key and tenant | `test/preferences-api.test.ts`, `test/push-api.test.ts` |
| **Cross-tenant reads or writes** | tenant column + ORM scope; RLS on PostgreSQL; a request without a tenant in a tenancy app is 403 before anything else; deliveries read preferences in the delivery's tenant | `test/tenancy.test.ts` (SQLite and PGlite, PGlite as a non-owner role) |
| **Message injection** (Slack `<!channel>`, mrkdwn links, Teams markdown, control characters, header injection) | builders escape `& < >` for Slack; strings with control characters refused; JSON bodies built with `JSON.stringify`; headers checked by `safeFetch` | `test/slack.test.ts`, `test/teams.test.ts` |
| **Cost / flooding** (SMS to one number, a webhook loop) | channel rate limit per tenant; per-recipient SMS limit; deliveries over limit fail retryably and are logged | `test/rate-limit.test.ts` |
| **Oversized input** (huge bodies, thousands of preference items, long endpoints) | ≤ 100 items per PUT, ≤ 10 subscriptions per user, field limits, the framework's body limit, Teams ≤ 28 KB, push ≤ 3,993 bytes, response reads capped at 64 KiB | `test/preferences-api.test.ts`, builders' tests |
| **Mass assignment / prototype pollution** | exact key lists, the framework's safe JSON parser, outputs built fresh | API tests (attack-style), fuzzed parsers |
| **Forged or replayed push** (someone else pushing to a user's browser) | VAPID JWT signed with the app's key (`exp` ≤ 12 h), `aud` = the endpoint's origin; payloads encrypted per RFC 8291 with a fresh ephemeral key and salt per message | `test/web-push.test.ts` (decrypts with the receiver's key; verifies the JWT signature) |
| **Quiet-hours deferral replayed into another tenant** | the deferred job carries the delivery's tenant; the framework's worker restores it and checks the job shape | `test/quiet-hours.test.ts` |
| **A forgotten `log` SMS driver in production** dropping messages silently | the `log` driver refuses `APP_ENV=production` unless explicitly allowed | `test/sms.test.ts` |

## 13. Failure scenarios

| Scenario | Behaviour |
|---|---|
| Invalid config (unknown key, malformed VAPID key, bad Twilio SID, unknown SMS driver) | boot stops with `nc_invalid_config` naming the setting |
| A table missing (migration not run) | one warning per table at boot; preference reads treat it as "no choices"; the API answers `503 nc_unavailable`; deliveries still go out |
| Provider down / 5xx / timeout | retried in process (≤ `http.attempts`), then a retryable `ChannelDeliveryError`; a queued job fails and the framework records it |
| Permanent 4xx (bad webhook, number blocked) | not retried; `retryable: false`; Slack 404/410 and push 404/410 are logged with the reason; gone push subscriptions are deleted |
| Rate limit hit | retryable `nc_rate_limited` |
| Route missing or invalid | `skipped: no_route`, or permanent `nc_invalid_route` |
| Quiet hours without a queue or a loader | skipped (`quiet_hours`), logged |
| Redirect from a webhook host | permanent failure (`nc_redirect_refused`), never followed |

## 14. Test plan

- Unit: builders (limits, escaping), E.164 and mask, Retry-After parsing and backoff, host patterns, quiet-hour windows across midnight and DST (fixed clocks, several zones), the decision precedence (fuzzed with fast-check against a reference model), config validation.
- Crypto: RFC 8291 round trip (encrypt with ours, decrypt with an independent implementation in the test using the receiver's private key), the RFC 8291 Appendix A test vector, VAPID JWT verified with `crypto.verify`.
- Transport: real `safeFetch` with injected resolvers for every private range; a real local HTTP server (allowed only through `http.allow` in that test) for status handling, redirects refused, size caps, retries.
- Real engines: SQLite (`node:sqlite`) and PGlite through a booted `Application`, migrations replayed through the framework's sandbox; RLS as a non-owner role on PGlite.
- HTTP: every route for guests (401), without tenant (403), cross-user and cross-tenant (404), attack-style bodies, query strictness.
- Installer through the devkit's `runInstaller` (idempotent, `.env.example` names only, uninstall).
- Type-level tests: message builders, `SmsProvider`, `Decision` narrowing, misuse fails to compile.
- Coverage 90/90/85/90.

## 15. Open questions (with the recommended default)

1. **Opt-out or opt-in by default?** Recommended: opt-out (every listed type on unless its `default: false`), like Laravel apps and most SaaS; marketing types set `default: false`.
2. **Quiet hours: defer or skip?** Recommended: defer when possible (nothing is lost), skip otherwise.
3. **Should `respectsPreferences` become automatic once framework gap 1 is closed?** Recommended: yes, behind `preferences.builtIns: true`, default on in 0.2.
4. **Re-assign a push subscription presented by another user of the same tenant?** Recommended: yes (§6): presenting the endpoint proves holding the browser.
5. **WhatsApp in 0.2 as a Twilio sender or the Meta Cloud API?** Recommended: a Twilio WhatsApp `SmsProvider` first (no new channel, same templates problem documented), the Cloud API channel later.
6. **Per-tenant Slack/Teams webhook storage** (gap 6)? Recommended: wait for the settings add-on's encrypted database settings instead of adding a fourth table here.
7. **Teams host defaults** are unverified: recommended to keep them and let apps extend `teams.hosts`; re-check against Microsoft's Workflows docs before 0.1.0 is released.

## 16. As built in 0.1 (differences from the sections above)

The package (branch `feat/notification-channels-0.1`) follows this RFC except for these points, each decided while building and testing it. They are listed here instead of silently rewriting the design above.

1. **Config key `notificationChannels`.** The file stays `config/notification-channels.ts`, but it is listed as `notificationChannels` in `config/index.ts`: the devkit's `AppPatcher.addConfig` needs a JavaScript identifier, and the other add-ons use camelCase (`socialLogin`, `queueDashboard`).
2. **Web push is opt-in.** The default `channels` is `['slack', 'teams', 'sms']`; the VAPID keys are required, and checked, only when `web-push` is listed (the installer can't write keys, §8).
3. **Missing tables fail closed for deliveries.** §13 said deliveries still go out when the tables are missing. As built, a delivery through this package's channels whose preferences can't be read fails with a retryable `nc_unavailable`, so a user who opted out is never messaged because a migration was not run. Built-in channels using `respectsPreferences()` get the same answer. In a tenancy app, a governed type sent outside any tenant can't read its team's choices, so it is skipped (`no_tenant`, logged as a warning) rather than sent against an opt-out.
4. **API write limit.** On top of the app's `throttle:api`, the API allows 30 writes a minute per user (`429 nc_rate_limited`).
5. **API shapes.** `GET /preferences` answers `{ data: { channels, types: [{ type, label, channels, default, locked }], preferences: [{ type, channel, enabled, updatedAt }] } }` (what's on offer and my explicit choices; the client combines them with §5.2). `DELETE /preferences` clears all, or one choice with `?type=&channel=` (both or neither). `GET /push-subscriptions` shows `{ id, host, createdAt, lastUsedAt }`. `GET /preferences/changes` uses an offset cursor (at most 10,000) and has no filter.
6. **Screen.** Nav group Account, icon `bell`, no filter; columns label, channel, enabled, updated at.
7. **Commands.** For web push, `--to` is a `PushSubscription` JSON (no `me:<user id>` form); the command prints the outcome only. `--to-env=NAME` reads the route from an environment variable, so a webhook URL stays out of shell history.
8. **Installer.** No `--channels` flag (the config file lists them); tenancy is read from `config/tenancy.ts` (a literal `enabled: true|false`; anything else is a warning) or the `tenancy` answer. Uninstall removes the provider and the config entry and keeps the `.env` values, the config file, the migrations and the tables.
9. **Public API.** The builders are `new SlackMessage(text).header/section/fields/divider/context/button`, `new TeamsMessage(title).text/fact/action`, `new SmsMessage(text).from(sender)` and `new WebPushMessage(title).body/icon/badge/url/tag/data/ttl/urgency/topic`, each with `render(environment)` (or `check()` for SMS) returning the body or every problem. `SmsProvider` is `{ name, send(sms, { notificationId, tenantId }) }` bound to `SmsProviderToken`. The preference service is exported as `PreferenceStore` / `PreferenceGate` types and tokens rather than a `preferences()` helper; `respectsPreferences(notifiable, channel, notification)` matches `shouldSend(notifiable, channel)`.
10. **Two more framework gaps** (beyond §11): (9) the notification manager has no way to check that a notifiable type has a loader, so a deferred delivery for a type without `resolveNotifiablesUsing` fails in the worker rather than at deferral; (10) `safeFetch`'s `Resolver` type is not exported from the root, so the package restates it as `DnsResolver`; (11) `safeFetch` skips every address check for a host listed in `allow`, wildcards included; (12) the framework always binds `RateLimitStoreToken` (memory when no cache is set), so an add-on can't warn that limits are per process.
11. **Tests.** The files are `test/units`, `messages`, `delivery`, `channels`, `http`, `store`, `app` (`.test.ts`) and `types.test-d.ts`, not the names in §12; each threat row is covered there.
12. **Hardening after the security review** (no critical or high findings; each change has regression tests):
    - **Only listed types are governed.** A type missing from `preferences.types` is always delivered: `(*, *)` off and quiet hours don't reach it (so a sign-in code is never held back by a blanket opt-out). §5.2's precedence applies to listed types.
    - **Tenant column checked at boot.** With tenancy on, the app refuses to boot when a preference table has no tenant column (installed before tenancy was turned on), since every team would share one set of choices.
    - **SMS per-number limit across tenants.** Counted under an HMAC-SHA-256 of the number keyed from the app key (not a plain hash, which can be reversed by hashing every number), shared by every tenant. New `sms.allowedCountries` (calling-code prefixes; empty: any) refuses other numbers with `country_not_allowed`, a toll-fraud backstop.
    - **Strict `http.allow`.** CIDR ranges no wider than /8 (IPv6 /32), never overlapping `169.254.0.0/16`, `fe80::/10`, `fd00:ec2::/32` or IPv4-mapped metadata addresses, or exact host names (no wildcards: gap 11). It applies to Slack and Teams webhooks only; push services and Twilio requests never use it, so an attacker-supplied push endpoint can't reach a range the app trusts.
    - **One deadline per send.** All attempts and waits fit in `http.timeoutMs` + 10 s; an attempt gets only what remains, and a wait that doesn't fit ends the send (the queue retries the job later).
    - **Slack `verbatim: true`** on every mrkdwn object, and lengths counted after escaping. Whether Slack or Teams auto-link bare URLs in our text is *(unverified)*; the docs tell apps to treat user text as clickable.
    - **Invisible characters** (zero-width space and non-joiner, LRM, RLM, ALM, BOM) are refused in one-line fields; the zero-width joiner stays allowed for emoji.
    - **`POST /push-subscriptions/forget` `{ endpoint }`** drops this browser whoever saved it (in the current tenant) and always answers 204: call it on sign-out so the next user of a shared browser doesn't get the last user's notifications.
    - **`NcFetcherToken`** (a test double for outgoing requests) is honoured only in `local` and `testing`; boot fails with it bound anywhere else.
