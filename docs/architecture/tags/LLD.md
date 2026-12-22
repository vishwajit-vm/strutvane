# Tags: Low-Level Design

> **npm:** `@strutvane/tags` · **Version read:** 0.0.0
> **Code read from:** the snapshot of branch `feat/tags-0.1`
> **Laravel equivalent:** `spatie/laravel-tags` · **Status:** not released
> **Other files:** [HLD](HLD.md) · [architecture index](../README.md)

## 1. Source layout

```text
src/
  index.ts          # public barrel
  provider.ts       # TagsServiceProvider: service, routes, command, boot warnings
  service.ts        # TagService: CRUD on tags, attach, detach, sync, resolve, list
  input.ts          # body and reference validation, every issue at once
  slug.ts           # normalizeName, slugFor, checkSlug, script rules
  query.ts          # withAnyTags, withAllTags
  policy.ts         # mayTag, mayRecord, policyGuard (fail closed)
  names.ts          # regexes, internal tables, pivot naming
  orm.ts            # typed bridge: rowModel, tagModel, taggableModel
  settings.ts       # config/tags.ts validation
  errors.ts         # codes, issue messages, TagsError
  commands.ts       # tags:pivot
  tags.ts           # tags() helper
  tokens.ts         # TagServiceToken
  installer.ts      # install:tags and uninstall
  install/stubs.ts  # config, policy and migration sources
  http/
    handlers.ts     # nine route handlers
    query.ts        # strict query parsers
    respond.ts      # headers, json, problem, problemFrom
```

## 2. Public API

Entry points: `.`, `./provider`, `./installer`.

| Area | Exports from `@strutvane/tags` |
|---|---|
| App code | `tags()`, `withAnyTags`, `withAllTags`, `TagService`, `viewOf`, `OPEN_GUARD`, `TagServiceToken` |
| Input | `checkCreate`, `checkUpdate`, `checkRefs`, `checkRefsBody`, `checkType`, `MAX_REFS`, `MIN_ORDER`, `MAX_ORDER` |
| Slugs | `normalizeName`, `slugFor`, `checkSlug`, `scriptsOf`, `KNOWN_SCRIPTS`, `MAX_NAME_LENGTH`, `MAX_SLUG_LENGTH` |
| HTTP | `createHandlers`, `parseListQuery`, `parseRecordQuery`, `parseNoQuery` |
| Policy and names | `mayTag`, `mayRecord`, `policyGuard`, `TAG_TARGET`, `pivotFor`, `tableSingular`, `modelNameFor`, `isInternalTable`, `INTERNAL_TABLES`, name regexes |
| Config and errors | `resolveSettings`, `DEFAULT_PATH`, `TagsError`, `PROBLEMS`, `ISSUE_MESSAGES`, `issue`, `invalid` |
| Command | `pivotCommand` |

`/provider` exports `TagsServiceProvider` (default), `TAG_TARGET`, `TagServiceToken`. `/installer` exports `installer`.

**`TagService` methods** (app code does not check policies):

| Method | Result |
|---|---|
| `register(Post)` | use the app's model class for its table (scopes, connection) |
| `list({ type?, search?, cursor?, limit?, guard? })` | `TagPage` |
| `find(id)`, `tagRow(id)` | a view, or the ORM row |
| `create(input, guard?)`, `update(id, input)`, `delete(id)` | tag changes |
| `findOrCreate(names, options?)` | tags, creating missing ones |
| `of(record, options?)` | the record's tags |
| `attach / detach / sync(record, refs, options?)` | `LinkResult { attached, detached, tags }` |
| `change`, `resolve`, `visibleTags`, `record`, `taggable` | the pieces the handlers call |

`record` is a saved model instance or `{ table, id }`. `refs` are ids (numbers) or names (strings), never mixed.

**Framework subpaths:** `@strutvane/framework`, `/contracts`, `/core`, `/database`, `/console`, `/devkit`, `/schema` (in generated migrations).

## 3. Module by module

### 3.1 Service and guard

```mermaid
%% The service and the policy guard it asks.
classDiagram
  class TagService {
    +settings TagsSettings
    +register(model)
    +list(options) Promise~TagPage~
    +create(input, guard) Promise~TagView~
    +change(row, mode, refs, options) Promise~LinkResult~
    +resolve(refs, type, options) Promise~List~
  }
  class TagGuard {
    <<interface>>
    +visible(tag) Promise~bool~
    +mayCreate(draft) Promise~bool~
  }
  class TagView {
    +id number
    +type string
    +name string
    +slug string
    +order number
  }
  TagService --> TagGuard : asks
  TagService ..> TagView : returns
```

1. `OPEN_GUARD` answers yes to both. It is for app code.
2. `policyGuard(registry, user)` caches answers per request: one `view` per tag id, one `create` per type and slug.

### 3.2 Names and slugs (`slug.ts`)

`normalizeName`: rejects controls, format characters (except ZWNJ and ZWJ), private use, unassigned and surrogates, then NFC, trim, collapse spaces, 1 to 100 code points.

`slugFor(name, scripts)`:

1. NFKC, lower case, NFKC again, Greek final sigma folded.
2. Remove default-ignorable code points, then NFD.
3. Drop accents only on Latin letters and digits. Keep marks on other scripts.
4. Turn every run of non-letters into one hyphen and trim.
5. Refuse empty (`no_letters`) and over 150 code points (`too_long`).
6. Allow one script, or one of three CJK mixes with Latin. Otherwise `mixed_scripts` or `script_not_allowed`.

### 3.3 Input checks (`input.ts`)

| Function | Accepts |
|---|---|
| `checkCreate` | `{ name, type?, order? }` |
| `checkUpdate` | `{ name?, order? }`, at least one |
| `checkRefsBody` | `{ tags, type? }` |
| `checkRefs` | app-code list of ids, names, or rows with `id` |
| `checkType` | `undefined`, `null` or `''` (untyped), or a type name |

A `slug` key is refused as `unknown_key`. At most 50 references; duplicates are removed.

### 3.4 Query helpers (`query.ts`)

`withAnyTags(query, tags, { type?, relation? })` calls `query.whereHas(relation, ...)` once. `withAllTags` calls it once per value. An empty list: any matches nothing, all adds no condition. The default relation name is `tags`.

### 3.5 ORM bridge (`orm.ts`)

`taggableModel(base, pivot, foreignKey, tagModel)` extends the model class with `tagLinks()`, which returns `belongsToMany(tag, pivot, foreignKey, 'tag_id')`. The method is named `tagLinks` so it never collides with the app's own `tags`.

## 4. Flows in detail

### 4.1 change()

```mermaid
%% service.ts change(): one transaction.
sequenceDiagram
  autonumber
  participant C as change
  participant R as resolve
  participant T as tagLinks
  C->>C: transaction starts
  C->>T: get() current links
  C->>R: resolve(refs, type, create unless detach)
  C->>C: work out add and remove by mode
  C->>C: check maxTagsPerRecord
  C->>T: detach(ids)
  C->>T: attach(ids)
  C->>C: visibleTags()
```

1. and 2. Current links are read inside the transaction.
3. `resolve` finds ids and slugs, then collects all issues at once: hidden ids are `unknown_tag`, a different type is `wrong_type`.
4. `attach` adds only unlinked tags. `detach` without refs removes visible tags of the type. `sync` removes visible tags of the type that are not wanted, so hidden tags are never removed.
5. The cap applies only when something is added.
6. and 7. Detach then attach. A unique violation on attach is fine if every link now exists.
8. The reply lists visible tags only.

### 4.2 resolve()

1. Look up ids with `whereIn('id')` and names with `where('type').whereIn('slug')`.
2. A hidden name and a missing name take the same path.
3. Before creating anything, ask `mayCreate` for every new name, so a refusal changes nothing.
4. `#findOrInsert` inserts in its own savepoint and, on a unique violation, reads the winner.
5. A new or concurrently created tag the caller can not view is reported `unknown_tag` and the transaction rolls back.

### 4.3 create()

`checkCreate`, then `guard.mayCreate(draft)`, then insert inside a transaction and check `guard.visible`. On a duplicate, if the holder is hidden the answer is `tags_forbidden`, otherwise `tags_duplicate`.

### 4.4 list() keyset paging

```mermaid
%% list() walks (sort_order, id) and filters by visibility before paging.
sequenceDiagram
  autonumber
  participant L as list
  participant D as Database
  participant G as guard
  loop until page full or table ends
    L->>D: next 200 rows after cursor
    L->>G: visible(tag) for each
    L->>L: collect until limit plus one
  end
  L-->>L: data, limit, nextCursor
```

1. to 3. Rows are read in batches of 200. Only visible tags count toward the page.
4. The cursor is `order.id` of the last shown tag. Reading stops after `MAX_SCAN` (1000) rows, so a page can be short while a next cursor exists.

### 4.5 tags:pivot

1. Validate the table name (not `tags`, not an internal table) and `--pivot`.
2. Read `posts` and `tags` column facts from the schema snapshot inside `app.run`.
3. The primary key must be `id` of kind `id` or `uuid`.
4. Take the tenant column from the `tags` table.
5. Keep an existing `*_create_<pivot>_table.ts`; otherwise write `<UTC stamp>_create_<pivot>_table.ts` with the `wx` flag.
6. Print the config line and relation to add.

### 4.6 Create over HTTP

```mermaid
%% handlers.create to service.create
sequenceDiagram
  autonumber
  participant H as create
  participant S as TagService
  participant G as guard
  participant D as Database
  H->>S: create(body, policyGuard)
  S->>S: checkCreate
  S->>G: mayCreate(draft)
  S->>D: insert in a transaction
  S->>G: visible(tag)
  alt duplicate slug
    S->>D: read the holder
    S-->>H: 409, or 403 if hidden
  else
    S-->>H: 201 with the tag
  end
```

1. and 2. The body is checked first, so the policy sees the real name, slug and type.
3. to 5. A tag its creator could not view is rolled back.
6. to 9. A duplicate held by a hidden tag does not reveal that it exists.

```mermaid
%% Settings and input types.
classDiagram
  class TagsSettings {
    +models object
    +types List~string~
    +scripts List~string~
    +maxTagsPerRecord number
    +path string
    +routes bool
  }
  class TaggableSettings {
    +table string
    +model string
    +pivot string
    +foreignKey string
  }
  class TagRef {
    +kind string
    +index number
  }
  TagsSettings o-- TaggableSettings
```

1. `TagRef.kind` is `id` or `name`; `index` points at the caller's list for issue paths.

## 5. Types and schemas

```mermaid
%% Columns as written by install/stubs.ts.
erDiagram
  TAGS {
    int id PK
    uuid tenant_id "t.tenant"
    varchar type "64, default empty"
    varchar name "255"
    varchar slug "255"
    int sort_order "default 0"
    timestamptz created_at
    timestamptz updated_at
  }
  POST_TAG {
    int id PK
    uuid tenant_id
    int post_id FK "foreignId or foreignUuid"
    int tag_id FK
  }
```

1. Indexes on `tags`: unique `(type, slug)` and `(type, sort_order)`, both prefixed with the tenant column by the schema builder.
2. Pivot: unique `(post_id, tag_id)`, index `(tag_id)`.

Pivot naming (`pivotFor`): the singular of the table and `tag`, in alphabetical order (`post_tag`, `tag_zebra`), key `<singular>_id`.

## 6. State machines

None: tags and links have no lifecycle states. They exist or are deleted.

## 7. Errors

| Code | Status | Meaning |
|---|---|---|
| `tags_invalid_config` | 500 | Bad config or command usage |
| `tags_not_installed` | 500 | Provider missing |
| `tags_not_taggable` | 500 | Table not listed |
| `tags_invalid_query` | 400 | Bad query string |
| `tags_validation_failed` | 422 | Body problems, with `issues` and `fieldErrors` |
| `tags_unauthenticated` | 401 | Guest |
| `tags_forbidden` | 403 | Policy refused |
| `tags_tenant_required` | 403 | No team |
| `tags_not_found` | 404 | Missing or hidden |
| `tags_duplicate` | 409 | Slug taken in type |
| `tags_unavailable` | 503 | Tables or database not usable |

Issue codes: `required`, `invalid_type`, `unknown_key`, `empty`, `too_long`, `invalid_characters`, `no_letters`, `mixed_scripts`, `script_not_allowed`, `not_normalized`, `invalid_name`, `type_not_allowed`, `out_of_range`, `too_many`, `mixed_refs`, `unknown_tag`, `wrong_type`, `too_many_tags`, `nothing_to_change`, `invalid_cursor`. At most 20 issues per problem. 4xx errors the framework raises about the request (415, 413, bad JSON) are passed through.

### Routes

| Route | Name | Needs |
|---|---|---|
| `GET /api/_tags` | `tags.index` | `viewAny` |
| `POST /api/_tags` | `tags.store` | `create` |
| `GET /api/_tags/{tag}` | `tags.show` | `view` |
| `PATCH /api/_tags/{tag}` | `tags.update` | `view` and `update` |
| `DELETE /api/_tags/{tag}` | `tags.destroy` | `view` and `delete` |
| `GET /api/_tags/{table}/{id}` | `tags.record` | record `view` |
| `PUT /api/_tags/{table}/{id}` | `tags.sync` | record `view` and `update` |
| `POST /api/_tags/{table}/{id}/attach` | `tags.attach` | record `update` |
| `POST /api/_tags/{table}/{id}/detach` | `tags.detach` | record `update` |

List query: `type` (`type=` means untyped), `q` (slug prefix, up to 100), `cursor`, `limit` (1 to 100, default 25). Record query: `type` only. Other routes accept no query string.

## 8. Configuration resolution

1. `register()` calls `resolveSettings(config('tags'))`.
2. Per table: `model` defaults to singular PascalCase, `pivot` and `foreignKey` from `pivotFor`.
3. Refused: `tags` or an internal table as a key, `foreignKey` of `tag_id`, a pivot that is `tags`, a taggable table, or shared by two tables.
4. Tenancy for the API comes from `config('tenancy').enabled`; for the migration, from `config/tenancy.ts` text or `--tenancy`.
5. `boot()` warns (does not fail) when no model is listed, or when `tags`, a listed table or its pivot is missing from the schema.

## 9. Extension points

| Point | How |
|---|---|
| Tag abilities | `viewAny`, `view`, `create`, `update`, `delete` on `Tag` |
| Record abilities | `view`, `update` on the model's policy |
| App's model class for lookups | `tags().register(Post)` in a provider's `boot()` |
| Alternative API path | `path` |
| Query helpers on a custom relation | `{ relation: 'labels' }` |

Connections used: container tokens (`TagServiceToken`, `PolicyRegistryToken`, `LoggerToken`, `ClockToken`), HTTP routes, a console command, the installer.

## 10. Tests

| File | Covers |
|---|---|
| `test/service.test.ts`, `test/query.test.ts` | service methods and helpers |
| `test/http.test.ts` | routes, tenancy and attack-style cases |
| `test/visibility.test.ts` | hidden tags, paging, registered models |
| `test/slug.test.ts`, `test/units.test.ts` | normalisation and parsers, fuzzed |
| `test/rls.test.ts` | PostgreSQL row-level security and composite keys on PGlite |
| `test/installer.test.ts`, `test/provider.test.ts`, `test/types.test-d.ts` | install, wiring, types |

## 11. Limits and open items

- Records loaded without `register()` use a plain model, so the app class's global scopes and `connection` do not apply.
- The per-record cap is soft under concurrency (no row lock in the query builder).
- Lookalikes inside one script (or wholly in another script) are not folded; they stay in the creator's tenant.
- No pivot events, so the [activity log](../activity-log/HLD.md) can not record tag changes.
- `?include=tags` and list filtering are not available.
- Open: UI widgets, morph relations, MySQL and server PostgreSQL runs, hub RFC port, tooling manifest target.
