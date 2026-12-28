# RFC-0038: `@strutvane/notification-channels` 0.1, Slack, Teams, SMS and web push channels with a preference centre

- **Status:** Accepted (2026-12-29, delegated by the project lead), decision #168. The architecture review's amendments are folded into §2–§16; §17 keeps the as-built log; the package changes they need are §19.
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/notification-channels` only (repo vishwajit-vm/strutvane-notification-channels, branch `feat/notification-channels-0.1`). No framework change; the framework gaps it found are listed in §11 (framework#98, plus #96 and #97).
- **Blueprint:** hub package checklist item 37, phase 6 ("SMS, Slack, Teams, web push, WhatsApp and a preference centre"), `docs/18-v2-blueprint.md`.
- **Related:** framework `docs/notifications.md` (channels, `NotificationChannelRegistryToken`, queued notifications), ADR-0007 (tenancy and RLS), ADR-0022 (logging), RFC-0003 (problem codes and catalogs), RFC-0016 (admin screens from the manifest), RFC-0029 (extension points), RFC-0018 (settings), RFC-0035 (webhooks: the outbound client), integration map §3–§7.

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
node strut notification-channels:test slack --to-env=SLACK_TEST_WEBHOOK   # the URL stays out of shell history
```

```text
GET  /api/_notification-channels/preferences        → what's on offer and my explicit choices
PUT  /api/_notification-channels/preferences        → { preferences: [{ type, channel, enabled }] }
PUT  /api/_notification-channels/quiet-hours        → { start: '22:00', end: '07:00', timezone: 'Asia/Kolkata' }
POST /api/_notification-channels/push-subscriptions → the browser's PushSubscription (mine only)
```

Defaults that keep it safe: every outgoing URL goes through the framework's `safeFetch` with the package's own DNS resolver (resolution inside the deadline; private, loopback, link-local and metadata ranges refused **after** resolution, the checked address pinned, **no redirects**, no custom ports) and must also match the channel's host allow-list; secrets live only in `.env` (the installer writes names with empty values to `.env.example`); logs never carry a message body, a webhook path or a full phone number; a user can only ever read or change **their own** preferences and push subscriptions, in **their own** tenant; each channel has a rate limit, and SMS has per-number, per-country and daily limits.

## 2. Scope of 0.1

| In | How |
|---|---|
| `slack` channel: incoming webhooks, text + Block Kit | `SlackMessage` builder → `POST` JSON to the webhook (§4.2) |
| `teams` channel: Teams Workflows webhooks, Adaptive Cards | `TeamsMessage` builder → Adaptive Card 1.4 in a `message` envelope (§4.3) |
| `sms` channel through a provider interface | `SmsProvider`; drivers `log` (development) and `twilio` (REST, plain `fetch` through `safeFetch`, no SDK) (§4.4) |
| `web-push` channel (VAPID), opt-in | RFC 8030/8291/8292 implemented on `node:crypto` (no dependency); subscriptions stored per user; registered only when listed in `channels` (§4.5) |
| preference centre: per user, per notification type, per channel opt-in/out; quiet hours | three tables (preferences, quiet hours, push subscriptions), a resolver checked by every channel of this package, a helper for the built-in channels (§5) |
| HTTP API for the signed-in user's preferences, quiet hours and push subscriptions | `app.addRoutes` under `/api/_notification-channels` in the `api` group (§6) |
| admin screen | one read-only `table-timeline` screen through the framework's screen registry (RFC-0016) (§7) |
| retries | transient failures retried in process with backoff, all inside one deadline; a queued delivery has one try on framework 0.5.8 (§4.1, §11 gap 2) |
| per-channel rate limits | the framework's `RateLimitStoreToken` store (§4.1) |
| commands | `notification-channels:test`, `notification-channels:vapid` (§8) |
| installer | `node strut install:notification-channels` (§9) |

**Not in 0.1 (deferred to 0.2):**

- **WhatsApp.** The WhatsApp Business Platform (Cloud API) needs a Meta business account, a verified sender number and pre-approved message templates for business-initiated messages before a single message can be sent *(unverified: from Meta's public developer docs as remembered; to be re-read before 0.2)*. That onboarding can't be tested from CI and its template model differs from free-text SMS, so 0.1 ships no WhatsApp channel. Business-initiated WhatsApp messages need a template id and variables, which `SmsProvider.send` can't carry; the 0.2 RFC decides the shape.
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

`register()` of the provider calls `app.make(NotificationChannelRegistryToken).extend(name, factory)` for each channel listed in `channels` (default `slack`, `teams`, `sms`; `web-push` when listed). Other packages (auth's SMS codes, form-builder) reach these channels **only by name** through `NotificationManagerToken` (`Notification.route('sms', number)`) with a plain-string message (step 3); they never import this package. The framework then calls `send(notifiable, notification, delivery)`; each channel:

1. **checks preferences** (§5) for `delivery.notifiable` and `delivery.type`: an opt-out is `{ status: 'skipped', reason: 'opted_out' }`, quiet hours `quiet_hours` (or a deferral, §5.3). Only types listed in `preferences.types` are governed; an unlisted type is always delivered (§5.2). On-demand notifiables (`Notification.route(…)`) have no preferences and are always delivered. Preferences that can't be read (tables missing) fail the delivery with a retryable `notification_channels_unavailable`: never sent against an opt-out.
2. **finds the route**: `routeNotificationFor(channel, notification)` or `routeNotificationFor<Channel>(notification)` on the notifiable, or the on-demand route. None → `{ status: 'skipped', reason: 'no_route' }` (the framework convention). Web push for a keyed notifiable reads the stored subscriptions instead (§4.5).
3. **renders the message** with the framework's `channelMessage(notification, channel, notifiable, ctx)` (`toSlack()`, `toTeams()`, `toSms()`, `toWebPush()`); a plain string is accepted and becomes a text message; anything else that isn't this package's message class is `notification_channels_invalid_message`.
4. **takes a rate-limit token**: `max` sends per `perSeconds` per channel and tenant (and per route for SMS), counted in the framework's `RateLimitStoreToken` store, so it is shared by every process when that store is shared (database, Redis). Over the limit → a retryable `notification_channels_rate_limited` error. On framework 0.5.8 a queued delivery has one try, so the error would fail it for good (the framework records `notification.failed`); for a keyed notifiable on a connection that keeps delayed jobs, the channel instead re-enqueues the same delivery (the mechanism of §5.3) with `delaySeconds` = what is left of the window plus jitter. A direct send reports `failed`. Default `{ max: 60, perSeconds: 60 }`. Without a shared cache store the limits are per process, and boot logs a warning saying so.
5. **sends** through one transport (`src/http/transport.ts`): the framework's `safeFetch` with `maxRedirects: 0`, a 64 KiB response cap, and up to `http.attempts` tries (default 3) for **transient** failures only: `429` (honouring a `Retry-After` in seconds up to 30 s; an HTTP-date form is ignored), `5xx`, timeouts and connection failures, with 0.5 s then 2 s backoff plus jitter. A `4xx` is permanent and never retried. All attempts and waits fit in `http.timeoutMs` (default 10 s) + 10 s; an attempt gets only what is left, and a wait that doesn't fit ends the send. **Never the app's `HttpClientToken`.** Like RFC-0035 §6.1:
   - **its own resolver:** `dns.promises.Resolver` (c-ares, off the libuv threadpool) with a timeout ≤ min(5 s, `http.timeoutMs` / 3) and `tries: 1`, querying A and AAAA, so resolution is inside the per-attempt deadline;
   - **ports:** none in the URL (the default 443) outside `local` / `testing`; proxy environment variables are not used;
   - **refused addresses:** the framework's set plus the extra cloud host addresses RFC-0035 adds, until the framework has them (§11).
6. **reports**: `sent`, `skipped` with a reason, or throws a `ChannelDeliveryError` (`code`, `channel`, `retryable`, the provider's status code; never the response body or the URL; a `cause` that names a host or address is never logged or serialised into a problem or a failed-job record).

**Ambiguous outcomes.** A timeout or a reset after the request was written may have been delivered. So:
- each `(notification id, channel, HMAC of the route or subscription id)` that succeeds is recorded in the rate-limit store with a TTL, and a redelivery skips it;
- SMS doesn't retry a timeout after the request was written (`sms.retryAfterWrite: false`);
- web push sets `Topic` from the notification id, so a push service replaces a duplicate.

**Queued notifications.** A notification class with `static queue` is enqueued by the framework one job per channel (`strutvane.notification.send`); the worker calls the same `send()`. A thrown error fails the job, so it is retried as often as the job allows. On framework 0.5.8 that job is defined without `tries`, i.e. **one try** (§11 gap 2): the in-process retries of step 5 are what retries a transient failure in 0.1.

**On-demand routes of queued notifications are stored as given.** The framework copies `Notification.route(…)` values into the job payload, so a webhook URL, a phone number or a push subscription sits in the queue backend and the failed-jobs store. The README tells apps to prefer keyed notifiables, which resolve the route at send time (framework#98 item 7).

### 4.2 Slack (incoming webhooks)

Read 2026-12-28 from Slack's "Sending messages using incoming webhooks" (docs.slack.dev): a webhook is a secret URL `https://hooks.slack.com/services/T…/B…/…` (GovSlack uses `slack-gov.com`), `POST` JSON with a required `text` and optional `blocks`; errors come as HTTP 400/403/404/410 with strings such as `invalid_payload`, `no_service`, `channel_is_archived`, `action_prohibited`. The limit of 50 blocks per message and a rate of about one message per second per webhook are *(unverified)*.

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
- **Host patterns** (`slack.hosts`, `teams.hosts`, `webPush.hosts`) are exact hosts or `*.` plus at least two labels; `*` alone is refused at boot outside `local` / `testing` (`notification_channels_invalid_config`). `http.allow` is shared by every team's routes, so it lists only receivers meant for all of them (the RFC-0035 §10 warning).
- Limits enforced before sending (`notification_channels_invalid_message`): text ≤ 3,000 characters per block text, ≤ 40,000 for `text`, ≤ 50 blocks, ≤ 10 fields per section, ≤ 25 buttons, button URLs `https:` only (`http:` in local/testing), every string free of control characters other than `\n` and `\t`. The builder escapes `&`, `<`, `>` in text the app passes and sets `verbatim: true` on every mrkdwn object, so a value can't form `<!channel>` or a link (`.mrkdwn()` is the explicit escape hatch for trusted text); lengths are counted after escaping.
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

- Rendered as an Adaptive Card version 1.4 *(unverified: the highest version the Teams clients render as of 2026)*. Limits: ≤ 28,000 bytes of JSON (`notification_channels_invalid_message` above it), ≤ 30 facts, ≤ 6 buttons, strings without control characters. Text the app passes is markdown-escaped (as built); `.markdown(trusted)` is the escape hatch for trusted text.
- `teams.hosts` (default `*.logic.azure.com`, `*.api.powerplatform.com`) restricts where cards go; the SSRF guard applies on top.

### 4.4 SMS (provider interface; `log` and `twilio` drivers)

```ts
export interface SmsProvider {
  readonly name: string
  /** Send one message; return the provider's message id. Throw a ChannelDeliveryError on failure. */
  send(sms: SmsSend, context: { readonly notificationId: string; readonly tenantId: string | undefined }): Promise<{ readonly id: string }>
}
app.make(SmsProviderToken).extend('vonage', (context) => new VonageProvider(context))  // an app's own driver
```

- The route is a phone number in **E.164** (`+919812345678`: `+`, up to 15 digits, no leading zero; tested with real short numbers); anything else is `notification_channels_invalid_route` (permanent). `SmsMessage(body)` has a body of 1–1,600 characters (Twilio's documented limit, read 2026-12-28) without control characters except `\n`.
- **`log` driver** (the installer's default, `SMS_DRIVER=log`): delivers nothing. It logs the masked number (`+91******5678`), the body's length and segment count, and keeps the last 50 messages in memory (`app.make(SmsProviderToken).outbox()`) for tests and for `notification-channels:test`, which prints them to the terminal. It refuses to run when `APP_ENV=production` unless `sms.allowLogInProduction` is `true` (a forgotten driver would silently drop every SMS).
- **`twilio` driver**: read 2026-12-28 from Twilio's Message resource docs: `POST https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/Messages.json`, HTTP Basic auth, `application/x-www-form-urlencoded` with `To`, `From` or `MessagingServiceSid`, and `Body` (≤ 1,600 characters). Success is a `2xx` with a JSON `sid`; the error body shape (`code`, `message`) is *(unverified)* and only the numeric `code` is kept. Credentials: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (or an API key pair `TWILIO_API_KEY` / `TWILIO_API_SECRET`), `SMS_FROM` or `TWILIO_MESSAGING_SERVICE_SID`. The account SID must match `^AC[0-9a-f]{32}$` (it is part of the URL path). The host is fixed (`api.twilio.com`), so only configuration chooses where the credentials go.
- Rate limit per channel **and per number** (default 5 per number per hour on top of the channel limit): an SMS flood to one person costs money and is abuse. The per-number counter is shared by every tenant and keyed by an HMAC-SHA-256 of the number with `KeyringToken.derive('notification-channels.rate-limit')`, so no number is stored; boot fails without a key outside `testing`.
- **Toll-fraud backstops:** `sms.allowedCountries` (calling-code prefixes; numbers elsewhere are refused with `country_not_allowed`); the installer asks for them, and boot warns in production with the `twilio` driver and an empty list. `sms.dailyMax` (app-wide) and `sms.perTenantDailyMax` cap the day's sends in the same store. The framework's per-class `static rateLimit` (per notifiable and type) adds to these.

### 4.5 Web push (VAPID)

Implemented on `node:crypto` without a dependency (no install scripts, nothing to vet). Sources (IETF RFCs, read 2026-12-28 as published): RFC 8030 *Generic Event Delivery Using HTTP Push* (2016; `TTL`, `Urgency`, `Topic` headers, `201 Created`, `404`/`410` for gone subscriptions), RFC 8291 *Message Encryption for Web Push* (2017; ECDH P-256 + HKDF-SHA-256, `aes128gcm` content coding of RFC 8188, record size 4096), RFC 8292 *VAPID* (2017; an ES256 JWT with `aud` = the push service origin, `exp` ≤ 24 h (this package uses ≤ 12 h), `sub` = `mailto:` or `https:` contact, sent as `Authorization: vapid t=<jwt>, k=<public key>`).

```ts
new WebPushMessage('Invoice paid')            // title (required, ≤ 120)
  .body('12.00 received')                     // ≤ 1,000
  .url('/invoices/1')                         // an app path or an APP_URL URL, opened on click by your service worker
  .icon('/icons/bell.png').tag('invoice-1').ttl(3600).urgency('normal')
```

- The payload is JSON `{ title, body, url, icon, tag, data }` that the app's service worker shows (`self.registration.showNotification`); encrypted payloads are ≤ 3,993 bytes of plaintext (RFC 8291 §4: a push message is one aes128gcm record of at most 4,096 octets, so 4,096 − 86 header − 16 tag − 1 padding delimiter; read 2026-12-28 from rfc-editor.org/rfc/rfc8291) — above that `notification_channels_invalid_message`.
- **Subscriptions** (`notification_push_subscriptions`, §5.1) belong to one notifiable (the signed-in user who registered them) in one tenant. A keyed notifiable is sent to each of its subscriptions; an on-demand notifiable's route is one subscription object `{ endpoint, keys: { p256dh, auth } }`.
- **Endpoints are attacker-supplied URLs**, so each must be `https:`, ≤ 2,048 characters, match `webPush.hosts` (default: `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `web.push.apple.com`, `*.notify.windows.com` *(the host list is unverified; apps can extend it)*), and pass `safeFetch`'s private-range check after DNS resolution at every send. Registration checks the shape and the host list only, without a DNS lookup: an answer at registration says nothing about the address at send time (DNS rebinding), and an endpoint that resolves names for any signed-in user is a lookup oracle. The send-time check is the one that protects. Keys must decode to a 65-byte uncompressed P-256 point on the curve and a 16-byte auth secret.
- `404`/`410` from the push service deletes that subscription; `413` is permanent; `429`/`5xx` transient. A user has at most `webPush.maxSubscriptions` (default 10) subscriptions; the oldest by `created_at` is replaced.
- Click URLs are app paths or URLs on the `APP_URL` origin; any other https URL needs `webPush.allowExternalUrls: true`, so a notification can't be used to send users to a look-alike site.
- VAPID keys come from `.env` (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` as base64url, `VAPID_SUBJECT`); `node strut notification-channels:vapid` prints a fresh pair. Web push is opt-in: the keys are required, and checked, only when `web-push` is listed in `channels`. A missing or malformed key pair then stops the boot (`notification_channels_invalid_config`), naming the key.

## 5. Preference centre

### 5.1 Storage

All three tables are `{ internal: true }` (never served by the generated CRUD API) and get `t.tenant('<column>')` in tenancy apps, so the ORM scopes every query and PostgreSQL enables the ADR-0007 row-level-security policies. With tenancy on, boot refuses a preference table without its tenant column (installed before tenancy was turned on). **Preferences are per (tenant, user):** an opt-out in team A doesn't apply in team B, because the same person may want a team's billing alerts in one company and not another.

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

The `auth` secret is stored as given: it only lets someone encrypt *to* the browser, not read anything, and a push also needs the app's VAPID private key, so a database dump alone can't push; the endpoint is a bearer capability to push to that browser, so the API never returns it whole (`…` after the origin).

### 5.2 Resolution (decided)

`PreferenceGate.decide(key, type, channel, now)` returns `allow`, `skip` (`opted_out`), or `defer(until)` (quiet hours). Precedence, first match wins:

1. a **locked** type (`preferences.types.<type>.locked: true`, for security alerts and receipts) is always allowed, whatever the user chose;
2. the user's row for `(type, channel)`, then `(type, '*')`, then `('*', channel)`, then `('*', '*')`;
3. the type's default in config (`preferences.types.<type>.default`, default `true`), and `channels` there limits which channels a user may switch at all;
4. otherwise allowed (opt-out model).

**Only listed types are governed.** A type not listed in `preferences.types` is always delivered: `('*', '*')` off and quiet hours don't reach it, so a sign-in code is never held back by a blanket opt-out. The API offers only listed types. Rows are read once per delivery (one indexed query). A missing table fails governed deliveries with a retryable `notification_channels_unavailable` (never sent against an opt-out). In a tenancy app a governed type sent outside any tenant is skipped (`no_tenant`, a warning); a locked type is still delivered, since rule 1 comes first.

### 5.3 Quiet hours

Within the user's window (`22:00`–`07:00` in `Asia/Kolkata`; windows across midnight work; DST gaps resolved by `Intl`), non-urgent deliveries over this package's channels are:

- **deferred** (`preferences.quietHours: 'defer'`, the default) when the notifiable has a key and the connection the job would use (the class's `static queue.connection`, else the queue's default) keeps delayed jobs (`QueueManagerToken.connection(name).driver !== undefined`): the channel enqueues the same delivery through the framework's `NotificationQueueToken` with `delaySeconds` until the window ends plus 0–10 minutes of jitter (so a tenant's deferred deliveries don't all arrive when the window ends), keeping the class's `connection` and `queue` (same notification id, type, data, tenant and locale, so the worker's redelivery is indistinguishable from a queued one) and reports `{ status: 'skipped', reason: 'deferred_quiet_hours' }`;
- **skipped** (`quiet_hours`) otherwise: on the `sync` connection, when the queue can't delay, or with `preferences.quietHours: 'skip'`. A deferral that re-enters while the same delivery is being deferred in the same async context is skipped, never enqueued twice.

Types listed in `preferences.urgentTypes`, and locked types, ignore quiet hours. The deferred job needs the notification type registered with the manager and a notifiable loader (`resolveNotifiablesUsing`), exactly like any queued notification; without them the delivery is skipped, never lost silently (it is logged with the reason).

### 5.4 Built-in channels (`mail`, `database`, `broadcast`)

The framework has no delivery hook a package can use to veto built-in channels (§11 gap 1). Apps opt in per notification class:

```ts
import { respectsPreferences } from '@strutvane/notification-channels'
class InvoicePaid extends Notification<…> {
  override shouldSend(notifiable: Notifiable, channel: string) { return respectsPreferences(notifiable, channel, this) }
}
```

`respectsPreferences` applies §5.2 (opt-outs and locks; quiet hours are not applied to built-ins: the bell should still fill). The README says plainly that without it, mail and the bell ignore the matrix. Without the provider bound, `respectsPreferences` throws `notification_channels_not_installed` (fail closed); with the tables missing it answers like a channel (retryable `notification_channels_unavailable`).

## 6. HTTP API

Routes are added with `app.addRoutes(…, { prefix: '/api/_notification-channels', group: 'api' })`: the app's API middleware applies (CSRF on unsafe methods, `throttle:api`). The last segment starts with `_`, so it never meets a resource route. Every answer is `no-store` with the defensive headers the other add-ons use.

| Route | |
|---|---|
| `GET /preferences` | `{ data: { channels, types: [{ type, label, channels, default, locked }], preferences: [{ type, channel, enabled, updatedAt }] } }`: what's on offer and my explicit choices; the client combines them with §5.2 |
| `PUT /preferences` | `{ preferences: [{ type, channel, enabled }] }`, ≤ 100 items; `type` a listed type or `*`, `channel` one the type allows or `*`; changing a locked type is the issue `locked` |
| `DELETE /preferences` | back to the defaults: all my rows, or one choice with `?type=&channel=` (both or neither) |
| `GET /preferences/changes` | my explicit choices, newest first, in `ListResult` shape, offset cursor up to 10,000, no filter (the screen's list endpoint, §7) |
| `GET /quiet-hours`, `PUT /quiet-hours`, `DELETE /quiet-hours` | `{ start: 'HH:MM', end: 'HH:MM', timezone }`; `start` ≠ `end`; the timezone must be a valid IANA name (`Intl.supportedValuesOf('timeZone')`) |
| `GET /push-subscriptions` | my subscriptions: `{ id, host, createdAt, lastUsedAt }` (never the full endpoint or keys) |
| `POST /push-subscriptions` | the browser's `PushSubscription.toJSON()` (`endpoint`, `keys.p256dh`, `keys.auth`, optional `expirationTime`); idempotent by endpoint |
| `DELETE /push-subscriptions/{id}` | delete one of mine |
| `POST /push-subscriptions/forget` | `{ endpoint }`: drops this browser's subscription whoever saved it (in the current tenant), always `204`; called on sign-out so the next user of a shared browser doesn't get the last user's notifications |
| `GET /web-push/key` | `{ publicKey }` (the VAPID public key, for `pushManager.subscribe`); 404 when web push is off |

- **Who:** every route, `GET /web-push/key` and `POST /push-subscriptions/forget` included, needs a signed-in actor (401 `notification_channels_unauthenticated`), in a tenant when tenancy is on (403 `notification_channels_tenant_required`, checked before anything else). The subject is **always the actor**: `{ type: preferences.notifiable (default 'users'), id: actor.id }`. There is no way to name another user, so there is nothing to enumerate; another user's subscription id, a missing one and a malformed one are the same `404 notification_channels_not_found`.
- **Ownership is not policy-optional:** managing one's own preferences needs no policy (it is the point of a preference centre), but nothing in 0.1 reads or changes anyone else's. An app that wants to restrict the centre (for example to verified users) sets `preferences.permission`: then `PermissionProvider.can(actor, permission)` must say yes (403 otherwise; deny when no provider is bound).
- **A push subscription already registered by someone else** (same endpoint, another user, same tenant) is **re-assigned to the caller**, and its keys replaced (decided). Refusing it with a `409` would tell the caller that the endpoint belongs to someone, and the endpoint is a capability only the browser holds: whoever presents it *is* that browser (two accounts signing in on one device is the normal case). Re-assigning gives an attacker nothing they don't already hold, and the answer is the same `201` either way. Residual risk (documented): anyone holding a browser's endpoint can take over or forget that subscription, which denies its owner their pushes but reveals nothing.
- **Writes** are limited to 30 a minute per user on top of the app's `throttle:api` (`429 notification_channels_rate_limited`). Concurrent `PUT /preferences` upserts settle on the unique index: a unique violation is recognised by engine code and index name and retried once as an update (a nested transaction on PostgreSQL).
- **Strict parsing:** exact key lists per body (unknown keys, `__proto__`, `tenant_id`, `notifiable_id` are the issue `unknown_key`), unknown or repeated query parameters are `400 notification_channels_invalid_query`, values reach SQL only as bound parameters.
- **Problems** are RFC 9457 with lowercase `snake_case` codes from one catalog (`src/errors.ts`), prefixed `notification_channels_` like the other add-ons' codes. API answers: `unauthenticated` 401, `forbidden` 403, `tenant_required` 403, `not_found` 404, `invalid_query` 400, `validation_failed` 422 (with `issues`), `rate_limited` 429, `unavailable` 503 (tables missing). Delivery errors (`ChannelDeliveryError.code`, retryable yes/no): `blocked_address` no, `host_not_allowed` no, `redirect_refused` no, `invalid_route` no, `invalid_message` no, `provider_rejected` no, `rate_limited` yes, `provider_unavailable` yes, `timeout` yes, `network` yes, `unavailable` yes. App-code and boot errors: `invalid_config`, `not_installed`. Issue codes: `unknown_key`, `locked`, `not_listed`, `channel_not_allowed`, `country_not_allowed`, `invalid_timezone`, `too_many_items`. Messages never echo input.

## 7. Admin screen (through `@strutvane/ui` only)

One screen registered with `ScreenRegistryToken.for('@strutvane/notification-channels')` in `boot()` (skipped with a debug line on a framework without the token):

- id `notification-channels.preferences`, type `table-timeline` v1, path under `uiPath` (default `/notification-preferences`, configurable, because RFC-0016 §3.4 stops the boot when a screen path meets a resource's UI path), nav group "Account", icon `bell`;
- list endpoint `GET /api/_notification-channels/preferences/changes`, columns: label, channel, enabled, updated at; no filter;
- `audience: 'tenant'` in a tenancy app (else `'any'`), permission `notification_channels.view` (configurable: `permissions: { view }`): a tenant-facing screen must name a permission (RFC-0016 §8 answer 5), and the default `can` denies, so an app grants it to the roles that should see the page. With auth present nothing is written to `config/auth.ts` (decision #149);
- labels, including `preferences.types.*.label`, are `notification-channels.*` catalog keys registered with `app.addMessages` (RFC-0003).

It is the signed-in user's own history ("what have I turned off"), not an admin view of other users; that is why it lives under Account.

The screen is read-only (RFC-0016 has no form type, §11 gap 5); changing preferences is done through the API, by the app's own page or by a future form screen.

## 8. Commands

- `node strut notification-channels:test <channel> --to=<route> [--message=<text>]`: sends a fixed test notification (`notification-channels.test`) now, through the real channel, to an on-demand route (a webhook URL, an E.164 number, or a `PushSubscription` JSON for web push). `--to-env=NAME` reads the route from an environment variable, so a webhook URL stays out of shell history. Prints only the outcome (`sent` / `skipped (<reason>)` / the error code and hint), never the route.
- `node strut notification-channels:vapid`: prints a new P-256 key pair as `VAPID_PUBLIC_KEY=…` / `VAPID_PRIVATE_KEY=…` lines for `.env`. It writes nothing (a key in a file the user didn't choose is a leak). It prints a private key, so don't run it where output is logged (CI).

Both commands write through the command's output (`ctx.out`), never `console`.

## 9. Config, `.env` and the installer

`config/notification-channels.ts`, listed as `notificationChannels` in `config/index.ts` (the devkit needs an identifier; other add-ons use camelCase) (plain data plus `env` reads; unknown keys refused at boot):

```ts
export default defineConfig((env) => ({
  channels: ['slack', 'teams', 'sms'],                       // add 'web-push' once the VAPID keys are set
  http: { timeoutMs: 10_000, attempts: 3, allow: [] },       // allow: internal ranges/hosts you trust
  slack: { hosts: ['hooks.slack.com', 'hooks.slack-gov.com'], rateLimit: { max: 60, perSeconds: 60 } },
  teams: { hosts: ['*.logic.azure.com', '*.api.powerplatform.com'], rateLimit: { max: 60, perSeconds: 60 } },
  sms: {
    driver: env.string('SMS_DRIVER', 'log'), from: env.optional('SMS_FROM'),
    twilio: { accountSid: env.optional('TWILIO_ACCOUNT_SID'), authToken: env.optional('TWILIO_AUTH_TOKEN'),
              apiKey: env.optional('TWILIO_API_KEY'), apiSecret: env.optional('TWILIO_API_SECRET'),
              messagingServiceSid: env.optional('TWILIO_MESSAGING_SERVICE_SID') },
    rateLimit: { max: 60, perSeconds: 60 }, perRecipient: { max: 5, perSeconds: 3600 },
    allowedCountries: ['+91'], dailyMax: 1_000, perTenantDailyMax: 200, retryAfterWrite: false,
  },
  webPush: {
    publicKey: env.optional('VAPID_PUBLIC_KEY'), privateKey: env.optional('VAPID_PRIVATE_KEY'),
    subject: env.optional('VAPID_SUBJECT'), hosts: [ … ], ttlSeconds: 86_400, maxSubscriptions: 10,
    rateLimit: { max: 600, perSeconds: 60 }, allowExternalUrls: false,
  },
  preferences: {
    notifiable: 'users', quietHours: 'defer', urgentTypes: [], permission: null,
    types: { /* 'invoice-paid': { label: 'notification-channels.types.invoice-paid', channels: ['mail', 'slack'], default: true, locked: false } */ },
  },
  permissions: { view: 'notification_channels.view' },
  uiPath: '/notification-preferences',
  path: '/api/_notification-channels',
}))
```

`.env` / `.env.example` keys (names only in `.env.example`; every secret empty): `SMS_DRIVER=log`, `SMS_FROM`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_MESSAGING_SERVICE_SID`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Slack and Teams need none: their webhook URLs are per notifiable (stored by the app, for example on a team row) or on-demand routes, because each is a secret per channel, not per app.

`node strut install:notification-channels [--tenancy | --no-tenancy]`:

1. writes `config/notification-channels.ts` (never overwriting yours), asking for the SMS calling codes to allow;
2. writes the three migrations `create_notification_preferences_table`, `create_notification_quiet_hours_table` and `create_notification_push_subscriptions_table` (fixed names, so installing twice never adds copies), with the tenant column when `config/tenancy.ts` says a literal `enabled: true` (or `--tenancy`; anything else is a warning); refuses when an app table already uses one of the three names;
3. adds the `.env` keys above (existing keys never overwritten; `.env.example` gets names and comments only);
4. lists `NotificationChannelsServiceProvider` in `bootstrap/providers.ts` and `notificationChannels` in `config/index.ts` through the devkit's `AppPatcher`.

Idempotent and order-independent. Uninstall removes the provider and the config-index entry, and keeps the `.env` values, the config file, the migrations and the tables.

## 10. Public API (TypeScript)

```ts
// messages: each has render(environment) (check() for SMS) returning the body or every problem
export class SlackMessage { constructor(text: string); header(t: string): this; section(t: string): this; fields(f: readonly string[]): this; divider(): this; context(t: string): this; button(label: string, url: string): this; mrkdwn(trusted: string): this }
export class TeamsMessage { constructor(title: string); text(t: string): this; fact(name: string, value: string): this; action(label: string, url: string): this; markdown(trusted: string): this }
export class SmsMessage { constructor(text: string); from(sender: string): this }
export class WebPushMessage { constructor(title: string); body(t: string): this; icon(u: string): this; badge(u: string): this; url(u: string): this; tag(t: string): this; data(d: JsonObject): this; ttl(s: number): this; urgency(u: 'very-low' | 'low' | 'normal' | 'high'): this; topic(t: string): this }
export interface SmsProvider { readonly name: string; send(sms: SmsSend, context: { readonly notificationId: string; readonly tenantId: string | undefined }): Promise<{ readonly id: string }> }
export class ChannelDeliveryError extends Error { readonly code: NotificationChannelsErrorCode; readonly channel: string; readonly retryable: boolean; readonly status: number | undefined }

// preferences
export type PreferenceStore  // read and write choices and quiet hours for one notifiable key
export type PreferenceGate   // decide(key, type, channel, now) → allow | skip(reason) | defer(until)
export function respectsPreferences(notifiable: Notifiable, channel: string, notification: AnyNotification): Promise<boolean>

// tokens (app code only; §12)
export const PreferenceStoreToken: Token<PreferenceStore>
export const PreferenceGateToken: Token<PreferenceGate>
export const SmsProviderToken: Token<SmsProviders>
export const PushSubscriptionsToken: Token<PushSubscriptionStore>
export const NcFetcherToken: Token<Fetcher>   // a test double, honoured only in local and testing
```

`.markdown(trusted)` on `TeamsMessage` is added by the follow-ups (§19). Exports: `.` (messages, services, errors, helpers), `./provider`, `./installer`.

## 11. Framework gaps found (0.5.8)

| # | Gap | Effect on 0.1 | Proposed seam |
|---|---|---|---|
| 1 | No delivery hook (`notification.sending`) through which a package can veto or defer **any** channel | preferences apply automatically only to this package's channels; built-ins need `shouldSend()` + `respectsPreferences` per class (§5.4) | a `notification.sending` hook (or `NotificationGateToken`) run by the manager before every channel, returning allow / skip(reason) / defer(seconds) |
| 2 | The `strutvane.notification.send` job is defined without `tries`/`backoff`, and a notification class can't set them | queued deliveries get one try; this package retries transient failures in process (§4.1) | `static queue = { tries, backoff }` on notification classes, passed to the job |
| 3 | `routeFor()` (route lookup) is not exported | a 15-line copy of the documented lookup order (`routeNotificationFor`, `routeNotificationFor<Channel>`) | export `routeFor` from the root |
| 4 | No way to re-dispatch a delivery later (deferral) except building a `QueuedNotification` by hand for `NotificationQueueToken` | quiet-hours deferral builds the documented job shape itself and depends on it staying stable | `manager.deliverLater(notifiable, notification, channel, { delaySeconds })` |
| 5 | RFC-0016 has no editable screen type (forms, toggles) | the preference screen is read-only; editing is API-only | a `form` (or `settings-matrix`) screen type with a declared `PUT` endpoint |
| 6 | No per-tenant secret store for webhook URLs | Slack/Teams URLs come from the app (a column on its own model, sealed with `EncrypterToken`; the README shows how) or on-demand routes; the package stores none | the catalogue's F9 `SettingsStore` capability in `/contracts` + `/core` (settings is an add-on, RFC-0018, so this package can't consume it until then) |
| 7 | Same tenancy reads as other add-ons (`tenantColumn()`, one `TenantRequiredError`) | the installer reads `config/tenancy.ts` like tags does; errors are matched by name and code | RFC-0029 gaps 1 and 2 (accepted; framework 0.6) |
| 8 | `packageModel(table)` does not exist yet | the one audited `Model` cast, as in tags | RFC-0029 gap 8 |
| 9 | No check that a notifiable type has a loader | a deferred delivery for a type without `resolveNotifiablesUsing` fails in the worker | a "has loader" check (framework#98) |
| 10 | `safeFetch`'s `Resolver` type is not exported from the root | restated as `DnsResolver` | export it (framework#96) |
| 11 | `safeFetch` allow-list semantics to be reviewed | `http.allow` takes only exact hosts and bounded CIDR ranges, never metadata ranges, and applies to Slack and Teams only (§17.12) | being reviewed with the framework maintainers |
| 12 | `RateLimitStoreToken` is always bound (memory when no cache), so an add-on can't tell limits are per process | a boot warning from the cache config | framework#98 |
| 13 | The client's deadline doesn't cover DNS | the package's own resolver (§4.1) | framework#96 |
| 14 | On-demand routes are copied into queued jobs as given | README guidance (§4.1) | sealed routes (framework#98) |
| 15 | No way to ask whether a queue connection keeps delayed jobs | the package reads the connection's driver (§5.3) | framework#97 item 3, framework#98 item 4 |

Framework issues: gaps 1, 2, 3, 4, 9, 12 and 14 → framework#98; gaps 10 and 13 → framework#96; gap 15 → framework#97 and #98; gap 5 shares the form-screen need of RFC-0035 gap 6 and RFC-0040; gaps 7 and 8 are RFC-0029 work.

## 12. Connections used

| # | Mechanism | Use |
|---|---|---|
| 1 | Contracts | `Actor`, `Problem`, `ValidationIssue`, `ListResult`, `Logger`, `ScreenRegistration`; the notification types (`Notification`, `ChannelDelivery`, `ChannelResult`, `NotifiableKey`, `QueuedNotification`) and `channelMessage` from the framework root |
| 2 | Container tokens | **Consumed:** `NotificationChannelRegistryToken` (`extend()` in `register()`), `NotificationQueueToken` (deferral), `NotificationManagerToken` (registers a deferred notification's type), `QueueManagerToken` (whether a connection keeps delayed jobs), `RateLimitStoreToken`, `KeyringToken` (`derive('notification-channels.rate-limit')`), `ScreenRegistryToken` (through `for('@strutvane/notification-channels')`), `LoggerToken`, `ClockToken`; `PermissionProvider` only when `preferences.permission` is set, and for the screen through the framework. **Never `HttpClientToken`.** **Provided, all app code only:** `PreferenceStoreToken`, `PreferenceGateToken`, `SmsProviderToken`, `PushSubscriptionsToken`, `NcFetcherToken` (honoured in `local` / `testing` only) |
| 3 | Hooks | none, beyond registering its problem catalog |
| 4 | Domain events | none emitted or consumed |
| 5 | package.json contributions | `strutvane.installer` (`install:notification-channels`), `strutvane.commands` (`notification-channels:test`, `notification-channels:vapid`) |
| 6 | HTTP + manifest | `/api/_notification-channels` in the `api` group; one screen in the manifest's `screens` member |

Dependencies: `@strutvane/framework` as peer + dev only; no other add-on is imported; commands write through `ctx.out`, never `console`. docs/17 rows added with this RFC's acceptance: §3 (new `NotificationChannelRegistry`, `NotificationQueue`, `RateLimitStore`, `SmsProviderToken`, preference and push tokens, `NcFetcherToken`; the users of `PermissionProvider`, `ScreenRegistry`, `QueueManagerToken`, `Keyring` and `NotificationManager`), §6 and §7. No §5 row: it emits and consumes no domain events.

**Overlap (decided, #168):** webhooks (RFC-0035) sends tenant-subscribed, signed events to endpoints a team registers; this package sends notifications to notifiables. The framework's `slack` log channel is operator-set and for logs. mail-templates edits mail content, not channels. None of them imports another.

## 13. Threat model

| Threat | Mitigation | Tested by |
|---|---|---|
| **SSRF through webhook URLs** (Slack/Teams routes pointing at `169.254.169.254`, `localhost`, `10.0.0.5`, a public name resolving to a private address, DNS rebinding, `0x7f.1`, IPv6-mapped IPv4) | per-channel host allow-list first (exact hosts or `*.` + two labels; bare `*` refused outside local/testing); then `safeFetch` with the package's resolver and a deadline (resolve once, refuse if **any** address is private/loopback/link-local/metadata/unique-local, pin the checked address, no connection reuse); `http.allow` is the only way to reach an internal service and is empty by default | `test/transport.test.ts`, `test/ssrf.test.ts` (real `safeFetch` with an injected resolver) |
| **SSRF through redirects** (an allowed host answering `302 Location: http://127.0.0.1`) | `maxRedirects: 0`: a 3xx is a permanent failure, never followed | `test/ssrf.test.ts` (a real local server) |
| **SSRF / abuse through push endpoints** (attacker registers `https://internal/…` as a "push service") | endpoint allow-list of push services at registration and at every send, plus `safeFetch`'s address check after DNS at every send (§4.5); ≤ 2,048 characters; https only | `test/push-api.test.ts`, `test/web-push.test.ts` |
| **Secrets in code, logs or `.env.example`** (auth tokens, VAPID private key, webhook URLs) | secrets read only from config (`.env`); `.env.example` gets names only (the devkit writes empty values for secret-looking keys, and the installer passes none); logs and errors carry the host at most, never a path, query or header; Twilio auth sent only to `api.twilio.com` | `test/installer.test.ts`, `test/logging.test.ts` |
| **PII in logs** (message bodies, phone numbers, push endpoints) | log fields are fixed: channel, type, notification id, notifiable key, status, reason, provider status code, masked number (`+91******5678`), body length; never the body or the response | `test/logging.test.ts` (asserts on every log entry of a full send) |
| **Managing someone else's preferences or subscriptions** | the subject is always the actor; no id in any route names a user; another user's subscription id is the same 404 as a missing one; every query is scoped by actor key and tenant | `test/preferences-api.test.ts`, `test/push-api.test.ts` |
| **Cross-tenant reads or writes** | tenant column + ORM scope; RLS on PostgreSQL; a request without a tenant in a tenancy app is 403 before anything else; deliveries read preferences in the delivery's tenant | `test/tenancy.test.ts` (SQLite and PGlite, PGlite as a non-owner role) |
| **Message injection** (Slack `<!channel>`, mrkdwn links, Teams markdown, control characters, header injection) | builders escape `& < >` for Slack; strings with control characters refused; JSON bodies built with `JSON.stringify`; headers checked by `safeFetch` | `test/slack.test.ts`, `test/teams.test.ts` |
| **Cost / flooding** (SMS to one number, SMS pumping across many numbers, a webhook loop) | channel rate limit per tenant; per-number SMS limit across tenants (HMAC key from the keyring); allowed countries; daily caps; over-limit deliveries re-enqueued with a delay or failed and logged | `test/rate-limit.test.ts` |
| **Duplicate sends on an ambiguous outcome** (a timeout after the request was written) | sent-pair record skipped on redelivery; SMS doesn't retry after write; web push `Topic` | `test/delivery.test.ts` |
| **Routes at rest in queued jobs** | README: keyed notifiables resolve routes at send time; sealed routes are framework#98 | docs |
| **Deferral loops** (quiet hours on a connection that runs jobs inline) | deferred only on a connection that keeps delayed jobs; a re-entry guard | `test/quiet-hours.test.ts` (sync connection) |
| **Phishing through push clicks** | click URLs limited to app paths and the `APP_URL` origin unless `allowExternalUrls` | `test/web-push.test.ts` |
| **Oversized input** (huge bodies, thousands of preference items, long endpoints) | ≤ 100 items per PUT, ≤ 10 subscriptions per user, field limits, the framework's body limit, Teams ≤ 28 KB, push ≤ 3,993 bytes, response reads capped at 64 KiB | `test/preferences-api.test.ts`, builders' tests |
| **Mass assignment / prototype pollution** | exact key lists, the framework's safe JSON parser, outputs built fresh | API tests (attack-style), fuzzed parsers |
| **Forged or replayed push** (someone else pushing to a user's browser) | VAPID JWT signed with the app's key (`exp` ≤ 12 h), `aud` = the endpoint's origin; payloads encrypted per RFC 8291 with a fresh ephemeral key and salt per message | `test/web-push.test.ts` (decrypts with the receiver's key; verifies the JWT signature) |
| **Slow DNS** (a nameserver that never answers) | the package's own resolver off the threadpool with a timeout, inside the deadline | `test/ssrf.test.ts` |
| **Quiet-hours deferral replayed into another tenant** | the deferred job carries the delivery's tenant; the framework's worker restores it and checks the job shape | `test/quiet-hours.test.ts` |
| **A forgotten `log` SMS driver in production** dropping messages silently | the `log` driver refuses `APP_ENV=production` unless explicitly allowed | `test/sms.test.ts` |

## 14. Failure scenarios

| Scenario | Behaviour |
|---|---|
| Invalid config (unknown key, malformed VAPID key, bad Twilio SID, unknown SMS driver) | boot stops with `notification_channels_invalid_config` naming the setting |
| A table missing (migration not run) | one warning per table at boot; the API answers `503 notification_channels_unavailable`; governed deliveries fail retryably (never sent against an opt-out); unlisted and locked types still go out |
| Provider down / 5xx / timeout | retried in process (≤ `http.attempts`), then a retryable `ChannelDeliveryError`; a queued job fails and the framework records it |
| Permanent 4xx (bad webhook, number blocked) | not retried; `retryable: false`; Slack 404/410 and push 404/410 are logged with the reason; gone push subscriptions are deleted |
| Rate limit hit | re-enqueued with a delay (keyed notifiable, delay-capable connection), else retryable `notification_channels_rate_limited`; on 0.5.8 a queued job then fails for good and is recorded |
| Route missing or invalid | `skipped: no_route`, or permanent `notification_channels_invalid_route` |
| Quiet hours without a delay-capable queue (`sync`) or a loader | skipped (`quiet_hours`), logged |
| Redirect from a webhook host | permanent failure (`notification_channels_redirect_refused`), never followed |

## 15. Test plan

- Unit: builders (limits, escaping), E.164 and mask, Retry-After parsing and backoff, host patterns, quiet-hour windows across midnight and DST (fixed clocks, several zones), the decision precedence (fuzzed with fast-check against a reference model), config validation.
- Crypto: RFC 8291 round trip (encrypt with ours, decrypt with an independent implementation in the test using the receiver's private key), the RFC 8291 Appendix A test vector, VAPID JWT verified with `crypto.verify`.
- Transport: real `safeFetch` with injected resolvers for every private range, a resolver that never answers, ports in URLs, bare `*` host patterns; a real local HTTP server (allowed only through `http.allow` in that test) for status handling, redirects refused, size caps, retries.
- Real engines: SQLite (`node:sqlite`), PGlite and MySQL 8.4 in CI (or MySQL marked unsupported in the 0.1 README) through a booted `Application`, migrations replayed through the framework's sandbox; RLS as a non-owner role on PGlite.
- HTTP: every route for guests (401), without tenant (403), cross-user and cross-tenant (404), attack-style bodies, query strictness.
- Installer through the devkit's `runInstaller` (idempotent, `.env.example` names only, uninstall).
- Type-level tests: message builders, `SmsProvider`, `Decision` narrowing, misuse fails to compile.
- Coverage 90/90/85/90.

## 16. Open questions (decided at acceptance, 2026-12-29)

1. **Opt-out or opt-in by default?** Recommended: opt-out (every listed type on unless its `default: false`), like Laravel apps and most SaaS; marketing types set `default: false`.
   - **Decision:** opt-out, as recommended. **Why:** apps decide which types are listed and governed; marketing types set `default: false`.
2. **Quiet hours: defer or skip?** Recommended: defer when possible (nothing is lost), skip otherwise.
   - **Decision:** as recommended, with "possible" meaning a keyed notifiable on a connection that keeps delayed jobs, plus jitter (§5.3). **Why:** deferring on `sync` can't wait, and a burst at the window's end would hit the rate limits.
3. **Should `respectsPreferences` become automatic once framework gap 1 is closed?** Recommended: yes, behind `preferences.builtIns: true`, default on in 0.2.
   - **Decision:** behind `preferences.builtIns`, **default off**; the installer writes `builtIns: true` for new apps, and a changeset says so. **Why:** turning it on by default in an upgrade would silently stop the bell for opted-out users.
4. **Re-assign a push subscription presented by another user of the same tenant?** Recommended: yes (§6): presenting the endpoint proves holding the browser.
   - **Decision:** as recommended, with the residual risk documented (§6). **Why:** a `409` would reveal ownership; the endpoint is the browser's capability.
5. **WhatsApp in 0.2 as a Twilio sender or the Meta Cloud API?** Recommended: a Twilio WhatsApp `SmsProvider` first, the Cloud API channel later.
   - **Decision:** deferred to the 0.2 RFC. **Why:** business-initiated messages need template ids and variables that `SmsProvider.send` can't carry, so the shape needs its own design.
6. **Per-tenant Slack/Teams webhook storage** (gap 6)? Recommended: wait for the settings add-on's encrypted database settings instead of adding a fourth table here.
   - **Decision:** wait for the framework `SettingsStore` capability (catalogue F9); until then apps seal URLs with `EncrypterToken` on their own model. **Why:** settings is an add-on (RFC-0018), and add-ons never import each other.
7. **Teams host defaults** are unverified: recommended to keep them and let apps extend `teams.hosts`; re-check against Microsoft's Workflows docs before 0.1.0 is released.
   - **Decision:** as recommended; re-checking them is a release follow-up (§19). **Why:** a wrong default only refuses sends; it never widens where requests go.

## 17. As built in 0.1 (log; folded into §2–§16 at acceptance)

The package (branch `feat/notification-channels-0.1`) follows this RFC except for these points, each decided while building and testing it. They were listed here instead of silently rewriting the design; at acceptance each was folded into the sections above, and this list stays as the log of what changed while building.

1. **Config key `notificationChannels`.** The file stays `config/notification-channels.ts`, but it is listed as `notificationChannels` in `config/index.ts`: the devkit's `AppPatcher.addConfig` needs a JavaScript identifier, and the other add-ons use camelCase (`socialLogin`, `queueDashboard`).
2. **Web push is opt-in.** The default `channels` is `['slack', 'teams', 'sms']`; the VAPID keys are required, and checked, only when `web-push` is listed (the installer can't write keys, §8).
3. **Missing tables fail closed for deliveries.** §14 said deliveries still go out when the tables are missing. As built, a delivery through this package's channels whose preferences can't be read fails with a retryable `notification_channels_unavailable`, so a user who opted out is never messaged because a migration was not run. Built-in channels using `respectsPreferences()` get the same answer. In a tenancy app, a governed type sent outside any tenant can't read its team's choices, so it is skipped (`no_tenant`, logged as a warning) rather than sent against an opt-out.
4. **API write limit.** On top of the app's `throttle:api`, the API allows 30 writes a minute per user (`429 notification_channels_rate_limited`).
5. **API shapes.** `GET /preferences` answers `{ data: { channels, types: [{ type, label, channels, default, locked }], preferences: [{ type, channel, enabled, updatedAt }] } }` (what's on offer and my explicit choices; the client combines them with §5.2). `DELETE /preferences` clears all, or one choice with `?type=&channel=` (both or neither). `GET /push-subscriptions` shows `{ id, host, createdAt, lastUsedAt }`. `GET /preferences/changes` uses an offset cursor (at most 10,000) and has no filter.
6. **Screen.** Nav group Account, icon `bell`, no filter; columns label, channel, enabled, updated at.
7. **Commands.** For web push, `--to` is a `PushSubscription` JSON (no `me:<user id>` form); the command prints the outcome only. `--to-env=NAME` reads the route from an environment variable, so a webhook URL stays out of shell history.
8. **Installer.** No `--channels` flag (the config file lists them); tenancy is read from `config/tenancy.ts` (a literal `enabled: true|false`; anything else is a warning) or the `tenancy` answer. Uninstall removes the provider and the config entry and keeps the `.env` values, the config file, the migrations and the tables.
9. **Public API.** The builders are `new SlackMessage(text).header/section/fields/divider/context/button`, `new TeamsMessage(title).text/fact/action`, `new SmsMessage(text).from(sender)` and `new WebPushMessage(title).body/icon/badge/url/tag/data/ttl/urgency/topic`, each with `render(environment)` (or `check()` for SMS) returning the body or every problem. `SmsProvider` is `{ name, send(sms, { notificationId, tenantId }) }` bound to `SmsProviderToken`. The preference service is exported as `PreferenceStore` / `PreferenceGate` types and tokens rather than a `preferences()` helper; `respectsPreferences(notifiable, channel, notification)` matches `shouldSend(notifiable, channel)`.
10. **More framework gaps** (now in §11): (9) the notification manager has no way to check that a notifiable type has a loader, so a deferred delivery for a type without `resolveNotifiablesUsing` fails in the worker rather than at deferral; (10) `safeFetch`'s `Resolver` type is not exported from the root, so the package restates it as `DnsResolver`; (11) `safeFetch` allow-list semantics to be reviewed; (12) the framework always binds `RateLimitStoreToken` (memory when no cache is set), so an add-on can't warn that limits are per process.
11. **Tests.** The files are `test/units`, `messages`, `delivery`, `channels`, `http`, `store`, `app` (`.test.ts`) and `types.test-d.ts`, not the names in §13; each threat row is covered there.
12. **Hardening after the security review** (no critical or high findings; each change has regression tests):
    - **Only listed types are governed.** A type missing from `preferences.types` is always delivered: `(*, *)` off and quiet hours don't reach it (so a sign-in code is never held back by a blanket opt-out). §5.2's precedence applies to listed types.
    - **Tenant column checked at boot.** With tenancy on, the app refuses to boot when a preference table has no tenant column (installed before tenancy was turned on), since every team would share one set of choices.
    - **SMS per-number limit across tenants.** Counted under an HMAC-SHA-256 of the number keyed from the app key (not a plain hash, which can be reversed by hashing every number), shared by every tenant. New `sms.allowedCountries` (calling-code prefixes; empty: any) refuses other numbers with `country_not_allowed`, a toll-fraud backstop.
    - **Strict `http.allow`.** CIDR ranges no wider than /8 (IPv6 /32), never overlapping `169.254.0.0/16`, `fe80::/10`, `fd00:ec2::/32` or IPv4-mapped metadata addresses, or exact host names (no wildcards: gap 11). It applies to Slack and Teams webhooks only; push services and Twilio requests never use it, so an attacker-supplied push endpoint can't reach a range the app trusts.
    - **One deadline per send.** All attempts and waits fit in `http.timeoutMs` + 10 s; an attempt gets only what remains, and a wait that doesn't fit ends the send (the queue retries the job later, if the job allows retries: on 0.5.8 it has one try, §4.1).
    - **Slack `verbatim: true`** on every mrkdwn object, and lengths counted after escaping. Whether Slack or Teams auto-link bare URLs in our text is *(unverified)*; the docs tell apps to treat user text as clickable.
    - **Invisible characters** (zero-width space and non-joiner, LRM, RLM, ALM, BOM) are refused in one-line fields; the zero-width joiner stays allowed for emoji.
    - **`POST /push-subscriptions/forget` `{ endpoint }`** drops this browser whoever saved it (in the current tenant) and always answers 204: call it on sign-out so the next user of a shared browser doesn't get the last user's notifications.
    - **`NcFetcherToken`** (a test double for outgoing requests) is honoured only in `local` and `testing`; boot fails with it bound anywhere else.

## 18. Scope

Package checklist item 37 is phase 6. It is built now as part of the lead's delegated batch of add-ons (RFC-0032 to RFC-0041, decisions #166 to #168) and never takes core-train gate capacity.

## 19. Follow-ups

**Package (strutvane-notification-channels#1, before 0.1.0 is released).** The acceptance amended this RFC; the implementation adopts each amendment with its tests:

1. Deferral (§5.3): only on a connection that keeps delayed jobs; a re-entry guard; keep the class's `connection` and `queue`; 0–10 minutes of jitter. A test on the `sync` connection.
2. Rate limits (§4.1): re-enqueue with a delay instead of failing a queued delivery; fix the two code comments that say nothing is lost; a boot warning when limits are per process.
3. The client (§4.1): its own c-ares resolver with a timeout; no ports outside local/testing; the extra refused addresses; no proxy variables.
4. Host patterns (§4.2): refuse bare `*` outside local/testing; `*.` plus two labels.
5. Problem codes renamed to the `notification_channels_` prefix; the full catalog with statuses and issue codes; `notification_channels_not_installed` from `respectsPreferences` (§5.4, §6).
6. Screen and permissions (§7): `notification_channels.view`, `permissions: { view }`, `uiPath`, `audience` by tenancy, catalog labels for `preferences.types.*.label`.
7. SMS (§4.4): the keyring-derived HMAC key (boot fails without one outside testing); `dailyMax`, `perTenantDailyMax`; the installer asks for allowed calling codes; a production boot warning with an empty list.
8. Ambiguous outcomes (§4.1): the sent-pair record; `sms.retryAfterWrite: false`; web push `Topic`.
9. Web push click URLs limited to app paths and the `APP_URL` origin unless `allowExternalUrls` (§4.5); eviction by `created_at`.
10. Teams `.markdown(trusted)` (§4.3, §10).
11. Installer (§9): refuse taken table names; ask for calling codes.
12. README: on-demand routes in queued jobs; per-(tenant, user) preferences; the push re-assignment residual risk; `vapid` output warning; sealing per-team webhook URLs on the app's model.
13. MySQL 8.4 in CI, or a README note (§15); concurrent upsert handling (§6).
14. Re-check the Teams host defaults and the Slack limits against the vendors' docs before 0.1.0 (§4.2, §4.3, §16 Q7).

**Framework:** framework#98 (gaps 1, 2, 3, 4, 9, 12, 14), framework#96 (gaps 10, 13), framework#97 (gap 15); gap 11, the `safeFetch` allow-list semantics, is being reviewed with the framework maintainers.
