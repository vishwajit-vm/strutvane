# RFC-0040: `@strutvane/form-builder` 0.1, admin-designed forms with server-side validation

- **Status:** Draft
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/form-builder` only (repo vishwajit-vm/strutvane-form-builder, branch `feat/form-builder-0.1`). No framework change; the gaps it found are listed in §11.
- **Blueprint:** hub package checklist item 43 ("admin-designed forms and tenant custom fields", phase 7), `docs/18-v2-blueprint.md`.
- **Related:** ADR-0007 (tenancy and RLS), ADR-0008 (policy semantics), RFC-0002 (storage and uploads), RFC-0003 (problem codes and messages), RFC-0016 (admin screens from the manifest), RFC-0029 (framework extension points), integration map §2–3.

## 1. Summary

Laravel has no first-party form builder; the closest ecosystem equivalents are Filament's form builder used through plugins such as *filament-fabricator* / *filament-form-builder*, and the hosted services (Typeform, Google Forms, Tally). `@strutvane/form-builder` gives a Strutvane app the same in its own database: an admin designs a form (contact form, job application, event registration, internal request), publishes it, and people fill it in through a public link or as signed-in members. Every answer is checked **on the server** against a validator compiled from the form's definition; the browser never decides what is valid.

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
GET  /api/_forms/submissions?form=12     → the team's submissions (FormBuilder policy: viewSubmissions)
GET  /api/_forms/12/export               → CSV of every submission, formula-safe (exportSubmissions)
```

Defaults that keep it safe: admin routes are **denied by default** (policy target `FormBuilder`, installer stub denies everything); forms, versions and submissions are **tenant-scoped** (ORM scope, PostgreSQL RLS, composite tenant foreign keys); a public link carries an unguessable 128-bit key; a private form, a draft and a missing form answer the **same 404**; submissions are **rate limited per address and per form** and guarded by a **honeypot**; uploads go through the framework's streaming multipart parser and are judged by **sniffed** type, never the client's; CSV cells that a spreadsheet would run as a formula are **neutralised**; submissions can be **deleted** one by one and **pruned** after a configurable retention.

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
| Admin screens | two RFC-0016 `table-timeline` screens: Forms and Form submissions (§6.5) |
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
| `id` | `t.id()` |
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

**`form_builder_submissions`**: `id`, tenant, `form_id` (cascade), `version_id` (`constrained('form_builder_versions')`, cascade), `answers` json (only declared fields, normalised; file fields hold stored-file descriptors), `submitter_id` string(64) nullable (the actor id for members forms; never set for guests), `created_at` timestamp; index `(form_id, id)`, index `(created_at)`.

No IP address, user agent or other request metadata is stored: rate limiting works on hashed addresses in the cache, which expire (§6.3).

**`form_builder_endpoints`** (`{ global: true }` in a tenancy app): `id`, `key_hash` string(64) unique (SHA-256 of the public key, base64url), `owner_tenant` uuid nullable (the form's tenant; `null` without tenancy), `form_id` integer. One row per form, written in the same transaction as the form. The table has no row-level security (a guest has no tenant yet), so it **never holds the key itself**: a read of it can't be turned into working submit links. A key carries 128 random bits, so an unsalted hash can't be reversed by trying keys.

**Why a global endpoint table?** A guest who opens a public link has no tenant, and on PostgreSQL the RLS policies of the tenant tables return no row without one, even inside `runWithoutTenant` (the policies read `app.tenant_id`). So the link's key is resolved in a small global table that holds no form content, and everything after that runs in the form's tenant (`runWithTenant(owner_tenant, …)`): loading the form, validating, storing the submission. The key is the only thing the global table can be searched by. Not a foreign key to the form (a global table referencing a tenant table would need the composite key); the service deletes it in the same transaction as the form.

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
- `file`: `accept` is 1–20 MIME patterns (`type/subtype` or `type/*`); patterns matching active content (`text/html`, `image/svg+xml`, JavaScript, XML that browsers execute: the framework's `ACTIVE_CONTENT`) are refused; `maxSize ≤ uploads.maxFileSize` (config, default 10 MB, hard cap 25 MB); `maxFiles` 1–5 (default 1).
- A definition's JSON is at most 128 KB.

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
- **Every issue at once**, as RFC-0003 issues with catalog messages (`required`, `too_long`, `not_an_option`, `invalid_email`, `file_type_not_allowed`, …) that never echo the input.
- The validator is pure (no I/O), deterministic and compiled once per version (cached by version id).
- Public definitions (`GET /public/<key>`) serve the same rules, so a UI can show hints; the server still decides.

## 6. HTTP API

All routes are added with `app.addRoutes(…, { prefix: path, group: 'api' })` (default `path` `/api/_forms`; its last segment starts with `_`, so it never meets a resource route). The `api` group brings CSRF on unsafe session requests and the app's `throttle:api` rate limit. Every answer is `no-store` with `nosniff`, `frame-ancestors 'none'` and `default-src 'none'`.

### 6.1 Admin routes (signed in; policy target `FormBuilder`)

| Route | Needs |
|---|---|
| `GET /?status=&cursor=&limit=` | `viewAny`; each listed form also passes `view` (filtered before paging, as tags do) |
| `POST /` `{ name, access?, fields?, settings? }` | `create` |
| `GET /{form}` | `view`, else the same 404 as a missing form |
| `PATCH /{form}` `{ name?, access?, status?, fields?, settings? }` | `view` (404) and `update` (403); `fields` edits the draft only; `status` may move `published ↔ closed` |
| `POST /{form}/publish` | `view` (404) and `update` (403): the draft becomes version `current_version + 1`; at least one field (`409 form_builder_empty_form`) |
| `DELETE /{form}` | `view` (404) and `delete` (403): the form, its versions, submissions and stored files |
| `GET /{form}/versions/{version}` | `view` |
| `GET /{form}/export` | `view` (404) and `exportSubmissions` (403): CSV (§7) |
| `GET /submissions?form=&cursor=&limit=` | the form `view` (404) and `viewSubmissions` (403); without `form`, every form the reader may view and read submissions of |
| `GET /submissions/{submission}` | the form `view` and `viewSubmissions`, else 404 |
| `DELETE /submissions/{submission}` | the form `view` (404) and `deleteSubmissions` (403); its files go too |
| `GET /submissions/{submission}/files/{field}/{index}` | as `GET /submissions/{id}`; streams the file as an attachment (§8) |

List endpoints answer the framework's `ListResult` (`{ data, meta: { page: { size, hasMore, nextCursor } } }`), so the RFC-0016 `table-timeline` screens read them as they are.

**Policies.** One target, `{ name: 'FormBuilder' }` (`app/policies/form-builder.policy.ts`, written by the installer, denying everything until edited). Every ability except `viewAny` and `create` receives the form (`{ id, name, status, access }`). Only a literal `true` allows; a throw denies (ADR-0008's spirit).

### 6.2 Public routes

| Route | Who |
|---|---|
| `GET /public/{key}` | `public` forms: anyone. `members` forms: a signed-in actor in the form's tenant whom `submit` allows. Others: 404 |
| `POST /public/{key}` | the same; then rate limits (§6.3), validation (§5), storage, notification |

- **Same 404, no enumeration:** an unknown key, a malformed key, a draft, a members form the caller may not submit and a deleted form all answer `404 form_builder_not_found`. A **closed** form answers `409 form_builder_closed` to whoever may see it (the link's holder already knows it exists).
- The definition served is the **current published version** (labels, types, options, rules, `successMessage`, the honeypot field name, `version`); never the draft, the settings' addresses or the retention.
- A submission answers `201 { data: { received: true, message } }`; the id is not returned to the submitter (admins see it).
- Tenancy: the key is resolved in `form_builder_endpoints`, then everything runs in the form's tenant. A signed-in actor whose current tenant differs from a members form's tenant gets the same 404.

### 6.3 Spam and abuse

- **Honeypot:** the public definition names a field (config `honeypot`, default `website`) that a UI renders hidden from people (off-screen, `tabindex="-1"`, `autocomplete="off"`, `aria-hidden`). A non-empty value is answered exactly like a success (`201`, same body), and nothing is stored or sent. Field names may not equal it.
- **Rate limits** (config `rateLimit`), counted with the framework's `RateLimiter` in the app cache, keyed by `sha256(salt, …)` with a salt derived through the app's keyring (purpose `form-builder.rate-limit`; a random per-process salt without a key), so no raw address is stored. Over a limit: `429 form_builder_rate_limited` with `Retry-After`. Three steps:
  1. **per address, on any link** (`perAddressAllForms`, default 30 per address window), counted **before** the key is looked up or the body parsed. Its counter holds no link key, so made-up keys can't each start fresh counters (or fill the cache with them);
  2. **per address and form** (`perAddress`, default 10 per 10 minutes), once the key names a form that takes answers, still before the body is parsed;
  3. **per form** (`perForm`, default 500 per hour), counting **accepted** answers only (valid and not caught by the honeypot), so a flood of junk can't use up a form's budget and lock real visitors out.

  An IPv6 address is counted by its /64 (one client usually holds a whole /64), an IPv4-mapped address as its IPv4 address. Behind a proxy the app must set `trustProxy` or every request shares one address (documented).
- **Size limits:** JSON bodies use the framework's body limit; multipart uses `parseMultipart` limits derived from the form (`maxFiles` per field summed, at most 10; `maxFileSize`; at most 60 parts; 64 KB per text part; 120 s total); the stored `answers` JSON is at most 256 KB.

### 6.4 Problems

RFC 9457, lowercase codes from one catalog: `form_builder_invalid_config` 500, `form_builder_not_installed` 500, `form_builder_invalid_query` 400, `form_builder_validation_failed` 422, `form_builder_unauthenticated` 401, `form_builder_forbidden` 403, `form_builder_tenant_required` 403, `form_builder_not_found` 404, `form_builder_closed` 409, `form_builder_empty_form` 409, `form_builder_conflict` 409, `form_builder_rate_limited` 429, `form_builder_unavailable` 503. Request-level problems the framework raises (413, 415, malformed JSON, `file_too_large`) keep the framework's own rendering. Messages and titles never echo input.

### 6.5 Admin screens (RFC-0016, mechanism 6)

Two `table-timeline` screens registered through `ScreenRegistryToken` in `boot()`, audience `tenant` (or `any` without tenancy), permission `form-builder.manage` plus a `visible` check of the `FormBuilder` policy's `viewAny`:

- **Forms** (`/forms`): name, status, access, current version, created; detail panel with the draft and settings (JSON); a row link to the submissions of that form.
- **Form submissions** (`/forms/submissions`): created, form id, version, a short summary; a `form` filter; detail panel with the answers (JSON).

Labels are catalog keys (`form-builder.screen.*`) registered with `app.addMessages`. The screens are read-only (gap 1).

## 7. CSV export

`GET /{form}/export` streams `text/csv; charset=utf-8` with `Content-Disposition: attachment` and a UTF-8 BOM (spreadsheets read accents):

- Columns: `id`, `version`, `submitted_at`, then each field of the latest version in order, then fields only older versions had (labels from the newest version that had them). File fields export the client file names, never storage keys.
- **Formula injection:** a cell whose first character is `=`, `+`, `-`, `@`, tab or carriage return is prefixed with `'` (OWASP CSV injection guidance), after which RFC 4180 quoting applies (quotes doubled, cells with `,` `"` CR LF quoted). Numbers the validator produced are written as numbers (a negative number keeps its sign: it is not text a spreadsheet would evaluate, and it never starts with `=`), every other value as text.
- Keyset paging in batches of 500, at most `export.maxRows` rows (default 50,000). Whether the export was cut is known before the first byte is sent (the service counts up to `maxRows + 1` first), so a cut export carries the header `X-Form-Builder-Truncated: true` (§14 Q5).
- Requires `exportSubmissions`; the export itself is logged (`form-builder: export`, form id, row count, actor id) through the framework logger.

## 8. Uploads

- Multipart only for forms with file fields; JSON otherwise (`415` from the framework for the wrong type).
- `parseMultipart(ctx.request, limits)` streams files to temp files, hashes them and sniffs their type (`detectMime`). Validation uses `UploadedFile.validate({ accept, maxSize })` semantics: **the sniffed type decides**, the client's claimed type and file name are informational. Sniffed active content is refused even when a pattern would match.
- Accepted files are stored with `UploadedFile.store('form-builder/<formId>', { storage, disk, tenantId, id })` on the configured disk (default `local`, which must not be public: §14 Q4), under the tenant's prefix; the key never contains the client name.
- **Cleanup in every path:** temp files are removed in `finally` (`cleanup()`); files stored before a later failure (the insert, a race) are deleted again; deleting a submission or a form deletes its files (best effort, logged by name when the disk refuses).
- Downloads (`GET /submissions/{id}/files/{field}/{index}`) stream from the disk with `Content-Disposition: attachment; filename*=UTF-8''<sanitised name>`, the stored (sniffed) content type, `nosniff` and `Content-Security-Policy: sandbox; default-src 'none'`.

## 9. Notifications

When a form's `settings.notify` lists addresses and the app has a notification manager (`NotificationManagerToken`), each submission sends one mail per address through `route('mail', address)` with a notification defined by this package (`form-builder.submitted`): the form's name and the submission id. **Answers are never put in the mail** (they are personal data; the mail leaves the app). Sending runs after the submission is committed; a failure is logged by name and never fails the submission. No manager bound: one debug line, nothing sent.

Notify addresses are typed by form editors and **not verified**, and the form name (editor-written) goes into the mail, so mail is budgeted: at most `rateLimit.mailsPerHour` mails per team per hour (default 200; over it, mails are skipped and a warning is logged) and at most 30 per address per hour (the notification's own `rateLimit`, counted per team by the framework). Verified addresses and queued delivery after commit are 0.2 (gaps 12 and 13).

## 10. Retention and deletion

- `retentionDays`: per form, else `config.retentionDays` (default `null`, keep). `node strut form-builder:prune [--dry-run]` deletes submissions older than their form's retention, per tenant (it walks tenants through the endpoints table), in batches of 500, with their files; idempotent. The app schedules it (`schedule.command('form-builder:prune').daily()`), as documented in the config file.
- `DELETE /submissions/{id}` and `forms().deleteSubmission(id)` delete one submission and its files.
- Deleting a form cascades to versions and submissions in the database; the service then deletes the files the submissions named and sweeps the form's whole folder (`form-builder/<formId>/`), so files no row names (a submission racing the delete, a crash between storing a file and writing its row) don't outlive the form. Files a disk refuses to delete are logged by count.

## 11. Framework gaps found (0.5.8)

| # | Gap | Effect on 0.1 | Proposed seam |
|---|---|---|---|
| 1 | No editor/form screen type in the RFC-0016 screen set | Forms are edited through the JSON API or app code; the two screens are read-only | a `form-editor` (or generic `record-form`) screen type in ui + framework contracts |
| 2 | No typed way for an add-on to add per-tenant fields to a resource (manifest, serialize, beforeWrite with JSON storage) | Tenant custom fields are out of 0.1 | a "custom fields" seam: a manifest contributor + a JSON column the CRUD API validates through a registered Standard Schema |
| 3 | The framework depends on Zod 4 but exports no schema builder | Validators are hand-built Standard Schema V1 objects | re-export `z` (or a Standard Schema builder) from `/core` |
| 4 | `tenantColumn()` / `readAppTenancy()` not public (RFC-0029 §2, accepted, unreleased) | The provider and installer read tenancy like tags does | RFC-0029 §2 in 0.6 |
| 5 | `StorageManager.isPrivate()` / `StorageDisk.exposure` missing (RFC-0029 §5.3) | The disk's privacy can't be checked; the config documents that `disk` must be private, and the provider warns when the disk name is `public` | RFC-0029 §5.3 |
| 6 | No outbox-backed domain event an add-on can declare in the integration map for "submission created" | No `form-builder.submitted` event for webhooks/automation in 0.1 | an event row in docs/17 §5 once the outbox is public |
| 7 | `packageModel(table)` missing (RFC-0029 §10) | The package's ORM calls go through one audited cast (`src/orm.ts`), like tags | RFC-0029 §10 |
| 8 | Two `TenantRequiredError` classes (RFC-0029 §3) | Matched by name and code | RFC-0029 §3 |
| 9 | No row lock (`lockForUpdate`) | Two concurrent publishes are settled by the unique `(form_id, version)` index: the loser re-reads the form and retries once, then answers `409 form_builder_conflict` | `Builder.lockForUpdate()` |
| 10 | `MultipartResult.filesIn()` lists files in upload-completion order, not request order | The files of one field are stored in the order they finished uploading; downloads are addressed by that index | keep request order in `parseMultipart` |
| 11 | The framework's IPv6 grouping (`ipBucket`, used by its throttle) is not exported | `src/ratelimit.ts` groups addresses itself (IPv6 by /64, IPv4-mapped as IPv4) | export `ipBucket` from the root or `/http` |
| 12 | No seam to verify an outside mail address (a confirmation link) | Notify addresses aren't verified; mail is budgeted per team and per address instead (§9) | a verified-address helper next to notifications |
| 13 | A queued notification needs a configured queue, and an add-on can't tell whether one is | Submission mails are sent with `sendNow` inside the request (after the commit) | an "is a queue configured" check, or a sync fallback for `send()` |

## 12. Installer and config

`node strut install:form-builder [--tenancy | --no-tenancy]`:

1. writes `config/form-builder.ts` (never overwriting) and `app/policies/form-builder.policy.ts` (deny-all, each ability explained);
2. writes the migration `create_form_builder_tables` (fixed name) with `t.tenant('<column>')` on the three tenant tables and `{ global: true }` on the endpoints table when the app has tenancy (`--tenancy`, else `config/tenancy.ts` saying `enabled: true`);
3. lists `FormBuilderServiceProvider` in `bootstrap/providers.ts` and `formBuilder` in `config/index.ts` (the devkit's `AppPatcher`).

`config/form-builder.ts` (plain data, every value optional):

```ts
export default defineConfig(() => ({
  path: '/api/_forms',
  disk: 'local',                    // must be a private disk: submissions hold personal data
  honeypot: 'website',
  retentionDays: null,              // keep; or e.g. 365
  rateLimit: { perAddress: 10, perAddressWindowSeconds: 600, perAddressAllForms: 30, perForm: 500, perFormWindowSeconds: 3600, mailsPerHour: 200 },
  uploads: { maxFileSize: '10MB' },
  export: { maxRows: 50000 },
  routes: true,
  screens: true,
}))
```

No `.env` keys: nothing here is a secret or differs per environment by default (the disk's own keys live with the disk). Idempotent, order-independent. Uninstall removes the provider and the config-index entry and keeps files and tables.

## 13. Threat model

| Threat | Mitigation | Tested by |
|---|---|---|
| **Stored XSS** through labels, help, options, answers or file names | labels/help/options refuse control and bidi characters and are served only as JSON strings (CSP `default-src 'none'`, `nosniff`); ui draws text, never HTML; answers are typed values; downloads are attachments with `sandbox` CSP and the sniffed type; file names are sanitised by the framework and sent with `filename*` | `test/definition.test.ts`, `test/http.attack.test.ts`, `test/uploads.test.ts` |
| **Mass submission / DoS** | per-address limits (any link, then per form) counted before the body is read, IPv6 by /64; the per-form budget counts accepted answers only; honeypot; body, part, file and JSON size limits; far-too-long text refused before the character scan; ≤ 50 fields, ≤ 100 options; compiled validators cached | `test/public.test.ts`, `test/units.test.ts` |
| **Mail abuse** (notify addresses set to outsiders) | answers never in mail; per-team hourly mail budget; per-address hourly cap | `test/public.test.ts` |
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
| **Version tampering** (answers validated against a different version) | the server always validates against the current published version and stores its id; older versions are immutable | `test/service.test.ts` |

**Residual risks (documented):** the rate limits are per process unless the app's cache is shared (Redis); a determined spammer with many addresses (many /64s) passes the honeypot and the per-address limits (the per-form budget caps stored answers; CAPTCHA or proof-of-work is later); the honeypot's name is public by design, so it stops only untargeted bots; retention defaults to keeping answers until deleted, and there is no lookup by submitter for erasure requests yet; anyone holding a public link can submit (that is what public means: rotate the key by closing the form and creating a new one; key rotation is §14 Q2).

## 14. Open questions (with the recommended default)

1. **Should the 0.1 validator also be exposed as a Zod schema?** Recommended: no; Standard Schema V1 only (gap 3), add Zod when the framework re-exports it.
2. **Public key rotation?** Recommended: not in 0.1 (create a new form); add `POST /{form}/rotate-key` in 0.2.
3. **Pattern rules?** Recommended: not until a linear-time engine (RE2-style subset) is available; 0.1 offers length, range, option and email rules.
4. **Refuse a public disk at boot?** Recommended: warn in 0.1 (the framework can't tell, gap 5); refuse once `isPrivate()` exists.
5. **Export over `maxRows`?** Recommended: stop at `maxRows` and set the header `X-Form-Builder-Truncated: true`; a queued export to a file is later.
6. **Store the submitter id for members forms?** Recommended: yes (an internal request form needs to know who asked); never for public forms, even when the submitter is signed in.

## 15. Test plan

- Unit: definition checks (every rule, every limit, fuzzed with fast-check), the validator per type (fuzzed inputs, multipart coercion, every issue at once, adversarial email timing), CSV writer (fuzzed formula prefixes and quoting), settings, problem rendering, policy checks.
- Real engines: the service on SQLite (`node:sqlite`) and PGlite, RLS as a non-owner role, composite tenant keys refusing cross-tenant rows, version immutability, retention pruning.
- HTTP: a real booted `Application` with the provider: deny by default, the same 404s, members forms across tenants, honeypot, rate limits (with a step clock), multipart uploads (polyglot, SVG as PNG, oversize, too many files), downloads' headers, CSV export.
- Installer through the framework's installer kit (tenancy on/off, idempotent, uninstall), provider boot warnings, screens registered, type-level tests for the public types.
- Coverage 90/90/85/90; the gate `npm run ci` three times in a row.
