# RFC-0009: Relations come from the model (names, many-to-many, pivot tables)
- Status: Proposed (2026-12-05; defaults for the two former open questions are below)
- Created: 2026-12-05
- Affects: framework (resource metadata `.strutvane/resources.json`, `?include=` on generated APIs, the manifest, `node strut migrate` output, the ORM relation classes)
- Source: acceptance run 2026-12-01, defect **F-11** (`packages/_work/_acceptance/ACCEPTANCE-2026-12-01.md`, local); plan `docs/21-delivery-plan.md` §3 "The road to 1.0", item 0.4-1

## Summary

The relations a generated API can include, and the relations `resources.json` lists, are the relations **the model declares**: the method names (`Order.items()`), including many-to-many (`Product.tags()` → `belongsToMany`). Foreign keys alone no longer invent names when a model exists. A pure pivot table keeps its API but is left out of the manifest, so it gets no screen and no sidebar entry.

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

The decision is made from the method's **source text, without running it**:
- `node strut migrate` reads `app/models/*.ts` as text (it never runs app code);
- the running ORM reads `Function.prototype.toString()` of the same method;
- both use one function, so `resources.json` and the API agree on every name.

**Why not just run the method a request names?** `?include=` names come from requests. Running any method a request names (on a blank instance) is how a request could reach `sendInvoice()`. Today an allow-list derived from foreign keys stops that; this RFC keeps an allow-list, but takes it from the model's declared relations.

**Fail closed:** anything else is not a relation for includes and metadata (an extra statement, a chained call such as `.orderBy()`, `async`, parameters, a comment inside the body). Such a method still works in code (`order.items().get()`); it just can't be included through the generated API. Arguments must be the related model's name and string-literal keys, as the ORM's own examples write them. Anything that evaluates code is not a plain argument: a template with `${…}`, a value read from `this` (a getter could run), an expression such as `'a' + 'b'`. The running ORM then does not list the method, and `migrate` reports it.

### 2. Keys and checks

Keys are the ORM's: the arguments given, else its defaults (`belongsTo(Customer)` → `customer_id`; `hasMany(OrderItem)` → `order_id` on `order_items`; `belongsToMany(Tag)` → pivot `product_tag`, keys `product_id` / `tag_id`). One shared module holds those defaults, so the metadata finds the same columns the ORM would use.

A declared relation is listed and includable only when the schema backs it:
- every key column exists;
- the related table, and for many-to-many the pivot table, is not internal (users, sessions, `team_*`, …).

Otherwise it is left out (and `migrate` says why for model files it can read).

A table **without** a model keeps today's names derived from foreign keys. It has no API either.

### 3. `resources.json` shape (additive)

`relations[].kind` gains `belongsToMany`. A many-to-many relation also carries its pivot:

```json
{ "name": "tags", "kind": "belongsToMany", "resource": "tags",
  "foreignKey": "product_id", "ownerKey": "id",
  "pivot": { "table": "product_tag", "relatedKey": "tag_id" } }
```

For a resource with a model, `relations` lists exactly its declared, schema-backed relations.

### 4. Includes

`?include=tags` loads the related rows through the pivot, with the same rules as every include:
- the related model's own policy decides: `viewAny`, else 403;
- its list scope and `view` filter the rows;
- its readable fields only;
- tenant scoping of the pivot comes from the ORM.

The wire format (ADR-0011) does not change.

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

### 6. ORM additions (public, additive)

| Addition | Why |
|---|---|
| `Model.relationNames()` | the declared relation method names, per §1 |
| `relation.describe()` | kind, related table, keys and pivot, for metadata |

## Compatibility & migration

- **Additive in `resources.json`:**
  - the `belongsToMany` kind;
  - `pivot` on relations and on resources.

  The UI reads the manifest, not this file.
- **Behaviour change:**
  - for a resource with a model, relations the model does not declare are no longer listed (they could never be included: the include also needs the method);
  - a relation method written in another shape (§1) is no longer includable through the generated API;
  - pure pivots disappear from the manifest (their API stays).

  The changeset says how to write the one-line form.
- **Manifest contract unchanged.** A later RFC can add a "not in the sidebar, but has screens" hint (for example `ui.navigation: false`). That needs a UI change, so it is not done here.

## Alternatives

1. **Run every model method on a blank instance to find relations.** Rejected: it runs app code that may have side effects.
2. **A static list on the model (`static relations = ['items']`).** Rejected: not Laravel's way, and a second place to keep in sync.
3. **Hide pivots through a new manifest field (`ui.navigation: false`).** Cleaner for the UI, but it is a contract change plus a UI change. Deferred (see Open questions). Leaving pivots out of the manifest fixes the symptom with no contract change.
4. **No API for pivot tables.** Rejected for now: until the UI can edit many-to-many, the pivot API is the only way to attach rows.

## Proposed defaults (formerly open questions)

These are the defaults this RFC proposes. The lead can still change them while the RFC is Proposed.

1. **Pivots and the sidebar: leave pure pivots out of the manifest now; add a hint later.** This RFC leaves a pure pivot out of the manifest, with no contract change and no UI change. A manifest hint such as `ui.navigation: false` (which would keep a pivot screen reachable by URL) comes later, together with many-to-many editing in the UI, in its own RFC.
2. **`node strut migrate` writes `hasMany` / `belongsToMany` methods as a follow-up.** Today it writes `belongsTo` only. A follow-up (its own changeset) also writes the inverse `hasMany` and, for a pure pivot, the `belongsToMany` methods into generated models, in the same one-line shape (§1), so they are includable without hand edits.
