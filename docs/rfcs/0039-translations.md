# RFC-0039: `@strutvane/translations` 0.1, database-backed UI strings and translatable model content

- **Status:** Accepted (2026-12-29, delegated by the project lead), decision #169. Written with the 0.1 implementation (vishwajit-vm/strutvane-translations branch `feat/translations-0.1`, strutvane-translations#1). The architecture review's amendments are folded into §2–§15; the package changes they need are §17. Built ahead of phase 7 as part of the lead's delegated batch of add-ons (RFC-0032 to RFC-0041).
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/translations` only. No framework change; the framework gaps it found are listed in §11 (framework#99, plus #76 and #97). The integration map (docs/17) rows listed in §10 are added with this RFC's acceptance.
- **Blueprint:** hub package checklist item 42 (phase 7, "DB-backed UI strings and translatable model content"), `docs/18-v2-blueprint.md`.
- **Related:** RFC-0003 (message catalogs, ICU placeholders, locale negotiation), RFC-0016 (admin screens from the manifest), RFC-0018 (settings: the two-table global/tenant storage and the cache pattern reused here), RFC-0022 (tags: the per-model side table, its generator and the record-policy checks reused here), RFC-0029 (framework extension points), ADR-0007 (tenancy and RLS), ADR-0008 (policy semantics), integration map §2–6.

## 1. Summary

spatie/laravel-translation-loader plus spatie/laravel-translatable for Strutvane, in two halves that share one locale model:

1. **UI strings from the database.** An operator rewords "Invoice created." for the whole app, or a team rewords it for itself, without a deploy. Overrides live in the database per locale (and per tenant), sit **over** the code catalogs (RFC-0003), are cached and invalidated on write, can be imported and exported as flat JSON, and a missing-key report lists what a locale still lacks. A JSON endpoint serves the merged bundle of a locale to the browser with an `ETag`.
2. **Translatable model content.** `posts.title` stays the source-language value in its own column; translations into other locales live in a per-model side table `post_translations (post_id, locale, field, value)`, written by `node strut translations:table posts`. Reads fall back along the locale chain (`pt-BR` → `pt` → the fallback locale → the column itself).

```ts
// config/translations.ts (written by the installer)
locales: ['en', 'fr', 'pt-BR'],
models: { posts: { fields: ['title', 'summary'] } },
```

```ts
import { translations } from '@strutvane/translations'
await translations().t('invoices.created', { number: 'F-12' }, { locale: 'fr' }) // override or catalog
await translations().set('fr', 'invoices.created', 'Facture {number} créée.')    // validated
await translations().setTranslations(post, 'fr', { title: 'Bonjour' })
const shown = await translations().translate(post, { locale: 'fr-CA' })          // fr, then en, then column
```

```text
GET  /api/_translations/bundle?locale=fr          → { locale, messages } + ETag (304 on If-None-Match)
PUT  /api/_translations/strings/fr~invoices.created  { "value": "…" }   (translations.update)
GET  /api/_translations/missing?locale=pt-BR      → keys pt-BR still lacks (translations.view)
POST /api/_translations/import  { locale, messages, mode, dryRun }       (translations.update)
PUT  /api/_translations/models/posts/42/fr  { "fields": { "title": "…" } }  (update on the post)
```

Defaults that keep it safe: every write is **denied by default** (permissions for strings, the record's own policy for model content); every value is **validated before it is stored**: ICU syntax must parse, placeholders must match the source string, HTML is refused unless the key is allow-listed, invisible and bidi control characters are refused; tenant overrides and model translations are **tenant-scoped** (ORM scope, PostgreSQL row-level security, composite foreign keys); a team can never write an app-wide override.

## 2. Scope of 0.1

| In | How |
|---|---|
| per-locale overrides of catalog strings, app-wide and per tenant | two tables (§3.1), the service (§5), the API (§7) |
| merge over the code catalogs, with caching and invalidation | §4: resolution order; §4.3: cache |
| import and export | flat JSON (§6), API and `translations:import` / `translations:export` |
| missing-key report | `missing(locale)`, `GET /missing`, `translations:missing` |
| translatable model fields with a fallback chain | per-model side tables (§3.2), `translate`, `withTranslations`, `setTranslations`; over HTTP only with `ModelCatalogToken` (framework 0.6+, §7.1) |
| querying and sorting by the current locale | `whereTranslation` (a database query) and `sortByTranslation` (a bounded, collated in-memory sort, marked `@experimental` until gap 6 closes; §5.3) |
| admin screens | two read-only `table-timeline` screens through the ui manifest (§8) |
| a locale bundle for the frontend, with `ETag` | `GET /bundle` (§7.4) |
| installer and generator | `node strut install:translations`, `node strut translations:table <table>` (§9) |

**Not in 0.1:** overrides changing the framework's own error and validation messages (gap 1: the framework's `MessagesToken` has no override layer above the app catalogs, so only `translations().t()` and the bundle see overrides; until it has one, the keys the framework renders are not overridable at all, §4.2); new locales that exist only in the database (gap 2: request locale negotiation reads the code catalogs' locales); an editor in the ui (gap 3: generic screens are read-only, edits go through the API); `?include=translations` and translated values in the generated CRUD API (gap 4); a JSON-column storage mode; machine translation; per-key history; XLIFF and CSV formats (§6).

## 3. Storage

### 3.1 String overrides: one global and one tenant table (decided)

With tenancy on, the framework classifies every table as tenant-scoped (tenant column, ADR-0007 RLS) or global. App-wide overrides have no tenant, team overrides must have one, and one table can't be both without weakening RLS, so there are two (the RFC-0018 pattern):

| Table | When | Columns |
|---|---|---|
| `translation_overrides` | always (`{ global: true, internal: true }`) | `id`, `locale` string(35), `key` string(128), `value` text, `updated_by` string(128) nullable, timestamps; unique `(locale, key)` |
| `tenant_translation_overrides` | tenancy on (`{ internal: true }`) | the same plus `t.tenant()`; unique `(tenant, locale, key)` |

Both are `{ internal: true }`: never served by the generated CRUD API, so every value passes the package's validation. The installer refuses, naming the table, when an app table already uses either name (§9).

**Tenancy is read the way the runtime reads it:** the `tenancy` config key, else `config/tenancy.ts`; from framework 0.6, `tenantColumn()` / `tenantMode()` (RFC-0029 §2). A request with a current tenant while tenancy reads as off is refused (`translations_unavailable`, logged), never treated as the app scope. `key` follows the framework's catalog key rule (`^[A-Za-z][A-Za-z0-9_.-]{0,127}$`, the one `ScreenText` uses). `locale` is stored canonical (`pt-BR`).

### 3.2 Model translations: one side table per translatable model (decided)

Spatie stores a JSON object in the column itself. That was weighed against a side table:

| | JSON in the column | Polymorphic `translations (model, id, …)` | **Per-model side table `post_translations` (chosen)** |
|---|---|---|---|
| Fits the framework's field system | no: the column changes type, the generated CRUD API, validation, the manifest and the ui all see an object instead of the source text; needs a new field kind (a fork) | yes | yes: the app's model and its column are untouched; the column keeps the source-language value |
| Referential and tenant integrity | n/a | none: `id` points at many tables, a deleted record leaves rows behind, a cross-tenant id is only stopped by the ORM scope | real foreign key with `ON DELETE CASCADE`; composite `(tenant, key)` foreign keys refuse a cross-team row even from raw SQL (the RFC-0022 shape) |
| Query by locale | engine-specific JSON paths, and `whereRaw` is refused on tenant tables | hand-written | `whereHas` on the app's relation: bound parameters, every engine |
| Cost | a migration that rewrites the column | none | one generated migration per model (`translations:table`) |

`node strut translations:table posts` writes `post_translations`: `id`, the tenant column (tenancy on), `post_id` (`foreignId` or `foreignUuid`, `constrained('posts')`, cascade), `locale` string(35), `field` string(64), `value` text, timestamps, unique `(post_id, locale, field)`, index `(field, locale)`, `{ internal: true }`. The name is the singular of the table plus `_translations`; `models.posts.table` names another. A translatable table needs an `id` primary key (`t.id()` or `t.uuid('id').primary()`); only `string` and `text` columns can be listed as fields (checked against the schema snapshot at boot and by the generator). In a tenancy app a global parent table (`countries`) gets a **per-tenant** side table: each team translates shared rows for itself, and no team's translation reaches another (a global side table would let any team with `update` on a shared row change what every team reads). For a global parent the side table's tenant column has no composite foreign key (the parent has no tenant column); the ORM scope and RLS on the side table isolate it. `translations:table` refuses a side table that already exists in the schema.

## 4. Resolution: overrides over the code catalogs

### 4.1 Order (decided)

For a key in locale `L` (canonical), with the fallback locale `F` (config `fallbackLocale`, default `en`) and `S` = `[L, base(L)]` without `F`:

1. for each `l` in `S`: the tenant override in `l` (when the request has a tenant), then the app override in `l`;
2. the code catalogs, when they translate the key into `L` or `base(L)` (the framework's own chain, in RFC-0003 §2's order: field → resource → app → package defaults → built-in English);
3. the tenant override in `F`, then the app override in `F`;
4. the code catalogs in `F`; then the key itself (visible, never empty; the framework's rule).

So a more specific locale wins over a less specific one, and at the same level the database wins over code and the team wins over the app. An English override never hides a Portuguese translation that exists in code. Example: code has `pt` but not `pt-BR`; an app override exists in `pt-BR`: `pt-BR` users get the override, `pt-PT` users get the code's `pt`.

### 4.2 The source of keys

The framework's `Messages` can resolve a key but not list keys (gap 5). The package takes the key list from `Messages.missingKeys('und')`, which by its contract returns every key the fallback locale defines in any layer (no catalog defines `und`; the boot refuses an app whose `Messages.locales()` includes `und`). Keys that exist only outside the fallback locale are not overridable (`lang:check` already reports them). The **source string** of a key, which placeholders are checked against, is its template in `F`.

**Extra sources.** App code (never an add-on) may register sources the server doesn't load itself with `translations().registerSource([catalog])` in a provider's `boot()`. Example: ui's own strings, `registerSource([defineMessages('en', pick(defaultMessages, (k) => k.startsWith('ui.')))])` with `defaultMessages` from `@strutvane/ui/core`; only `ui.*` keys, because ui's other keys are the framework's. An app importing both packages adds no connection (only packages are bound by docs/17 §1). An override of a ui key reaches ui only if the app loads `GET {path}/bundle` and passes it to ui's registry `messages` override; ui never calls this package (docs/17 §6, "translations | ui"). Such overrides are validated by this package's rules (§5.4); ui renders the subset of message syntax it supports.

Only known keys can be overridden (`unknown_message` otherwise): an override needs a source to validate its placeholders against, and a typo must not silently create a string nobody reads.

**Keys the framework renders are not overridable in 0.1.** Until a framework override seam exists (gap 1), the keys the framework itself puts into responses (validation issue codes and the `errors.*` problem catalog) are refused by `set` and `import` with `unknown_message`, and `missing()` and the screens leave them out. Apps reword those in `lang/<locale>/*.ts` (RFC-0003 §2). Otherwise one key would read one way in the bundle and another way in every server `Problem`, against D22's "reads the same on server and client".

### 4.3 Caching and invalidation

- **What is cached:** the override dictionary of one (scope, tenant, locale), in the app's framework cache store (`CacheManagerToken`, store `cacheStore`, TTL `cacheTtl`, default 300 s). A tenant's entries use the store's tenant view when it has one (`forTenant`), and every key carries a SHA-256 of scope, tenant and locale, so no tenant id can name another's entry.
- **Invalidation:** a write (`set`, `forget`, `import`) forgets the entry after its transaction commits; a failed forget is logged and the entry expires by TTL. Other processes see the change at once with a shared store (database, Redis) and within the TTL with a per-process store (memory, file).
- **A failing cache is bypassed** (logged by error name only): overrides are read from the database, never guessed.
- **`cacheTtl: 0`** turns the cache off.
- **Why a TTL cache is acceptable here** (unlike feature flags, RFC-0034 Q5): a stale override is text, never a permission. With a per-process store (memory, file) the boot warns that other servers may show old text for up to `cacheTtl`.
- The code side (the key list and each locale's covered keys) is computed once per locale after boot, in process: the code catalogs don't change while the app runs.

## 5. App code: the service

`translations()` returns the app's `TranslationService` (bound at boot; `translations_not_installed` without the provider). App code is trusted like the ORM: the service **checks no permissions** (the HTTP layer does), but always runs in the caller's tenant scope and always validates values.

### 5.1 Strings

| Method | |
|---|---|
| `t(key, params?, { locale? })` | the resolved template (§4.1) formatted with the framework's `formatMessage`; async (it may read the database) |
| `bundle(locale)` | `{ locale, messages, etag }`: every included key (§7.4) resolved for the locale |
| `set(locale, key, value, { scope? })` | validated (§5.4), upserted, cache forgotten after commit |
| `forget(locale, key, { scope? })` | removes one override; `false` when there was none |
| `overrides(locale, { scope? })` | the stored overrides of a scope |
| `missing(locale)` | keys of the source that neither the code nor an override (app, or the current tenant's) translates into `locale` or its base language, sorted |
| `import(file, { scope?, mode?, dryRun? })` / `export(locale, { scope?, effective? })` | §6 |
| `registerSource(catalogs)` | more source keys (§4.2), in a provider's `boot()` |

`scope` is `'app'` or `'tenant'`; the default is `'tenant'` when tenancy is on and a tenant is current, else `'app'`. `'tenant'` without a current tenant is `translations_tenant_required`.

Every `set`, `forget` and `import` writes one info line through the framework logger (ADR-0022): locale, key or count, scope, tenant and actor id, never the value.

### 5.2 Model content

| Method | |
|---|---|
| `register(Post)` | framework 0.5.8 only, `@deprecated` on arrival: load records of that table through the app's own model class (its global scopes and connection), in a provider's `boot()`; removed once `ModelCatalogToken` ships (RFC-0029 §6.4) |
| `translationsOf(record)` | `{ fr: { title: '…' }, … }` |
| `translate(record, { locale? })` | a plain object of the record's columns with each translatable field resolved along `L` → `base(L)` → `F` → the column |
| `withTranslations(records, { locale? })` | the same for a list, in one query per table (at most 500 records) |
| `setTranslations(record, locale, { field: value \| null })` | upsert per field, `null` removes; validated (§5.4); one transaction |
| `forgetTranslations(record, locale?)` | all fields of one locale, or every locale |

`record` is a model instance of a configured table or a plain `{ table, id }` object; it is loaded in the current tenant first (`translations_not_found` otherwise), so the app's global scopes apply. **Which class loads it (decided):** the instance's own class; for a `{ table, id }` reference, with `ModelCatalogToken` bound (framework 0.6+), `forTable(table).model` (an `undefined` answer means the table is refused: a boot warning and `translations_not_translatable`; `models.<table>.model`, when set, is only checked against the catalog, and a mismatch stops the boot); on framework 0.5.8, the class given to `register()`, else the generic table model only with `models.<table>.plainRows: true`, else `translations_not_translatable`. `translate(instance)` overlays the translated fields on the caller's `instance.toJSON()`, so the class's hidden columns stay hidden. The locale `F` is the source language: its translations are refused (`source_locale`), because the column already holds that text.

### 5.3 Querying and sorting

```ts
// app/models/post.ts: one line, which also gives post.translations() in app code
translations() { return this.hasMany(PostTranslation, 'post_id') }   // PostTranslation = Model('post_translations')

whereTranslation(Post.query(), 'title', 'Bonjour', { locale: 'fr' })                    // EXISTS … field = ? AND locale IN (…) AND value = ?
whereTranslation(Post.query(), 'title', { startsWith: 'Bon' }, { locale: 'fr-CA' })     // fr-CA or fr
sortByTranslation(posts, 'title', { locale: 'fr', direction: 'asc' })                  // Intl.Collator('fr'), ≤ 1,000 records
```

`whereTranslation` runs in the database through the ORM's `whereHas` on the app's relation (default name `translations`), so the side table's tenant scope applies and values are bound parameters. It matches translations in `L` or `base(L)`; matching the column too is the app's `orWhere`. Sorting by a related row needs an ordered subquery the ORM doesn't have (gap 6): `sortByTranslation` sorts an already-loaded, bounded set (a select list, one page) with the locale's collation, resolving each record along the chain; it refuses more than 1,000 records rather than pretend to page. It is exported as `@experimental` and goes away once the query builder can order by a related row (gap 6).

### 5.4 Validation of every value (decided)

| Check | Strings | Model fields | Issue |
|---|---|---|---|
| a string, NFC-normalised | yes | yes | `invalid_type` |
| length (code points) | ≤ `maxValueLength` (2,000) | ≤ `maxFieldLength` (10,000) | `too_long` |
| control, format (bidi controls, zero-width outside ZWJ/ZWNJ), private-use, unassigned and lone-surrogate code points refused; `\n` and `\t` allowed | yes | yes (Trojan Source) | `invalid_characters` |
| ICU message syntax is validated with a strict linear parse, with limits (at most 64 `{`, nesting depth 6) | yes | no (content, not a message) | `malformed_message` |
| placeholders equal the source string's (names of `{name}` and `{name, plural, …}` at any depth) | yes | no | `placeholder_missing`, `placeholder_unknown` |
| no HTML: a `<` followed by a letter, `/`, `!` or `?` is refused, unless the key matches an `html` prefix; then only `<b> <strong> <i> <em> <code> <br>` without attributes | yes | no (rendered as text, like the column) | `html_not_allowed` |
| locale canonical and listed in `locales` | yes | yes, and not `F` | `invalid_locale`, `locale_not_allowed`, `source_locale` |
| key known (§4.2) / field listed | yes | yes | `unknown_message`, `unknown_field` |

A placeholder mismatch is refused because a translation that drops `{number}` silently loses data, and one that adds `{numbr}` renders the literal `{numbr}` on every page. Values are stored as typed (after NFC); escaping happens where they are rendered: the ui draws catalog text as text, and server code that builds HTML uses `escapeHtml` (exported) or its template engine's escaping. The allow-listed tags are for keys the app renders through a sanitising renderer of its own; the package never renders HTML.

## 6. Import and export: flat JSON (decided)

```json
{ "locale": "fr", "messages": { "invoices.created": "Facture {number} créée.", "nav.home": "Accueil" } }
```

| Format | Verdict |
|---|---|
| **Flat JSON (chosen)** | the shape of `defineMessages`; over HTTP the framework's body parser; from a file `JSON.parse` refusing `__proto__`, `constructor` and `prototype` keys (the framework exports no file-safe parser, gap 10); supported by Crowdin, Lokalise, Weblate, Phrase as "key-value JSON"; one file per locale; diffable |
| XLIFF 1.2/2.0 | needs an XML parser (entity expansion, external entities: a parser hardening problem for a 0.1); "XLIFF-lite" would be a dialect nobody's tools write |
| CSV | formula injection when a translator opens an export in a spreadsheet (`=HYPERLINK(…)`), quoting rules differ per tool, no nesting for plurals |

- **Import** `{ locale, messages, mode?: 'merge' | 'replace', dryRun?: boolean }`: every entry is validated (§5.4) and **nothing is written if any entry fails** (one transaction; the issues name the key: `path: ['messages', '<key>']`, at most 20 issues). `merge` (default) upserts the given keys; `replace` also removes the scope's other overrides of that locale. `dryRun` validates and reports the counts only. At most `maxImportKeys` (5,000) entries; larger is the issue `too_many`; the framework's body limit applies first.
- **Export** `{ locale, scope, messages }`: the scope's overrides, or with `effective` every included key as resolved for the requester (a translator's starting file).
- **CLI:** `node strut translations:import <file> [--tenant=<uuid>] [--replace] [--dry-run]`, `node strut translations:export --locale=<l> [--tenant=<uuid>] [--effective] [--out=<file>]`, `node strut translations:missing --locale=<l>`. Without `--tenant` they work on app overrides; the file is read from inside the app folder only and at most 5 MB.

## 7. HTTP API

Routes are added with `app.addRoutes(…, { prefix: path, group: 'api' })` (default `/api/_translations`: CSRF on unsafe methods, the app's rate limit, the framework's body limit). Every answer is `Cache-Control: no-store` with defensive headers, except the bundle (§7.4). Query strings are parsed strictly: an unknown, repeated or malformed parameter is `400 translations_invalid_query`.

### 7.1 Who may do what (deny by default)

| Route | Needs |
|---|---|
| `GET /bundle?locale=` | nobody, unless `bundle.public: false` (then a signed-in user) |
| `GET /strings?locale=&q=&overridden=&cursor=&limit=`, `GET /strings/{ref}`, `GET /missing?locale=&cursor=&limit=`, `GET /export?locale=&effective=` | signed in (401); `translations.view` (403) |
| `PUT /strings/{ref}` `{ value }`, `DELETE /strings/{ref}`, `POST /import` | signed in; `translations.update` |
| `GET /models/{table}/{id}` | `view` on the record under the policy `ModelCatalogToken.forTable(table)` names, else 404 (framework 0.6+ only; §7.1 "Model routes") |
| `PUT /models/{table}/{id}/{locale}` `{ fields }`, `DELETE /models/{table}/{id}/{locale}` | record `view` (404) and **`update`** (403) |

- **Permissions** are checked with the bound `PermissionProvider` (`can(actor, permission, undefined, { locale, scope })`); no provider, a throw, a timeout (2 s) or anything but `{ allowed: true }` refuses. The names are configurable (`permissions: { view, update }`). With `@strutvane/auth`, list `translations` in `wildcardExclude`: an app-wide override changes text for every team.
- **Scope comes from the request, never the body:** a request with a tenant reads and writes that tenant's overrides (reads also show the app's); a platform request (no tenant, actor not bound to a tenant) writes app overrides; a tenant-bound actor without a request tenant is `403 translations_tenant_required`. A team can never write an app override or name another team.
- **Model routes (decided at acceptance)** are served only when `ModelCatalogToken` is bound (framework 0.6+). The record is loaded with `forTable(table).model` and authorized with that entry's policy only (RFC-0029 §6.3, as RFC-0033 §4), so a table the API serves to admins only is never authorized under the class's own policy. `undefined` (unknown, ambiguous or admin-only table) refuses the table. On framework 0.5.8 every model route answers `404` and logs one boot warning; app code uses the service (§5.2). Only a literal `true` from the policy allows; an unlisted table, a malformed id, a missing, trashed or foreign record and a record the caller may not `view` all answer the same `404 translations_not_found`. In a tenancy app they need a tenant (`403` before anything else).
- **Field read rules.** A listed field the model marks `hidden` is refused at boot. When the bound `PermissionProvider` implements `filterableFields(actor, type)`, model routes serve and accept only the listed fields in that set: others are left out of reads and refused with `unknown_field` on writes. Field-level write rules have no add-on seam yet (gap 11).
- **Import** asks for `update` with the locale of the body (read, not yet validated, before the check), so a provider can grant rights per locale; list routes pass the locale they actually read. Per-locale grants need a provider that forwards `context` (auth does not yet; RFC-0034 gap 10).
- `{ref}` is `<locale>~<key>` (both URL-safe by their rules), so a screen row has one id.

### 7.2 Bodies

Exact key lists (`unknown_key` for anything else, including `__proto__`, `tenant_id`, `scope`); values checked per §5.4; at most 50 fields per model `PUT`.

### 7.3 Problems

RFC 9457 with lowercase codes from one catalog (`src/errors.ts`); messages never echo input.

| Code | Status | When |
|---|---|---|
| `translations_invalid_query` | 400 | a query parameter is unknown, repeated or malformed |
| `translations_validation_failed` | 422 | a body or value failed §5.4 / §7.2; `issues` lists every problem (issue codes: `invalid_type`, `too_long`, `invalid_characters`, `malformed_message`, `placeholder_missing`, `placeholder_unknown`, `html_not_allowed`, `invalid_locale`, `locale_not_allowed`, `source_locale`, `unknown_message`, `unknown_field`, `unknown_key`, `too_many`; each has a catalog message) |
| `translations_unauthenticated` | 401 | a route that needs a user got none |
| `translations_forbidden` | 403 | the permission or the record's `update` was refused |
| `translations_tenant_required` | 403 | §7.1 scope rules |
| `translations_not_found` | 404 | unknown key or ref, unlisted table, missing or hidden record, unsupported locale on the bundle |
| `translations_unavailable` | 503 | a table is missing (migration not run), a database or driver failure, or a tenant while tenancy reads as off (§3.1); logged by error name. Any other error goes to the framework's `500 internal_error` |
| `translations_invalid_config` | 500 | boot only |
| `translations_not_installed` | 500 | app code called `translations()` without the provider |
| `translations_not_translatable` | 500 | app code passed a record of a table not in `models`, or one no class can load (§5.2) |

### 7.4 The locale bundle

`GET {path}/bundle?locale=fr` (default: the framework's negotiated request locale when it is in `locales`, else this package's `Accept-Language` match against `locales`, gap 2) answers `{ locale, messages }` with every key matching `bundle.include` (key prefixes, default `['*']`) resolved for the locale (§4.1), including registered sources. The locale must be listed in `locales` (else `404`).

- `ETag: "<sha256 of the body, base64url>"`; `If-None-Match` with it answers `304` with no body.
- `Cache-Control: private, no-cache` (always revalidate; private because a team's overrides differ), `Vary: Accept-Language, Cookie, Authorization`.
- A guest gets app overrides only; a request with a tenant gets the tenant's on top.
- Catalog strings are public text by nature (they are shown to every visitor). Keys an app considers internal are left out of `bundle.include`.

## 8. Admin screens (through the ui manifest only)

The provider registers two RFC-0016 screens with `ScreenRegistryToken` in `boot()` (skipped with a debug line when the token is missing), labels from the `translations.*` catalog (`app.addMessages`):

- **`translations`** (`table-timeline`, path `/translations`, nav group "Settings", icon `languages`): rows from `GET {path}/strings` (columns key, locale, value, overridden, updated); filters locale (enum of `locales`), `q` (key prefix), `overridden`; a detail panel from `GET {path}/strings/{ref}` (source, code value, app override, team override, placeholders); a row link "Missing in this locale".
- **`translations.missing`** (`table-timeline`, path `/translations/missing`): rows from `GET {path}/missing`.
- Both: `audience: 'any'`, `permission: translations.view`. The API checks every request itself; the screens only describe it. Editing is the `PUT`/`DELETE`/`import` API in 0.1 (gap 3). `table-timeline` needs a `timeField` (RFC-0016's list contract); rows without an override carry the boot time as `updatedAt` (when the code catalogs were loaded), as RFC-0034 §7.2 does, and the `overridden` column says whether a team or the app changed the string (gap 7).

## 9. Installer, generator and configuration

`node strut install:translations [--tenancy | --no-tenancy]`:

1. writes `config/translations.ts` (never overwriting yours);
2. writes the migration `create_translation_overrides_table` (fixed timestamp, written once) with the tenant table when tenancy is on (a literal `enabled: true` in `config/tenancy.ts`, or the flag; anything else needs `--tenancy` / `--no-tenancy`, RFC-0029 §2.3); refuses, naming the table, when an app table already uses `translation_overrides` or `tenant_translation_overrides`;
3. lists `TranslationsServiceProvider` in `bootstrap/providers.ts` and `translations` in `config/index.ts` (the devkit's `AppPatcher`);
4. when auth is present, adds `translations` to `wildcardExclude` in `config/auth.ts` and grants nothing (as RFC-0034 §9): an app-wide override changes text for every team, so no role wildcard may reach it.

No `.env` keys: nothing here depends on the environment (the cache store is the app's own `CACHE_*`). Idempotent and order-independent. Uninstall removes the provider and config entry and keeps files and tables.

`node strut translations:table <table>` refuses a table not in the schema, a framework or identity table, a table without an `id` key, and a listed field that is not a `string`/`text` column; writes `database/migrations/<now>_create_<singular>_translations_table.ts` once (idempotent); prints the config line and the relation line.

`config/translations.ts` (plain data; unknown keys and invalid values stop the boot naming the setting):

| Key | Default | |
|---|---|---|
| `locales` | `['en']` | locales that may be translated, canonical BCP 47; must include `fallbackLocale` |
| `fallbackLocale` | `'en'` | the source language (§4.1); must equal the framework's message fallback locale, else the boot stops (`translations_invalid_config`, naming both) |
| `models` | `{}` | `{ posts: { fields: ['title'], model?: 'Post', table?: 'post_translations', plainRows?: false } }` (`plainRows` only on framework 0.5.8, §5.2) |
| `path` | `'/api/_translations'` | last segment starts with `_` |
| `bundle` | `{ public: true, include: ['*'] }` | §7.4 |
| `html` | `[]` (off) | key prefixes whose values may use the small tag set (§5.4) |
| `maxValueLength`, `maxFieldLength`, `maxImportKeys` | 2,000, 10,000, 5,000 | hard caps 10,000 / 100,000 / 20,000 |
| `cacheTtl`, `cacheStore` | 300, `null` (the default store) | §4.3 |
| `permissions` | `{ view: 'translations.view', update: 'translations.update' }` | §7.1 |
| `routes`, `screens` | `true`, `true` | |

## 10. Connections (integration map)

| # | Mechanism | Use |
|---|---|---|
| 1 | Contracts | `Actor`, `PermissionProvider`, `ValidationIssue`, `ScreenRegistration`, `TableTimelineScreen`, `Logger` |
| 2 | Container tokens | consumed: `MessagesToken` (reads only), `PermissionProviderToken`, `ModelCatalogToken` (when bound), `ScreenRegistryToken`, `CacheManagerToken`, `DatabaseConnectionToken` (`afterCommit` only), `LoggerToken`, `ClockToken`; provided: `TranslationServiceToken` (app code only) |
| 5 | Installer `enhances` and package.json contributions | installer (framework, auth, ui rows in docs/17 §6), the `translations:*` commands |
| 6 | HTTP + manifest | the JSON API, the bundle, two screens |

Docs/17 rows added with this RFC's acceptance:

- §3: a new `TranslationServiceToken` row (app code only; no add-on may consume it until a message-override capability exists in `/contracts` + `/core`; without the provider `translations()` throws `translations_not_installed` and the framework and ui use the code catalogs alone), and translations as a user of `MessageCatalog` (reads only), `PermissionProvider`, `ModelCatalog`, `ScreenRegistry`, `Queue, Cache, Mailer` (the cache) and `DatabaseConnectionToken`.
- §6: "translations | framework", "translations | auth", "translations | ui".
- §7: the "+ translations" scenario.

## 11. Framework gaps found (0.5.8)

| # | Gap | Effect on 0.1 | Proposed seam |
|---|---|---|---|
| 1 | `MessagesToken` has no override layer above the app catalogs (`app.addMessages` adds the lowest layer), and it can't be rebound | overrides reach `translations().t()` and the bundle, not the framework's own problem and validation messages | an async-resolved "runtime overrides" layer, or a `MessageOverrideProvider` token the error handler consults per request |
| 2 | Request locale negotiation uses `Messages.locales()` | a locale that exists only in the database is never negotiated; `locales` must name catalog locales or the client must ask by `?locale=` | negotiation against a configurable locale list |
| 3 | Generic screens are read-only (RFC-0016) | no editor in the ui; edits through the API | a screen action/form descriptor (shared with feature-flags gap 3) |
| 4 | No extension point for the generated CRUD API's serialisation by locale, and `{ internal: true }` tables can't be included | `GET /api/posts` serves source values; apps call `translate`/`withTranslations` | a resource serializer hook with the request locale, or an includable-but-not-routed table flag (tags gap 3) |
| 5 | `Messages` can't list keys or read one locale layer | keys come from `missingKeys('und')`; keys outside the fallback locale can't be overridden; the code-exact level of §4.1 uses `missingKeys(L)` | `Messages.keys()` and `resolveExact(key, locale)` |
| 6 | No ordering by a related row or subquery in the query builder | `sortByTranslation` sorts a bounded loaded set in memory | `orderByRelated` / ordered `whereHas` subqueries |
| 7 | `table-timeline` requires a `timeField` | rows without an override carry the boot time | an optional `timeField` or a plain `table` type (feature-flags gap 4) |
| 8 | No table → model registry, untyped `Model` for package tables, internal tenancy readers, two `TenantRequiredError` classes | `register(Post)`, one audited cast in `src/orm.ts`, the tenancy config read like tags | RFC-0029 items 1, 2, 5, 8 (accepted, framework 0.6.0) |
| 9 | `relationSingular` and `isInternalTable` are internal | copied rules in `src/names.ts` (as tags) | export them (tags gaps 5 and 10) |
| 10 | No exported safe JSON parser for files | the import command uses `JSON.parse` with a reviver refusing prototype keys | export the body parser's JSON reader (framework#97) |
| 11 | No add-on seam for field-level write rules | model routes apply `filterableFields` for reads and writes, nothing finer | a field-write check on `PermissionProvider` |

Gaps 1–7, 9 and 11 are filed as framework#99; gap 8 is RFC-0029 (framework#76); gap 10 is framework#97.

## 12. Threat model

| Threat | Mitigation | Tested by |
|---|---|---|
| **Stored XSS through a translated string** (a value with `<script>`, `<img onerror>`, `javascript:` in an allowed tag) | values are text: `<`+letter refused by default; allow-listed keys get six attribute-free tags only; the bundle is JSON (`nosniff`); the ui renders text; `escapeHtml` for server HTML | `test/validate.test.ts` (fuzzed), `test/http.test.ts` |
| **Broken pages from a bad template** (unbalanced braces, an extra `{name}`, a dropped `{number}`, a plural without `other`) | a strict linear parse with limits; placeholders must equal the source's | `test/validate.test.ts`, `test/service.test.ts` |
| **App-level row rules skipped, hidden columns leaked** (a class's global scopes or `hidden` list) | records load through the app's class; model routes only with `ModelCatalogToken`, under the catalog's policy, so admin-only tables are never authorized under the class policy; `hidden` fields refused as translatable; `filterableFields` applied; `translate` overlays on the caller's `toJSON()`; only a plain object is a `{ table, id }` reference | `test/models.test.ts`, `test/http.test.ts` |
| **The same key reading differently on server and client** | keys the framework renders are not overridable until gap 1 closes | `test/service.test.ts` |
| **Trojan Source / invisible text** (bidi controls, zero-width characters) | refused in strings and model fields | `test/validate.test.ts` |
| **Cross-tenant read or write of overrides** | tenant table + ORM scope + RLS; scope from the request only; cache keys hashed per tenant and the store's tenant view; app entries always in the store's global view | `test/http.test.ts`, `test/rls.test.ts`, `test/units.test.ts` |
| **A team changing text for every team** | app overrides only from a platform request; the installer adds `translations` to auth's `wildcardExclude`; a tenant while tenancy reads as off is refused, never the app scope | `test/http.test.ts` ("scope"), `test/installer.test.ts` |
| **Cross-tenant model translations** | records loaded in the caller's tenant; side table tenant-scoped with composite foreign keys | `test/models.test.ts`, `test/rls.test.ts` |
| **Editing without permission** | deny by default: permissions for strings (no provider = refused), the record's `update` for content; a throwing or slow (2 s) permission or policy check denies; the import is checked with its locale | `test/http.test.ts`, `test/units.test.ts` |
| **Enumeration** (which tables are translatable, which ids exist) | the same 404 for unlisted, missing, foreign and hidden | `test/http.test.ts` |
| **Oversized imports** | body limit, ≤ 5,000 entries, per-value caps, at most 20 issues, all-or-nothing | `test/http.test.ts`, `test/service.test.ts` |
| **Mass assignment / prototype pollution** | exact key lists, prototype keys refused in files, outputs built fresh (`Object.create(null)` dictionaries) | `test/http.test.ts`, `test/units.test.ts` |
| **Cache poisoning across tenants or stale text after a write** | hashed keys, tenant view, app entries in the global view (one forget reaches every tenant), forget after commit, TTL; a failing cache is bypassed | `test/units.test.ts`, `test/provider.test.ts` |
| **Query injection** (locale, key, `q`, cursor) | strict parsers; bound parameters through the ORM | `test/units.test.ts` (fuzzed), `test/http.test.ts` |
| **Path traversal in CLI import/export** | files only inside the app folder (the deepest existing folder resolved, checked again after creating folders), never a symbolic link, ≤ 5 MB, never overwriting | `test/provider.test.ts` |
| **Second write path** (generated CRUD writing the tables unvalidated) | every table `{ internal: true }` | `test/installer.test.ts` |
| **Bundle as a cross-site data leak** | public text only (`bundle.include`); `private, no-cache`; tenant overrides only for a request with that tenant | `test/http.test.ts` ("bundle") |

**Residual risks (documented):** whoever may `translations.update` in a team can make that team's UI say anything in plain text (that is the feature; every write is one log line, §5.1); the allow-listed tags (off by default) trust the app's renderer; `sortByTranslation` is in memory (gap 6); RLS applies on PostgreSQL only, and MySQL and SQLite rely on the ORM scope (ADR-0007 consequences).

## 13. Failure scenarios

| Failure | Behaviour |
|---|---|
| invalid `config/translations.ts` | boot fails naming the setting |
| a table missing (migration not run) | one warning per table at boot naming the command; routes that need it answer `503`; `t()` and the bundle fall back to the code catalogs (logged once a minute) |
| a listed field not a string/text column, or a side table missing | one warning at boot; that model's routes answer `503` |
| cache store down | bypassed, read from the database, warning by error name |
| two writers racing on one override | the unique index settles it; the loser updates the winner's row (idempotent) |
| import fails half-way | one transaction: nothing kept |
| no `PermissionProvider` | every string-admin request refused and the screens hidden, in every environment; one warning at boot |
| framework 0.5.8 (no `ModelCatalogToken`) | model routes answer `404`; one warning at boot; app code uses `register()` or `plainRows` |
| `fallbackLocale` differs from the framework's, or an app catalog defines `und` | boot fails naming the setting |

## 14. Test plan

Unit and property tests for locales, keys, refs, value validation (fuzzed: HTML, controls, braces, placeholders), the resolution order (every row of §4.1), the cache (tenant isolation, invalidation, failure bypass); the service and model translations on SQLite (`node:sqlite`) and PGlite through the framework's real migration sandbox; RLS as a non-owner runtime role on PGlite; the HTTP API on a booted `Application` (deny by default, scope rules, enumeration, attack-style bodies and queries, bundle `ETag`/`304`, import limits); screens in the real manifest; the installer through the framework's installer kit (idempotence, tenancy, uninstall); the commands (generator, import/export containment); type-level tests (misuse fails to compile). Coverage 90/90/85/90. MySQL 8.4 in CI before 0.1.0, with binary collation on `key`, `locale` and `field` so lookups and uniqueness are exact on every engine, or the 0.1 README marks MySQL unsupported (D10 tier 2). Server PostgreSQL runs are a follow-up (the ORM and migrations are the framework's).

## 15. Open questions (decided at acceptance, 2026-12-29)

1. **Should the bundle be public?** *Recommended: yes by default* (`bundle.public: true`): the login page needs strings, and catalog text is public; apps narrow `bundle.include`.
   - **Decision:** public by default, as recommended, with tenant overrides only for a request carrying that tenant and the framework-rendered keys out of reach (§4.2). **Why:** the sign-in page must render before anyone is signed in, catalog strings are shown to every visitor anyway, and `bundle.include` plus `bundle.public: false` let an app narrow it.
2. **Should placeholders have to match exactly, or may a translation drop one?** *Recommended: exactly* in 0.1; a `placeholders: 'subset'` switch can come later if translators need it.
   - **Decision:** exactly. **Why:** a dropped placeholder silently loses data and an unknown one renders literally on every page; loosening later is compatible, tightening is not.
3. **Should a team see the app's overrides in its export?** *Recommended: only with `effective`*: the plain export is the scope's own overrides.
   - **Decision:** only with `effective`. **Why:** a plain export re-imported into the same scope must not copy app-wide text into a team's overrides, where it would stop following later app changes.
4. **Should translations of a global table be per tenant?** *Recommended: yes* (§3.2): a global side table would let one team change what every team reads.
   - **Decision:** per tenant. **Why:** isolation by default (ADR-0007); a shared translation of shared rows can come later as a platform-only write.
5. **Should the source locale be translatable in the side table?** *Recommended: no* (`source_locale`): the column is the source; two copies would drift.
   - **Decision:** no. **Why:** one source of truth per value; the column already holds the source text.
6. **Import format beyond flat JSON?** *Recommended: not in 0.1*; nested JSON (i18next) can be flattened by the client; XLIFF waits for a hardened XML parser decision.
   - **Decision:** flat JSON only in 0.1. **Why:** XLIFF needs a hardened XML parser and CSV invites formula injection; flat JSON is supported by the common translation tools.
7. **Model HTTP routes on framework 0.5.8?** (added at acceptance) *Recommended: no*.
   - **Decision:** only with `ModelCatalogToken` (framework 0.6+). **Why:** without the catalog the class and policy would come from app registration and config strings, which RFC-0029 §6 replaced; app code keeps the full service meanwhile.
8. **When may the framework-rendered keys become overridable?** (added at acceptance)
   - **Decision:** when the framework ships an override seam the error handler consults (gap 1), in a later minor with its own RFC amendment. **Why:** until then an override would make one key read two ways (D22).

## 16. Scope

Package checklist item 42 is phase 7. It is built now as part of the lead's delegated batch of add-ons (RFC-0032 to RFC-0041, decisions #163 onward) and never takes core-train gate capacity.

## 17. Follow-ups

**Package (strutvane-translations#1, before 0.1.0 is released).** The acceptance amended this RFC; the implementation adopts each amendment with its tests:

1. Model routes (§7.1): served only with `ModelCatalogToken`, loading with `forTable(table).model` and authorizing with the catalog's policy; `404` plus one boot warning on framework 0.5.8. `register()` marked `@deprecated`; `models.<table>.plainRows` for the generic class on 0.5.8; a `models.<table>.model` that disagrees with the catalog stops the boot. The policy lookup by the configured model name (`PolicyRegistryToken`) goes; model routes use only the catalog's policy. Tests: an admin-only table answers 404; a mismatch fails the boot.
2. Field read rules (§7.1): refuse `hidden` fields as translatable at boot; intersect with `filterableFields` on model reads and writes.
3. Framework-rendered keys (§4.2): left out of the source set; `set('fr', 'required', …)` refused with `unknown_message`; `missing()` and the screens leave them out.
4. Screen rows (§8): the boot time as `updatedAt` for rows without an override; a manifest test asserting a non-null `timeField`.
5. Installer (§9): add `translations` to auth's `wildcardExclude` when auth is present; refuse table-name clashes; refuse a computed `enabled` in `config/tenancy.ts` without `--tenancy` / `--no-tenancy`. `translations:table` refuses an existing side table.
6. Tenancy (§3.1): read the `tenancy` key, else `config/tenancy.ts`; a current tenant while tenancy reads as off is refused, never the app scope.
7. `fallbackLocale` must equal the framework's message fallback locale; refuse an app catalog defining `und` (§4.2, §9).
8. Errors (§7.3): `translations_unavailable` only for database or driver failures and the tenancy case; everything else goes to the framework's `500`. Catalog messages for every issue code.
9. One info log line per `set`, `forget` and `import`, never the value (§5.1); the per-process cache boot warning (§4.3).
10. The bundle's default locale from the framework's negotiated request locale first (§7.4).
11. `sortByTranslation` marked `@experimental` (§5.3).
12. MySQL 8.4 in CI with binary collation on `key`, `locale`, `field`, or a README note that MySQL is unsupported (§14).
13. README: the `registerSource` example for ui keys and how an app feeds the bundle to ui (§4.2); per-locale grants need a provider that forwards `context` (§7.1).

**Framework:** framework#99 (gaps 1–7, 9, 11), RFC-0029 / framework#76 (gap 8), framework#97 (gap 10).
