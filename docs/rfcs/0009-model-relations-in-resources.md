# RFC-0009: Relations come from the model (names, many-to-many, pivot tables)
- Status: Accepted (2026-12-06, the lead)
- Created: 2026-12-05
- Accepted with three changes (the lead, 2026-12-06: "Yes, amend and accept"): no identifier parsing at runtime (§1), a write rule for pivot tables (§5), and the named limits (§7).
- Affects: framework (resource metadata `.strutvane/resources.json`, `?include=` on generated APIs, the manifest, `node strut migrate` output, the ORM relation classes, the generated API of pivot tables)
- Source: acceptance run 2026-12-01, defect **F-11** (`packages/_work/_acceptance/ACCEPTANCE-2026-12-01.md`, local); plan `docs/21-delivery-plan.md` §3 "The road to 1.0", item 0.4-1

## Summary

The relations a generated API can include, and the relations `resources.json` lists, are the relations **the model declares**: the method names (`Order.items()`), including many-to-many (`Product.tags()` → `belongsToMany`). Foreign keys alone no longer invent names when a model exists.

`node strut migrate` decides which methods are relations, from the model file's syntax tree, and writes that allow-list into `resources.json`. The running app never reads names out of source text. It only checks that an allow-listed method still has the relation shape, then asks the relation itself for its table and keys.

A pure pivot table keeps its API but is left out of the manifest, so it gets no screen and no sidebar entry. Writing to it needs the right to update the rows it links.

## Motivation

The acceptance run found four faults with one cause: relation names were derived from foreign keys, not from the model.

| Found | Why |
|---|---|
| `Order.items()` (hasMany) → `?include=items` answers 422 | `resources.json` named it `orderItems`, from the child table name |
| `Product.tags()` (belongsToMany) → `?include=tags` answers 422 | many-to-many was never derived; the metadata has no such kind |
| `productTag` listed for products, but `?include=productTag` answers 422 | the pivot's foreign key made a hasMany named after the pivot; no model method has that name |
| the pivot `product_tag` gets its own sidebar entry "Product tag" | every table with a model is a screen |

Laravel's rule is that a relation is a model method. Strutvane should match it (decision #138's general rule: match Laravel's defaults and naming, then improve).

## Design

### 1. What counts as a relation method

A model method is a relation when its whole body is one `return this.belongsTo(…)`, `return this.hasMany(…)` or `return this.belongsToMany(…)`:

```ts
export class Order extends Model('orders', { fillable: ['customer_id', 'number'] }) {
  customer() { return this.belongsTo(Customer, 'customer_id') }
  items() { return this.hasMany(OrderItem, 'order_id') }
}
export class Product extends Model('products', { fillable: ['name'] }) {
  tags() { return this.belongsToMany(Tag, 'product_tag') }
}
```

The arguments are the related model class, then string-literal keys, as the ORM's own examples write them.

**Why an allow-list at all?** `?include=` names come from requests. Resolving a name means running the model method of that name. Running any method a request names is how a request could reach `sendInvoice()`. So the API runs only methods it already knows are relations.

#### 1a. `node strut migrate` decides, from the syntax tree

`migrate` parses each file in `app/models/` into a TypeScript syntax tree (AST). It never runs app code. It uses the parser that already reads `fillable` from the same files (`oxc-parser`, a framework dependency).

A method is a relation when the tree says all of this:
- a plain method: not static, not a getter or setter, not `async`, not a generator, no computed name;
- no parameters;
- the body is exactly one `return` statement;
- it returns a call of `this.belongsTo`, `this.hasMany` or `this.belongsToMany`, with nothing chained after it;
- the first argument names a model class from `app/models`, and every other argument is a string literal (a template with `${…}` is not).

Because this reads the tree, not the text, comments, type annotations, generics and line breaks don't matter.

`migrate` resolves each relation's keys with the ORM's defaults (§2) and writes the result into `resources.json` (§3). That list is the **allow-list**: only these relations can ever be included.

*Why the AST and not text matching:* a regular expression has to guess where strings, comments and types begin and end. The syntax tree knows.

*Why `oxc-parser` and not the TypeScript compiler API:* the framework's `CLAUDE.md` names the TypeScript 6 compiler API (`@typescript/typescript6`) for AST work. That package is not a dependency of the framework today, and it pulls in the whole compiler (about 24 MB) for every app. `oxc-parser` is already a runtime dependency, already reads model files in `migrate`, and gives the same syntax tree for this purpose. The framework's `CLAUDE.md` line is corrected to say which parser is used for what.

#### 1b. The running app checks the shape, then asks the relation

At runtime the ORM never reads identifiers out of source text. A build or minify step can rename them (`Tag` becomes `Tag$1` or `e`), so reading names from `Function.prototype.toString()` could work in development and silently stop working in production.

For each relation in the allow-list, the ORM does three things, once per model class:
1. **Shape check, identifier-agnostic.** It reads the compiled method (`Function.prototype.toString()`) and checks only its shape: no parameters, and the body is one `return this.belongsTo/hasMany/belongsToMany(…)` whose arguments are plain names (any name, `Tag$1` or `e` included), member names such as `models.Tag`, and string literals in any quote style. It tolerates what compilers emit: comments, whitespace, a trailing comma, `(0, models.Tag)`. It never decides *which* class a name means.
2. **Call.** Only then does it call the method on a blank instance. This is safe because the shape is verified: the body can only build a relation object. Nothing else can run.
3. **Compare.** It asks the relation for its table and keys (`relation.describe()`, §6) and compares them with the allow-list entry. Kind, related table, keys and pivot must all match.

A relation that passes all three is includable. Anything else is not.

#### 1c. A model changed without re-running `migrate`

The allow-list can never widen at runtime:
- **A new relation method** that `migrate` hasn't seen is not in the allow-list, so it is not includable.
- **An allow-listed method that changed shape** (an extra statement, parameters, a chained call) fails the shape check, so it is not includable.
- **An allow-listed method that now points elsewhere** (another model, other keys, another pivot) fails the compare step, so it is not includable.
- **No `resources.json`** (for example an app that never ran `migrate`): nothing is includable.

How drift is reported:
- the request gets the same 422 `include_not_allowed` as any unknown name, so a client learns nothing new;
- the app logs one warning per relation, the first time it checks that model, through the framework logger: which model and method, what no longer matches, and the fix, `node strut migrate`.

**Fail closed:** a method in any other shape still works in code (`order.items().get()`). It just can't be included through the generated API.

### 2. Keys and checks

Keys are the ORM's: the arguments given, else its defaults (`belongsTo(Customer)` → `customer_id`; `hasMany(OrderItem)` → `order_id` on `order_items`; `belongsToMany(Tag)` → pivot `product_tag`, keys `product_id` / `tag_id`). One shared module holds those defaults, so `migrate` finds the same columns the ORM would use.

A declared relation is listed and includable only when the schema backs it:
- every key column exists;
- the related table, and for many-to-many the pivot table, is not internal (users, sessions, `team_*`, …).

Otherwise it is left out, and `migrate` says why.

A table **without** a model keeps today's names derived from foreign keys. It has no API either.

### 3. `resources.json` shape (additive)

`relations[].kind` gains `belongsToMany`. A many-to-many relation also carries its pivot:

```json
{ "name": "tags", "kind": "belongsToMany", "resource": "tags",
  "foreignKey": "product_id", "ownerKey": "id",
  "pivot": { "table": "product_tag", "relatedKey": "tag_id" } }
```

For a resource with a model, `relations` lists exactly its declared, schema-backed relations: the allow-list of §1.

A resource may also carry `skippedRelations`: methods that look like relations but are not includable, each with a reason (`chained`, `shape`, `arguments` or `schema`):

```json
"skippedRelations": [{ "name": "latestComments", "reason": "chained" }]
```

The app logs these once at boot (§7), so it never has to read model source to explain them.

### 4. Includes

`?include=tags` loads the related rows through the pivot, with the same rules as every include:
- the related model's own policy decides: `viewAny`, else 403;
- its list scope and `view` filter the rows;
- its readable fields only;
- tenant scoping of the pivot comes from the ORM.

The wire format (ADR-0011) does not change. A `belongsToMany` include also has a per-parent cap on its rows (§7).

### 5. Pivot tables: API yes, screen no

A **pure pivot** is a table whose columns are exactly:
- two foreign keys to tables that are not internal;
- optionally `id`, `created_at` / `updated_at` and the tenant column.

Such a table:
- gets `"pivot": true` and `sidebar.hidden: true` in `resources.json`;
- is **left out of the manifest**, so the UI shows no screen or sidebar entry for it;
- **keeps its generated API**, which is today the only way to attach rows (`POST /api/product-tag`). The acceptance run used it.

`node strut migrate` announces it as `registered: API /api/product-tag (pivot table: no screen or menu entry)`.

A table that has more columns (for example `order_items` with `quantity`) is an entity, not a pure pivot, and stays a normal resource.

**Who may write a pivot.** A link between a product and a tag changes both rows: it shows up in `?include=tags` on the product and in `?include=products` on the tag. So a write to a pure pivot's generated API needs **both**:
1. the pivot resource's own policy (`create`, `update` or `delete`), as for every resource;
2. `update` on **both parent rows** the link names, under each parent model's own policy (the product and the tag).

For each write method:
- `POST /api/product-tag`: `update` on the product and the tag named in the body;
- `PUT`/`PATCH`: `update` on the parents before *and* after the change, because a moved link changes all of them;
- `DELETE /api/product-tag/{id}`: `update` on the two parents the stored row names.

A parent the caller may not update answers 403, and nothing is written. Default deny stays: a parent model without a policy falls back to the generated admins-only default, like every other check. An app that wants a looser rule (for example, only the product side) writes its own controller for the pivot.

*Why both parents and not one:* a pure pivot has no owning side; the schema can't say which one is "the parent". Asking for both is the safe default, and the common case (an admin or an editor who may update both) still works.

### 6. ORM additions (public, additive)

| Addition | Why |
|---|---|
| `Model.relationNames()` | the names of the model's methods that have the relation shape of §1b, found without running them and without reading identifiers |
| `relation.describe()` | kind, related table, keys and pivot: what the compare step of §1b and the metadata use |

`relationNames()` says what the code has in the relation shape. What the API may include is that list, narrowed by the allow-list and the compare step.

### 7. Limits (named)

- **Chained relations are not includable.** `latestComments() { return this.hasMany(Comment).orderBy('created_at', 'desc') }` still works in code. `migrate` reports it and writes it to `skippedRelations` with the reason `chained`. The app logs it once at boot, through the framework logger. To include it, declare the plain relation (`comments()`) and sort on the client or in a policy scope.
- **`belongsToMany` includes are capped per parent.** One parent shows at most `maxIncludedPerParent` related rows. The setting lives with the ORM's other cost limits (`configureOrm({ maxIncludedPerParent })`, next to `maxPerPage`) and defaults to **100**. Rows come in related primary-key order, so a cut is stable. A cut is reported, the same way the older resource routes report theirs: `meta.truncated` names the relations on a list, and the `Strutvane-Truncated-Includes` header names them on a single record. The existing limits still apply on top: at most 5 includes per request and at most 100 parents per page.
- **Out of scope: `hasOne` and morph relations.** They are not includable through the generated API. `hasOne` is the next addition, in its own change.

## Compatibility & migration

- **Additive in `resources.json`:**
  - the `belongsToMany` kind;
  - `pivot` on relations and on resources;
  - `skippedRelations` on resources.

  The UI reads the manifest, not this file.
- **Behaviour changes:**
  - for a resource with a model, relations the model does not declare are no longer listed (they could never be included: the include also needs the method);
  - a relation method written in another shape (§1a) is no longer includable through the generated API;
  - includes need `resources.json` from a current `node strut migrate`; a model edited since then loses the changed includes until `migrate` runs again (§1c);
  - pure pivots disappear from the manifest (their API stays);
  - writes to a pure pivot's API also need `update` on both parent rows (§5).

  The changeset says how to write the one-line form, and that `migrate` must run after upgrading.
- **Manifest contract unchanged.** A later RFC can add a "not in the sidebar, but has screens" hint (for example `ui.navigation: false`). That needs a UI change, so it is not done here.

## Alternatives

1. **Run every model method on a blank instance to find relations.** Rejected: it runs app code that may have side effects.
2. **A static list on the model (`static relations = ['items']`).** Rejected: not Laravel's way, and a second place to keep in sync.
3. **Read relation names from the compiled source at runtime** (the first draft of this RFC: one text parser on both sides). Rejected at acceptance: compiled output can rename identifiers, so a relation could work in development and silently stop being includable in production. The runtime now checks only the shape (§1b).
4. **The TypeScript compiler API in `migrate`.** Rejected for now: it adds about 24 MB to every app's dependencies, and `oxc-parser`, already a dependency, gives the same syntax tree for this check (§1a).
5. **Hide pivots through a new manifest field (`ui.navigation: false`).** Cleaner for the UI, but it is a contract change plus a UI change. Deferred (see the decided defaults). Leaving pivots out of the manifest fixes the symptom with no contract change.
6. **No API for pivot tables.** Rejected for now: until the UI can edit many-to-many, the pivot API is the only way to attach rows.

## Decided defaults (formerly open questions)

The lead kept both proposed defaults at acceptance (2026-12-06).

1. **Pivots and the sidebar: leave pure pivots out of the manifest now; add a hint later.** This RFC leaves a pure pivot out of the manifest, with no contract change and no UI change. A manifest hint such as `ui.navigation: false` (which would keep a pivot screen reachable by URL) comes later, together with many-to-many editing in the UI, in its own RFC.
2. **`node strut migrate` writes `hasMany` / `belongsToMany` methods as a follow-up.** Today it writes `belongsTo` only. A follow-up (its own changeset) also writes the inverse `hasMany` and, for a pure pivot, the `belongsToMany` methods into generated models, in the same one-line shape (§1), so they are includable without hand edits.
