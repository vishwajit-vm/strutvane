# RFC-0040: `@strutvane/form-builder` 0.1, admin-designed forms with server-side validation

- **Status:** Accepted (2026-12-29, delegated by the project lead). Accepted with the amendments of the architecture review folded in (decision #166); the implementation changes they need are listed in §17.
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/form-builder` only (repo vishwajit-vm/strutvane-form-builder, branch `feat/form-builder-0.1`). No framework change; the gaps it found are listed in §11 (framework#95 filed for the ones without an issue).
- **Blueprint:** hub package checklist item 43 ("admin-designed forms and tenant custom fields", phase 7), `docs/18-v2-blueprint.md`.
- **Related:** ADR-0007 (tenancy and RLS), ADR-0008 (policy semantics), RFC-0002 (storage and uploads), RFC-0003 (problem codes and messages), RFC-0016 (admin screens from the manifest), RFC-0029 (framework extension points), integration map §2–3.

## 1. Summary

Laravel has no first-party form builder; the closest equivalents are community Filament plugins that store admin-built forms *(unverified, names not checked)* and the hosted services (Typeform, Google Forms, Tally). `@strutvane/form-builder` gives a Strutvane app the same in its own database: an admin designs a form (contact form, job application, event registration, internal request), publishes it, and people fill it in through a public link or as signed-in members, on a page the app renders (ui has no guest-facing form renderer in 0.1, gap 14). Every answer is checked **on the server** against a validator compiled from the form's definition; the browser never decides what is valid.

```ts
// app code (trusted, like the ORM): build and publish a form
import { forms } from '@strutvane/form-builder'
const form = await forms().create({
  name: 'Contact us',
  access: 'public',
  fields: [
    { name: 'email', type: 'email', label: 'Your email', required: true },
    { name: 'topic', type: 'select', label: 'Topic', options: [{ value: 'sales', label: 'Sales' }, { value: 'support', label: 'Support' }] },
    { name: 'message', type: 'textarea', label: 'Message', required: true, rules: { maxLength: 2000 } },
  ],
  settings: { notify: ['team@example.com'], retentionDays: 180 },
})
await forms().publish(form.id)            // version 1; form.publicKey is the link's secret
```

```text
GET  /api/_forms/public/<publicKey>      → the published definition (labels, types, options, rules) to render
POST /api/_forms/public/<publicKey>      → submit (JSON, or multipart when the form has file fields)
GET  /api/_forms/submissions?form=<uuid> → the team's submissions (FormBuilder policy: viewSubmissions)
GET  /api/_forms/<uuid>/export           → CSV of every submission, formula-safe (exportSubmissions)
```

Defaults that keep it safe: admin routes are **denied by default** (policy target `FormBuilder`, installer stub denies everything); forms, versions and submissions are **tenant-scoped** (ORM scope, PostgreSQL RLS, composite tenant foreign keys); a public link carries an unguessable 128-bit key; a private form, a draft and a missing form answer the **same 404**; submissions are **rate limited per address and per form** and guarded by a **honeypot**; uploads go through the framework's streaming multipart parser, are judged by **sniffed** type, never the client's, and are stored only on a **private** disk (a public disk is refused at boot); CSV cells that a spreadsheet would run as a formula are **neutralised**; submissions can be **deleted** one by one and **pruned** after a configurable retention.

## 2. Goals and non-goals

| In 0.1 | How |
|---|---|
| Forms with fields of nine types: `text`, `textarea`, `number`, `email`, `select`, `multiselect`, `checkbox`, `date`, `file` | a definition document (§4), checked on every write |
| Per-field rules compiled to a server-side validator | `compileForm(definition)` returns a **Standard Schema V1** validator (§5) |
| Draft → publish → versions; submissions keep their version | `form_builder_versions` rows are immutable (§3) |
| Public forms (link with a secret key) and members-only forms | `access: 'public' \| 'members'` (§6) |
| Submissions stored per tenant, listed, shown, deleted, exported as CSV | `form_builder_submissions` (§3), JSON API (§6), CSV writer (§7) |
| File uploads | the framework's `parseMultipart` + `UploadedFile.validate()` + `store()` on a configured private disk (§8) |
| Notification on submission | the framework's `NotificationManagerToken`, `mail` channel, to addresses listed on the form (§9) |
| Spam protection | honeypot field + rate limits (per address and form, per form); no third-party CAPTCHA (§6.3) |
| PII retention | per-form `retentionDays`, `node strut form-builder:prune`, delete endpoint (§10) |
| Admin screens | two read-only RFC-0016 `table-timeline` screens: Forms and Form submissions (§6.5) |
| The public page | **not in 0.1**: the app renders the form from `GET /public/<key>` itself (gap 14) |
| Installer | `node strut install:form-builder` (§12) |

**Non-goals for 0.1:**

- **A drag-and-drop editor screen.** The 0.5 manifest has only `table-timeline` and `widget-grid` screen types (RFC-0016); there is no editor screen type. Admins edit forms through the JSON API (which a future screen will call) or app code. Gap 1, §11.
- **Tenant custom fields on existing models** (the checklist's second half: "add a *Region* field to Deals for my team"). It needs per-tenant fields in the manifest, in `resource.serialize` and `resource.beforeWrite`, and a JSON column the generated CRUD API validates; none of that is reachable from an add-on in a typed way today. Gap 2, §11. It gets its own RFC.
- Conditional logic (show field B when A = x), multi-page forms, calculated fields, payment fields, signatures.
- User-defined regular expressions as rules (a ReDoS risk; §14 Q3).
- Third-party CAPTCHA (Turnstile, hCaptcha): an outbound call and a privacy decision; later, behind a config switch.
- Cross-origin embedding (CORS) of public forms; 0.1 serves same-origin pages (the app's own UI or a page it renders).
- Domain events for submissions (gap 6) and webhooks.
- Translated labels per locale (one text per label in 0.1).

## 3. Storage

Four tables, written by the installer's migration `create_form_builder_tables` (fixed name, so installing twice never makes a second copy). Names carry the package prefix, so they never collide with an app's own `forms` table. All four are `{ internal: true }`: the generated CRUD API never serves them, so this package is the only writer and every write passes its checks.

**`form_builder_forms`**

| Column | |
|---|---|
| `id` | `t.id()`, internal only |
| `uuid` | string(36), UUIDv7 from `IdGeneratorToken`, unique: the id used in every URL and in the export, so auto-increment ids never show a tenant's volume |
| `tenant_id` | `t.tenant('<column>')` in a tenancy app |
| `name` | string(200) |
| `status` | string(16): `draft` (never published), `published`, `closed` |
| `access` | string(16): `public`, `members` |
| `public_key` | string(32): 22 characters of base64url from 16 random bytes; unique (with the tenant prefix the schema builder adds; global uniqueness comes from `form_builder_endpoints`) |
| `draft` | json: the definition being edited (§4) |
| `current_version` | integer, default 0 (0 = never published) |
| `settings` | json: `{ notify, successMessage, retentionDays }` (§4.3) |
| `created_by` | string(64), nullable: the actor id that created it |
| `created_at`, `updated_at` | `t.timestamps()` |

**`form_builder_versions`** (immutable once written): `id`, tenant, `form_id` (`constrained('form_builder_forms')`, cascade), `version` integer, `definition` json, `created_by` string(64) nullable, `created_at` timestamp; unique `(form_id, version)`.

**`form_builder_submissions`**: `id`, `uuid` (UUIDv7, unique; the public id, as for forms), tenant, `form_id` (cascade), `version_id` (`constrained('form_builder_versions')`, cascade), `answers` json (only declared fields, normalised; file fields hold stored-file descriptors), `submitter_id` string(64) nullable (the actor id for members forms; never set for guests), `created_at` timestamp; index `(form_id, id)`, index `(created_at)`.

No IP address, user agent or other request metadata is stored: rate limiting works on hashed addresses in the cache, which expire (§6.3).

**`form_builder_endpoints`** (`{ global: true }` in a tenancy app): `id`, `key_hash` string(64) unique (SHA-256 of the public key, **hex**, so a case-insensitive MySQL collation can't merge two keys), `owner_tenant` uuid nullable (the form's tenant; `null` without tenancy), `form_id` integer. One row per form, written in the same transaction as the form. The table has no row-level security (a guest has no tenant yet), so it **never holds the key itself**: a read of it can't be turned into working submit links. A key carries 128 random bits, so an unsalted hash can't be reversed by trying keys. **The table is an index, never the authority:** the presented key is checked again against the form's own `public_key` inside the form's tenant (§6.2). It does hold cross-tenant metadata (which tenants have forms, and how many), listed in §13's residual risks; putting the tenant in the link instead (`/public/<tenantId>/<key>`, as RFC-0033 §8.3 signs media links) would remove the table and is the 0.2 question §14 Q8.

**Why a global endpoint table?** A guest who opens a public link has no tenant, and on PostgreSQL the RLS policies of the tenant tables return no row without one, even inside `runWithoutTenant` (the policies read `app.tenant_id`). So the link's key is resolved in a small global table that holds no form content, and everything after that runs in the form's tenant (`runWithTenant(owner_tenant, …)`): loading the form, validating, storing the submission. The key is the only thing the global table can be searched by. Not a foreign key to the form (a global table referencing a tenant table would need the composite key); the service deletes it in the same transaction as the form.

**Stored JSON is checked again on read.** `draft`, `definition` and `settings` are parsed and run through `checkDefinition` (or the settings check) before use, so a hand-edited row can't bypass the write checks; a stored value that fails is `503 form_builder_unavailable`, logged with the form's uuid.

**Table names already taken:** the installer refuses when an app table already uses one of the four names (as RFC-0034 §9 does).

**Composite tenant keys.** Between tenant tables the schema builder makes `form_id` and `version_id` composite `(tenant, key)`, so the database refuses a submission pointing at another tenant's form or version, even from raw SQL (tested on SQLite and PGlite).

## 4. The form definition

### 4.1 Shape

```ts
export type FieldType = 'text' | 'textarea' | 'number' | 'email' | 'select' | 'multiselect' | 'checkbox' | 'date' | 'file'

export interface FieldDefinition {
  readonly name: string                 // ^[a-z][a-z0-9_]{0,39}$, unique in the form
  readonly type: FieldType
  readonly label: string                // plain text, 1–200 code points
  readonly help?: string                // plain text, ≤ 500
  readonly placeholder?: string         // plain text, ≤ 200
  readonly required?: boolean           // default false
  readonly options?: readonly { readonly value: string; readonly label: string }[] // select, multiselect only
  readonly rules?: FieldRules
}

export interface FieldRules {
  readonly minLength?: number; readonly maxLength?: number     // text, textarea, email
  readonly min?: number; readonly max?: number; readonly integer?: boolean  // number
  readonly after?: string; readonly before?: string            // date, YYYY-MM-DD, inclusive
  readonly minItems?: number; readonly maxItems?: number       // multiselect
  readonly accept?: readonly string[]; readonly maxSize?: number; readonly maxFiles?: number // file
}

export interface FormDefinition { readonly fields: readonly FieldDefinition[] }
```

### 4.2 Checks on every write (`checkDefinition`)

- At most 50 fields; names unique, not the honeypot field name, not `__proto__`/`constructor`/`prototype`.
- **Text is plain text.** Labels, help, placeholders and option labels are stored as typed but NFC-normalised and trimmed, and are **refused** when they contain control, format (bidi overrides, zero-width characters other than ZWJ/ZWNJ), private-use or unassigned code points. They are never HTML: the API serves them as JSON strings, `@strutvane/ui` draws them as text, and the API's CSP forbids everything. That is the stored-XSS defence (§13), not escaping on the way in.
- Rules are type-checked: a rule a type doesn't support is `rule_not_supported`; numbers are finite; `minLength ≤ maxLength`; `text`/`email` `maxLength ≤ 1,000` (default 255), `textarea ≤ 10,000` (default 5,000); `minItems ≤ maxItems ≤ options.length`; `after ≤ before`.
- `select`/`multiselect` need 1–100 options with unique values (`^[A-Za-z0-9_.:-]{1,64}$`).
- `file`: `accept` is 1–20 MIME patterns. Each entry must be a type the framework's sniffer can produce (`application/pdf`, `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/bmp`, `image/tiff`, `application/zip`, `application/gzip`, `video/mp4`, `text/plain`) or `image/*`; `*/*`, `application/*`, `application/octet-stream`, executable types and active content (`text/html`, `image/svg+xml`, JavaScript, XML that browsers execute: the framework's `ACTIVE_CONTENT`) are refused (`file_type_not_sniffable`, `file_type_not_allowed`), with a hint that Office documents sniff as `application/zip`; `maxSize ≤ uploads.maxFileSize` (config, default 10 MB, hard cap 25 MB); `maxFiles` 1–5 (default 1).
- A definition's JSON is at most 128 KB, and a definition whose largest possible answers would exceed the 256 KB `answers` cap (§6.3) is refused.

Every problem is reported at once (`422 form_builder_validation_failed`, `issues[]` with `path` such as `fields.2.rules.maxLength`).

### 4.3 Form settings

`settings: { notify?: string[] (≤ 10 addresses, checked as email), successMessage?: string (plain text ≤ 500), retentionDays?: number | null (1–3650; null = the config default) }`. Unknown keys are refused.

## 5. Validation: compiled once, run on the server

`compileForm(definition, options?)` returns a `StandardSchemaV1<Record<string, unknown>, Answers>` (the type from `@strutvane/framework/contracts`). Why Standard Schema and not a Zod schema: the framework depends on Zod 4 but does not export it, and an add-on bringing its own Zod would put a second copy in the app (gap 3). Standard Schema is the interface Zod 4, Valibot and ArkType all implement, so any code that accepts a Zod schema through Standard Schema (the framework's `FormRequest`, form libraries) accepts this one.

| Type | Accepts | Output |
|---|---|---|
| `text`, `textarea` | a string; trimmed; `required` means non-empty after trimming; length in code points | string, or `null` when empty and optional |
| `email` | a string ≤ 254 characters matching a conservative address grammar (one `@`, dot-atom local part, LDH domain labels with a dot); no display names, no comments | lowercased domain, local part as given |
| `number` | a finite number (JSON) or a decimal string (multipart: `^-?\d{1,15}(\.\d{1,6})?$`); `integer`, `min`, `max` | number |
| `select` | one of the option values | string |
| `multiselect` | an array of option values (multipart: the field repeated), unique, `minItems`/`maxItems` | string[] in definition order |
| `checkbox` | `true`/`false` (multipart: `on`, `true`, `1`, `false`, `0`, or absent); `required` means it must be `true` (an "I agree" box) | boolean |
| `date` | `YYYY-MM-DD`, a real calendar day, within `after`/`before` | string |
| `file` | uploaded files the HTTP layer measured and sniffed (`{ size, detectedMime, clientName }`) | the same, validated: `accept` matched against the **sniffed** MIME type, `maxSize`, `maxFiles` |

- **Unknown keys are refused** (`unknown_key`), so a client can't smuggle extra data into the stored answers; the honeypot field is the one extra key accepted (§6.3).
- **Every issue at once**, as RFC-0003 issues with catalog messages that never echo the input. Issue codes are the framework's where one exists: `required`, `too_short`/`too_long` (length), `too_small`/`too_big` (number range, `minItems`/`maxItems`), `not_in_list` (options), `invalid_email`, `invalid_date`, `file_empty`, `file_too_large`, `file_type_not_allowed`, `too_many_files`. Package-only codes: `unknown_key`, `rule_not_supported`, `not_integer`, `file_type_not_sniffable`, `notify_domain_not_allowed`.
- The validator is pure (no I/O), deterministic and compiled once per version (cached by version id).
- Public definitions (`GET /public/<key>`) serve the same rules and the `version`, so a UI can show hints; the server still decides. A submission may send the `version` it was rendered from; a stale one is `409 form_builder_conflict` ("This form changed; reload it") instead of confusing field issues.

## 6. HTTP API

All routes are added with `app.addRoutes(…, { prefix: path, group: 'api' })` (default `path` `/api/_forms`; its last segment starts with `_`, so it never meets a resource route). The `api` group brings CSRF on unsafe session requests and the app's `throttle:api` rate limit. Every answer is `no-store` with `nosniff`, `frame-ancestors 'none'` and `default-src 'none'`.

### 6.1 Admin routes (signed in; policy target `FormBuilder`)

| Route | Needs |
|---|---|
| `GET /?status=&cursor=&limit=` | `viewAny`; each listed form also passes `view` (filtered before paging, as tags do, scanning at most 500 rows per page and answering `hasMore` with a cursor) |
| `POST /` `{ name, access?, fields?, settings? }` | `create` |
| `GET /{form}` | `view`, else the same 404 as a missing form |
| `PATCH /{form}` `{ name?, access?, status?, fields?, settings? }` | `view` (404) and `update` (403); `fields` edits the draft only; `status` may move `published ↔ closed` |
| `POST /{form}/rotate-key` | *(0.2, §14 Q2)* |
| `POST /{form}/publish` | `view` (404) and `update` (403): the draft becomes version `current_version + 1`; at least one field (`409 form_builder_empty_form`) |
| `DELETE /{form}` | `view` (404) and `delete` (403): the form, its versions, submissions and stored files |
| `GET /{form}/versions/{version}` | `view` |
| `GET /{form}/export` | `view` (404) and `exportSubmissions` (403): CSV (§7) |
| `GET /submissions?form=&cursor=&limit=` | the form `view` (404) and `viewSubmissions` (403); without `form`, every form the reader may view and read submissions of |
| `GET /submissions/{submission}` | the form `view` and `viewSubmissions`, else 404 |
| `DELETE /submissions/{submission}` | the form `view` (404) and `deleteSubmissions` (403); its files go too |
| `GET /submissions/{submission}/files/{field}/{index}` | as `GET /submissions/{id}`; streams the file as an attachment (§8) |

`{form}` and `{submission}` are the uuids (§3); the literal routes (`/submissions`, `/public`) are registered before `/{form}`. List endpoints answer the framework's `ListResult` (`{ data, meta: { page: { size, hasMore, nextCursor } } }`), so the RFC-0016 `table-timeline` screens read them as they are.

**Policies.** One target, `{ name: 'FormBuilder' }` (`app/policies/form-builder.policy.ts`, written by the installer, denying everything until edited). The target is not `Form` because that name would collide with an app's own `Form` model and its generated `form.policy.ts`, and the registry would then apply the app's policy to the package's forms. Abilities: `viewAny`, `create` (no form); `view`, `update`, `delete`, `viewSubmissions`, `exportSubmissions`, `deleteSubmissions`, and `submit` (members forms only) with the form `{ id: uuid, name, status, access }`. The stub denies all of them, so members forms take no answers until `submit` is granted. Deny unless `true`; a throw denies.

### 6.2 Public routes

| Route | Who |
|---|---|
| `GET /public/{key}` | `public` forms: anyone (step 1 of §6.3 applies). `members` forms: a signed-in actor in the form's tenant whom `submit` allows. Others: 404, never 401 |
| `POST /public/{key}` | the same; then rate limits (§6.3), validation (§5), storage, notification |

- **Same 404, no enumeration:** an unknown key, a malformed key, a draft, a members form the caller may not submit and a deleted form all answer `404 form_builder_not_found`. A **closed** form answers `409 form_builder_closed` to whoever may see it (the link's holder already knows it exists).
- The definition served is the **current published version** (labels, types, options, rules, `successMessage`, the honeypot field name, `version`); never the draft, the settings' addresses or the retention.
- A submission answers `201 { data: { received: true, message } }`; the id is not returned to the submitter (admins see it).
- **Tenancy:** the key's SHA-256 is looked up in `form_builder_endpoints` only as an index. Inside `runWithTenant(owner_tenant)` the form is loaded and its own `public_key` is compared with the presented key in constant time (`timingSafeEqual` over the hashes); a mismatch is the same `404` and logs a warning (`form-builder: endpoint index mismatch`, form uuid only). The lookup and the tenant work run in **separate transactions**, and no transaction is open when `runWithTenant` starts (a transaction bound to one tenant refuses another). **Members forms never switch tenant:** the request's tenant must already equal `owner_tenant` (else the same 404), and the work runs in the request's own context.

### 6.3 Spam and abuse

- **Honeypot:** the public definition names a field (config `honeypot`, default `website`) that a UI renders hidden from people (off-screen, `tabindex="-1"`, `autocomplete="off"`, `aria-hidden`). A non-empty value is answered exactly like a success (`201`, same body), and nothing is stored or sent. Field names may not equal it.
- **Same origin only** (0.1 has no cross-origin embedding): a `POST /public/{key}` whose `Sec-Fetch-Site` is present and not `same-origin`, or whose `Origin` is present and not the app's origin, is the same `404`. Checked first.
- **Rate limits** (config `rateLimit`), counted with the framework's `RateLimiter` in the app cache, keyed by `HMAC-SHA256(keyring.derive('form-builder.rate-limit'), bucket)`; `KeyringToken` is required (always bound by the v2 `Application`), so no raw address is stored and every process with a shared cache counts the same bucket. Over a limit: `429 form_builder_rate_limited` with `Retry-After`. Three steps:
  1. **per address, on any link** (`perAddressAllForms`, default 30 per `perAddressAllFormsWindowSeconds`, default 600), on `GET` and `POST`, counted **before** the key is looked up or the body parsed. Its counter holds no link key, so made-up keys can't each start fresh counters (or fill the cache with them);
  2. **per address and form** (`perAddress`, default 10 per 10 minutes), once the key names a form that takes answers, still before the body is parsed;
  3. **per form** (`perForm`, default 500 per hour), counting **accepted** answers only (valid and not caught by the honeypot), so invalid or honeypot traffic can't use it up; **valid** answers from many addresses still can, which closes the form to everyone for the window (a residual risk, §13; a warning is logged once per window).

  An IPv6 address is counted by its /64 (one client usually holds a whole /64), an IPv4-mapped address as its IPv4 address. Behind a proxy the app must set `trustProxy` or every request shares one address (documented).
- **Size limits:** JSON bodies use the framework's body limit; multipart uses `parseMultipart` limits derived from the form (`maxFiles` per field summed, at most 10; `maxFileSize`; `maxTotalBytes` the form's sum; at most 60 parts; 64 KB per text part; 120 s total); the stored `answers` JSON is at most 256 KB. **Storage budget:** accepted upload bytes per form per hour (`uploads.maxBytesPerFormPerHour`, default 500 MB), counted with the same limiter; over it, `429 form_builder_rate_limited`.
- The honeypot answers sooner than a real success (no write, no mail); a bot can tell, which is acceptable because the honeypot's name is public anyway.

### 6.4 Problems

RFC 9457, lowercase codes from one catalog: `form_builder_invalid_config` 500, `form_builder_not_installed` 500, `form_builder_invalid_query` 400, `form_builder_validation_failed` 422, `form_builder_unauthenticated` 401, `form_builder_forbidden` 403, `form_builder_tenant_required` 403, `form_builder_not_found` 404, `form_builder_closed` 409, `form_builder_empty_form` 409, `form_builder_conflict` 409, `form_builder_rate_limited` 429, `form_builder_unavailable` 503. Request-level problems the framework raises (413, 415, malformed JSON, `file_too_large`) keep the framework's own rendering. Messages and titles never echo input. `form_builder_invalid_config` and `form_builder_not_installed` are never answered for client input (boot and app-code errors only); `form_builder_unauthenticated` applies to the admin routes only (the public routes answer the same 404).

### 6.5 Admin screens (RFC-0016, mechanism 6)

Two `table-timeline` screens registered through `ScreenRegistryToken.for('@strutvane/form-builder')` in `boot()`, audience `tenant` (or `any` without tenancy), permission `form_builder.view` (configurable: `permissions: { view }`) plus a `visible` check of the `FormBuilder` policy's `viewAny`. With auth present nothing is written to `config/auth.ts` (decision #149); the app grants `form_builder.view` in its role map. A resource wildcard (`*.view`) reaches it, which is acceptable because the screens are read-only and every endpoint is authorized by the policy, not the permission. Paths are under `uiPath` (default `/form-builder`), never `/forms`, because RFC-0016 §3.4 stops the boot when a screen path meets a resource's UI path and `forms` is a common table name.

- **Forms** (`/form-builder`): name, status, access, current version, created; detail panel with the draft and settings (JSON); a row link to the submissions of that form.
- **Form submissions** (`/form-builder/submissions`): created, form id, version, a short summary; a `form` filter; detail panel with the answers (JSON).

Labels are catalog keys (`form-builder.screen.*`) registered with `app.addMessages`. The screens are read-only (gap 1).

### 6.6 Connections used (integration map §2; no new mechanism)

| # | Mechanism | Use |
|---|---|---|
| 1 | Contracts | `Actor`, `Problem`, `ValidationIssue`, `ListResult`, `StandardSchemaV1`, `ScreenRegistration`, `StoredFile` |
| 2 | Container tokens | consumed: `ScreenRegistryToken` (through `for('@strutvane/form-builder')`), `PolicyRegistryToken`, `StorageManagerToken`, `NotificationManagerToken`, the cache (for `RateLimiter`), `KeyringToken`, `IdGeneratorToken`, `LoggerToken`, `ClockToken`, `QueueManagerToken` when `notify.queue` is set; `PermissionProvider` only indirectly (the framework checks the screens' permission). Provided: `FormBuilderServiceToken` (the `forms()` service; **app code only**, no add-on may consume it; `forms()` without the provider throws `form_builder_not_installed`) |
| 3 | Hooks | none beyond registering its problem catalog |
| 4 | Domain events | none emitted or consumed in 0.1 (§14 Q9) |
| 5 | package.json contributions | `strutvane.installer` (`install:form-builder`) and `strutvane.commands` (`form-builder:prune`, which prints through the command output, never `console`). The migration is copied by the installer, not shipped through `strutvane.migrations` |
| 6 | HTTP + manifest | `app.addRoutes` under `/api/_forms` in the `api` group; two screens in the manifest's `screens` member |

Dependencies: `@strutvane/framework` as peer + dev only; no other add-on is imported. docs/17 rows are added with this RFC's acceptance: §3, §6 and §7.

**Overlap with other packages (decided, #166):** form-builder uses the framework's `parseMultipart`, `UploadedFile`, `detectMime` and `StorageManager` and re-implements none of them (D21's framework layer, so D21 needs no amendment). `@strutvane/storage` owns field-bound uploads, scanning and quotas; form-builder doesn't scan (the scanner isn't a framework contract, gap 15) and keeps no quota beyond §6.3's budget. media-library: galleries, no overlap. mail-templates: the submission mail is a code-defined notification; editable templates are out of scope. notification-channels: `mail` channel only. webhooks: out of scope until a submission event exists (§14 Q9). None of them imports another.

## 7. CSV export

`GET /{form}/export` streams `text/csv; charset=utf-8` with `Content-Disposition: attachment` and a UTF-8 BOM (spreadsheets read accents):

- Columns: `id` (the submission uuid), `version`, `submitted_at`, then each field of the latest version in order, then fields only older versions had (labels from the newest version that had them). File fields export the client file names, never storage keys.
- **Formula injection:** a cell whose first character is `=`, `+`, `-`, `@`, tab or carriage return is prefixed with `'` (OWASP CSV injection guidance; the `'` stays visible in some tools), after which RFC 4180 quoting applies (quotes doubled, cells with `,` `"` CR LF quoted). Numbers the validator produced are written as numbers (a negative number keeps its sign: it is not text a spreadsheet would evaluate, and it never starts with `=`), every other value as text.
- Keyset paging in batches of 500, at most `export.maxRows` rows (default 50,000). Whether the export was cut is known before the first byte is sent (the service counts up to `maxRows + 1` first), so a cut export carries the header `X-Form-Builder-Truncated: true` (§14 Q5).
- Requires `exportSubmissions`; the export itself is logged (`form-builder: export`, form uuid, row count, actor id) through the framework logger.

## 8. Uploads

- Multipart only for forms with file fields; JSON otherwise (`415` from the framework for the wrong type).
- `parseMultipart(ctx.request, limits)` streams files to temp files, hashes them and sniffs their type (`detectMime`). Validation uses `UploadedFile.validate({ accept, maxSize })` semantics: **the sniffed type decides**, the client's claimed type and file name are informational. Sniffed active content is refused even when a pattern would match.
- Accepted files are stored with `UploadedFile.store('form-builder/<formId>', { storage, disk, tenantId, id })` on the configured disk (default `local`), under the tenant's prefix; the key never contains the client name. **A public disk is refused at boot** (`form_builder_invalid_config`, naming `disk`). Until `StorageManager.isPrivate()` ships (gap 5), the check copies RFC-0029 §5.3's rules exactly, as RFC-0033 §7 does: a `url`, `visibility: 'public'` or a `/storage` mount means public, and a disk not declared in `config/filesystems.ts` (for example one added with `extend()`) is refused, never assumed private. Once `isPrivate()` exists the package calls it and deletes its copy.
- **Cleanup in every path:** temp files are removed in `finally` (`cleanup()`); files stored before a later failure (the insert, a race) are deleted again; deleting a submission or a form deletes its files (best effort, logged by name when the disk refuses).
- Downloads (`GET /submissions/{id}/files/{field}/{index}`) stream from the disk with `Content-Disposition: attachment; filename*=UTF-8''<sanitised name>`, the stored (sniffed) content type, `nosniff` and `Content-Security-Policy: sandbox; default-src 'none'`.

## 9. Notifications

When a form's `settings.notify` lists addresses and the app has a notification manager (`NotificationManagerToken`), each submission sends one mail per address through `route('mail', address)` with a notification defined by this package (`form-builder.submitted`). **Answers are never put in the mail** (they are personal data; the mail leaves the app). A failure is logged by name and never fails the submission. No manager bound: one debug line, nothing sent.

- **Who may be notified.** Without tenancy, `notify` may list any address. **With tenancy, an address must match `notify.allowedDomains` (config, default `[]`), unless the app sets `notify.anyAddress: true` explicitly**: tenant editors are not trusted with outbound mail from the app's domain. A refused address is the issue `notify_domain_not_allowed` on write.
- **No editor text in the subject.** The subject is the catalog text `form-builder.mail.subject`; the form name appears only in the body, as plain text, after the catalog sentence, with the submission uuid.
- **Budgets:** per tenant (per app without tenancy; `notify.perTenantPerHour`, default 100) **and app-wide per address** (`notify.perAddressPerHour`, default 20, keyed by the address's keyed hash outside any tenant), so many tenants can't multiply mail to one address. Over a budget, mails are skipped and a warning is logged.
- **Delivery:** through the queue when `notify.queue` names a connection (default: the app's default connection), after the submission commits; `notify.queue: false` sends after the response is written, with a total budget of 5 s per submission. Verified addresses are 0.2 (gap 12).

## 10. Retention and deletion

- `retentionDays`: per form, else `config.retentionDays` (default `null`, keep). `node strut form-builder:prune [--dry-run] [--tenant=<id>] [--resume-after=<id>]` deletes submissions older than their form's retention, per tenant, in batches of 500, with their files; idempotent. **Which tenants:** the distinct `owner_tenant` values of `form_builder_endpoints` (the package's own index: exactly the tenants that have forms, so no `TenantDirectory` is needed), in a stable order, a page at a time; `--tenant` restricts it. Each tenant runs in its own `runWithTenant(id)` transaction. RFC-0029 §8.3 applies: an id that `runWithTenant` rejects, or a failing read, **stops** the command (never skips), and the last finished tenant is printed for `--resume-after`. Per batch the rows are deleted first (committed), then their files; a file the disk refuses is logged by count and left for the form-folder sweep. The app schedules it (`schedule.command('form-builder:prune').daily()`), as documented in the config file.
- `DELETE /submissions/{id}` and `forms().deleteSubmission(id)` delete one submission and its files.
- Deleting a form cascades to versions and submissions in the database; the service then deletes the files the submissions named and sweeps the form's whole folder (`form-builder/<formId>/`), so files no row names (a submission racing the delete, a crash between storing a file and writing its row) don't outlive the form. Files a disk refuses to delete are logged by count.

## 11. Framework gaps found (0.5.8)

| # | Gap | Effect on 0.1 | Proposed seam |
|---|---|---|---|
| 1 | No editor/form screen type in the RFC-0016 screen set | Forms are edited through the JSON API or app code; the two screens are read-only | a `form-editor` (or generic `record-form`) screen type in ui + framework contracts |
| 2 | No typed way for an add-on to add per-tenant fields to a resource (manifest, serialize, beforeWrite with JSON storage) | Tenant custom fields are out of 0.1 | a "custom fields" seam: a manifest contributor + a JSON column the CRUD API validates through a registered Standard Schema |
| 3 | The framework depends on Zod 4 but exports no schema builder | Validators are hand-built Standard Schema V1 objects | re-export `z` (or a Standard Schema builder) from `/core` |
| 4 | `tenantColumn()` / `readAppTenancy()` not public (RFC-0029 §2, accepted, unreleased) | The provider and installer read tenancy like tags does | RFC-0029 §2 in 0.6 |
| 5 | `StorageManager.isPrivate()` / `StorageDisk.exposure` missing (RFC-0029 §5.3) | The package copies RFC-0029 §5.3's rules to refuse public and undeclared disks (a time-boxed copy, deleted when `isPrivate()` ships) | RFC-0029 §5.3 |
| 6 | No outbox-backed (at-least-once) domain event bus (RFC-0006) | 0.1 emits no submission event (a choice: an at-most-once event on the bus is possible today, as feature-flags does; §14 Q9) | `form_builder.submission_created` with a docs/17 §5 row once the outbox is public |
| 7 | `packageModel(table)` missing (RFC-0029 §10) | The package's ORM calls go through one audited cast (`src/orm.ts`), like tags | RFC-0029 §10 |
| 8 | Two `TenantRequiredError` classes (RFC-0029 §3) | Matched by name and code | RFC-0029 §3 |
| 9 | No row lock (`lockForUpdate`) | Two concurrent publishes are settled by the unique `(form_id, version)` index: the loser re-reads the form and retries once, then answers `409 form_builder_conflict` | `Builder.lockForUpdate()` |
| 10 | `MultipartResult.filesIn()` lists files in upload-completion order, not request order | The files of one field are stored in the order they finished uploading; downloads are addressed by that index | keep request order in `parseMultipart` |
| 11 | The framework's IPv6 grouping (`ipBucket`, used by its throttle) is not exported | `src/ratelimit.ts` groups addresses itself (IPv6 by /64, IPv4-mapped as IPv4) | export `ipBucket` from the root or `/http` |
| 12 | No seam to verify an outside mail address (a confirmation link) | Notify addresses aren't verified; mail is budgeted per team and per address instead (§9) | a verified-address helper next to notifications |
| 13 | *(not a framework gap; settled in §9)* | Mail goes through `notify.queue`, or after the response with `false`, as RFC-0033 §6.3 does for conversions | — |
| 14 | ui has no guest-facing form renderer (RFC-0016 screens are admin-only; decision #144 keeps React out of add-ons) | The app builds the public form page itself from `GET /public/<key>` | a guest form renderer in ui that reads the public definition |
| 15 | `FileScanner` is owned by files and is not a framework contract (catalogue F11) | Uploads aren't virus-scanned (residual risk, §13) | a scanner contract in `/contracts` |
| 16 | No shared image metadata strip (framework#92) | Uploaded photos keep their EXIF/GPS metadata | framework#92 |

## 12. Installer and config

`node strut install:form-builder [--tenancy | --no-tenancy]`:

1. writes `config/form-builder.ts` (never overwriting) and `app/policies/form-builder.policy.ts` (deny-all, each ability explained); refuses when an app table already uses one of the package's table names;
2. writes the migration `create_form_builder_tables` (fixed name) with `t.tenant('<column>')` on the three tenant tables and `{ global: true }` on the endpoints table when the app has tenancy (`--tenancy`, else `config/tenancy.ts` saying `enabled: true`);
3. lists `FormBuilderServiceProvider` in `bootstrap/providers.ts` and `formBuilder` in `config/index.ts` (the devkit's `AppPatcher`).

`config/form-builder.ts` (plain data, every value optional):

```ts
export default defineConfig(() => ({
  path: '/api/_forms',
  uiPath: '/form-builder',
  disk: env.string('FORM_BUILDER_DISK', 'local'),  // must be a private disk (refused at boot otherwise)
  honeypot: 'website',
  retentionDays: null,              // keep; consider 365
  permissions: { view: 'form_builder.view' },
  rateLimit: { perAddress: 10, perAddressWindowSeconds: 600, perAddressAllForms: 30, perAddressAllFormsWindowSeconds: 600, perForm: 500, perFormWindowSeconds: 3600 },
  notify: { allowedDomains: [], anyAddress: false, perTenantPerHour: 100, perAddressPerHour: 20, queue: 'default' },
  uploads: { maxFileSize: '10MB', maxBytesPerFormPerHour: '500MB' },
  export: { maxRows: 50000 },
  routes: true,
  screens: true,
}))
```

One `.env` key, `FORM_BUILDER_DISK` (default `local`), in `.env` and `.env.example` (the disk name usually differs per environment; no secret). Idempotent, order-independent. Uninstall removes the provider and the config-index entry and keeps files and tables.

## 13. Threat model

| Threat | Mitigation | Tested by |
|---|---|---|
| **Stored XSS** through labels, help, options, answers or file names | labels/help/options refuse control and bidi characters and are served only as JSON strings (CSP `default-src 'none'`, `nosniff`); ui draws text, never HTML; answers are typed values; downloads are attachments with `sandbox` CSP and the sniffed type; file names are sanitised by the framework and sent with `filename*` | `test/definition.test.ts`, `test/http.attack.test.ts`, `test/uploads.test.ts` |
| **Mass submission / DoS** | per-address limits (any link, then per form) counted before the body is read, IPv6 by /64; the per-form budget counts accepted answers only; honeypot; body, part, file and JSON size limits; far-too-long text refused before the character scan; ≤ 50 fields, ≤ 100 options; compiled validators cached | `test/public.test.ts`, `test/units.test.ts` |
| **Mail abuse** (notify addresses set to outsiders, many tenants) | answers never in mail; catalog subject; allowlisted domains with tenancy; per-tenant and app-wide per-address budgets; queued or after-response delivery | `test/public.test.ts`, `test/notify.test.ts` (multi-tenant budget) |
| **Endpoint index tampering** (the global table has no RLS) | the presented key is re-verified against the form's own key inside its tenant; members forms never switch tenant | `test/tenancy.test.ts` (signed-in tenant-A user posting to tenant B's form) |
| **Cross-site submission** (other sites posting through visitors' browsers) | same-origin check before anything else | `test/public.test.ts` |
| **Link table read** (raw SQL or a dump of the global table) | only SHA-256 hashes of keys are stored there | `test/public.test.ts` |
| **Upload attacks** (polyglots, HTML/SVG disguised as images, path traversal in names, zip bombs) | sniffed type decides; active content refused even when `accept` would match; keys generated, never from the client name; size measured while streaming; files never served inline; no file is opened or decompressed by this package | `test/uploads.test.ts` |
| **CSV / formula injection** | `= + - @ \t \r` prefixed with `'`; RFC 4180 quoting; fuzzed | `test/csv.test.ts` |
| **Enumeration of private forms** | 128-bit keys; same 404 for unknown, malformed, draft, deleted and members-only-without-access; admin ids under the same 404 when hidden by `view` | `test/public.test.ts`, `test/http.test.ts` |
| **Cross-tenant read or write** | tenant column + ORM scope + RLS on PostgreSQL + composite tenant foreign keys; the public path switches into the form's tenant only after the key resolves; members forms require the actor's tenant to be the form's | `test/tenancy.test.ts` (SQLite and PGlite as a non-owner role) |
| **Mass assignment** (`tenant_id`, `public_key`, `current_version`, extra answer keys) | exact key lists for every body; unknown answer keys refused; inserts built from checked fields only | `test/http.attack.test.ts` |
| **Prototype pollution** | the framework's JSON parser; `__proto__`/`constructor` refused as keys and field names; outputs built fresh with null prototypes | `test/units.test.ts` (fuzzed) |
| **ReDoS** | no user-supplied patterns; the email grammar is linear | `test/validator.test.ts` (timing bound on adversarial input) |
| **PII retention** | no request metadata stored; retention + prune; per-submission delete; answers never in notification mails or logs | `test/retention.test.ts`, `test/notify.test.ts` |
| **Policy errors** | a throw or a non-`true` answer denies; no policy = deny | `test/units.test.ts` |
| **A second write path** (the generated CRUD API writing these tables) | all tables `{ internal: true }` | `test/installer.test.ts` |
| **Version tampering** (answers validated against a different version) | the server always validates against the current published version and stores its id; a stale `version` is `409`; older versions are immutable | `test/service.test.ts` |

**Residual risks (documented):** uploads aren't virus-scanned (gap 15) and photos keep their metadata (gap 16); the global endpoints table shows which tenants have forms and how many (§3); valid answers from many addresses can use up a form's hourly budget (§6.3); the rate limits are per process unless the app's cache is shared (Redis); a determined spammer with many addresses (many /64s) passes the honeypot and the per-address limits (the per-form budget caps stored answers; CAPTCHA or proof-of-work is later); the honeypot's name is public by design, so it stops only untargeted bots; retention defaults to keeping answers until deleted, and there is no lookup by submitter for erasure requests yet (the privacy add-on can't reach submissions, since add-ons never import each other); anyone holding a public link can submit (that is what public means: rotate the key by closing the form and creating a new one; key rotation is §14 Q2).

## 14. Open questions (decided at acceptance, 2026-12-29)

1. **Should the 0.1 validator also be exposed as a Zod schema?** Recommended: no; Standard Schema V1 only (gap 3), add Zod when the framework re-exports it.
   - **Decision:** Standard Schema V1 only. **Why:** a second Zod copy in the app is worse than a hand-built validator, and Standard Schema is accepted wherever Zod is.
2. **Public key rotation?** Recommended: not in 0.1 (create a new form); add `POST /{form}/rotate-key` in 0.2.
   - **Decision:** not in 0.1; `rotate-key` is the first 0.2 item (one transaction: a new key and its index row). **Why:** the recommended default; closing the form stops a leaked link at once.
3. **Pattern rules?** Recommended: not until a linear-time engine (RE2-style subset) is available; 0.1 offers length, range, option and email rules.
   - **Decision:** none in 0.1. **Why:** user-written patterns are a ReDoS risk.
4. **Refuse a public disk at boot?** Recommended: warn in 0.1 (the framework can't tell, gap 5); refuse once `isPrivate()` exists.
   - **Decision:** **refuse** in 0.1 with RFC-0029 §5.3's exact rules (§8), overriding the draft's recommendation. **Why:** RFC-0029 §5.3 rejects name-based checks, RFC-0033 refuses public disks the same way, and a public disk would turn anonymous uploads into public file hosting.
5. **Export over `maxRows`?** Recommended: stop at `maxRows` and set the header `X-Form-Builder-Truncated: true`; a queued export to a file is later.
   - **Decision:** as recommended. **Why:** a bounded response, and the cut is known before the first byte.
6. **Store the submitter id for members forms?** Recommended: yes (an internal request form needs to know who asked); never for public forms, even when the submitter is signed in.
   - **Decision:** as recommended. **Why:** members forms need it; public forms stay anonymous.
7. **Outside notify addresses with tenancy?** Recommended: an allowlist of domains, with an explicit `anyAddress` opt-in.
   - **Decision:** allowlist (§9). **Why:** secure by default; tenant editors are not trusted with outbound mail.
8. **Keep the global endpoints table or put the tenant in the link?** Recommended: keep it in 0.1 as an index only, re-verified inside the tenant (§6.2); revisit in 0.2.
   - **Decision:** as recommended. **Why:** the re-check removes the trust in the table; the link format can still change before 1.0.
9. **Emit a submission event?** Recommended: not in 0.1; once the outbox (RFC-0006) is public, `form_builder.submission_created` `{ eventId, formUuid, submissionUuid, version, tenantId }`, never the answers.
   - **Decision:** as recommended. **Why:** an at-most-once event is a poor base for webhooks; the docs/17 §5 row comes with it.

## 15. Test plan

- Unit: definition checks (every rule, every limit, fuzzed with fast-check), the validator per type (fuzzed inputs, multipart coercion, every issue at once, adversarial email timing), CSV writer (fuzzed formula prefixes and quoting), settings, problem rendering, policy checks.
- Real engines: the service on SQLite (`node:sqlite`), PGlite and MySQL (or MySQL marked unsupported in the 0.1 README), RLS as a non-owner role, composite tenant keys refusing cross-tenant rows, version immutability, retention pruning.
- HTTP: a real booted `Application` with the provider: deny by default, the same 404s, members forms across tenants, the endpoint-index re-check, the same-origin check, honeypot, rate limits (with a step clock), the multi-tenant mail budget, multipart uploads (polyglot, SVG as PNG, oversize, too many files), downloads' headers, CSV export.
- Installer through the framework's installer kit (tenancy on/off, idempotent, uninstall), provider boot warnings, screens registered, type-level tests for the public types.
- Coverage 90/90/85/90; the gate `npm run ci` three times in a row.

## 16. Scope

`docs/21-delivery-plan.md` places the form builder in 1.x and the catalogue in phase 7. It is built now as part of the lead's delegated batch of add-ons (RFC-0032 to RFC-0041, decision #166), and it never takes core-train gate capacity. Tenant custom fields stay out (gap 2).

## 17. Follow-ups

**Package (strutvane-form-builder#1, before 0.1.0 is released).** The acceptance amended this RFC; the implementation adopts each amendment with its tests:

1. Endpoint table as an index only. The key is re-verified inside the tenant in constant time. Separate transactions. Members forms never switch tenant (§6.2).
2. Notify (§9): allowlisted domains with tenancy, a catalog subject, per-tenant and app-wide per-address budgets, queue or after-response delivery.
3. Public and undeclared disks refused at boot with RFC-0029 §5.3's rules (§8).
4. Uploads: a sniffable `accept` allowlist, a per-form hourly byte budget, `maxTotalBytes` (§4.2, §6.3).
5. Same-origin check on public `POST`s. Rate-limit keys from the keyring with no fallback. Its own window for step 1 (§6.3).
6. UUIDv7 public ids for forms and submissions; literal routes before `/{form}` (§3, §6.1).
7. Permission `form_builder.view`, `uiPath` `/form-builder`, the full ability list with `submit`, screens through `for()` (§6.1, §6.5).
8. Framework issue codes (§5). Stored JSON re-checked on read. A stale `version` gives `409`. A definition's largest answers must fit the `answers` cap (§3, §4.2, §5).
9. A hex key hash; MySQL tests or a README note. The installer refuses taken table names. `FORM_BUILDER_DISK` (§3, §12).
10. Prune per RFC-0029 §8.3: stop on failure, `--tenant`, `--resume-after`, rows before files (§10).
11. A `forms()` / `FormBuilderServiceToken` that throws `form_builder_not_installed` (§6.6).

**Framework:** gaps 3, 9, 10, 11, 12 and 15 are filed as framework#95 (none of them had an issue). Gaps 4, 5, 7 and 8 are RFC-0029 work (framework#76). Gap 16 is framework#92. Gaps 1 and 14 need a ui screen type and an RFC. Gap 2 needs its own RFC.
