# RFC-0011: Many-to-many relations in the manifest (link editing in the admin)
- Status: Accepted (2026-12-12, by the project lead)
- Created: 2026-12-06 (revised 2026-12-07 after the architecture review on hub PR #22)
- Affects: framework (`ResourceDescriptor` in `@strutvane/framework/contracts`, the manifest built at `/.well-known/strutvane.json`, pure-pivot writes in `ResourceController`), ui (detail and edit screens)
- Amends: [RFC-0001](0001-contracts-v0.md) (`ResourceManifest`, additive) and follows [RFC-0009](0009-model-relations-in-resources.md) "Decided defaults" 1 ("many-to-many editing in the UI, in its own RFC")
- Source: acceptance run 2026-12-06 (0.4), defect **H-02** (`packages/_work/_acceptance/ACCEPTANCE-2026-12-06-0.4.md`, local)

## Summary

Each resource in the manifest may carry an optional `relations` array. It describes the resource's many-to-many relations: the relation name, the related resource and its title field, and the pivot resource that stores the links, with its API path, its two foreign keys, the largest page size the list APIs accept, and what this actor may do with links (`list`, `attach`, `detach`).

`@strutvane/ui` uses it to show a record's linked records on its detail and edit screens, and to let a permitted user add and remove links through the pivot resource's API. An older UI ignores the new member. An older framework doesn't send it, and the UI then shows what it shows today.

## Motivation

RFC-0009 made `Product.tags()` includable and took the pure pivot `product_tag` out of the manifest, so it gets no screen. Nothing took its place. The 0.4 acceptance run (H-02) found that in the admin a product's tags can be neither seen nor changed:
- the manifest has no field or member for a `belongsToMany` relation;
- the pivot resource isn't in the manifest, so the UI can't find its API;
- `@strutvane/ui` 0.4.0 follows only `belongsTo` fields and their inverse (`relatedLists()`).

The pivot's API works (`POST /api/product-tag`, `DELETE /api/product-tag/{id}`), but only through HTTP.

## Design

### 1. The contract (additive)

```ts
/** What the actor may do with the links of a many-to-many relation. */
export interface PivotCapabilities {
  /** List the links (`GET /api/<pivot>?filter[<foreignKey>][eq]=<id>`). */
  readonly list: boolean
  /** Add a link (`POST /api/<pivot>` with both keys). */
  readonly attach: boolean
  /** Remove a link (`DELETE /api/<pivot>/<pivot row id>`). */
  readonly detach: boolean
}

/** The pure pivot resource that stores the links. */
export interface PivotDescriptor {
  /** API path segment of the pivot resource, e.g. `"product-tag"`. */
  readonly path: string
  /** Pivot field holding THIS record's id, e.g. `"product_id"`. */
  readonly foreignKey: string
  /** Pivot field holding the RELATED record's id, e.g. `"tag_id"`. */
  readonly relatedKey: string
  /** The largest `page[size]` the app's list APIs accept, e.g. `100` (the same for every resource). */
  readonly maxPerPage: number
  readonly capabilities: PivotCapabilities
}

/** A relation of a resource that is not one of its fields: many-to-many today. */
export interface ResourceRelationDescriptor {
  /** The relation's name: the model method (`"tags"`), also its `?include=` name. */
  readonly name: string
  readonly kind: 'manyToMany'
  /** Human label: the related resource's plural label, e.g. `"Tags"`. */
  readonly label: string
  /** The related resource's name, e.g. `"Tag"`. Always a resource in the same manifest. */
  readonly target: string
  /** The related resource's title field, e.g. `"name"`. Always one of the target's described fields. */
  readonly titleField: string
  readonly pivot: PivotDescriptor
}

export interface ResourceDescriptor {
  // … unchanged members …
  /** Many-to-many relations (RFC-0011). Absent from older servers; treat absent as `[]`. */
  readonly relations?: readonly ResourceRelationDescriptor[]
}
```

Example, the shop app as an admin:

```json
{ "name": "Product", "path": "products", "…": "…",
  "relations": [{
    "name": "tags", "kind": "manyToMany", "label": "Tags", "target": "Tag", "titleField": "name",
    "pivot": { "path": "product-tag", "foreignKey": "product_id", "relatedKey": "tag_id",
               "maxPerPage": 100,
               "capabilities": { "list": true, "attach": true, "detach": true } } }] }
```

**Why a new member and not a field:** a `manyToMany` field in `fields` would break every UI that exists. ui 0.4.0 renders every field as a column and a form input, and would send it on save, which the API refuses (`unknown_field`). The UI parser ignores unknown members of a resource, so a new optional member is invisible to it. `kind` leaves room for later kinds (`hasMany`, `hasOne`) without another contract change. A UI ignores entries whose `kind` it doesn't know.

**`manyToMany` in the existing contract.** `FieldTypeName` and `RelationDescriptor.kind` already name `manyToMany` (RFC-0001). The framework never sends a `manyToMany` field; those names stay for other servers. The mapping is:

| `resources.json` (RFC-0009) | Manifest |
|---|---|
| a `belongsTo` relation on a foreign-key column | the column's field, `type: "belongsTo"`, `relation: { kind: "belongsTo", target, foreignKey }` (unchanged) |
| a `belongsToMany` relation with `pivot: { table, relatedKey }`, on a pure pivot | one entry in the owner's `relations`, `kind: "manyToMany"`, `pivot` from the pivot's route and fields |
| the pure pivot itself (`"pivot": true`) | no resource entry (unchanged, RFC-0009 §5) |

**Key types.** No key type is sent: a client sends each key in the JSON type of the linked resource's own primary-key field, which the manifest already describes (`type: "id"` with an integer schema → a number; `uuid` / `ulid` → text). A key sent as text where the column is an integer is refused (422).

`manifestVersion` stays `1`: the change is additive.

### 2. When a relation is described (per actor, deny by default)

The framework describes a relation of resource `R` only when all of these hold:
1. `.strutvane/resources.json` lists it on `R` with `kind: "belongsToMany"` and a `pivot` (RFC-0009 §3). So the list is the model's allow-list, never something derived from the request.
2. The related resource is served and is in **this actor's** manifest. A relation never names a resource the actor may not see.
3. The pivot table is a **pure pivot** (`"pivot": true`), served by a `ResourceController` under the API base path. Its path comes from the route, not from the table name.
4. Both pivot keys are visible fields with plain names and id casts (integer or text), they are **two different columns** (a self-referential pivot such as `user_follower` has two keys to the same table, and one column can't hold both ends), and each points at the **primary key** of its table (the pivot's own `belongsTo` entries and the relation's `ownerKey` say so). The UI fills the keys with record ids, so a key that points at another column would link the wrong rows.
5. The actor has at least one of the pivot capabilities below. With none, the relation is left out, like a resource the actor can do nothing with.

Each side is decided on its own: `Tag.products` may be described for an actor who gets no `Product.tags`, for example when the owner's key can't be filtered with `eq`.

The pivot capabilities mirror the API's own checks (RFC-0009 §5), so the UI never offers a button whose request the API is sure to refuse:
- `list`: the pivot has an `index` route, its policy's `viewAny` allows it, its `foreignKey` accepts the `eq` filter (otherwise the list request itself would be refused), the actor may `viewAny` **both** linked resources (the rows name records of both), and the pivot has a visible primary key (`id`). RFC-0009 lets a pure pivot do without `id`; then there is no row to show a link by.
- `attach`: the pivot has a `store` route, its policy's `create` allows it, both keys are fillable, and the actor may `update` some rows of **both** parents (the same rule as a resource's `update` capability: `viewAny` on the parent, then `before()` allows it outright, or a signed-in actor meets a policy that defines `update`).
- `detach`: the pivot has a `destroy` route, its policy may allow `delete` on some rows, the actor may `update` some rows of both parents, and the pivot has a visible primary key (`DELETE /api/<pivot>/<id>` needs one).

As with every capability, this is a hint per resource, not per row. The API still decides each request (§3a).

**Write hooks.** `resource.beforeWrite` handlers (the v1 runtime's last write check, which `auth.fieldWrite` uses) decide on a concrete payload, so they can't be asked when the manifest is built, and the v2 `ResourceController` doesn't run them. `attach` therefore rests on the pivot's policy and its field rules (`fillable`); the API refuses anything else.

**The final pass.** Handlers of `manifest.build` (auth's `auth.fieldManifest` today) may reshape resources; auth limits fields per actor and spreads the rest of each resource, `relations` included. So the framework checks `relations` again **after every `manifest.build` handler** (and as the last step of the v2 manifest, which runs no handlers):
- a relation whose `target` is no longer in the manifest is dropped;
- a `titleField` that is no longer one of the target's described fields falls back to `id`, or the relation is dropped when the target has no `id` field either, so a hidden field's name never reaches the client;
- a `kind` the framework doesn't describe (added by a hook) is dropped;
- a resource left without relations loses the member. The pass never adds or widens anything.

### 3. What the UI does

On a record's **detail** and **edit** screens, for every `manyToMany` relation whose target is in the manifest and whose pivot may be listed:
- a section titled with the relation's label lists the linked records by the target's title field (batched lookups, as relation cells do today, through the target's list API with `filter[<target primary key>][in]=…`). A linked record links to its page when the actor may view the target. A related id the lookup doesn't return (a row the actor's scope hides) is shown as **"hidden record"**, never dropped silently and never looked up another way.
- the section reads links from the pivot list, `GET /api/<pivot>?filter[<foreignKey>][eq]=<id>&page[size]=<n>` with `n ≤ pivot.maxPerPage`, page by page. "Show more" loads the next page, so every link is reachable. It shows how many links there are when the server allows totals (`page[total]=true`, the list API's `allowTotal` rule); otherwise it pages by `meta.page.hasMore` and shows no count. The UI does not read links through `?include=`: the include cap (RFC-0009 §7, 100 per parent) would cut a long list, and an included record carries no pivot row id to remove it by.
- **Add** (when `attach` **and** the target's own `capabilities.list`): a searchable picker of target records from the **target's list API**, `GET /api/<target path>?search=<text>&page[size]=<n>` with `n ≤ pivot.maxPerPage` (the cap is the same for every list API), excluding links already shown. It sends `POST /api/<pivot>` with `{ <foreignKey>: <id>, <relatedKey>: <picked id> }`, each key in the JSON type of the linked resource's primary-key field (§1). The picker's exclusion is a convenience: **the server settles duplicates** (422 with a `unique` issue on each key, §3a).
- **Remove** (when `detach`): a button per link. It sends `DELETE /api/<pivot>/<pivot row id>` after a confirmation.
- Links save at once, apart from the edit form's Save, and the section says so.
- An error is shown in the section in the standard way (by its stable code, §3a). The list then reloads, so the screen matches the server.
- On a tenant-scoped pivot the UI sends no tenant column: the server sets it, as for every tenant-scoped table.
- The section's strings (title, "Show more", "hidden record", the save-at-once note, confirmations) live in the ui message catalog (RFC-0003), not in components.

The UI never assumes a permission. It shows only the controls the manifest allows, and the API enforces every rule again.

The create screen has no section: a record without an id has nothing to link yet.

### 3a. Duplicates and error codes (decided)

**Duplicates: the controller checks.** RFC-0009's pure-pivot detection doesn't require a unique index on `(foreignKey, relatedKey)`, and changing `migrate` to require or create one would reclassify existing pivots or change their schema. So `ResourceController` refuses a duplicate on a pure pivot: a create, or an update that moves a link, onto a pair of ids that is already linked answers **422 `validation_failed` with a `unique` issue on each key**: exactly what a unique index on both keys already answers (the ORM's unique-violation mapping, pinned by RFC-0009's tests), so a client sees one shape with or without the index. (The review on hub #22 assumed a 409; the existing indexed answer is the 422, and changing it would be a breaking change for current clients. If H-04 later merges composite-unique issues into one, both paths change together.) The lookup is tenant-scoped like every query and runs only after the pivot policy and the parents' `update` check passed. Where the index exists, it still settles a race between two requests, so `t.unique([fk, rk])` stays the recommended pivot schema. A 409 `conflict` remains possible only when an engine reports a unique violation without naming its columns.

**Stable codes** (RFC-0003, lowercase) the link section handles:

| Status | Code | When |
|---|---|---|
| 403 | `forbidden` | the pivot policy refuses, or a parent row the link names may not be updated |
| 404 | `not_found` | the pivot row to remove no longer exists or is not visible |
| 409 | `conflict` | a unique violation the engine reports without naming columns (rare) |
| 422 | `validation_failed` | the link already exists (`unique` on each key); issues such as `not_found` (a key names a record the actor can't see), `unknown_field`, a wrong key type, `invalid_page_size` |

### 4. Security

- Nothing new is reachable: the pivot API, its policy, the parent `update` rule and the reference visibility check already exist (RFC-0009 §5). The manifest only describes them. The one API change is the duplicate check (§3a), which only refuses.
- A relation is described only for an actor who can see the target, may list both linked resources for `list`, and has some pivot capability. A guest learns nothing new.
- The pivot's path, keys and the relation name come from the server's routes and `resources.json`, never from a request. The UI validates them like resource paths and field names (safe path segments, plain identifiers), and drops a malformed entry with a warning instead of refusing the whole manifest.
- **The pivot's read side.** `GET /api/<pivot>?filter[<fk>][eq]=<id>` returns pivot rows under the pivot's own policy. A row can carry a `relatedKey` id of a target row that the actor's row-level scope hides. That id is an opaque number; the UI shows it as "hidden record" (§3) and never resolves it another way. `list` needs `viewAny` on both linked resources (§2), so an actor who can't list a side gets no link list at all.
- The final pass (§2) keeps hooks from leaking a hidden title field or a vanished target through `relations`.

## Compatibility & migration

> **Amended 2026-12-13 (at implementation):** this ships in **framework 0.5.0**, together with RFC-0014 (aggregates) and RFC-0016 (screens), so the "patch in the 0.4 line" bullet below is superseded: add-ons and ui raise their `@strutvane/framework` peer to `^0.5.0` in the 0.5 train. Also, since H-04 (composite-unique issues merged into one) is on `main`, a duplicate link answers 422 `validation_failed` with one `unique_combination` issue (path `[]`, `params.fields` naming both keys), as §3a anticipated, instead of a `unique` issue on each key.


- **Additive.** `relations` is optional. ui 0.4.0 ignores it; ui with this change and framework 0.4.0 (no `relations`) behave as today.
- No change to `resources.json` or policies. One API change on pure pivots: a duplicate link is now refused (422, `unique` on each key) even without a unique index (before: stored twice; with the index the answer was already this 422).
- **Release: a patch in the 0.4 line (0.4.N), not a minor.** Under the core train (D18) every add-on declares `@strutvane/framework` as a `^0.4.0` peer, and in 0.x a minor bump (0.5.0) falls outside every one of those ranges, so each add-on would need a release just to accept it. The new contract member is optional and additive, which is what a patch may carry in 0.x here. The ui release that reads `relations` raises **its** framework peer floor to the first 0.4.N that sends it (`>=0.4.N <0.5.0`), so an app can't pair the new screens with a framework that never describes relations.

## Alternatives

1. **A `manyToMany` field in `fields`.** Rejected: it breaks every existing UI (§1).
2. **Put the pivot back in the manifest with a "no sidebar entry" hint** (`ui.navigation: false`, RFC-0009 alternative 5). This still needs a UI change, and it makes the UI work out which resource is a pivot for which relation. Describing the relation on its owner says that directly.
3. **Read links through `?include=` and write through a new `attach`/`detach` endpoint on the parent.** Rejected for now: it's a new API surface with its own checks, and the include cap would hide links. The pivot API already exists and is already guarded.
4. **Require a unique index for pure-pivot detection** (`migrate`). Rejected: it reclassifies existing pivots (they would get screens) or changes their schema; the controller check (§3a) gives the same answer without either.

## Decided defaults (formerly open questions)

1. **Non-pure pivots** (a table with extra columns, like `order_items`) are not described here: they are ordinary resources with their own screens. A link editor that asks for extra columns would be its own RFC.
2. **Links save at once**, one request each, apart from the edit form's Save. Staging link changes with the form needs a transactional endpoint, which this RFC doesn't add.

## Deferred

- **Scoping the pivot index to rows whose parents are viewable** (a list scope on pure pivots that joins both parents' view scopes). It would remove "hidden record" rows instead of showing them. Not done now: it changes the pivot API's results for existing clients and needs both parents' list scopes in one query; tracked as a follow-up for the 0.5 line. Until then the read side is as described in §4.
