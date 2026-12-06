# RFC-0011: Many-to-many relations in the manifest (link editing in the admin)
- Status: Draft
- Created: 2026-12-06
- Affects: framework (`ResourceDescriptor` in `@strutvane/framework/contracts`, the manifest built at `/.well-known/strutvane.json`), ui (detail and edit screens)
- Amends: [RFC-0001](0001-contracts-v0.md) (`ResourceManifest`, additive) and follows [RFC-0009](0009-model-relations-in-resources.md) "Decided defaults" 1 ("many-to-many editing in the UI, in its own RFC")
- Source: acceptance run 2026-12-06 (0.4), defect **H-02** (`packages/_work/_acceptance/ACCEPTANCE-2026-12-06-0.4.md`, local)

## Summary

Each resource in the manifest may carry an optional `relations` array. It describes the resource's many-to-many relations: the relation name, the related resource and its title field, and the pivot resource that stores the links, with its API path, its two foreign keys and what this actor may do with links (`list`, `attach`, `detach`).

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
  /** The related resource's title field, e.g. `"name"`. */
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
               "capabilities": { "list": true, "attach": true, "detach": true } } }] }
```

**Why a new member and not a field:** a `manyToMany` field in `fields` would break every UI that exists. ui 0.4.0 renders every field as a column and a form input, and would send it on save, which the API refuses (`unknown_field`). The UI parser ignores unknown members of a resource, so a new optional member is invisible to it. `kind` leaves room for later kinds (`hasMany`, `hasOne`) without another contract change. A UI ignores entries whose `kind` it doesn't know.

`manifestVersion` stays `1`: the change is additive.

### 2. When a relation is described (per actor, deny by default)

The framework describes a relation of resource `R` only when all of these hold:
1. `.strutvane/resources.json` lists it on `R` with `kind: "belongsToMany"` and a `pivot` (RFC-0009 §3). So the list is the model's allow-list, never something derived from the request.
2. The related resource is served and is in **this actor's** manifest. A relation never names a resource the actor may not see.
3. The pivot table is a **pure pivot** (`"pivot": true`), served by a `ResourceController` under the API base path. Its path comes from the route, not from the table name.
4. The actor has at least one of the pivot capabilities below. With none, the relation is left out, like a resource the actor can do nothing with.

The pivot capabilities mirror the API's own checks (RFC-0009 §5), so the UI never offers a button whose request the API is sure to refuse:
- `list`: the pivot has an `index` route, its policy's `viewAny` allows it, and its `foreignKey` accepts the `eq` filter (otherwise the list request itself would be refused).
- `attach`: the pivot has a `store` route, its policy's `create` allows it, both keys are fillable, and the actor may `update` some rows of **both** parents (the same rule as a resource's `update` capability: `before()` allows it outright, or a signed-in actor meets a policy that defines `update`).
- `detach`: the pivot has a `destroy` route, its policy may allow `delete` on some rows, and the actor may `update` some rows of both parents.

As with every capability, this is a hint per resource, not per row. The API still decides each request (403 when a parent row may not be updated, 422 for a related id the actor can't see).

### 3. What the UI does

On a record's **detail** and **edit** screens, for every `manyToMany` relation whose target is in the manifest and whose pivot may be listed:
- a section titled with the relation's label lists the linked records by the target's title field (batched lookups, as relation cells do today). A linked record links to its page when the actor may view the target.
- the section reads links from the pivot list, `GET /api/<pivot>?filter[<foreignKey>][eq]=<id>`, page by page. It shows how many links there are, and "Show more" loads the next page, so every link is reachable. The UI does not read links through `?include=`: the include cap (RFC-0009 §7, 100 per parent) would cut a long list, and an included record carries no pivot row id to remove it by.
- **Add** (when `attach`): a searchable picker of target records, excluding links already shown. It sends `POST /api/<pivot>` with `{ <foreignKey>: <id>, <relatedKey>: <picked id> }`.
- **Remove** (when `detach`): a button per link. It sends `DELETE /api/<pivot>/<pivot row id>` after a confirmation.
- Links save at once, apart from the edit form's Save, and the section says so.
- An error (403, 409 for a duplicate link, 422) is shown in the section in the standard way. The list then reloads, so the screen matches the server.

The UI never assumes a permission. It shows only the controls the manifest allows, and the API enforces every rule again.

The create screen has no section: a record without an id has nothing to link yet.

### 4. Security

- Nothing new is reachable: the pivot API, its policy, the parent `update` rule and the reference visibility check already exist (RFC-0009 §5). The manifest only describes them.
- A relation is described only for an actor who can see the target and has some pivot capability. A guest learns nothing new.
- The pivot's path, keys and the relation name come from the server's routes and `resources.json`, never from a request. The UI validates them like resource paths and field names (safe path segments, plain identifiers), and drops a malformed entry with a warning instead of refusing the whole manifest.

## Compatibility & migration

- **Additive.** `relations` is optional. ui 0.4.0 ignores it; ui with this change and framework 0.4.0 (no `relations`) behave as today.
- No change to `resources.json`, the API, or policies.
- Framework: a patch release in the 0.4 line. A minor bump would start 0.5, outside every add-on's `^0.4.0` peer range.

## Alternatives

1. **A `manyToMany` field in `fields`.** Rejected: it breaks every existing UI (§1).
2. **Put the pivot back in the manifest with a "no sidebar entry" hint** (`ui.navigation: false`, RFC-0009 alternative 5). This still needs a UI change, and it makes the UI work out which resource is a pivot for which relation. Describing the relation on its owner says that directly.
3. **Read links through `?include=` and write through a new `attach`/`detach` endpoint on the parent.** Rejected for now: it's a new API surface with its own checks, and the include cap would hide links. The pivot API already exists and is already guarded.

## Open questions

1. Should a non-pure pivot (a table with extra columns, like `order_items`) also be described, with a link editor that asks for the extra columns? This RFC describes pure pivots only; non-pure ones are ordinary resources with their own screens.
2. Should the edit screen stage link changes and save them with the form, in one request, instead of at once? That needs a transactional endpoint; this RFC saves each link at once.
