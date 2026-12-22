# @strutvane/search: Low-Level Design

> - **npm:** `@strutvane/search` 0.1.1 (released)
> - **Read from:** the `main` snapshot of `strutvane-search`
> - **Laravel equivalent:** Laravel Scout
> - **Other file:** [HLD](HLD.md). Index: [../README.md](../README.md)

## 1. Source layout

```text
src/
  index.ts            # public entry
  provider.ts         # SearchServiceProvider: binds the manager, subscribes to model events
  commands.ts         # search:import, search:flush, install:search, loadModel()
  installer.ts        # config, .env, provider and config-index edits
  config.ts           # resolveSearchConfig() and createEngine()
  contract.ts         # SearchEngine and the plain data types
  definition.ts       # defineIndex(), buildDocument(), value conversion
  settings.ts         # SearchableOptions, permissionResource(), indexFor()
  searchable.ts       # the Searchable() mixin and its statics
  model.ts            # the structural view of a framework model
  builder.ts          # SearchBuilder: validation, authorization, pagination
  filters.ts          # filter/sort validation and engine filter syntax
  hydrate.ts          # reload hits from the database, policy check
  sync.ts             # model events, re-read, upsert or remove
  operations.ts       # importModel() and flushModel()
  manager.ts          # SearchManager, current-manager lookup, IndexJob
  errors.ts           # SearchError, codes, messages, statuses
  install/patch.ts    # safe text edits of app files
  engines/
    database.ts       # DatabaseEngine (ORM query) and applyCondition()
    memory.ts         # MemoryEngine
    meilisearch.ts    # MeilisearchEngine (official client)
    typesense.ts      # TypesenseEngine (own fetch client)
```

## 2. Public API

### `@strutvane/search`

| Group | Exports |
|---|---|
| Models | `Searchable`, types `SearchableStatics`, `SearchableOptions`, `ColumnName`, `ModelConstructor`, `InstanceOfClass`; `searchableModel`, `permissionResource` |
| Builder | `SearchBuilder`, `SearchPage`, `MAX_SEARCH_TEXT`, `MAX_OFFSET`, `MAX_UNAUTHORIZED_REASON`, `MAX_PER_PAGE`, `TENANT_FIELD` |
| Manager | `SearchManager`, `SearchManagerToken`, `currentSearch`, `maybeCurrentSearch`, `useSearch`, `syncDispatcher`, types `IndexDispatcher`, `IndexJob`, `SearchManagerOptions`, `SyncErrorMode` |
| Sync | `runWithSearch`, `searchModelEvents`, `searchTransaction`, `withoutSyncingToSearch`, `SYNC_VERBS` |
| Bulk | `importModel`, `flushModel`, types `ImportOptions`, `ImportReport`, `FlushOptions` |
| Engines | `DatabaseEngine`, `MemoryEngine`, `createEngine`, `resolveSearchConfig`, `SEARCH_DRIVERS`, contract types |
| Filters and results | `FILTER_OPERATORS`, `MAX_IN_VALUES`, `MAX_FILTER_STRING`, `meiliFilter`, `typesenseFilter`, `canView`, `SearchPolicy`, `RowFilter`, `HydrateQuery` |
| Errors | `SearchError`, `isSearchError`, `SEARCH_MESSAGES_EN`, `SearchErrorCode` |

### Subpaths

| Subpath | Exports |
|---|---|
| `./meilisearch` | `MeilisearchEngine` (needs the `meilisearch` package) |
| `./typesense` | `TypesenseEngine` |
| `./provider` | `SearchServiceProvider` (default and named), `CONFIG_KEY` |
| `./commands` | default command list, `importCommand`, `flushCommand`, `installCommand`, `loadModel`, `kebab`, `pascal` |
| `./installer` | `installer` and its helpers |

Container token: `strutvane.search.manager`.

## 3. Module by module

### 3.1 Manager and engines

```mermaid
classDiagram
  %% The manager owns one engine and the index definitions.
  class SearchManager {
    +string prefix
    +string sync
    +string onSyncError
    +number chunkSize
    +engine() Promise~SearchEngine~
    +ready(index IndexDefinition) Promise~SearchEngine~
    +dispatch(job IndexJob) Promise~void~
    +process(job IndexJob) Promise~void~
    +permissions() PermissionProvider
    +close() Promise~void~
  }
  class SearchEngine {
    <<interface>>
    +string name
    +bool keepsIndex
    +ensureIndex(index) Promise~void~
    +upsert(index, documents) Promise~void~
    +remove(index, keys) Promise~void~
    +search(index, query) Promise~EngineResult~
    +flush(index, scope) Promise~void~
  }
  SearchEngine <|.. DatabaseEngine
  SearchEngine <|.. MemoryEngine
  SearchEngine <|.. MeilisearchEngine
  SearchEngine <|.. TypesenseEngine
  SearchManager o-- SearchEngine
```

1. The engine is created lazily; a failed creation is retried.
2. `ready()` calls `ensureIndex` once per index and process, and retries after a failure.
3. The current manager is found in this order: `runWithSearch`, the app container, `useSearch`, else `not_configured`.
4. `dispatch` uses an `IndexDispatcher`; the default runs the job at once. A job is plain data, so a queue driver could take over *(planned)*.

### 3.2 Model definition

```mermaid
classDiagram
  %% What Searchable() attaches and what defineIndex() returns.
  class SearchableSettings {
    +List~string~ searchable
    +List~string~ filterable
    +List~string~ sortable
    +string index
    +number perPage
    +shouldBeSearchable(model) bool
    +SearchPolicy policy
    +string permission
  }
  class IndexDefinition {
    +string name
    +string model
    +List~IndexField~ fields
    +string tenantField
    +string keyType
    +IndexModel source
  }
  class IndexField {
    +string name
    +string type
    +string kind
    +bool searchable
    +bool filterable
    +bool sortable
    +bool nullable
  }
  SearchableSettings ..> IndexDefinition : defineIndex
  IndexDefinition *-- IndexField
```

1. `perPage` is 1 to 100, default 15. `permission` must look like `post` or `invoiceLine`; the default is the class name in camelCase.
2. `defineIndex` rejects unknown, hidden, tenant, primary-key and JSON columns. Only string fields may be searchable.

| Column kind | Search type |
|---|---|
| `string`, `text`, `slug`, `uuid`, `enum` | `string` |
| `id`, `integer`, `bigInteger`, `foreignId` | `int` |
| `decimal`, `double` | `float` |
| `boolean` | `bool` |
| `date`, `timestamp` | `datetime` (epoch ms) |

### 3.3 SearchBuilder

Methods: `where`, `whereNot`, `whereIn`, `filter(field, op, value)`, `orderBy`, `query(fn)`, `for(actor, policy?)`, `unauthorized(reason)`, `take(n)`, `get()`, `paginate(perPage, page)`, `keys()`.

Operators: `eq ne gt gte lt lte in`. Ordering operators work only on numbers and dates. `null` only with `eq`, `ne` or inside `in`.

### 3.4 Engines in detail

| Engine | Matching | Total | Filters and sort |
|---|---|---|---|
| Database | each word of the text must appear (literal substring) in some searchable column, via the ORM's `search()` | real count | `applyCondition` on the query, then `orderBy('id')` as tie-break |
| Memory | each word must prefix a word, accent-insensitive; earlier fields score higher | real count | `matchesCondition` |
| Meilisearch | `matchingStrategy: 'all'`; settings set searchable order, filterable plus `__tenant`, `displayedAttributes: ['id']` | estimated | `meiliFilter` with escaped double quotes |
| Typesense | `drop_tokens_threshold: 0` | `found` | `typesenseFilter` with backtick strings, at most 3 sort keys |

Meilisearch writes wait for their task by default. Typesense sends the key in `X-TYPESENSE-API-KEY`, never follows redirects, batches deletes by 100 and accepts only safe keys, adds new fields with `PATCH`, and flushes by dropping and re-creating the collection (a tenant flush is a filtered delete).

## 4. Flows in detail

### 4.1 Provider (`provider.ts`)

1. `register()` binds `SearchManagerToken` to a factory that reads `config('search')` through `resolveSearchConfig` and passes `createEngine` lazily with `app.environment`.
2. `boot()` makes the manager at once (so bad config fails the boot), then `watchSearchableModels` subscribes the event bus once per event type.
3. The listener skips events already handled by `runWithSearch` (`alreadySynced()`), then calls `syncEvent`.
4. `shutdown()` unsubscribes and `close()`s the engine.

### 4.2 Running a search (`builder.ts` → `#run`)

```mermaid
sequenceDiagram
  %% Function level flow of one run.
  autonumber
  participant R as run
  participant I as indexFor
  participant A as access
  participant F as filters_ts
  participant M as manager
  participant H as hydrate_ts
  R->>I: indexFor(model, manager)
  R->>A: access(manager)
  R->>F: filterCondition and sortSpec for each
  R->>F: tenantCondition if the index has tenants
  R->>M: ready(index)
  M-->>R: engine
  R->>R: engine.search(index, query)
  R->>H: hydrate(index, runtime, keys, options)
  H-->>R: models in engine order
```

1. The index definition is built once and cached per model and prefix.
2. `#access` requires a choice. For `.unauthorized` it logs once per model and reason. For `.for` it uses the provider, or a policy, else `policy_required`; a provider needs a real `Actor` (`invalid_actor`).
3. Conditions are checked against the allow-lists and the readable fields.
4. The tenant condition is placed first; no tenant means `tenant_required`.
5. The engine is prepared.
6. It is returned.
7. The engine query carries `fields` only when some searchable fields are unreadable; no readable field plus text means an empty answer without calling.
8. `hydrate` runs `whereIn(primaryKey)`, re-applies conditions, `wherePolicy`, then `.query()` constraints.
9. Rows are ordered like the keys and filtered by `canView` (only an exact `true` allows).

### 4.3 Sync (`sync.ts`)

`syncEvent` returns early when syncing is disabled or `sync: 'off'`. For each model registered for the event, `syncKey` skips engines without an index, reads the row (`reload`, inside the event's tenant or the record's tenant column), and dispatches `upsert` if the row exists and passes `shouldBeSearchable`, else `remove`. Any failure goes to `syncFailed`.

```mermaid
stateDiagram-v2
  %% The index state of one row.
  [*] --> Absent
  Absent --> Indexed : created or restored and searchable
  Indexed --> Indexed : updated
  Indexed --> Absent : deleted or rejected
  Absent --> Stale : sync write failed
  Stale --> Indexed : search import
  Indexed --> Stale : sync write failed
```

1. "Stale" means the index does not match the database. Hydration still protects results.
2. `search:import` repairs it. `search:flush` empties it.

### 4.4 Import and flush (`operations.ts`)

- `importModel`: no-op for engines without an index. On a tenant model without an active tenant it uses `unsafeWithoutTenancy('search:import indexes every tenant (each document keeps its tenant)')`; on PostgreSQL row-level security still applies unless the role is exempt.
- `flushModel`: inside a tenant removes only that tenant; outside requires `allTenants`; a full flush makes the manager forget the index so settings are applied again.

### 4.5 Commands (`commands.ts`)

| Command | Arguments | Exit |
|---|---|---|
| `search:import <model>` | `--tenant <uuid>`, `--chunk <1..10000>` | 0, 1, 2, 3 |
| `search:flush <model>` | `--tenant <uuid>` or `--all-tenants` | 0, 1, 2, 3 |
| `install:search` | `--engine` | preview with `--dry-run` |

`loadModel` accepts `Post`, `BlogPost` or `blog-post`, refuses a path that resolves outside `app/models`, and picks the named export, the default, or the only searchable export. `UsageProblem` gives exit 2; a `SearchError` gives exit 1 (503) or 3.

### 4.6 Installer (`installer.ts`)

`chosenEngine` uses `--engine`, else Meilisearch if `MEILISEARCH_HOST` is set (environment, then `.env`), else `database`. It writes `config/search.ts`, registers the config key, registers the provider and adds `SEARCH_DRIVER`, `SEARCH_PREFIX` plus the engine's keys.

### 4.7 Boot and subscription, function by function

```mermaid
sequenceDiagram
  %% provider.ts and sync.ts at boot.
  autonumber
  participant A as Application
  participant P as SearchServiceProvider
  participant C as config_ts
  participant W as watchSearchableModels
  participant B as EventBus
  A->>P: register
  P->>A: singleton SearchManagerToken
  A->>P: boot
  P->>C: resolveSearchConfig(config search)
  P->>W: watch(model)
  W-->>P: every known and future searchable model
  P->>B: on(post.created, updated, deleted, restored)
  A->>P: shutdown
  P->>B: unsubscribe and close engine
```

1. The framework registers the provider.
2. Only a factory is bound.
3. Boot resolves the manager.
4. A bad setting fails here, naming it.
5. `Searchable()` records each model in a list.
6. The watcher also receives models imported later.
7. One subscription per event type covers all models on that table.
8. Shutdown begins.
9. All subscriptions are removed and the engine closed.

### 4.8 One event to one index write

```mermaid
sequenceDiagram
  %% syncEvent() and syncKey() in sync.ts.
  autonumber
  participant L as listener
  participant S as syncKey
  participant M as SearchManager
  participant Q as model query
  participant E as engine
  L->>S: syncEvent(type, key, tenantId, record)
  S->>M: engine()
  alt keepsIndex is false
    S-->>L: nothing to do
  end
  S->>Q: whereIn(primary key) inside tenant
  Q-->>S: row or nothing
  S->>M: dispatch(job upsert or remove)
  M->>E: ready(index) then upsert or remove
```

1. The listener forwards the event.
2. The engine is created on first use.
3. The database engine stops here.
4. The row is read through the ORM, so soft deletes and scopes apply.
5. The result decides the operation.
6. A failed dispatch is logged or thrown according to `onSyncError`.
7. `ensureIndex` runs once per process and index before the write.

### 4.9 Import

```mermaid
sequenceDiagram
  %% importModel() in operations.ts.
  autonumber
  participant Cmd as search_import
  participant O as importModel
  participant Q as model query
  participant E as engine
  Cmd->>O: importModel(model, chunkSize)
  O->>E: ensure index
  loop until fewer rows than chunk
    O->>Q: where id greater than last, order by id, limit
    Q-->>O: rows
    O->>E: upsert documents
    O->>E: remove rejected keys
    O-->>Cmd: progress
  end
```

1. The command passes the loaded model.
2. An engine without an index returns `applicable: false` instead.
3. Keyset paging by primary key keeps memory flat.
4. On a tenant model without an active tenant the query bypasses tenancy with a recorded reason.
5. `buildDocument` adds only declared fields.
6. Rows rejected by `shouldBeSearchable` are removed, repairing stale entries.
7. The command prints progress per chunk.

## 5. Types and schemas

```ts
interface EngineQuery { text; filters: FilterCondition[]; sort: SortSpec[]; limit; offset; fields?: string[] }
interface EngineResult { keys: string[]; total: number }
interface SearchPage<T> { data: T[]; total: number | null; perPage; currentPage; lastPage: number | null }
interface IndexJob { index; operation: 'upsert' | 'remove'; documents; keys }
```

Field names match `^(?!__)[A-Za-z_][A-Za-z0-9_]{0,63}$`. Index names match `^[A-Za-z0-9_-]{1,100}$`. Prefix matches `^[A-Za-z0-9_-]{0,40}$`.

## 6. State machines

See the diagram in 4.3.

## 7. Errors

`SearchError` has `code`, `status` and a message from `SEARCH_MESSAGES_EN`.

| Codes | Status | Meaning |
|---|---|---|
| `not_filterable`, `not_sortable`, `invalid_filter`, `unsafe_filter_value`, `invalid_query`, `invalid_page`, `unknown_model` | 400 | Bad input |
| `engine_failed` | 503 | Search server failure |
| `not_configured`, `invalid_config`, `not_a_model`, `not_searchable`, `invalid_options`, `unknown_field`, `hidden_field`, `unsupported_field`, `tenant_required`, `all_tenants_required`, `authorization_required`, `invalid_actor`, `policy_required`, `secret_in_document`, `invalid_document` | 500 | Programming or setup fault |

`secret_in_document` and `unknown_model` are defined in the catalog but nothing in `src/` throws them. See [HLD 11](HLD.md#11-decisions-and-references) for how uncaught errors become HTTP responses.

## 8. Configuration resolution

`resolveSearchConfig` validates each value: enum membership, integer ranges (`chunkSize` 1 to 10000, `timeoutMs` 100 to 120000, port 1 to 65535), a Typesense host without scheme or port, and server URLs without credentials, query or fragment. `createEngine` refuses a Meilisearch without a key outside `local`, `development`, `testing`, `test`, and a Typesense without a key anywhere.

## 9. Extension points

| Point | How |
|---|---|
| Another engine | implement `SearchEngine` and pass it to `new SearchManager` |
| Queued indexing | pass an `IndexDispatcher`; a worker calls `manager.process(job)` |
| Permissions in scripts | `permissions` option of the manager |
| Per-model rule | `policy` option or `.for(actor, policy)` |
| Narrow or eager load | `.query((q) => q.with('author'))` |
| Bulk changes | `withoutSyncingToSearch(fn)` then `search:import` |

## 10. Tests

`test/`: authorization, commands, definition, engines, filters, hydrate, installer, manager, provider, search, sync, tenancy, `types.test-d.ts`; `test/servers/engines.test.ts` runs against real Meilisearch and Typesense. Filter quoting is checked with generated input (fast-check).

## 11. Limits and open items

- Indexing is synchronous after commit; no queue yet.
- Mass updates and raw SQL bypass model events; re-import afterwards.
- A page can be shorter than requested because rejected rows are not replaced.
- Offset is capped at 10000.
- Peer: `@strutvane/framework ^0.4.0 || ^0.5.0`, optional `meilisearch ^0.63.0`.
