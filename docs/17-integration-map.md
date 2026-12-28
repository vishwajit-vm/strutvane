# 17 — Integration Map: how every package connects

> **The rule ([D23](00-executive-summary.md)):** every connection between Strutvane packages is explicit, typed and listed here. If a connection isn't on this map, it isn't allowed. When you add a package or a connection, update this file in the same PR, and its RFC must reference the section it changes.

## 1. Who may depend on whom (compile time)

```
                         @strutvane/contracts      types + wire protocols, zero deps
                                   ▲
                         @strutvane/core           kernel: container, providers, config, errors,
                                   ▲               messages, events, hooks, context
        ┌──────────────┬───────────┼────────────┬───────────────┐
  framework          auth          ui          files       (future: notify, logs, …)
        ▲                                                       
       cli ── devkit   (CLI loads package installers/commands from the user's project at runtime)
```

- Product packages (`framework`, `auth`, `ui`, `files`, future ones) **never import each other**. They connect only through the six mechanisms in §2.
- **One recorded exception: design packages** ([ADR-0024](adr/0024-strata-becomes-the-default-design.md), [RFC-0028](rfcs/0028-design-strata-and-default-switch.md) §3). `@strutvane/design-*` packages (Crisp, Vivid, Strata) depend on `@strutvane/ui` as a **peer + dev** dependency and import only `@strutvane/ui/design` (types and `defineDesign`). ui never imports a design; an app passes the design object to `<DesignProvider design>`. A design imports no other add-on.
- CI enforces this with a dependency check in every repo. The integration repo enforces it across repos.

## 2. The six connection mechanisms

| # | Mechanism | What it carries | Example |
|---|---|---|---|
| 1 | **Contracts (types)** | Shared shapes | `Actor`, `QueryFilter`, `Problem`, `StoredFile` |
| 2 | **Container tokens** (provided at boot by service providers) | Live services behind a contract interface | auth provides `PermissionProvider`; framework calls it |
| 3 | **Hooks** | Interception points in another package's pipeline | auth hooks `onRequest` to resolve the actor and tenant |
| 4 | **Domain events** (outbox → queue) | Facts that others react to, asynchronously | `file.uploaded` → files generates image variants |
| 5 | **Installer `enhances`** and package.json contributions | Code and config added to an app when two packages meet; commands, installers, templates and migrations a package declares in its package.json, loaded by the CLI (§6.1) | `sv add auth` with ui present → login screens are generated; `sv migrate` applies auth's identity tables |
| 6 | **HTTP + manifest** | Runtime data between server and browser | ui reads `/.well-known/strutvane.json` and calls the CRUD API |

## 3. Container tokens: who provides what, who uses it, and what happens if it's missing

| Token (contract) | Provided by | Used by | If no package provides it |
|---|---|---|---|
| `PermissionProvider` | auth | framework (every request; the optional `filterableFields` member narrows client filters, sorts and search), files (downloads), ui-server, feature-flags (admin API: `can(actor, 'feature_flags.view' \| 'feature_flags.update', undefined, { flag, scope })`; when unbound it denies in every environment, stricter than the `local` allow-all, like screens; [RFC-0034](rfcs/0034-feature-flags.md)), resource-views (`container.has()` at boot for one warning; each screen's `permission` is checked with `can()` by the framework; [RFC-0037](rfcs/0037-resource-views.md)), form-builder (only the `form_builder.view` permission of its two screens, checked by the framework; its API authorizes with the `FormBuilder` policy; [RFC-0040](rfcs/0040-form-builder.md) §6.5), webhooks (the `webhooks.view` screen permission, checked by the framework; each event's optional `permission` checked with `can()` when an endpoint subscribes; with no provider such events can't be subscribed to; [RFC-0035](rfcs/0035-webhooks.md) §3) | `local` env: allow-all with a loud warning banner. Any other env: **boot refuses to start** unless `security.publicApi: true` is set explicitly |
| `ResourceCatalog` (`ResourceCatalogToken`) *(shipped in framework 0.5.6; recorded by [RFC-0027](rfcs/0027-framework-0.5.5-0.5.7-surface.md), Accepted)* | framework (v2 `Application`, a default a provider's binding can replace) | oauth-server (planned, [RFC-0031](rfcs/0031-oauth-server.md): validates its scope map's resource types); auth 0.5.4, only with `generatedResources: 'role-map'` in `config/auth.ts`: the lazy `catalog` option of `createPermissionProvider` reads each policy-less resource's tenant and owner columns, so the role map's tenant-wildcard bound and `{ own: true }` grants apply to generated resources without a policy file. Read lazily, after boot; every description is checked, never trusted (RFC-0027 §3.3.3). resource-views at boot: confirms a view's derived default permission type names the view's own table (`describe(type).table`) and reads `tenantColumn` ([RFC-0037](rfcs/0037-resource-views.md) §4.2, §7) | auth treats those resources as having no schema: tenant wildcards and `own` grants never match them (also when the app hasn't opted in). resource-views switches off every view whose permission is derived. The v1 runtime doesn't bind it; consumers check `container.has()` first |
| `TenantResolver` | auth | framework, files (key prefix), queue (job context) | Single-tenant mode. Tenant-scoped models refuse to boot |
| `IdentityEngine` | auth (Better Auth / OIDC / native adapters) | auth only | — (internal to auth) |
| `AuditSink` | auth (DB table) / logs (future) | framework, files, auth | Audit events are logged as structured log lines (nothing is silently dropped) |
| `StorageManager` (`StorageDisk`) | framework core (`local`, `memory`); files adds cloud drivers | framework uploads, files, ui-server, media-library (`disk()` for its configured disk, which must be private; [RFC-0033](rfcs/0033-media-library.md) §7), form-builder (submission files on its configured disk; public and undeclared disks are refused at boot; [RFC-0040](rfcs/0040-form-builder.md) §8), future reports/exports | Always present (core) |
| `FileScanner` | files (ClamAV adapter) | files | Scanning disabled. Policy decides: refuse risky types, or accept them |
| `MessageCatalog` | core (+ every package registers its messages) | framework error handler, ui | Always present (core) |
| `Logger` | core (default: structured, redacting, stdout); **logs** replaces it with the full implementation (files/DB/OTel, viewer) | every package | Always present (core default). With `@strutvane/logs` absent, logs go to stdout and there is no viewer ([RFC-0004](rfcs/0004-logs-package.md)) |
| `Queue`, `Cache`, `Mailer` | framework | auth (emails, sessions), files (variants), notify (future), form-builder (`RateLimiter` over the default cache store for submission limits, per process unless the cache is shared; [RFC-0040](rfcs/0040-form-builder.md) §6.3) | `sync` / `memory` / `log` drivers in dev |
| `DatabaseConnectionToken` (`Connection.onQuery`) | framework | observability (a span and a duration per statement; SQL without bindings, [RFC-0015](rfcs/0015-observability.md)), inspector ([RFC-0012](rfcs/0012-inspector.md)) | Always present in a v2 app with a database; without one the add-ons record no queries |
| `QueueManagerToken` (`listen()`, `size()`) | framework | observability (job spans and counters), inspector, queue-dashboard ([RFC-0006](rfcs/0006-queues-and-background-work.md) §12), media-library (queues its conversion and cleanup jobs; [RFC-0033](rfcs/0033-media-library.md) §6), webhooks (one `webhooks.deliver` job per due delivery on its own queue, ids only; [RFC-0035](rfcs/0035-webhooks.md) §6) | Always present (framework); with no worker running there are no job events |
| `CacheDriverRegistry` (`CacheDriverRegistryToken`) | framework (built-in `memory`, `file`, `database` drivers) | redis (`extend('redis', …)` in its provider's `register()`, since 0.2.0 of `@strutvane/redis`) | Only the built-in drivers exist. A `config/cache.ts` store naming an unregistered driver stops boot (`unknown_cache_driver`, which suggests `node strut install:redis`). Packages cannot replace the built-in drivers or claim the same name twice (`duplicate_cache_driver`) |
| `Clock`, `IdGenerator` | core | everyone (testable time, UUIDv7) | Always present (core) |
| `SocialAccounts` (`SocialAccountsToken`) *(planned for framework 0.6; [RFC-0025](rfcs/0025-social-accounts-binding.md), Accepted)* | auth (always, when installed; an app may bind its own adapter instead) | social-login: resolved per request to find, create, link and unlink users and to start sessions through auth's first-factor completion (2FA and session rotation included) | Every social sign-in fails closed with `social_accounts_unavailable` (503) and social-login warns at boot. A binding with an unknown contract `version` is treated the same |
| `ScreenRegistry` (`ScreenRegistryToken`) *(accepted 2026-12-12, [RFC-0016](rfcs/0016-admin-screens-from-manifest.md))* | framework (v2 `Application`) | inspector, dashboards, feature-flags (two `table-timeline` screens, [RFC-0034](rfcs/0034-feature-flags.md) §8), resource-views (one `resource-board` or `resource-calendar` screen per valid view through `for('@strutvane/resource-views')`, the first screen types that write, [RFC-0037](rfcs/0037-resource-views.md) §4.3, §4.6), form-builder (two read-only `table-timeline` screens through `for('@strutvane/form-builder')`, [RFC-0040](rfcs/0040-form-builder.md) §6.5), webhooks (two read-only `table-timeline` screens through `for('@strutvane/webhooks')`, [RFC-0035](rfcs/0035-webhooks.md) §9) and later add-ons: `add()` in a provider's `boot()` to describe admin screens; the framework serves the entries this actor may see in the manifest's `screens` member (mechanism 6), and ui draws them with generic screen types | Always present once implemented. An add-on on an older framework finds no token and registers nothing (its JSON API still works) |
| `ModelCatalog` (`ModelCatalogToken`) *(accepted, [RFC-0029](rfcs/0029-framework-extension-points.md) §6; in framework#76, not released)* | framework (v2 `Application` only; absent on v1) | comments, tags, activity-log, resource-views (the resource's policy `viewAny` in each screen's `visible` check, [RFC-0037](rfcs/0037-resource-views.md) §4.3), media-library (loads the owning record and authorizes with its policy; a table `forTable` doesn't answer gets no media, [RFC-0033](rfcs/0033-media-library.md) §4): async `forTable(table)` returns a frozen `{ model, policy }`, the class and the policy the API itself serves that table under, and add-ons authorize with that policy only. Only app code calls `register(model)`, for a model no route serves | `forTable` answers `undefined` for an unknown table, a table with two classes, or a table served to admins only. The catalog freezes when the kernel boots |
| `TenantDirectory` (`TenantDirectoryToken`) *(accepted, [RFC-0029](rfcs/0029-framework-extension-points.md) §8; contract in framework#76, auth implements it in 0.6.x)* | auth | privacy, activity-log, media-library (`media:clean` across tenants, [RFC-0033](rfcs/0033-media-library.md) §9): list tenant ids for maintenance commands. (webhooks and form-builder keep their own lists of the tenants that use them, by design) | The command requires `--tenant`. Never served over HTTP |
| `UrlSigner` (`UrlSignerToken`) | framework | media-library (signed media links, expiry capped by `urlTtlMaxSeconds`; [RFC-0033](rfcs/0033-media-library.md) §8.2) | Always present (framework); signing uses the app's keyring (`APP_KEY`, with `APP_PREVIOUS_KEYS` during rotation) |
| `PolicyRegistry` (`PolicyRegistryToken`) | framework | tags, comments, media-library (looks up the app's `Media` policy for the manager list; [RFC-0033](rfcs/0033-media-library.md) §8.1), form-builder (the app's `FormBuilder` policy for every admin route and members-form `submit`; [RFC-0040](rfcs/0040-form-builder.md) §6.1), webhooks (the app's `WebhookEndpoint` policy for every admin route; [RFC-0035](rfcs/0035-webhooks.md) §8) | Always present (framework). No policy registered for a target means deny |
| `MediaServiceToken` *(owned by `@strutvane/media-library`; [RFC-0033](rfcs/0033-media-library.md) §8.5, Accepted)* | media-library | **app code only** (the `media()` service). No add-on may consume it until catalogue F9 `MediaUrlGenerator` is a framework capability | `media()` throws `media_not_installed` |
| `MediaImageDriverToken` *([RFC-0033](rfcs/0033-media-library.md) §6.1)* | media-library (`sharpDriver()` when `sharp` resolves, else `pureDriver`); the app may rebind it | media-library only. No other add-on binds or consumes it | Always bound by media-library's provider; with only `pureDriver`, conversions are skipped with a boot warning and originals are still stored stripped |
| `NotificationManager` (`NotificationManagerToken`) | framework (v2 `Application`) | form-builder: one `form-builder.submitted` mail per notify address through `route('mail', address)`, after commit, within its per-tenant and app-wide per-address budgets; answers never in the mail ([RFC-0040](rfcs/0040-form-builder.md) §9) | form-builder logs one debug line and sends nothing |
| `Keyring` (`KeyringToken`) | framework (always bound by the v2 `Application`, from `APP_KEY` / `APP_PREVIOUS_KEYS`) | form-builder: `derive('form-builder.rate-limit')` keys its rate-limit buckets (HMAC), so no raw address is stored ([RFC-0040](rfcs/0040-form-builder.md) §6.3) | Always present |
| `FormBuilderServiceToken` *(owned by `@strutvane/form-builder`; [RFC-0040](rfcs/0040-form-builder.md) §6.6, Accepted)* | form-builder | **app code only** (the `forms()` service). No add-on may consume it until a framework capability exists | `forms()` throws `form_builder_not_installed` |
| `Encrypter` (`EncrypterToken`) | framework (v2 `Application`, keyed by `APP_KEY` / `APP_PREVIOUS_KEYS`) | webhooks: seals endpoint secrets (purpose bound to the endpoint), opens them per attempt ([RFC-0035](rfcs/0035-webhooks.md) §5.3) | webhooks refuses to boot (fail closed) |
| `WebhookServiceToken` *(owned by `@strutvane/webhooks`; [RFC-0035](rfcs/0035-webhooks.md) §12, Accepted)* | webhooks | **app code only** (the `webhooks()` service). No add-on may consume it until a framework capability exists | `webhooks()` throws `webhooks_not_installed` |
| `ReceiptStoreToken` *([RFC-0035](rfcs/0035-webhooks.md) §7.3)* | webhooks (`DatabaseReceiptStore`); the app may rebind it (`MemoryReceiptStore` in tests) | webhooks only. No other add-on binds or consumes it | Always bound by webhooks' provider |
| `WebhookHttpClientToken` *([RFC-0035](rfcs/0035-webhooks.md) §6.1)* | the app, optionally (a faked `HttpClient` in tests) | webhooks only. Deliveries never use `HttpClientToken` | webhooks builds its own client (SSRF guard, its resolver with a timeout, no redirects, `endpoints.allow` and `endpoints.ports` only); an app-bound client still gets those rules per request |
| `FeatureFlags` (`FeatureFlagsToken`) *(owned by `@strutvane/feature-flags` until a framework contract exists; [RFC-0034](rfcs/0034-feature-flags.md) §10–11, Accepted)* | feature-flags | **app code only** (the `Feature` facade). No add-on may consume it until it becomes a framework capability in `/contracts` + `/core` (catalogue F9), because add-ons never import each other | `Feature.*` throws `feature_flags_not_installed` |
| `FeatureDefinitionsToken`, `FeaturePlanResolverToken` *([RFC-0034](rfcs/0034-feature-flags.md), Accepted)* | the app (`app/providers/features.provider.ts`) | feature-flags (definitions read in `boot()`; the plan resolver once per scope view, 250 ms budget) | No definitions: one boot warning, and `GET /api/_features` answers `{ data: {} }`. No plan resolver: no plan, so plan overrides never apply. A billing add-on can't bind the resolver until it is a framework token |
| `ResourceViewsToken` *(owned by `@strutvane/resource-views`; [RFC-0037](rfcs/0037-resource-views.md) §4.1, Accepted)* | the app (`app/providers/resource-views.provider.ts`, from `app/views/index.ts`; or `createResourceViewsProvider({ views })`, never both) | resource-views (read once in `boot()`). No other add-on may bind or consume it | No views: no screens, nothing logged |

- **`PermissionProvider.filterableFields(actor, resourceType)`** is an optional member of the contract (contracts `c0161e8`). When a provider implements it, the framework intersects the returned set with its own client-queryable fields (which already exclude `hidden` fields) and rejects filters, sorts and search on any other field; when it is absent, the framework uses its own set. `@strutvane/auth` returns exactly the fields the actor may read ([07 §4.2](07-package-auth.md#42-policies-generated-per-model-owned-by-you)).
- **`ResourceCatalog.describe(type)`** returns a resource's `type`, `table`, comparable `columns`, and optional `tenantColumn` / `ownerColumn` (the owner column is inferred: `owner_id`, else `user_id`, referencing `users`); `undefined` for an unknown or internal table, and for a type two tables share. A missing `tenantColumn` means platform-wide data. Rules may use the reserved aliases `tenantId` and `ownerId`; the framework maps them to those columns both ways ([RFC-0027](rfcs/0027-framework-0.5.5-0.5.7-surface.md) §3.1).
- **The role map's decisions add no connection.** `config/auth.ts` roles are compiled inside auth and their decisions reach the framework only through `PermissionProvider` (`can`, `filterFor`, `filterableFields`).
- **The framework reads two keys of the app's `config/auth.ts`** *(shipped in framework 0.5.6; not one of the six mechanisms of §2; a **time-boxed exception**: [RFC-0027](rfcs/0027-framework-0.5.5-0.5.7-surface.md) §3.3.4 and §10 Q2 decided it moves in 0.6, [framework#84](https://github.com/vishwajit-vm/strutvane-framework/issues/84); 0.6 still reads the old key with a deprecation warning, 0.7 stops)*. Read-only, from the `auth` config tree when the app lists it, else by importing the plain-data `config/auth.ts`; never from auth's code: (1) `generatedResources` at boot (`'admin-only'` by default, `'role-map'` to let the provider decide for generated resources without a policy file; any other value stops the boot with `invalid_generated_resources`), and (2) the names of `roles` (admin roles left out) for the `node strut permissions` report. In 0.6 `generatedResources` moves to framework config and role names come from an optional `PermissionProvider` member, so §2 keeps its six mechanisms. This line records what ships, not an allowed pattern to copy.

## 4. Hooks: where packages plug into each other's pipelines

| Hook (owner) | Who uses it | For what |
|---|---|---|
| `http.onRequest` (framework) | auth | Resolve `Actor` + `TenantContext` into the request context; answer the auth endpoints (`/auth/sign-in`, …) by returning `response`, and add `headers` (refreshed session cookie) to the eventual response. Per-IP rate limits key on the payload's `clientAddress` |
| `resource.beforeQuery` (framework) | — (no package today) | Narrow the rows an action may touch. The framework gets the policy filter from `PermissionProvider.filterFor()` (§3) and ANDs a hook's filter with it, so a hook can only narrow results, never widen them |
| `resource.beforeWrite` (framework) | auth (`auth.fieldWrite`) | The last check before a create or update reaches the database. Auth refuses (403) a write that sends a field the actor may not write under the policy's field rules |
| `resource.serialize` (framework) | auth (`auth.fieldRead`) | Strip fields the actor may not read (field-level rules) from every record on its way out |
| `resource.after*` (framework) | auth (audit), files (commit or cleanup attached files) *(planned)* | Audit records, file lifecycle |
| `upload.validated` (framework) | files *(planned)* | Scan, quota check, dedupe |
| `manifest.build` (framework) | auth (`auth.fieldManifest`); files *(planned)* | Auth adapts each resource to the actor: fields the actor may not read are left out, fields they may not write are marked `readOnly`. Files will add file widgets and limits. A handler that spreads the rest of a resource passes its `relations` (many-to-many, [RFC-0011](rfcs/0011-manifest-many-to-many.md)) through unchanged; the framework re-checks them after every handler |
| `errors.register` (core) | every package (observability included) | Register error codes and default messages ([RFC-0003](rfcs/0003-errors-and-messages.md)) |
| `http.onRequest` / `http.onResponse` / `errors.unhandled` (framework) | logs | Automatic request and exception logging (the `route` template from `http.onResponse` when known). The viewer at `/_strutvane/logs` answers through `http.onRequest` by returning `response`; its IP allow-list checks `clientAddress` ([RFC-0004](rfcs/0004-logs-package.md)) |
| `http.onRequest` / `http.onResponse` (framework); `queue.job.*` through `QueueManagerToken.listen()` (RFC-0006 §12) | observability ([RFC-0015](rfcs/0015-observability.md)) | A timing handler ordered **before** `auth.identity` (start time, incoming `traceparent`) and `observability.metrics` after it, which answers `/_strutvane/metrics` by returning `response` (closed unless a token or gate is set). `http.onResponse` gives the status and route template; job events give job spans. Every handler is fail-soft. The OTLP export and Prometheus scrapes go to systems outside Strutvane: not package connections |
| `cli.register` (core) | every package *(planned)* | Add `sv` commands (`auth:*`, `files:*`, …). Today packages contribute commands through `strutvane.commands` in their package.json (§6.1) |

**HTTP hook protocol (contracts).** The payloads of `http.onRequest` and `http.onResponse` are defined in `@strutvane/contracts` (`HTTP_HOOKS`, `HttpRequestHookPayload`, `HttpResponseHookPayload`; [RFC-0001](rfcs/0001-contracts-v0.md)), so the framework and every hooking package compile against one definition:

- `HttpRequestHookPayload`: `request`, `actor`, `tenant`, and optionally `clientAddress`, `headers`, `response`. A handler may set `actor`/`tenant`, add response `headers`, or answer by setting `response` (it then caps request bodies itself, because routing and the framework body limit are skipped).
- `clientAddress` is the directly connected peer address. It is read from `X-Forwarded-For` only when the app sets `trustProxy` (a proxy it controls), never otherwise. Controls keyed by client address (per-IP rate limits, IP allow-lists) use it, and fail closed when it is unknown.
- `HttpResponseHookPayload`: `request`, `status`, `requestId`, and optionally `route`, the matched route template (`/api/v1/invoices/:id`). It is observe-only.

**Resource and manifest hook payloads (framework).** The framework defines these payloads; they are not part of `@strutvane/contracts` yet. `resource` is the model name, `type` its permission prefix (`InvoiceLine` → `invoiceLine`), `actor` the request's `Actor` or `null`.

| Hook | Payload | What a handler may do | When it runs |
|---|---|---|---|
| `resource.beforeQuery` | `resource`, `action`, `actor`, `filter` (the policy filter) | Return `{ filter }`; it is ANDed with the policy filter | Each time the framework computes a policy filter: lists, show, update, delete, included relations and reference checks |
| `resource.beforeWrite` | `resource`, `type`, `action` (`create` \| `update`), `actor`, `tenantId`, `input` (frozen: only the validated fields the client sent) | Refuse the write by throwing a Strutvane error (auth throws `ForbiddenError`, 403). It cannot change `input` | After the actor is allowed the action (for an update, after the row is found in scope) and before the resource's own `beforeCreate` / `beforeUpdate` hooks |
| `resource.serialize` | `resource`, `type`, `actor`, `record` (`hidden` fields already removed) | Return the payload with a changed `record` | For every record leaving the API: lists, show, create and update responses, included relations; before the resource's `transformResponse` |
| `manifest.build` | `actor`, `manifest` (`ResourceManifest`) | Return the payload with a changed `manifest`. Handlers may remove or narrow, never add, `relations` entries | Each time the manifest is built for an actor. After the last handler the framework prunes `relations` (RFC-0011 §2, final pass): a relation whose target is gone is dropped, a title field the target no longer describes falls back to `id`, an unknown kind is dropped. From RFC-0020 (planned for 0.6) the pass also prunes **fields**: a `belongsTo` field whose target (for example the `User` directory) is gone falls back to the plain form, with no picker. The v2 runtime runs no handlers and applies the same pass as its last step |

Auth registers its three handlers (`auth.fieldRead`, `auth.fieldWrite`, `auth.fieldManifest`) from the policies' field rules. They touch only fields that carry a rule, derive `type` from `resource` when it is missing, and fail closed: an error in a handler fails the request (500 or the thrown error), never returns a restricted field. Filters, sorts and search on unreadable fields are refused separately through `PermissionProvider.filterableFields` (§3).

## 5. Domain events: who emits, who reacts

| Event | Emitted by | Reacted to by |
|---|---|---|
| `<model>.created` / `.updated` / `.deleted` *(not yet available to add-ons on the v2 ORM: [framework#91](https://github.com/vishwajit-vm/strutvane-framework/issues/91))* | framework | notify, search, webhooks (only names listed in `config/webhooks.ts`, only their `fields`; at-most-once until the RFC-0006 outbox; [RFC-0035](rfcs/0035-webhooks.md) §3); media-library, tags, comments, activity-log once available (until then they clean up through explicit calls and sweeps) |
| `auth.user.registered`, `auth.login.failed`, `auth.role.assigned` | auth | notify (welcome email), logs/security |
| `tenant.created`, `tenant.suspended` | auth | files (provision storage prefix), billing *(future)* |
| `file.uploaded`, `file.scanned`, `file.deleted` | files | files (variants), search, audit |
| `logs.cleared`, `logs.exported` | logs | audit (who cleared or exported logs) |
| `auth.social.linked`, `auth.social.unlinked`; `login` with `method: 'social'` *(planned; [RFC-0025](rfcs/0025-social-accounts-binding.md), Accepted)* | auth (when social-login links, unlinks or signs in through `SocialAccountsToken`) | audit, notify ("a new sign-in method was added") |
| `feature_flags.changed`, `feature_flags.cleared`, `feature_flags.purged` *([RFC-0034](rfcs/0034-feature-flags.md) §4.4, payload v1 with `eventId`)* | feature-flags (after the write commits) | activity-log / audit *(future)*, app listeners |
| any app event listed in `config/webhooks.ts` with `listen: true` *([RFC-0035](rfcs/0035-webhooks.md) §3)* | the app | webhooks: one delivery per subscribed endpoint of the event's tenant, keyed by `idempotencyKey`; at-most-once until the outbox; for guaranteed delivery the app calls `webhooks().send()` inside its transaction |
| `webhooks.endpoint.disabled` *(payload v1 `{ endpointId, reason }`, in the tenant; never the URL)* | webhooks (after the disabling write commits) | app listeners (tell the team), notify *(future)*; never deliverable as a webhook (the catalogue refuses `webhook*` names) |

Events will be delivered at-least-once through the outbox ([RFC-0006](rfcs/0006-queues-and-background-work.md)). Until it ships, the event bus is in-process and at-most-once: an event emitted after a commit is lost if the process dies in between, so emitters that matter for audit also write a log line. Every consumer must be idempotent, keyed by `idempotencyKey` (or the event's own id).

## 6. Installer `enhances`: what appears when packages meet

Install order doesn't matter. Whichever package is installed second adds the connecting pieces.

| Installing… | …when this is present | Adds |
|---|---|---|
| auth | framework | auth migrations, `/api/v1/auth/*` routes, permission sync for every model, admin seed, protects all existing resources |
| auth | ui | login, register, forgot/reset, MFA, profile, users/roles admin, tenant switcher screens |
| ui | framework | `web/` shell with pages for every existing model |
| ui | auth | the same auth screens as above (so either order gives the same result) |
| files | framework | `config/filesystems.ts` cloud disks, `files` + `attachments` migrations, `file`/`image`/`files` field types, cleanup + variant jobs, `.env` + `.env.example` keys |
| files | ui | dropzone, progress, preview and gallery widgets registered for file fields |
| files | auth | file permissions (`file.download`, `file.delete`) and download policy integration |
| logs | framework | request and exception logging, viewer route `/_strutvane/logs`, `config/logs.ts`, `LOG_*`/`LOGS_*` keys in `.env` + `.env.example` |
| logs | auth | `logs.view`, `logs.export` and `logs.clear` permissions; tenant-scoped viewer |
| logs | ui | "Logs" entry in the app menu |
| observability | framework | `config/observability.ts`, the provider, the metrics route, and `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SERVICE_NAME`, `OBSERVABILITY_METRICS_TOKEN` in `.env` + `.env.example` (empty values; never a sample token) |
| observability | auth | nothing written (decision #149): an app that binds `permissionGate()` grants `observability.view` in its own role map |
| feature-flags | framework | `config/feature-flags.ts`, `app/features/index.ts`, `app/providers/features.provider.ts`, both providers in `bootstrap/providers.ts`, the overrides migration (the tenant table only when teams are on), `FEATURE_FLAGS_STORE` in `.env` + `.env.example`, the `/api/_features` routes, `features:purge` ([RFC-0034](rfcs/0034-feature-flags.md) §9) |
| feature-flags | auth | `feature_flags` in `wildcardExclude` of `config/auth.ts`; no role is granted `feature_flags.*` by default (the app grants exact names) |
| feature-flags | ui | nothing written: the two screens arrive through the manifest's `screens` member |
| resource-views | framework | `config/resource-views.ts` (key `resourceViews` in `config/index.ts`), `app/views/index.ts` (an empty list with a commented example), `app/providers/resource-views.provider.ts` and its line in `bootstrap/providers.ts`; no migration, route or `.env` key ([RFC-0037](rfcs/0037-resource-views.md) §4.5) |
| resource-views | auth | nothing written (decision #149): each screen uses the model's own `<type>.viewAny`; a custom permission is granted in the app's role map |
| resource-views | ui | nothing written: the screens arrive through the manifest's `screens` member and are drawn from the ui release that supports `resource-board` / `resource-calendar` v1 (hub#102) |

| media-library | framework | `config/media.ts`, the `create_media_table` migration (with the tenant column when tenancy is on), the provider in `bootstrap/providers.ts`, `MEDIA_DISK` and `MEDIA_QUEUE` in `.env` + `.env.example`, the `/api/_media` routes, `media:clean` ([RFC-0033](rfcs/0033-media-library.md) §10) |
| media-library | auth | nothing written (decision #149): access follows the owning record's policy; the manager list needs `Media viewAny` in the app's own policy |
| media-library | ui | nothing written in 0.1: no screens; the JSON API is used from app pages |
| media-library | files | nothing written: the two never import each other and only share disks through `StorageManager` (decision #165) |

| form-builder | framework | `config/form-builder.ts` (key `formBuilder` in `config/index.ts`), `app/policies/form-builder.policy.ts` (deny-all), the `create_form_builder_tables` migration (tenant columns, and the global endpoints table, only with tenancy), `FormBuilderServiceProvider` in `bootstrap/providers.ts`, `FORM_BUILDER_DISK` in `.env` + `.env.example`, the `/api/_forms` routes, `form-builder:prune` ([RFC-0040](rfcs/0040-form-builder.md) §12) |
| form-builder | auth | nothing written (decision #149): the API follows the app's `FormBuilder` policy; `form_builder.view` for the screens is granted in the app's role map |
| form-builder | ui | nothing written: the two read-only screens arrive through the manifest's `screens` member; ui has no guest form renderer, so the app renders public forms itself |
| form-builder | files, media-library | nothing written: they never import each other and only share disks through `StorageManager` |

| webhooks | framework | `config/webhooks.ts` (key `webhooks` in `config/index.ts`), `app/policies/webhook-endpoint.policy.ts` (deny-all), the `create_webhook_tables` migration (tenant columns on endpoints, deliveries and attempts; global receipts and tenants tables), `WebhooksServiceProvider` in `bootstrap/providers.ts`, the `/api/_webhooks` routes, `webhooks:retry` (every minute) and `webhooks:prune` (daily) scheduled by the provider, `webhooks:reseal`; no `.env` key (incoming secrets are app keys the app names) ([RFC-0035](rfcs/0035-webhooks.md) §10) |
| webhooks | auth | nothing written (decision #149): the API follows the app's `WebhookEndpoint` policy; `webhooks.view` and any per-event permissions are granted in the app's role map |
| webhooks | ui | nothing written: the two read-only screens arrive through the manifest's `screens` member; endpoints are created through the API (no form screen type) |
| webhooks | notification-channels, observability, form-builder | nothing written: they never import each other |

`sv remove <pkg>` reverses only that package's pieces and keeps every file you edited (it lists them).

### 6.1 Contributions declared in package.json (loaded by the CLI)

Besides its installer, a package can contribute to an app through the `strutvane` field of its own package.json. The CLI reads these at run time from the app's `node_modules`; there is no import between packages.

```json
{ "strutvane": { "commands": "./dist/commands.mjs", "installer": "./dist/installer.mjs",
                 "templates": "./dist/templates.mjs", "migrations": "./migrations",
                 "compat": "^0.1.0" } }
```

| Key | What it contributes | Loaded by |
|---|---|---|
| `commands` | `sv` commands (`auth:user:create`, `tenant:create`, …) | every `sv` run (`sv help` lists them) |
| `installer` | The package's installer | `sv add` |
| `templates` | Templates for owned files | `sv upgrade` |
| `migrations` | SQL migrations in `<folder>/<dialect>/*.sql` (e.g. `migrations/postgres/`) | `sv migrate`, `sv migrate:status` (framework commands) |
| `directories` | Internal tables the package serves a read-only directory for (`["users"]` for auth, [RFC-0020](rfcs/0020-relations-to-users.md) §3b; planned for 0.6). Data only: `migrate` reads it to say whether `?include=` of a `belongsTo` to that table will work, never naming a package or running app code | `node strut migrate` |

**Code contributions.** `commands` and `templates` are read only from dependencies listed in the app's own package.json with a contributor name (`@strutvane/*`, `strutvane-plugin-*`, `@scope/strutvane-plugin-*`); an `installer` only from the package named in `sv add`. In every case a third-party package must declare a `strutvane.compat` range the CLI satisfies (exit 7, `MISSING_COMPAT` / `INCOMPATIBLE_PACKAGE`), and the module must resolve, symlinks followed, inside the package's own folder in `node_modules` (`UNSAFE_CONTRIBUTION`) ([09 §11](09-cli-reference.md#11-extensibility-commands-from-packages-and-plugins)).

**Package migrations** run as the database owner role, so they pass a stricter gate. The CLI passes a package's folder to `sv migrate` / `migrate:status` only when **all** of these hold:

1. **Direct dependency:** the package is listed in the app's package.json. A transitive dependency never counts.
2. **Contributor name:** the same rule as code contributions.
3. **Enabled:** `strutvane.config.ts` has a value import from the package, which is what `sv add` writes when it registers the provider. Being installed is not enough, and an `import type` does not count.
4. **Compatible:** a third-party package declares a satisfied `strutvane.compat` (otherwise exit 7, `MISSING_COMPAT` / `INCOMPATIBLE_PACKAGE`).
5. **Contained:** the declared folder is a relative path and, symlinks followed, resolves inside the package's own folder in `node_modules` (otherwise `UNSAFE_CONTRIBUTION`).

A package that fails 1–3 is silently ignored by `sv migrate`, and `sv doctor` warns about it. A package that passes 1–3 but fails 4 or 5 stops the command, and `sv doctor` reports a failure.

The CLI vets the packages and hands the folders to the command (`ctx.packageMigrations()`). The framework never scans `node_modules` itself and applies no package migrations when it is not given any (an older CLI). As defence in depth it checks again, with `realpath`, that each dialect folder and each `.sql` file stays inside the package folder. `sv migrate --pretend` lists the package migrations with their package, and `sv migrate:status` names it in the `Source` column. Ordering and drift rules are in [06 §3.4](06-package-framework.md#34-package-migrations).

`@strutvane/auth` uses this to ship its identity tables (`migrations/postgres/<timestamp>_strutvane_auth_identity.sql`, idempotent), so `sv migrate` creates them ([07 §2.3](07-package-auth.md#23-migrations-default-tables-prefix-configurable-eg-auth_)).

## 7. Scenarios: every combination behaves sensibly

| Installed | Behaviour |
|---|---|
| framework only | API with validation, errors, storage (local) and OpenAPI. Permission provider required outside `local` (§3). |
| framework + auth | The above, plus identity, RBAC, tenancy (RLS), audit. Every resource is protected. |
| framework + ui | Generated UI with no login (dev only). Production boot refuses unless public access is declared. |
| framework + auth + ui | The full experience ([05](05-developer-experience.md)). |
| + files | File fields work end-to-end: upload, validation, storage, widgets, secure downloads. |
| + log-viewer | Logging itself is in the framework (ADR-0022): every request and error is logged with redaction. The viewer (`@strutvane/log-viewer`) at `/_strutvane/logs`: local-only, or permission-gated with auth, or with `LOG_VIEWER_TOKEN` in `APP_ENV=local` or the environments the app lists (also from Docker; [RFC-0026](rfcs/0026-dev-tool-access-tokens.md), Accepted). Remove with `node strut remove log-viewer`. |
| + social-login | Without auth: the app binds its own `SocialAccounts` adapter, or every social sign-in fails closed. With auth: sign-in, sign-up (only where auth's and social-login's registration are both on), linking and unlinking work with no glue code, and always pass auth's second factor ([RFC-0025](rfcs/0025-social-accounts-binding.md), Accepted; planned for framework 0.6 and the matching auth and social-login minors). |
| ui only (external API) | The UI is built from OpenAPI inference plus `ui.resources.ts`, with OIDC or custom auth through providers. |
| auth only (in an Express/Nest app) | Identity, policies and tenancy via framework adapters ([07](07-package-auth.md)). |
| + feature-flags | Flags resolve from code and database overrides. Without a `PermissionProvider`, every admin request is 403 and the screens are hidden, in every environment. `GET /api/_features` is 401 without an actor unless `clientGuests: true`. With auth, platform operators change global (optionally locked) and plan overrides; tenant admins change only their own tenant's `tenantOverridable` flags ([RFC-0034](rfcs/0034-feature-flags.md)). |
| + resource-views | One screen per valid view, served only to actors whom the view's permission **and** the resource's own policy `viewAny` admit; with no `PermissionProvider` they are hidden in every environment. Every read and every move is the resource's own CRUD API, so policy, field rules, validation and tenancy are the resource's. An invalid view is switched off and logged; the app still boots. Until ui draws the two types, the screens are served but not shown ([RFC-0037](rfcs/0037-resource-views.md)). |
| + media-library | Media attached to any record that has a policy: uploads are checked from their bytes, JPEG/PNG/GIF/WebP metadata is stripped, conversions run on the queue (sharp when installed), and every download is policy-checked or a signed link. Public disks are refused. Without `ModelCatalogToken` (framework < 0.6) the app registers its classes or opts into plain rows, or the boot fails. With files installed too, each keeps its own tables ([RFC-0033](rfcs/0033-media-library.md), decision #165). |
| + form-builder | Forms are built through the JSON API or app code (no editor screen in 0.1) and published as immutable versions. Public forms take answers at `/api/_forms/public/<key>` from same-origin pages the app renders; members forms only from signed-in members of the form's tenant whom the `FormBuilder` policy's `submit` allows. Every answer is validated on the server against the current version; uploads are typed from their bytes and stored on a private disk (public disks refused at boot); submissions are rate limited per address and per form and guarded by a honeypot. No `FormBuilder` policy: every admin route denies. No `PermissionProvider`: the screens are hidden in every environment. With tenancy, forms, versions and submissions are tenant tables under RLS, and notify addresses must match `notify.allowedDomains`. Retention and `form-builder:prune` delete old answers and their files ([RFC-0040](rfcs/0040-form-builder.md)). |
| + webhooks | Teams register HTTPS endpoints for events the app lists in `config/webhooks.ts`; each delivery is signed (Standard Webhooks v1), retried with backoff from its own queue, and logged without response bodies. Every attempt resolves DNS with a timeout, refuses private, link-local and metadata addresses and non-allowed ports, and never follows redirects. Secrets are encrypted with `APP_KEY` and shown once. No `WebhookEndpoint` policy: every admin route denies. No `PermissionProvider`: the screens are hidden and events that name a permission can't be subscribed to. With tenancy, endpoints, deliveries and attempts are tenant tables under RLS, and one team's slow receivers are capped at `maxInFlightPerTenant`. Bridged events are at-most-once until the outbox; `send()` inside a transaction is guaranteed. Incoming webhooks: `verifiedWebhook()` checks signature, timestamp and replay ([RFC-0035](rfcs/0035-webhooks.md)). |
| + observability | Off unless configured: no export without `OTEL_EXPORTER_OTLP_ENDPOINT`, and the metrics endpoint answers the app's 404 until `OBSERVABILITY_METRICS_TOKEN` is set or a gate is bound. Invalid telemetry settings never stop boot ([RFC-0015](rfcs/0015-observability.md)). |

## 8. Version compatibility

- Every package declares `peerDependencies` on `@strutvane/contracts` and `@strutvane/core` with the same major version, i.e. the shared release train ([10](10-repositories-publishing-versioning.md)).
- `sv doctor` checks all installed `@strutvane/*` versions against each other, and explains any mismatch along with the exact command to fix it.
- The nightly `integration` repo installs every combination from §7 and runs the generated apps' tests. This catches broken connections before users do.

## 9. Checklist for a new package or connection

- [ ] Which of the six mechanisms (§2) does it use? Never a direct import.
- [ ] New contract types? Then write an RFC and a contracts release on `next` first.
- [ ] New container token? Add a row to §3, including its behaviour when nothing provides it.
- [ ] New hooks or events? Add rows to §4/§5. Event consumers must be idempotent.
- [ ] Installer `enhances` in both directions? Add rows to §6, and confirm install order doesn't change the result.
- [ ] Contributes commands, an installer, templates or migrations through package.json? Follow the gate in §6.1.
- [ ] Scenario rows in §7 updated, and the integration repo covers them.
- [ ] Error codes and messages registered ([RFC-0003](rfcs/0003-errors-and-messages.md)).
