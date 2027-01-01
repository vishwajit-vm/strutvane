# RFC-0046: Resource API extras: options, count, export, bulk writes, trash, and related data (`include=*`, nested includes, related lists, relation counts)

- **Status:** Proposed (requested by the project lead 2027-01-01). Lifecycle state: Draft (README §Lifecycle). Nothing here is in force until it is accepted.
- **Revised:** 2027-01-01, after the architecture review (two blockers and seven major findings folded in: extras are opt-in for existing apps and never generated for an app's own controller, extras inherit `only`/`except`/per-action middleware, bulk delete is `POST …/bulk/delete`, the export stream has deadlines, CSV neutralising is by column kind, a Compatibility & migration section, the docs to update).
- **Created:** 2027-01-01
- **Affects:**
  - `@strutvane/framework`: `ResourceController` (`src/http/app/resource-controller.ts`), the resource route builder (`src/routing/route.ts`, `src/routing/types.ts`), `node strut migrate`'s `routes/resources.gen.ts` (`src/runtime/resource-generation.ts`), the ORM half of the resource contract (`src/database/orm/resource.ts`, `src/http/app/resource-model.ts`), `configureOrm()` (`src/database/orm/config.ts`), the manifest builder (`src/http/app/manifest.ts`), the role-map policy (`src/http/app/role-map-policy.ts`), `HttpContext` (one method), the framework message catalog (`src/messages.ts`);
  - the manifest contract (`ResourceCapabilities`, `ResourceDescriptor` in `src/contracts/manifest.ts`, RFC-0001): **additive, optional fields only**; `MANIFEST_VERSION` does not change;
  - `@strutvane/ui` (follow-up work only, §12): bulk selection, an Export button, a Trash view, a picker on `/options`, a count display, related-list tabs. Nothing in ui breaks: its manifest parser reads only the capability keys it knows.
- **Amends (on acceptance):** RFC-0001 (optional manifest fields, §8), RFC-0003 (new codes, §10), RFC-0009 §7 (per-parent caps extend to `hasMany` includes, §5.2). No new connection between packages: the manifest is integration-map mechanism 6 and the per-row `resource.beforeWrite` hook is mechanism 3, both already listed in docs/17.
- **Related:** ADR-0007 (tenancy and RLS), ADR-0008 (two-valued policy semantics), ADR-0011 (OpenAPI pipeline and the Strutvane-owned list-query serializer: `withCount`, `include=*`, dotted include paths and `format` go into that shared module, `src/http/list-query.ts`), ADR-0014 (the manifest), RFC-0009 (relations from the model, the include allow-list), RFC-0010 §7 (OpenAPI on the v2 path: not built yet, §9), RFC-0011 (many-to-many in the manifest), RFC-0014 (aggregates and cancellation), RFC-0042 §5 R1 (resource actions, a later RFC: this RFC adds only fixed, framework-owned routes, not app-declared actions). Open issues it answers in part: framework#97 (bulk update), framework#137 (trash in the admin), framework#142 (nested includes), ui#47 (relation picker), ui#48 (bulk, export, saved views). Reserved next: RFC-0047 (GraphQL outline) refers to this RFC as "RFC-0046 resource API extras".
- **Read against:** framework `origin/main` `7915473` (the 0.7.0 integration merge; npm still serves 0.6.3 until the maintainer approves 0.7.0). Every path below is relative to the framework repo at that commit.

## Summary

`node strut migrate` gives every model five routes today: `index`, `store`, `show`, `update` (PUT and PATCH) and `destroy`, plus `POST /<path>/{record}/restore` on tables with `deleted_at`. The project lead asked for more per model so that an admin and an API client get "all sorts of things covered, nothing missing". This RFC adds, per generated model:

| # | Route | What it does | Needs (policy) |
|---|---|---|---|
| 1 | `GET /<path>/options` | a light `{ id, title }` page for pickers | `viewAny`; rows by list scope + `view` |
| 2 | `GET /<path>/count` | the number of rows the index would list under the same filters and search | `viewAny` |
| 3 | `GET /<path>/export?format=csv\|json` | the index's rows, streamed, readable fields only, CSV-injection safe, capped | `viewAny` **and** `export`; rows by list scope + `view` |
| 4a | `POST /<path>/bulk` | create many rows, all or nothing | `create` |
| 4b | `PATCH /<path>/bulk` | update many rows by id, all or nothing | `view` + `update` per row |
| 4c | `POST /<path>/bulk/delete` | delete many rows by id, all or nothing | `view` + `delete` per row |
| 5a | `GET /<path>/trashed` | index semantics over soft-deleted rows only | `viewAny`; per row `view` and (`restore` or `forceDelete`) |
| 5b | `DELETE /<path>/{record}/force` | permanent delete; binds soft-deleted rows too | `view` + `forceDelete` |
| 5c | `POST /<path>/bulk/restore` | restore many soft-deleted rows, all or nothing | `view` + `restore` per row |

And, for related data (added to the same RFC on 2027-01-01, second request of the lead: "one with all related data… if any relation exists"):

| # | Feature | Example | Rule |
|---|---|---|---|
| 6 | **Include everything** | `?include=*` | every allow-listed relation whose own policy lets the caller list it; refused ones silently left out; capped |
| 7 | **Nested includes** | `?include=orders.items` | depth 2 by default; every hop checked with that model's policy, readable fields and tenant scope; per-parent caps |
| 8 | **Related list route** | `GET /customers/7/orders?filter[status]=open&page[size]=25` | the full index query over the related model, scoped to the parent, under the related model's policy; needs `view` on the parent |
| 9 | **Relation counts** | `?withCount=orders,invoices` → `orders_count`, `invoices_count` | counts only rows the caller could list; capped |

**Almost nothing widens what a caller can do today** (the exceptions are in §7 and §11.2). Options, count and the trash list read only what `index` already shows. Bulk writes run the single-row pipeline once per row, with the same policy, validation, `resource.beforeWrite`, reference, uniqueness and post-write checks, inside one transaction. Export needs the policy ability `export` and permanent delete needs `forceDelete`; a policy grants them when it names them **or when its `before()` allows everything** (the admins-only fallback and the role-map policy both do this for admins, §7). Generated resources without a policy file stay admins only (`generatedPolicy`), and every route is behind `auth`.

**Opt-in for existing apps, on for new ones.** After upgrading, nothing changes until the app asks: `resourceExtras: true` in `config/api.ts` (which the skeleton will write for new apps) or a per-model list (§6). That is what lets a 0.7.x patch carry it honestly (§11.2).

**Delivery in two framework PRs** (§14): items 1–5 first, items 6–9 second. Both are additive and change no existing default; both ship as a **0.7.x patch** (§11.2).

## 1. Motivation

1. **The admin can't do ordinary bulk work.** Selecting twenty rows and deleting or restoring them costs twenty requests and twenty partial-failure cases. ui#48 asks for bulk actions, export and saved views; framework#97 (webhooks) asks for bulk update.
2. **Pickers load whole records.** A `belongsTo` picker (ui#47) needs `{ id, title }` and a search, not a full page with every column. Today it asks the index for pages of full rows.
3. **Counts cost a page.** A badge ("12 open orders") needs `page[total]=true` on a full page request.
4. **There is no export.** Every B2B admin is asked for "download as CSV" on day one. Writing it by hand is where CSV injection and unbounded memory show up.
5. **Soft-deleted rows can't be found** (framework#137): the manifest offers `restore`, but nothing lists the trash, and nothing deletes permanently.
6. **Related data takes many requests.** A customer screen with orders, invoices and contacts asks for each relation by name, can't go two levels deep (`orders.items`, framework#142), can't page a large relation, and can't show "12 orders" without loading them.

Laravel answers each of these with a package or hand-written code (Filament bulk actions and exporters, Nova's lenses, `withCount`, `with('orders.items')`). Strutvane's promise is that the generated API covers them, secured the same way as the five actions.

## 2. What exists today (framework `7915473`)

- `ResourceController` (`src/http/app/resource-controller.ts`): `index`, `show`, `store`, `update`, `destroy`, `restore`, with `readAccess()` (readable fields and per-include policy checks), `scopeConstraints()` (the policy's list scope), `visible()` (a row the caller may not `view` answers 404, like a missing one), `assertReferencesVisible()`, `assertUnique()`, `assertPivotParentsUpdatable()`, `assertLinkIsNew()`, `assertStillReachable()`, `withConflictHandling()`, and the module-private function `runBeforeWrite()` (not a method, so a subclass can't skip it).
- The ORM half (`src/database/orm/resource.ts`): `listForRequest()` checks every query name against the resource's allow-lists (filters, sorts, search, includes, fields), caps cost (100 rows per page, 10,000 rows deep, 5 sorts, 5 includes, 100 `in` values, 200 search characters) and computes a total only on `page[total]=true`. The v2 ORM has no `allowTotal` switch (that is the v1 runtime's `ResourceConfig.allowTotal`, `src/http/resource.ts`); the v2 rule is "totals only on request". Includes are one level deep; a `belongsToMany` include is capped per parent (`maxIncludedPerParent`, RFC-0009 §7); a `hasMany` include is not.
- Route registration order is match order (`src/routing/router.ts`: "routes are matched in registration order, like Laravel"), so a collection route such as `/posts/count` must be registered before `/posts/{post}`.
- The manifest contract already has `ResourceCapabilities.export`; the builder always answers `false` ("Export has no route yet").
- Policy templates (`src/console/make/templates.ts`) already grant `export`, and `restore` + `forceDelete` on soft-deleting tables, to admins (and tenant admins in the `tenant-admin` template). The role-map policy (`src/http/app/role-map-policy.ts`) defines `viewAny`, `view`, `create`, `update`, `delete`, `restore`; `export` and `forceDelete` are missing, so they deny.
- `Idempotency-Key` support exists as the `idempotent` protection (`idempotent:optional` doesn't require the header; `src/http/app/guards.ts`).
- `ResourceMetadata` (the controller/ORM contract) has no `titleField`; the ORM's metadata object, derived from the same snapshot as `resources.json`, does carry one (`src/schema/generate/metadata.ts`), and the manifest reads it from `resources.json` (`src/http/app/manifest.ts`), falling back to the first described field.
- `@strutvane/import-export` (add-on) already exports CSV/XLSX as resumable jobs with the permission `<type>.export`, and the form-builder add-on has its own formula-safe CSV writer (§15.4).
- The v2 `Application` serves **no OpenAPI document** (RFC-0010 §7, RFC-0024 §2): the route table (`app.routes`, with `resourceAction`) and the per-actor manifest are what tools read.

## 3. Rules every new route follows

1. **Authentication:** generated routes carry `auth` (the whole `Route.apiResource(...)` entry does). A guest gets 401 before binding, so a guest learns nothing about which ids exist.
2. **Deny by default:** the controller's policy, else the registered or discovered one, else the generated fallback (`generatedPolicy`: admins only, or the role map with `generatedResources: 'role-map'`). A policy method that doesn't exist denies. ADR-0008 semantics: only an exact `true` allows.
3. **Rows a caller may not `view` look missing:** everywhere an id comes from the client (bulk ids, `force`, the parent of a related list), a row that doesn't exist, belongs to another tenant, or is refused by `view` gives the same answer: 404 for a path id, 422 issue `not_found` at the item's path for a body id. The answer never depends on which of the three it was.
4. **Tenancy:** every query runs through the ORM, inside the request's tenant context (`runWithTenant`), so the ORM's tenant scope and PostgreSQL RLS (ADR-0007) apply. The export stream keeps that context across its pulls (§4.3). No new query bypasses the tenant scope, and no new raw SQL is written.
5. **Cost:** list-shaped routes reuse `listForRequest()` and its caps. Every new cap is a number in `configureOrm()` (§6.3), refused (never truncated silently) with a catalog message, except where this RFC says a cut is reported instead (per-parent include caps, as RFC-0009 §7 does today).
6. **Rate limits:** the routes sit in the same route group as the five actions, so the app's `throttle` middleware counts them like `index`. A bulk request is one request for the limiter; the batch cap (§4.4) bounds the amplification to 100 writes per request by default.
7. **Problems and messages:** RFC 9457 problems with stable codes; every message from the framework catalog (RFC-0003), none hard-coded (§10).
8. **Route order:** the new collection routes (`/options`, `/count`, `/export`, `/trashed`, `/bulk`, `/bulk/delete`, `/bulk/restore`) are registered **before** the member routes (`/{order}`); a test proves none is captured by `show`, `update` or `destroy` (§13). Consequence: a record whose route key is literally `options`, `count`, `export`, `trashed` or `bulk` (a slug route key) can't be reached through `show` while the extras are on. The docs say so, and `bindBy` on another column or turning the extra off are the fixes. Generated routes bind by the model's route key (the primary key unless the model changes it), so this only affects a model whose route key is a slug.
9. **Extras follow their base action** (§6.3): each extra inherits `only`/`except` and `middlewareFor` of the action it is a batch or a view of: `options`, `count`, `export` and `trashed` ← `index`; `bulkStore` ← `store`; `bulkUpdate` ← `update`; `bulkDestroy` and `forceDestroy` ← `destroy`; `bulkRestore` ← `update`. So `except: ['destroy']` registers no bulk or force delete, and `middlewareFor(['destroy'], 'password.confirm')` also guards them.
10. **Own controllers are never given extras implicitly.** The generator writes extras only for models served by the generated `resourceController(Model)`; a model with its own `<Model>Controller` gets them only when its model file lists them (`static readonly api = { extras: [...] }`), because an overridden `index`, `store`, `update` or `destroy` is not what the extras call (they call the protected steps: `indexConstraints()`, `prepareForStore()`, `prepareForUpdate()`, the form requests, the policy).

## 4. The routes

All examples use `/api/orders`. Query parameters are the index's wire format (ADR-0011): `filter[field][op]=v`, `sort`, `search`, `fields`, `page[number]`, `page[size]`, `page[total]`.

### 4.1 `GET /<path>/options`: a picker list

**Request:** `search`, `filter[…]`, `sort`, `page[number]`, `page[size]` (at most `maxOptionsPerPage`, default 50). `include`, `fields` and `page[total]` are refused (`unknown_parameter`): a picker needs neither.

**Response 200:**
```json
{ "data": [ { "id": 7, "title": "ACME GmbH" } ], "meta": { "page": { "number": 1, "size": 50, "hasMore": false } } }
```

**Rules:**
- `viewAny`, the list scope and `indexConstraints()` exactly as `index`; every row is checked with `view` and dropped when refused.
- `title` is the resource's title field (`titleField` of the ORM's metadata, added to the `ResourceMetadata` contract as an optional member, the same field the manifest names as `titleField`; whatever the metadata generator guesses, see framework#190). It is used **only if the caller may read it** (`readableFields`) and it isn't hidden; otherwise `title` is the id as text (not "the first described field" as the manifest falls back to: a picker must show something that names the row, and the id always does). So a field-level read rule is never bypassed by a picker.
- Without a `sort`, the list sorts by the title field when it is readable and sortable, else by the primary key.
- `id` is the primary key value as stored (number or string).

### 4.2 `GET /<path>/count`

**Request:** `search` and `filter[…]` only. Anything else is refused (`unknown_parameter`).

**Response 200:** `{ "data": { "count": 42 } }`

**Rules:** `viewAny`; the list scope and `indexConstraints()` ANDed in; the same allow-lists (a filter on an unreadable field is refused, as on `index`). It is exactly the `total` that `index?page[total]=true` would report for the same filters. **Exactness:** a count can't run `view` on every row. Like `page[total]`, it relies on the policy's `viewScope` saying exactly what `view` says, which boot already enforces (`view_scope_missing`). The index drops its total when a row on the page was refused by `view` (a sign the two disagree); the count route has no page to notice it on. The RFC accepts this: it reveals nothing the index's total doesn't, and the disagreement is a policy bug the docs warn about.

### 4.3 `GET /<path>/export?format=csv|json`

**Request:** `format` (`csv` default, or `json`), plus `search`, `filter[…]`, `sort` and `fields` as on `index`. `include` and `page[…]` are refused (`unknown_parameter`): an export is flat and has its own cap.

**Response 200 (streamed):**
- CSV: `text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="orders-2027-01-01.csv"`, a header row of field names, one row per record (RFC 4180 quoting; CRLF line ends).
- JSON: `application/json`, `Content-Disposition: attachment; filename="orders-2027-01-01.json"`, the index's envelope streamed: `{"data":[{…},{…}]}`.
- Both: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`.

**Rules:**
- **Permission:** `viewAny` **and** the collection ability `export` (`allows(policy, 'export', user)`). `export` is separate from `viewAny` on purpose: reading a page at a time and taking the whole table home are different risks, and a B2B app decides them separately. No policy allows it unless it names it (the generated fallback lets admins export).
- **Rows:** the list scope and `indexConstraints()` ANDed in; every row checked with `view` (dropped when refused).
- **Fields:** only fields the caller may read; `fields=` narrows further and is checked against the same allow-list. Hidden and secret fields never appear.
- **Row cap:** before the first byte, the route counts the rows. More than `maxExportRows` (default 10,000; at most the ORM's 10,000-row page depth) answers **422 `export_too_large`** with `params.max` and a message that says to narrow the filters. So the common failure is a clean problem, not a cut file. Rows added between the count and the last page can't push the file past the cap: the stream stops at `maxExportRows` rows.
- **CSV injection:** a value whose first character is `=`, `+`, `-`, `@`, a tab (U+0009) or a carriage return (U+000D) is prefixed with `'` (the OWASP recommendation). **Exempt by column kind, not by JavaScript type:** a value of a numeric column (integer, decimal, float; decimals arrive as strings such as `"-12.50"`) that is a plain number (`^-?\d+(\.\d+)?$`) is written as is, so money columns stay numbers; booleans and dates are written as values. Everything else, including a numeric-looking value in a text column, is neutralised. The cell writer is exported (`csvCell()`), so the add-ons that write CSV today (import-export, form-builder) can drop their copies (RFC-0042 §1.1: copies drift). Every cell with `"`, `,`, CR or LF is quoted with doubled quotes. Objects and arrays (JSON columns) are written as JSON text, then neutralised like any string.
- **Streaming with backpressure:** a `ReadableStream` whose `pull()` reads the next batch (100 rows) only when the client has taken the previous one; a slow client never makes the server buffer the whole export. A client that disconnects cancels the stream, and no further batch is read. Batches use the index's own pagination, so every batch goes through the same allow-list checks and tenant scope. The stream's pulls run inside the request's async context (`AsyncLocalStorage.snapshot()` taken in the handler), so the tenant scope, the current application and the connection resolver are the request's, not whatever context the server's writer runs in. Without that, a pull would run with no tenant, and the ORM would refuse tenant tables (fail closed), or worse, for a table the ORM doesn't know is tenant-scoped.
- **Deadlines:** the request timeout stops at the headers (`src/http/request-timeout.ts`), so the stream has its own: a total deadline (`exportTimeoutSeconds`, default 120) and an idle deadline (the client hasn't read for 30 s). Either cancels the stream and stops the batches. The batches need nothing request-scoped that the handler's return releases: they read through the ORM in the snapshot's context; the request container, the inspector entry and the `truncatedIncludes` map are not used by them.
- **Consistency:** batches are separate queries, not a snapshot. A row written during the export may appear or not; the primary key is always the last sort key, so no row appears twice when nothing changes. Documented.
- **Errors after the first byte** (a database error in a later batch) can't become a problem response; the stream is errored, which aborts the response, and the error is logged. A client sees a truncated download, never a silently short file presented as complete (the connection is reset, not closed cleanly).

### 4.4 Bulk writes: `POST /<path>/bulk`, `PATCH /<path>/bulk`, `POST /<path>/bulk/delete`

Bulk delete is a `POST` to its own path, not `DELETE` with a body: RFC 9110 gives a `DELETE` body no defined meaning, and some proxies drop it.

**Requests:**
```http
POST /api/orders/bulk      {"data": [ {"number": "A-1", "customer_id": 7}, {"number": "A-2", "customer_id": 7} ]}
PATCH /api/orders/bulk     {"data": [ {"id": 12, "status": "shipped"}, {"id": 13, "status": "shipped"} ]}
POST /api/orders/bulk/delete {"ids": [12, 13]}
```
`id` in a `PATCH` item is the primary key value whatever the key column is called; the other keys are the fields to change, validated like a single `PATCH`.

**Responses:** create 201 `{ "data": [ …created rows, readable fields… ] }`; update 200 `{ "data": [ …updated rows… ] }`; delete 204. Output order is input order.

**Rules:**
- **All or nothing:** every item is checked first (policy, validation, `resource.beforeWrite`, references, uniqueness, pure-pivot rules); when any item fails, nothing is written and the answer lists every failing item. Then every write runs in **one transaction**; any error during the writes (a unique race → 409, a row that moved out of reach → 403, a database error) rolls back every row.
- **The single-row pipeline, per item:** a `POST` item goes through exactly what `store` does (`create`, the form request or the metadata request, `fillable`, `resource.beforeWrite`, visible references, `prepareForStore`, pivot parents, link uniqueness, unique columns, then the write and the post-write `view` re-check). A `PATCH` item goes through what `update` does (bind by id, `view` → else `not_found`, `update`, validation, …, the write, the post-write `view` + `update` re-check). A delete item goes through `destroy` (`view` → else `not_found`, `delete`, pivot parents). A hand-written `storeRequest` / `updateRequest` runs per item, including its own `authorize()` and `prepareForValidation()`: the controller validates each item through a context whose body is that item (`HttpContext.forBody()`, §11.1).
- **Per-item errors:** one 422 `validation_failed` with every issue, each path starting with the item's index: `["data", 3, "email"]` code `unique`; `["ids", 1]` code `not_found`. Duplicate values of a unique column inside one batch are reported as `unique` on the later item, and the same id twice in one batch as `duplicate_item`. A visible row whose `update` / `delete` the policy refuses answers **403 `bulk_forbidden`** with `params.index` (the first refused item): refusals win over validation issues, as a single request's 403 comes before its 422.
- **Batch size:** `maxBatchSize` (default 100, `configureOrm`). An empty batch is refused with issue `batch_empty`, a larger one with issue `batch_too_large` (`params.max`) at `["data"]` or `["ids"]`, before any item is looked at. A body that isn't `{ "data": [objects] }` / `{ "ids": [ids] }` is refused with `invalid_body`.
- **Idempotency:** the bulk routes carry `idempotent:optional`: with an `Idempotency-Key` a retry replays the first answer (scoped to the caller and tenant, `src/http/idempotency.ts`); without one the request runs normally.
- **Events:** model events fire per row exactly as for single writes (they are single writes), and `afterCommit` callbacks (queued jobs, notifications, events through the outbox) run once the one transaction commits, or are dropped when it rolls back.
- **Pure pivots:** `PATCH` and `DELETE` check `update` on both parents per item, as the single routes do (RFC-0009 §5).

### 4.5 Trash (only on tables with `deleted_at`)

**`GET /<path>/trashed`:** the index's request and response, over `onlyTrashed()`. Needs `viewAny`, and the policy must be able to allow `restore` or `forceDelete` on some rows (else 403). Every row is checked with `view` and with `restore` or `forceDelete`; a row that passes neither is dropped (and a dropped row removes `total`, as on `index`). A model whose `ResourceModel` can't list trashed rows (a custom model without `paginateTrashed`) answers 404, never its live rows.

**`DELETE /<path>/{record}/force`:** binds with trashed rows (`.withTrashed()`), then `view` (else 404), then `forceDelete` (else 403), then a permanent delete. A row still referenced answers 409 `record_in_use`. On a table without soft deletes the route is not registered; if a hand-written route reaches it anyway, it answers 404.

**`POST /<path>/bulk/restore`:** `{"ids": [...]}`; each id bound with trashed; `view` (else `not_found`), then `restore` (else 403 `bulk_forbidden`), all in one transaction; 200 `{ "data": [ …restored rows… ] }`. A row that isn't deleted is returned unchanged (idempotent).

The existing `POST /<path>/{record}/restore` stays as it is (route name `<path>.restore`).

## 5. Related data

### 5.1 `?include=*` (index and show)

`*` means "every relation on the model's allow-list (RFC-0009 §1, `resources.json`) whose related model's own policy lets this caller list it (`viewAny`)". A relation the caller's policy refuses is **left out silently** for `*` (an explicit name keeps today's 403), so `*` can't be used to learn which relations exist but are refused: the answer for a relation that doesn't exist and one that is refused is the same, absent.

- `*` may be combined with names and nested paths (`include=*,orders.items`); duplicates collapse.
- `*` expands one level only (no `orders.*`).
- **Cap:** `*` has its own cap, `maxWildcardIncludes` (default 10). A model with more allow-listed relations than that answers 422 `too_many_includes` (`params.max`) and the caller names the ones it wants. The cap is checked against the allow-list size before policy filtering, so the answer never depends on what the caller may see. Explicit names keep the 5-name cap (`too_many_includes`, max 5); the `*` expansion doesn't count against it.
- Every included relation is loaded under the same rules as an explicit include: the related policy's list scope, its readable fields, `view` per row, the tenant scope, and the per-parent cap (§5.2).

### 5.2 Nested includes: `?include=orders.items`

- A path of relation names separated by dots; depth at most `maxIncludeDepth` (default 2; `include_too_deep` with `params.max` past it).
- **Every hop** is an allow-listed relation of the model before it (unknown → 422 `include_not_allowed`, like today), and the caller must pass that hop's model's `viewAny` (else 403, like a top-level explicit include). Each hop's rows are limited by that model's list scope and `view`, show only its readable fields, and stay in the tenant (the ORM's scope applies to every eager-load query).
- `orders.items` includes `orders` too (Laravel's `with('orders.items')`).
- **Per-parent caps on every to-many hop of a nested path or a `*` expansion:** `maxIncludedPerParent` (default 100) applies to `hasMany` as well as `belongsToMany` hops there. An explicit one-level `include=orders` keeps today's behaviour (uncapped `hasMany`) in 0.7.x, so no existing response changes on upgrade; 0.8 may extend the cap to it (§11.3). A cut adds the path to `meta.truncated` (lists) or the `Strutvane-Truncated-Includes` header (single records), as RFC-0009 §7 does today. Per-parent caps alone still allow 100 × 100 orders and 100 × 100 × 100 items for `include=orders.items` on a page of 100 customers, so the **total** number of included rows is capped too, **for requests that use a nested path or `*`** (again so no existing request changes): `maxIncludedRows` (default 5,000); past it the request answers 422 `include_too_large` with `params.max` and a message pointing at the related list route (§5.3). Each eager query gets `LIMIT <remaining budget + 1>` (after the per-parent window), so one query can't read past the cap; a deeper level is not read once the budget is spent. Per-parent capping uses the window-function form the `belongsToMany` cap uses today, on every supported engine (PostgreSQL, SQLite, MySQL 8.4, MariaDB).
- The explicit 5-name cap counts paths (`orders.items` is one).

### 5.3 Related list route: `GET /<path>/{record}/<relation>`

`GET /customers/7/orders?filter[status][eq]=open&sort=-created_at&page[size]=25&include=items`

- Generated per allow-listed `hasMany` and `belongsToMany` relation (not `belongsTo`: that is one row, `include` covers it). The path segment is the relation name in kebab case (`lineItems` → `/line-items`). Route name `<path>.related.<relation>`, resource action `related`.
- **Parent:** bound by id (tenant-scoped), then the parent's policy `view` (else **404**, exactly like a missing or other-tenant parent).
- **Rows:** the related model's policy decides: its `viewAny` (else 403), its list scope, its `view` per row, its readable fields, its includes and filters (allow-lists of the related resource, not the parent's). The rows are the related model's index constrained to the parent: `hasMany` adds `<foreignKey> = <parent key>`; `belongsToMany` adds "linked through the pivot to this parent" (the pivot is read under the tenant scope).
- **Query:** everything the related resource's index accepts (`filter`, `sort`, `search`, `fields`, `include`, `page[…]`, `withCount`).
- **An app's own nested resource wins:** `Route.apiResource('customers.orders', …)` already answers `GET /customers/{customer}/orders`. The router refuses two routes with the same method and path at boot (`duplicate_route`), so a collision can't silently replace the app's route; the generator avoids it first by skipping a relation whose path the app's `routes/*.ts` registers (read as text), with a warning, and the boot error's hint names `static readonly api = { relations: [...] }`.
- **Route order:** registered after the collection extras and before nothing that could capture it; `/customers/{customer}/orders` is a two-segment member path, and the existing member routes (`/{customer}`, `/{customer}/restore`, `/{customer}/force`) have different methods or lengths. A relation named `restore` or `force` is refused at generation (the generator skips it with a warning).

### 5.4 Relation counts: `?withCount=orders,invoices`

- Names allow-listed `hasMany` / `belongsToMany` relations (others: 422 `count_not_allowed`), at most `maxRelationCounts` (default 5; `too_many_counts`).
- Each adds `<relation>_count` to every row, computed in the same query (a correlated subquery), **with the related policy's list scope ANDed into the subquery**, under the tenant scope. This needs a constrained form of the public builder method, `withCount({ orders: (query) => … })` (today `withCount(...names)` stores no constraint, `src/database/orm/builder.ts`); the subquery applies the related model's soft-delete filter and global scopes, as `with()` does. So a count counts only rows the caller could list. The caller must pass the related model's `viewAny` (else 403), as for an explicit include.
- Like `page[total]` (§4.2), a count relies on `viewScope` matching `view`.
- On `index`, `show`, the related list route and `trashed`. Not on `export` (flat, and a count per row is a cost multiplier).

## 6. Opting out, and configuration

### 6.1 Per model

```ts
export class AuditEntry extends Model('audit_entries') {
  static readonly api = { extras: false }                      // no extras at all
}
export class Invoice extends Model('invoices') {
  static readonly api = { extras: ['options', 'count'] }       // only these
}
export class Customer extends Model('customers') {
  static readonly api = { relations: ['orders'] }              // related list routes only for orders
}
```
`static readonly api = false` (today's "no API at all") keeps working. The generator reads the model file as text, never runs it (as today). An `api` value it can't read (a spread, a variable) is a warning and means "defaults", so a typo never silently opens more than the default.

Names: `options`, `count`, `export`, `bulk` (the three bulk routes), `trash` (`trashed`, `force`, `bulk/restore`; only on soft-deleting tables, silently left out elsewhere). `relations: false | string[]` controls §5.3 routes. §5.1, §5.2 and §5.4 are query parameters, not routes: they are governed by the policies and caps, and a controller turns them off with `protected readonly relatedQueries = false` (§11.1).

### 6.2 For the whole app

`config/api.ts`:
```ts
export default { prefix: '/api', resourceExtras: true, relatedRoutes: true }   // what the skeleton writes for new apps
```
Read as text by `migrate` (like `generatedResources`). **Default off** (absent = `false`) in 0.7.x, so an upgrade changes nothing: `resourceExtras: true` writes the extras for every model served by the generated controller; `relatedRoutes: true` writes the related list routes. A per-model `api` list applies either way: it turns the named extras on for that model (an own controller's too) or, with `false`, off.

### 6.3 Route builder (hand-written routes)

```ts
Route.apiResource('orders', OrderController, {
  extras: ['options', 'count', 'export', 'bulk', 'trash'],
  relations: ['items', 'payments'],
}).middleware('auth')
```
`extras` and `relations` are plain lists (typed: route names such as `orders.count` and `orders.related.items` are known to `route()`), so what a routes file registers is visible in the file. `RESOURCE_EXTRAS` exports the full list. The generated file writes them explicitly per model:
```ts
// resource: orders
Route.apiResource('orders', OrderController, { extras: ['options', 'count', 'export', 'bulk'], relations: ['items'] }).middleware('auth'),
```

### 6.4 Limits (`configureOrm`)

| Setting | Default | Used by |
|---|---|---|
| `maxBatchSize` | 100 | bulk routes |
| `maxExportRows` | 10,000 (max 10,000) | export |
| `maxOptionsPerPage` | 50 | options |
| `maxWildcardIncludes` | 10 | `include=*` |
| `maxIncludeDepth` | 2 (max 3) | nested includes |
| `maxIncludedRows` | 5,000 | all includes of one request |
| `maxRelationCounts` | 5 | `withCount` |
| `exportTimeoutSeconds` | 120 | export (total deadline; idle deadline 30 s) |
| `maxIncludedPerParent` (exists) | 100 | now also `hasMany` hops |

Each is validated by `configureOrm` like the existing caps (a whole number ≥ 1, the stated maxima), so a typo fails at boot. A controller can lower (never raise past the ORM value) `maxBatchSize` / `maxExportRows` with a protected property.

## 7. Policies and the role map

- New policy abilities read by the controller: **`export`** (collection: `export(user)`) and **`forceDelete`** (record: `forceDelete(user, row)`). `restore` exists. The `Ability` type is **not** widened (a wider union would break exhaustive `switch`es in app code); `allows()` already takes any method name.
- **One `<type>.export` grant opens two exporters** when `@strutvane/import-export` is installed: its job-based export and this route. Both read through the same policy and list scope.
- **`before()` grants them too.** `allows()` returns `before()`'s answer first (`src/auth/gate.ts`), so the admins-only fallback, the role-map policy (admins) and any hand-written policy whose `before()` returns `true` for a role allow `export` and `forceDelete` without naming them. That is the framework's policy model (an admin may do everything), and it is why extras are opt-in for existing apps: turning them on gives those roles whole-table export and permanent delete. The upgrade notes and `node strut permissions` say so.
- The role-map policy gains `export` (`<type>.export`) and `forceDelete` (`<type>.forceDelete`, with the record). Nothing changes for an app until its role map grants them; `*` patterns in a role map that already exist would now also match these two names, which is why `node strut permissions` lists them, and the upgrade notes call it out: a role with `invoice.*` gains export and force delete of invoices on upgrade **only** with `generatedResources: 'role-map'` (an opt-in since 0.5.6).
- No new ability for options, count or trash listing: they are reads the index already allows.

## 8. Manifest (ADR-0014; amends RFC-0001 additively)

`ResourceCapabilities` gains optional booleans; an older ui ignores them (ui `src/core/manifest-client.ts` at `eb95fc4` reads exactly the seven keys `list`, `view`, `create`, `update`, `delete`, `restore`, `export`), a newer one treats a missing key as `false`:

| Capability | `true` when |
|---|---|
| `export` (exists, today always `false`) | the export route exists and `viewAny` and `export` allow it |
| `options`, `count` | the route exists and `viewAny` allows it |
| `bulkCreate` | the route exists and `create` allows it |
| `bulkUpdate`, `bulkDelete` | the route exists, `viewAny`, and the policy may allow `update` / `delete` on some row (`mayOnSomeRows`, as for `update` / `delete`) |
| `trash` | the trashed route exists, the table soft-deletes, `viewAny`, and `restore` or `forceDelete` on some row |
| `bulkRestore`, `forceDelete` | the route exists, the table soft-deletes, `viewAny`, and the ability on some row |

`ResourceDescriptor` gains optional `limits: { maxBatch, maxExportRows, maxOptionsPerPage }` (so the UI never sends a batch it knows will be refused) and `relationRoutes: string[]` (relation names with a related list route whose related resource this actor may list). The manifest stays per actor and deny by default; a guest sees none of it.

## 9. OpenAPI

The v2 `Application` has no OpenAPI document yet (RFC-0010 §7; RFC-0024 §2). What tools read today is the route table: every new route is a named route with `resourceAction` set (`options`, `count`, `export`, `bulkStore`, `bulkUpdate`, `bulkDestroy`, `trashed`, `forceDestroy`, `bulkRestore`, `related`), so `node strut route:list` and `@strutvane/api-explorer`'s `routes` source show them, and the explorer hides them per actor from the manifest capabilities (§8). When the v2 OpenAPI generator ships (its own RFC, RFC-0010 Phase B), it documents each route from this RFC's contracts: this RFC is its source for request parameters, response shapes and problem codes of these routes, including `include=*`, nested paths, `withCount` and the caps. The v1 `createHttpApp` path (`src/openapi/document.ts`) is not extended: it doesn't serve `ResourceController` resources.

## 10. Problem and issue codes (RFC-0003)

New **problem codes** (framework catalog, `FRAMEWORK_ERRORS`):

| Code | Status | When |
|---|---|---|
| `export_too_large` | 422 | the export would hold more than `maxExportRows` rows (`params.max`) |
| `bulk_forbidden` | 403 | a visible row in a batch whose action the policy refuses (`params.index`) |
| `include_too_large` | 422 | the includes of one request would load more than `maxIncludedRows` rows (`params.max`) |

New **issue codes** (inside 422 `validation_failed`): `batch_empty`, `batch_too_large` (`max`), `duplicate_item`, `invalid_export_format`, `include_too_deep` (`max`), `count_not_allowed` (`relation`), `too_many_counts` (`max`). Reused: `not_found`, `unique`, `unknown_parameter`, `invalid_page_size`, `include_not_allowed`, `too_many_includes`, `invalid_body`, `record_in_use`, `forbidden`, `conflict`.

Messages are short and identical whether a row is missing, hidden or in another tenant. Every message says how to fix the request (narrow the filters, split the batch, name the relations, use the related list route).

## 11. Public API and versioning

### 11.1 New public surface (all additive)

- `ResourceController`: actions `options`, `count`, `export`, `bulkStore`, `bulkUpdate`, `bulkDestroy`, `trashed`, `forceDestroy`, `bulkRestore`, `related`; protected hooks `bulkLimit()`, `exportLimit()`, `optionsTitle()`; `protected readonly relatedQueries = true`. Each action is a normal method an app can override or leave out of its routes.
- `ResourceOptions.extras?: readonly ResourceExtra[]`, `ResourceOptions.relations?: readonly string[]`; the `ResourceExtra` and `ResourceExtraAction` types (the existing `ResourceAction` union is not widened); `RESOURCE_EXTRAS`; typed route signatures for the new routes.
- `ResourceModel` (contract between controller and ORM): optional `paginateTrashed?()`, optional `countRelated?`-style members only where §5 needs them; `ResourceRecord.forceDelete?()`; `ResourceMetadata.titleField?`. Optional on purpose: a custom model without them gets 404 on the routes that need them, never a wrong answer.
- `ResourceReadAccess`: optional nested-include and wildcard fields (§5).
- `OrmConfig`: the settings of §6.4.
- `HttpContext.forBody(body)`: the same request with another JSON body (validation of one batch item through an app's own form request).
- `csvCell()` (the CSV cell writer of §4.3).
- Manifest contract: the optional fields of §8.

### 11.2 Version: a 0.7.x **patch**, not 0.8.0

Every change is additive and **no existing default changes**: no existing route, response, type or default changes meaning on `npm update` or on the next `migrate`. That holds because (a) extras and related routes are written by `migrate` only when the app opts in (§6.2) or a model lists them, (b) the new caps apply only to the new query forms (nested paths, `*`), and (c) no existing union type is widened. The framework already ships additive surface in patches (0.5.5–0.5.7 per RFC-0027), and a 0.x minor would force every add-on's `^0.7` peer range to widen again for no compatibility reason. The changeset is `patch` and names each addition.

If extras were on by default for existing apps, this would be a minor: turning them on adds routes after the next `migrate`, gives `before()`-admin roles export and permanent delete (§7), and makes slug route keys named like an extra unreachable through `show` (§3.8). Those are the reasons RFC-0027 and RFC-0042 §13 gave for not changing access in a patch. With opt-in they happen only when the app decides.

### 11.3 Compatibility and migration

- **Existing apps, after `npm update`:** nothing changes. To turn the extras on: `resourceExtras: true` in `config/api.ts`, then `node strut migrate` (rewrites `routes/resources.gen.ts` unless it was hand-edited). Check `node strut permissions` first: roles whose policy `before()` allows everything gain export and force delete.
- **New apps:** the skeleton writes `resourceExtras: true` (a skeleton change and a create-strutvane re-vendor, §14), so `npm create strutvane` apps get the extras from the first `migrate`.
- **Hand-written routes:** add `extras: [...]` to `Route.apiResource(...)`; own `ResourceController` subclasses keep working, and their overrides of `index`/`store`/`update`/`destroy` are not used by the extras (§3.10).
- **0.8 may change defaults:** extras on without the config key, the per-parent cap on one-level `hasMany` includes, the total include cap on every request. Each would be listed in 0.8's upgrade notes.
- **Removing them:** `resourceExtras: false` (or delete the key) and `migrate` again; per model `static readonly api = { extras: false }`.

## 12. UI follow-up (ui#47, ui#48, one new issue)

Bulk selection with bulk delete/update/restore, an Export button (CSV/JSON), a Trash view with restore and permanent delete, a `belongsTo` picker on `/options` with search, a count badge on `/count`, related-list tabs on a record page from `relationRoutes`. Each is shown only when its manifest capability is `true`, and sends batches no larger than `limits.maxBatch`.

## 13. Threat model and required tests

| Threat | Defence | Test (real engines: PGlite, libSQL; real-server suites where present) |
|---|---|---|
| Probing ids through bulk bodies, `force`, related-list parents | missing, other-tenant and `view`-refused ids answer alike (`not_found` / 404) | bulk update/delete/restore and `force` with an id of another tenant and with an id the caller can't `view`; responses byte-equal to a nonexistent id's |
| Cross-tenant writes in a batch | every bind and write is tenant-scoped; all or nothing | a batch mixing own and other-tenant ids writes nothing and names the foreign item as `not_found` |
| Bulk abuse (huge batches, write amplification) | `maxBatchSize`, one request for the limiter, one transaction | 101 items → 422 `batch_too_large` before any query; empty → `batch_empty` |
| Bypassing validation / `fillable` / write rules through bulk | the single-row pipeline per item, `resource.beforeWrite` per item | an item with an unfillable field, an unknown field, a hidden field, a reference the caller can't view; a `beforeWrite` refusal on item 2 writes nothing |
| Partial writes | one transaction, post-write re-check | a unique race on item 3 rolls back items 1–2; `afterCommit` callbacks don't run |
| CSV injection | neutralise `= + - @ \t \r` in strings; RFC 4180 quoting | values `=HYPERLINK(…)`, `+1`, `-2+3`, `@SUM`, `\tx`, `\rx`, embedded quotes and newlines; numbers untouched |
| Leaking fields through export / options / counts | readable fields only; title falls back to the id; counts under the related list scope | a policy with `readableFields` excluding the title and a column: options shows ids, export has no such column and `fields=` naming it is refused |
| Huge exports (memory, time) | count first, row cap, batches on demand, cancel on disconnect | 10,001 rows → 422; a slow reader doesn't make the server read ahead (pull count bounded); an aborted read stops the batches |
| Tenant context lost in a stream | `AsyncLocalStorage.snapshot()` | export of a tenant table under tenancy returns only that tenant's rows across several batches |
| Route capture | extras registered before the member routes | `GET /count`, `/options`, `/export`, `/trashed`, `PATCH /bulk`, `POST /bulk/delete`, `POST /bulk/restore` reach their action, never `show`/`update`/`destroy` |
| Extras escaping `except`/`middlewareFor` | extras inherit their base action's registration and middleware | `except: ['destroy']` registers no bulk/force delete; `middlewareFor(['destroy'], …)` applies to them |
| A slow export client holding resources | total and idle deadlines | a reader that stops reading is cancelled after the idle deadline |
| Trash without permission | `viewAny` + `restore`/`forceDelete`; per-row filter | a caller with `viewAny` only → 403 on `/trashed` and `/force`; a row they can't restore is dropped |
| `include=*` probing refused relations | refused relations silently absent; the cap checked before policy filtering | the response for a refused relation equals the one for a nonexistent one; no relation name in any message |
| Nested includes into another tenant / refused model | per-hop policy, scope, tenant | `include=orders.items` where items of another tenant exist: never shown; a refused hop → 403 |
| Include explosion | depth cap, per-parent caps on every to-many hop, `maxIncludedRows` | depth 3 → `include_too_deep`; a parent with 150 children is cut at 100 and reported; 5,001 rows → `include_too_large` |
| Counts revealing hidden rows | the related list scope inside the subquery | `orders_count` counts only the caller's orders when the order policy scopes by owner |
| Cost | the index's caps on every list-shaped route | options page size 51 → `invalid_page_size` |

Type tests: `extras` accepts only the known names; the route names of extras are typed.

## 14. Delivery

- **Framework PR 1** (`feat/resource-api-extras`): §3, §4, §6 (extras parts), §7, §8 (extras capabilities), §10 (extras codes), the generator and route builder, tests and docs.
- **Framework PR 2** (after PR 1): §5 (`include=*`, nested includes, related list routes, `withCount`), §6 `relations`, §8 `relatedLists`, the include codes, tests and docs.
- **ui:** one issue (§12), or comments on ui#47 / ui#48 where they already cover an item.
- **skeleton + create-strutvane:** `resourceExtras: true` and `relatedRoutes: true` in the skeleton's `config/api.ts`, then the installer's re-vendor.
- **Docs to update on acceptance:** hub docs 05 (developer experience), 06 (framework spec) and 20 (parity matrix); RFC-0001 (the manifest fields), RFC-0003 (the codes); docs/17 only if review finds a new connection (none today); the framework README and `docs/*.md`; api-explorer (the new `resourceAction` values map to manifest capabilities); the generated-app cross-tenant tests (ADR-0007) extended to the new routes in the skeleton's integration suite.

## 15. Alternatives considered

1. **One generic `POST /<path>/actions/<name>` endpoint** (RFC-0042 R1 resource actions). Rejected for these: bulk, export and trash have fixed, framework-known semantics and security rules; app-declared actions stay the later RFC.
2. **Extras on by default** (in `Route.apiResource`, or in `migrate` for every existing app). Rejected for 0.7.x: it adds routes and, through `before()`, export and permanent delete to apps that never asked (§7, §11.2); and own `ResourceController` subclasses may override `store`/`update` in ways the bulk pipeline doesn't call (§3.10).
3. **Partial success for bulk** (207 Multi-Status, per-item results). Rejected for 0.x: all or nothing is easier to reason about, and the UI can retry the failed items; a later option could add it.
4. **Export as a queued job with a signed download link, or leave export to `@strutvane/import-export`.** Better for millions of rows, and the add-on already does it (jobs, XLSX, resumable). The framework route is the small synchronous baseline every generated resource has without installing an add-on, capped at the index's depth like the index itself; big exports stay the add-on's. The add-on and form-builder can adopt the exported `csvCell()` so the injection rule lives in one place.
5. **Counts without a route, only `page[total]`.** Kept (`page[total]` still works); `/count` exists so a badge doesn't cost a page of rows.
6. **`?include=*` meaning "every relation, 403 if any is refused".** Rejected: it would make `*` a probe for which relations exist and are refused, and would make `*` unusable for any caller with partial access.
7. **Unlimited nested includes with only per-parent caps.** Rejected: 100 × 100 × 100 is a million rows; the total cap and depth cap are what keep one request bounded.
8. **Bulk and export as manifest `actions`** (`ActionDescriptor.scope: 'collection'`, RFC-0042 R1). Rejected here: `actions` is for app-declared actions with app-defined endpoints; these have fixed framework semantics and their own capabilities. R1's RFC should describe both side by side.

## 16. Open questions

1. Should `bulk_forbidden` list every refused index (`params.indexes`) instead of the first? The first is enough for a retry loop and leaks less; proposed: first only.
2. Should bulk requests weigh more in the rate limiter (one hit per item)? Proposed: not in this RFC; the batch cap bounds it, and a weighted limiter is a throttle change of its own.
3. Should 0.8 turn extras on by default (§11.3)? Proposed: decide after the ui work of §12 ships.
4. Should `maxExportRows` be allowed past the 10,000-row page depth? Proposed: no, until a cursor-based export or the queued export (alternative 4) exists.
