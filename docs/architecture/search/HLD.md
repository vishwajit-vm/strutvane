# @strutvane/search: High-Level Design

> - **npm:** `@strutvane/search` 0.1.1 (released)
> - **Read from:** the `main` snapshot of `strutvane-search`
> - **Laravel equivalent:** Laravel Scout
> - **Other file:** [LLD](LLD.md). Index: [../README.md](../README.md)

## 1. At a glance

`@strutvane/search` makes a model searchable by wrapping it:

```ts
export class Post extends Searchable(Model('posts'), { searchable: ['title', 'body'] }) {}
const page = await Post.search('release').where('status', 'published').for(actor).paginate()
```

| Engine | Server | Keeps an index | Use |
|---|---|---|---|
| `database` (default) | none | no | small apps, first run |
| `memory` | none | yes, in the process | tests |
| `meilisearch` | Meilisearch | yes | typo tolerance, scale |
| `typesense` | Typesense | yes | typo tolerance, scale |

The important idea: **the index is only a hint.** Every hit is read again from the database, with tenancy, soft deletes, filters and permissions applied.

The package adds **no HTTP routes and no screens**. Your own routes call `Post.search()`.

## 2. Where it sits

```mermaid
flowchart LR
  %% Search among its neighbours. Labels name the integration-map mechanism.
  appcode["App routes, jobs and models"]:::app
  search["@strutvane/search"]:::pkg
  fw["@strutvane/framework<br/>ORM, model events, event bus"]:::pkg
  auth["@strutvane/auth<br/>PermissionProvider"]:::pkg
  engine[("Meilisearch or Typesense<br/>(optional)")]:::ext
  db[("Database")]:::ext

  appcode -- "Searchable(), search()" --> search
  search -- "domain events: model.created, updated,<br/>deleted, restored" --> fw
  search -- "container tokens: SearchManager (bound),<br/>EventBus, Logger, PermissionProvider (read)" --> fw
  auth -- "container token: binds PermissionProvider" --> fw
  search -- "contracts (types): Actor, QueryFilter,<br/>PermissionProvider, Logger" --> fw
  search -. "HTTP API" .-> engine
  search -- "reload hits through the ORM" --> db

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Search and auth never import each other. They meet at the `PermissionProvider` token.
2. Index updates arrive as model events that the framework emits **after the outermost commit**.
3. The search server only ever receives declared, non-hidden fields.

**Framework subpaths imported:**

| Subpath | Used for |
|---|---|
| `@strutvane/framework` | `ServiceProvider`, `Application`, `app`, `loadApplication`, `isBootError`, `AuthUser` (type) |
| `@strutvane/framework/contracts` | `Logger`, `PermissionProvider`, `Actor`, `Permission`, `QueryFilter` |
| `@strutvane/framework/core` | `token`, `EventBusToken`, `LoggerToken`, `PermissionProviderToken` |
| `@strutvane/framework/database` | `ModelBase`, `currentTenant`, `runWithTenant`, `runWithModelEvents`, `currentModelEvents`, `modelEventName`, `defaultConnection` |
| `@strutvane/framework/devkit` | installer types and `runInstaller` |

**Mechanisms used:** 1 contracts, 2 container tokens, 4 domain events, 5 `package.json` contributions (`commands`, `installer`). **Not used:** hooks, HTTP + manifest.

## 3. Responsibilities and non-goals

**Does:** declare what is searchable, keep the index in step, run a search with tenant and permission checks, import and flush.

**Does not** (all *(planned)* or absent in the code): queued indexing (writes happen in the same process after commit), custom documents such as `toSearchableArray`, hybrid or vector search, highlighting, policy lookup by model name, a search HTTP endpoint or UI.

## 4. Building blocks

```mermaid
flowchart TB
  %% Inside the package.
  mixin["Searchable()<br/>searchable.ts, settings.ts"]:::pkg
  def["defineIndex and buildDocument<br/>definition.ts"]:::pkg
  builder["SearchBuilder<br/>builder.ts"]:::pkg
  filters["filters.ts"]:::pkg
  hydrate["hydrate.ts"]:::pkg
  sync["sync.ts"]:::pkg
  ops["operations.ts<br/>import and flush"]:::pkg
  mgr["SearchManager<br/>manager.ts, config.ts"]:::pkg
  engines["Engines: database, memory,<br/>meilisearch, typesense"]:::pkg

  mixin --> def
  mixin --> builder
  builder --> filters
  builder --> mgr
  builder --> hydrate
  sync --> def
  sync --> mgr
  ops --> mgr
  mgr --> engines

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Engines see only an index definition, plain documents and a validated query. They never see users or models.
2. `builder.ts` is the security gate: everything an app passes is checked there.

## 5. Key flows

### 5.1 A search

```mermaid
sequenceDiagram
  %% From app code to authorized model instances.
  autonumber
  participant A as App route
  participant B as SearchBuilder
  participant P as PermissionProvider
  participant E as Engine
  participant D as Database
  A->>B: Post.search(text).where(..).for(actor).paginate()
  B->>P: filterFor(actor, post.view) and filterableFields
  P-->>B: row filter and readable fields
  B->>B: validate filters and sort, add tenant condition
  B->>E: search(index, query)
  E-->>B: keys and total
  B->>D: reload keys with filters and row filter
  D-->>B: visible rows
  B->>B: policy view check
  B-->>A: page in engine order
```

1. The app says whose results these are. Without `.for(actor)` or `.unauthorized(reason)` the search is refused.
2. The provider is asked for the row filter and the readable fields.
3. A filter that matches nothing (`op: 'false'`) means no engine call at all.
4. Fields outside the readable set behave exactly like unknown fields.
5. The tenant condition comes from the active tenant, never from the caller.
6. Only keys come back.
7. Each key is read again with the ORM, which applies tenancy, soft deletes, global scopes, the filters and the permission filter.
8. Rows that fail are dropped.
9. An optional policy object is checked last.
10. With `.for(actor)`, `total` is exact only if the whole result fitted on the first page, otherwise `null`.

### 5.2 Keeping the index in step

```mermaid
sequenceDiagram
  %% A save inside a transaction reaches the index only after commit.
  autonumber
  participant App as App code
  participant ORM as Framework ORM
  participant Bus as Event bus
  participant S as Search sync
  participant D as Database
  participant E as Engine
  App->>ORM: post.save() in a transaction
  ORM->>ORM: COMMIT
  ORM->>Bus: post.updated (key, tenant)
  Bus->>S: subscribed listener
  S->>D: re-read the key in that tenant
  alt row exists and should be searchable
    S->>E: upsert document
  else gone or rejected
    S->>E: remove key
  end
```

1. The app saves.
2. The transaction commits.
3. Events are emitted after the outermost commit and dropped on rollback.
4. The provider subscribed for every searchable model, including ones imported later.
5. The event is only a hint: the row is read again, so duplicated or reordered events still converge.
6. A present, searchable row is indexed.
7. A missing, deleted or rejected row is removed.

With the `database` engine nothing is sent (`keepsIndex` is false). A failed write is logged (`onSyncError: 'report'`) and repaired with `search:import`.

### 5.3 Rebuilding the index

```mermaid
sequenceDiagram
  %% node strut search:import.
  autonumber
  participant Op as Operator
  participant C as search_import command
  participant App as Application
  participant O as importModel
  participant E as Engine
  Op->>C: node strut search:import Post
  C->>C: load app/models/post.ts
  C->>App: boot
  C->>O: run in app (optionally runWithTenant)
  loop chunks by primary key
    O->>E: upsert documents and remove rejected
  end
  O-->>Op: indexed and skipped counts
```

1. The command takes a model name.
2. Only a file really inside `app/models` is imported.
3. The app boots.
4. With `--tenant` the work runs inside that tenant.
5. Chunks are read in primary-key order, so memory stays flat.
6. Re-running is safe because every write is an upsert.

## 6. Data it owns

No database tables. A server engine owns one index (collection) per searchable model, named `<SEARCH_PREFIX><table or index option>`, with the declared fields plus `id` and, for tenant models, `__tenant`.

```mermaid
erDiagram
  %% One engine document. Not a SQL table.
  INDEX_DOCUMENT {
    text id PK "primary key as text"
    text searchable_fields "declared text columns"
    text filterable_fields "typed, dates as epoch ms"
    text sortable_fields "typed"
    text tenant "__tenant on tenant models"
  }
```

1. A hidden or secret column can never be listed, so it never leaves the database.
2. Meilisearch is told to display only `id`.

## 7. Configuration

`config/search.ts` (key `search`).

| Setting | Env | Default |
|---|---|---|
| `driver` | `SEARCH_DRIVER` | `database` |
| `prefix` | `SEARCH_PREFIX` | empty |
| `sync` | `SEARCH_SYNC` | `after-commit` |
| `onSyncError` | `SEARCH_SYNC_ERRORS` | `report` |
| `chunkSize` | none | 500 |
| `timeoutMs` | `SEARCH_TIMEOUT_MS` | 5000 |
| `meilisearch.host` / `key` / `wait` | `MEILISEARCH_HOST` / `MEILISEARCH_KEY` | `http://127.0.0.1:7700` / none / `true` |
| `typesense.host` / `port` / `protocol` / `apiKey` | `TYPESENSE_*` | `127.0.0.1` / 8108 / `http` / none |

The `meilisearch` npm client (0.63) is an optional peer dependency. Typesense is called with `fetch`.

## 8. Security

| Risk | Protection |
|---|---|
| Results the user may not see | Authorization is mandatory; rows are filtered in SQL, then by policy |
| Tenant leakage | Tenant filter added by the package; database reload applies tenant scope (and Postgres RLS); no active tenant means refusal |
| Hidden columns in an index | Refused at definition time |
| Filter injection | Field allow-lists, typed values, per-engine quoting; a backtick in a Typesense value is refused |
| Probing fields you cannot read | Same error as an unknown field |
| Count leakage | No raw index count with `.for(actor)` |
| Open search server | A key is required outside local development (Typesense always) |
| Credentials in logs | Keys never logged; engine errors are rewritten without request details; redirects refused for Typesense |
| Bad input | Text at most 512 characters, offset at most 10000, page at most 100, `in` at most 1000 values |

## 9. Failure handling

| Failure | Result |
|---|---|
| Server down while saving | Save succeeds, error logged (`report`) or raised (`throw`) |
| Server down while searching | `engine_failed` |
| Bad `config/search.ts` | Boot fails (`invalid_config`) |
| Tenant model without tenant | `tenant_required` |
| Stale or wrong index entry | Dropped during the database reload |
| Flush of every tenant by accident | Refused unless `--all-tenants` (`all_tenants_required`) |

## 10. Install and enable

`node strut add search [--engine meilisearch|typesense|database]` (also `install:search`, which the package contributes as a command). It writes `config/search.ts`, registers it in `config/index.ts`, adds `SearchServiceProvider` and the `.env` keys. Without `--engine` it picks `meilisearch` only if `MEILISEARCH_HOST` is already set, otherwise `database`. For Meilisearch also run `npm install meilisearch`.

## 11. Decisions and references

- [Integration map](../../17-integration-map.md): domain events and container tokens.
- [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md) (RLS), [ADR-0008](../../adr/0008-policy-predicates-two-valued-semantics.md) (NULL-safe filters).
- [RFC-0003](../../rfcs/0003-errors-and-messages.md): stable error codes and catalog.
- **Code and comment differ:** `errors.ts` says the HTTP layer maps `status` to a problem response. `SearchError` is not a framework `StrutvaneError`, and the provider registers no codes with the framework's error registry, so the framework's `toProblem` would treat an uncaught one as `500 internal_error`. Catch it in your route and map `status` if you want 400 or 503.
