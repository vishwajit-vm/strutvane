# Framework: Low-Level Design, part 2: data layer

> **Package:** `@strutvane/framework` · **Version read:** 0.5.8 · **Code read from:** the framework snapshot (`fix/0.5.8-cli-errors-v2`, the merged `main`)
> **Laravel equivalent:** Eloquent, the query builder, the migrator and the schema builder · **Status:** merged, waiting for npm approval
> **Read with:** [HLD](HLD.md) · [LLD part 1: application core](LLD.md) · [LLD part 3: background work](LLD-background.md) · [architecture index](../README.md)

This part covers how data moves: configuration, connections, drivers, transactions, tenancy, the ORM, the migration pipeline, and the CRUD resource layer that sits on top. All paths are relative to the framework's `src/`.

**The most important fact to know first.** The code holds **two data stacks**, and a project uses one of them:

| | Migration-first ("v2", what new apps use) | Model-first ("v1", still shipped) |
|---|---|---|
| Source of truth | `database/migrations/*.ts` (`migration({ up, down })`) | `app/models/*.model.ts` (`defineModel` and `field.*`) |
| Model class | `class Post extends Model('posts')` (`database/orm/model.ts`) | A frozen definition object |
| Data access | ORM builder (`database/orm/builder.ts`) | Repository (`data/repository.ts`) |
| Schema change | Migrations are **replayed**; SQL is compiled from the recorded operations | Models are **diffed** against the last snapshot (`migrations/planner.ts`, drizzle-kit) |
| Runner | `migrations/runner.ts`, table `migrations` | `migrations/migrator.ts`, table `strutvane_migrations` |
| Chosen by | `runtime/schema-commands.ts` → `isMigrationFirst()` | the fallback |

`runtime/schema-commands.ts` → `dispatchByProject()` sends `node strut migrate`, `migrate:status` and `db:seed` to the right stack. A file named like `2026_11_16_093000_create_posts_table.ts` marks a migration-first project. So "diffing models to SQL" is true only for the model-first stack. In the migration-first stack nothing is diffed: the SQL comes from the migration file you wrote.

```mermaid
flowchart TB
  %% The two data stacks and what they share. Solid arrows are calls.
  subgraph v2 ["Migration-first (new apps)"]
    MIG["database/migrations/*.ts"]:::app
    REPLAY["Replay sandbox<br/>migrations/sandbox.ts"]:::pkg
    RUN["Runner<br/>migrations/runner.ts"]:::pkg
    ORM["ORM: Model + Builder<br/>database/orm"]:::pkg
  end
  subgraph v1 ["Model-first"]
    MODELS["app/models/*.model.ts"]:::app
    PLAN["Planner (diff)<br/>migrations/planner.ts"]:::pkg
    OLD["Migrator<br/>migrations/migrator.ts"]:::pkg
    REPO["Repository<br/>data/repository.ts"]:::pkg
  end
  CONN["Connection<br/>database/db/connection.ts"]:::pkg
  DB[("PostgreSQL, MySQL,<br/>MariaDB, SQLite")]:::ext
  MIG --> REPLAY --> RUN --> CONN
  ORM --> CONN
  MODELS --> PLAN --> OLD --> DB
  MODELS --> REPO --> DB
  CONN --> DB
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A migration-first app's files are replayed into a schema, and the runner sends the compiled SQL through a `Connection`.
2. The ORM uses the same `Connection` at run time, so tenancy, transactions and query events behave the same everywhere.
3. A model-first app plans SQL from its model definitions and talks to the database through the older `Database` interface (`database/types.ts`).

---

## 1. Source layout

```text
database/
  index.ts              # public entry of @strutvane/framework/database (re-exports ORM and db helpers)
  types.ts              # v1 Database / Row / Dialect / TransactionOptions, tenant setting name and id check
  sql.ts                # v1 SQL fragment helpers (frag, ident, join, render)
  connect.ts            # v1 connectDatabase(), pgPoolOptions(), default timeouts
  drivers.ts            # v1 adapters: pgliteDatabase, libsqlDatabase, pgDatabase
  config.ts             # DB_* env -> DatabaseSettings, TLS rules, openDatabase(Lazily), tlsReport
  loopback.ts           # isLoopbackHost()
  connection-errors.ts  # DatabaseConnectionError, secret redaction of driver text
  access-errors.ts      # DatabaseAccessError with the GRANT statement to run
  transient-errors.ts   # isTransientDatabaseError() -> HTTP 503
  runtime-role.ts       # inspects the PostgreSQL role (superuser, BYPASSRLS, table owner)
  db/
    connection.ts       # Connection: run, transaction, savepoints, afterCommit, session, tenant, abort
    driver.ts           # Driver / DriverSession / QueryResult contracts
    pg-driver.ts        # node-postgres pool, cancel, client-check interval
    mysql-driver.ts     # mysql2 pool for MySQL and MariaDB, session settings, KILL QUERY
    sqlite-driver.ts    # node:sqlite, statement cache, one writer through a mutex
    pglite-driver.ts    # PGlite (embedded PostgreSQL)
    lazy-driver.ts      # opens the engine on the first statement
    manager.ts          # default and named connections, db helper, runWithConnections
    cancel.ts           # CancelGate, InFlight, abort bookkeeping
    slots.ts            # ConnectionSlots: a permit per real server connection
    mutex.ts            # tiny async lock
    guard.ts            # statement guard hook (tenancy installs it)
    report.ts           # driver warnings reporter
  orm/
    model.ts            # Model(table) class factory: attributes, save, delete, events, casts
    builder.ts          # Builder: where/search/filter/sort/with/paginate/aggregates
    resource.ts         # list and single-record logic used by the generated REST API
    relations.ts, relation-methods.ts, relation-allow-list.ts, include-cap.ts  # relations and ?include=
    tenancy.ts          # runWithTenant and the tenant-free scope (AsyncLocalStorage)
    tenant-scope.ts     # tenant conditions, scope assertions, raw SQL guard, runWithoutTenant
    casts.ts            # column value <-> model value
    errors.ts           # OrmError family with stable codes
    constraint-errors.ts# driver error -> UniqueViolation / Reference / Value violation
    events.ts           # post.created and friends
    abort.ts            # withSignal / timeout and QueryAbortedError
    aggregates.ts, aggregate-spec.ts  # count/sum/avg/min/max and group by
    pagination.ts, keys.ts, slug.ts, suggest.ts, config.ts, runtime.ts, types.ts
  schema/registry.ts    # table state the ORM reads at run time (from .strutvane/schema.json)
  sql/                  # ast.ts, compile.ts, fragment.ts (sql tag), grammar.ts (per-engine differences)
  seeding/              # seeder.ts, factory.ts, faker.ts, run.ts, ledger.ts (seeders table), errors.ts
schema/
  migration.ts          # migration({up,down}) and the recorder behind `schema`
  blueprint.ts          # the `t` table builder
  method-guard.ts       # friendly error for unknown builder methods
  operations.ts         # SchemaOperation and ReplayedStep types
  apply.ts              # folds operations into a SchemaState, validating each
  replay.ts             # discover, load, replay
  columns.ts            # ColumnKind, ColumnDef, TableState, SchemaState
  compile.ts            # v1: model definitions -> Drizzle tables for diffing
  snapshot.ts           # .strutvane/schema.json writer and strict parser
  internal-tables.ts    # tables that never get an automatic API or UI
  errors.ts             # SchemaError codes
  ddl/ddl.ts            # operations -> SQL per engine
  ddl/dialect.ts        # identifier quoting and literals
  generate/             # artifacts, types, metadata, model-options, relation-ast, semantics
migrations/
  runner.ts             # v2 migrate / rollback / reset / refresh / fresh / status
  runner-sql.ts         # exec() and the migration lock
  resume-marks.ts       # MySQL/MariaDB resume columns
  statement-effect.ts   # "did this DDL statement already happen?"
  statement-rejection.ts# "did the server definitely refuse it?"
  sandbox.ts            # parent side of the replay sandbox
  replay-worker.ts      # child side, runs under Node's permission model
  replay-protocol.ts    # messages and shared import resolution
  introspect.ts         # live schema and drift report
  rls.ts                # tenant policies and the tenancy audit
  planner.ts, migrator.ts, files.ts  # the model-first stack
  migration-error.ts    # MigrationError codes
query/
  bind.ts               # QueryFilter (contracts) -> BoundFilter, with actor values
  compile-sql.ts, compile.ts   # BoundFilter -> NULL-safe SQL
  evaluate.ts           # the same filter in memory
  fields.ts, table-fields.ts   # which fields a filter may name
  sort.ts               # sort keys and keyset cursors (v1)
model/
  define-model.ts, field.ts    # v1 model DSL
  schemas.ts, registry.ts, naming.ts, policy-schema.ts, sensitive-keys.ts
data/
  repository.ts         # v1 create/find/update/delete/list with tenancy and policy filters
  values.ts             # canonical decimal, date, uuid and per-dialect encode/decode
```

**Resources** (the CRUD layer) live outside these folders, and part 1 owns the HTTP side: `http/app/resource-controller.ts`, `http/app/resource-model.ts`, `runtime/resource-generation.ts` (writes `routes/resources.gen.ts`), `database/orm/resource.ts` (the query half) and `http/resource-routes.ts` (the model-first routes).

---

## 2. Public API

### 2.1 `@strutvane/framework/database`

| Export | What it does |
|---|---|
| `Model(table, options?)` | Returns a base class for one table |
| `db`, `transaction(fn)`, `afterCommit(cb)` | Helpers over the default connection (`database/db/manager.ts`) |
| `useConnection`, `forgetConnection`, `runWithConnection(s)`, `connectionNamed` | Connection resolution |
| `runWithTenant(id, fn)`, `currentTenant()`, `runWithoutTenant(reason, fn)`, `unsafeRaw(reason, sql)` | Tenancy |
| `sql` | Tagged template: every `${value}` becomes a parameter, `sql.id(name)` an identifier |
| `databaseSettings`, `openDatabase`, `openDatabaseLazily`, `migrationSettings`, `describeDatabase`, `tlsReport` | Configuration and opening |
| `inspectRuntimeRole`, `runtimeRoleReasons` | PostgreSQL role check |
| `Factory`, `defineFactory`, `createFaker`, `runSeeders`, `SeederError` | Seeding |
| `runMigrations`, `rollbackMigrations`, `resetMigrations`, `refreshMigrations`, `freshMigrations`, `schemaMigrationStatus`, `MIGRATIONS_TABLE`, `DEFAULT_LOCK_TIMEOUT_MS` | v2 runner |
| `replayInSandbox`, `SandboxError` | Replay |
| `introspectDatabase`, `schemaDrift` | Drift |
| `MigrationError`, `SchemaError` | Errors |

### 2.2 `@strutvane/framework/schema`

`migration(definition)` and the types `Migration`, `SchemaBuilder`, `Blueprint`, `ColumnBuilder`, `TableState`, `SchemaState`, `ColumnDef`, `IndexDef`, `ForeignKeyDef`, `ReferentialAction`, `SchemaOperation`.

The `schema` object passed to `up()` and `down()`:

| Method | Effect recorded |
|---|---|
| `create(table, t => …, options?)` | New table. `{ global: true }` = shared by all tenants; `{ internal: true }` = no API or UI |
| `table(table, t => …)` | Alter |
| `drop(table)`, `dropIfExists(table)` | Remove |
| `rename(from, to)` | Rename |
| `hasTable`, `hasColumn` | Answered from the recorded history, with no database |

The `t` builder (`schema/blueprint.ts`):

| Group | Methods |
|---|---|
| Keys | `id`, `uuid`, `tenant(name = 'tenant_id')`, `foreignId`, `foreignUuid` |
| Scalars | `integer`, `bigInteger`, `string(name, length = 255)`, `text`, `mediumText`, `longText`, `slug`, `decimal(name, 8, 2)`, `double`, `boolean`, `date`, `timestamp`, `json`, `enum` |
| Conveniences | `timestamps()`, `softDeletes()` |
| Modifiers | `nullable()`, `default()`, `unique()`, `index()`, `comment()`, `hidden()`, `secret()`, `primary()`, `from()` (slug source), `constrained()`, `cascadeOnDelete()`, `nullOnDelete()`, `restrictOnDelete()` |
| Alter | `renameColumn`, `dropColumn`, `dropConstrainedForeignId`, `dropTimestamps`, `dropSoftDeletes`, `unique(cols, name?)`, `index` |

An unknown method (for example `t.increments`) is turned into a `SchemaError` `unknown_method` with a suggestion (`schema/method-guard.ts`).

### 2.3 Root exports used by model-first apps

`defineModel`, `field`, `createModelRegistry`, `createRepository` (through the HTTP layer), `planMigration`, `migrate` (from `migrator.ts`), `modelSchemas`, `policySchema`.

### 2.4 Commands

| Command | Stack | Does |
|---|---|---|
| `node strut migrate [--pretend --step --isolated --seed --force --database --replay-timeout]` | v2 | Apply pending migrations, regenerate `.strutvane/`, announce resources, check drift |
| `node strut migrate [--name --pretend --allow-destructive --rename --separate]` | v1 | Diff models, write SQL, apply |
| `node strut migrate:status` | both | Ran, pending and drifted |
| `node strut migrate:rollback`, `migrate:reset`, `migrate:refresh`, `migrate:fresh` | v2 | Undo or rebuild |
| `node strut db:seed` | both | Run seeders |
| `node strut sync` | v2 | Regenerate `.strutvane/` only |
| `node strut make:migration <name> [--seeder --factory --global --sql --table]` | both | Create a migration (and, for `create_*_table`, its model) |
| `node strut make:model`, `make:resource`, `make:policy`, `make:factory`, `make:seeder` | both | Generators |

---

## 3. Module by module

### 3.1 Configuration (`database/config.ts`)

`databaseSettings(env, root, keys?)` reads `DB_*` (or `DB_<NAME>_*` for an extra connection) and collects **every** problem before throwing one `EnvValidationError`, so a developer fixes them in one pass. Secrets are never echoed.

```mermaid
classDiagram
  %% Settings, connection and driver: who holds what.
  class DatabaseSettings {
    +connection DatabaseConnectionName
    +host string
    +port number
    +database string
    +sslMode DatabaseSslMode
    +migration DatabaseMigrationCredentials
    +queryCancel boolean
  }
  class Connection {
    +grammar Grammar
    +run(fragment, options) Promise~QueryResult~
    +transaction(fn, options) Promise
    +afterCommit(callback, options) Promise~void~
    +session(fn) Promise
    +onQuery(listener) Function
    +close() Promise~void~
  }
  class Driver {
    <<interface>>
    +acquire(options) Promise~DriverSession~
    +close() Promise~void~
  }
  class DriverSession {
    <<interface>>
    +run(sql, params, options) Promise~QueryResult~
    +release(broken) void
  }
  class DatabaseManager {
    +connection(name) Connection
    +settings(name) DatabaseSettings
    +close() Promise~void~
  }
  DatabaseSettings ..> Connection : opens
  Connection --> Driver : uses
  Driver ..> DriverSession : hands out
  DatabaseManager o-- Connection
```

1. `DatabaseSettings` is plain data. `openDatabase` and `openDatabaseLazily` turn it into a `Connection`.
2. A `Connection` owns transaction and tenancy rules; a `Driver` only hands out sessions and runs SQL.
3. `foundation/database-connections.ts` → `DatabaseManager` holds the default and named connections of one app. A name that was never declared is refused (`unknown_connection`), so a typo never writes to the default database.

Engine names accepted in `DB_CONNECTION`: `mysql` (default), `mariadb`, `pgsql` / `postgres` / `postgresql`, `sqlite`. Default ports 3306 and 5432. The default SQLite file is `database/database.sqlite`.

**TLS rules** (`tlsMode()`):

| Server | Environment | Rule |
|---|---|---|
| Loopback host or socket | any | Keep the configured mode |
| Remote | not production | Keep it, except `prefer` becomes `require` |
| Remote | production, or `APP_ENV` unset | Default `verify-full`; `disable` and `prefer` are refused unless `DB_UNSAFE_NO_TLS=true` |

`splitUrlTls()` removes `sslmode` / `ssl` from a URL, so a URL can never quietly turn TLS off. It also decides "local" from every endpoint the driver could use, including `host=` and `socketPath=` parameters.

**Migration credentials** (`migrationSettings()`): `DB_MIGRATION_URL`, or `DB_MIGRATION_USERNAME` + `DB_MIGRATION_PASSWORD`. Why: whoever owns a table can turn its row-level security off, so the runtime role must own nothing (ADR-0007 rule 4).

**Test database:** `foundation/database.ts` → `databaseEnv()` applies `config/database.ts` `test_database` or `DB_TEST_DATABASE` under the testing environment, and the database commands use the same switch, so app and CLI agree.

### 3.2 Drivers and pools

| Driver | Library | Pool | Notes |
|---|---|---|---|
| `pgDriver` | `pg` (optional peer) | `max` 10, idle 30 s | `statement_timeout` 5 s, connect timeout 5 s, client query timeout = statement + 2 s. A client that emits `error` is destroyed |
| `mysqlDriver` | `mysql2` (peer) | mysql2 pool plus `ConnectionSlots` | `timezone: 'Z'`, `DATE` as string, big numbers as strings, strict `sql_mode`, UTC, utf8mb4 on every new connection |
| `sqliteDriver` | built-in `node:sqlite` | one writer behind a `Mutex` | 256 cached prepared statements, registers `sv_lower` for Unicode search |
| `pgliteDriver` | `@electric-sql/pglite` | in process | Embedded PostgreSQL |
| `lazyDriver` | wraps any | none until first use | Opens once, however many statements race; a failed open can be retried |

Migration connections (`openDatabase(..., { forMigrations })`) use one connection, no statement timeout, and on PostgreSQL a `lock_timeout` (default 10 s), so a schema change waiting behind live traffic fails fast instead of queueing every request.

**MySQL and MariaDB under `DB_CONNECTION=mysql`:** the lazy connection uses the grammar without `RETURNING`, which every version supports. An insert then reads its row back by key.

**Runtime-role guard** (`foundation/database-safety.ts` → `runtimeRoleGuard`): on PostgreSQL, the first open reads the role. In production a superuser, `BYPASSRLS` or table-owning role stops the boot with `privileged_database_role`, unless `DB_UNSAFE_PRIVILEGED_ROLE=true`. Elsewhere it warns.

### 3.3 `Connection` (`database/db/connection.ts`)

State is carried by two `AsyncLocalStorage` instances: the open transaction and a pinned session. That is why `Post.create()` inside `transaction()` joins it, while a parallel request never does.

| Method | Behaviour |
|---|---|
| `run()` | Guards the statement (tenancy), renders it, honours `signal`, uses the current transaction, or on PostgreSQL wraps a tenant statement in its own short transaction |
| `transaction()` | `BEGIN` … `COMMIT`; any throw rolls back. Nested call = `SAVEPOINT sv_<depth>` |
| `afterCommit()` | Outside a transaction: runs now. Inside: queued, run after the outermost `COMMIT` and after the connection is back in the pool |
| `session()` | Pins one connection without a transaction (needed for advisory locks) |
| `onQuery()` | Listener for `{ sql, params, durationMs }` |

Rules that keep it safe:

- Two nested transactions at once on one connection are refused (savepoints are a stack).
- A statement issued after the transaction ended is refused, never run in autocommit mode.
- A second tenant inside one transaction raises `TenantMismatchError`.
- `ROLLBACK TO SAVEPOINT` also undoes `set_config`, so the connection restores its memory of which tenant is set.
- If `ROLLBACK` itself fails, the connection is destroyed, not returned.
- After-commit callbacks keep the async context they were queued in, so they run as the same tenant and request.

### 3.4 Errors and retries

The connection does **not** retry statements. A retried write could run twice. What it does instead:

| Situation | Handling |
|---|---|
| Lost connection, exhausted pool, timeout, deadlock, serialization failure, SQLite busy | `isTransientDatabaseError()` → the HTTP layer answers 503 |
| Unreachable server or refused login (commands) | `DatabaseConnectionError` (`database_unreachable`, `database_login_failed`); passwords are redacted from driver text |
| Valid login without rights | `DatabaseAccessError` `database_permission_denied`, with the `GRANT` statements to run |
| SQLite lock contention in the queue and scheduler stores | Those stores retry with jittered backoff (see [part 3](LLD-background.md)) |
| Abort or `timeout(ms)` | `QueryAbortedError` (`query_aborted` / `query_timed_out`), never retried |

**Cancellation** (RFC-0014 §4): a fired signal is refused before borrowing a connection; while waiting for a pool connection the wait stops; mid-statement the caller is rejected at once and the driver keeps the pool place until the statement ends. Server-side cancel (PostgreSQL CancelRequest, MySQL `KILL QUERY`) is opt-in with `DB_QUERY_CANCEL=true` and capped by `DB_MAX_CANCELS`.

### 3.5 Tenancy

```mermaid
flowchart TB
  %% The layers that keep one tenant from seeing another, outermost first.
  A["HttpKernel: runWithTenant(id)<br/>foundation/application.ts"]:::pkg
  B["ORM adds tenant_id = ?<br/>tenant-scope.ts tenantCondition"]:::pkg
  C["Every SELECT and write is checked<br/>assertSelectScoped, assertWriteScoped"]:::pkg
  D["Raw SQL guard on tenant tables<br/>setStatementGuard"]:::pkg
  E["Connection: set_config app.tenant_id, local<br/>PostgreSQL only"]:::pkg
  F[("Row-level security policies<br/>tenant_isolation RESTRICTIVE")]:::ext
  A --> B --> C --> D --> E --> F
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The application resolves the tenant once per request and wraps the handler in `runWithTenant`. A request with no tenant runs unscoped, so tenant tables then refuse to be queried.
2. The builder adds `<tenant column> = <active tenant>` to every read of a scoped table.
3. Before SQL is compiled, every table reference in the tree (joins, subqueries, `EXISTS`) must have that condition.
4. Hand-written SQL that names a tenant table is refused unless it goes through `unsafeRaw(reason, …)` or `runWithoutTenant(reason, …)`, both reported for audit.
5. On PostgreSQL the connection sets `app.tenant_id` **locally to the transaction**.
6. The database policy is the last wall, and it applies even if application code removed the scope.

`tenantMode(table)` answers `scoped` (has the column), `global` (marked `{ global: true }`, or tenancy off), or `unscopable` (tenancy on, no column and not global: refused). A table built with `t.tenant()` while tenancy is off raises `tenancy_not_configured`. Tenant ids must be UUIDs (`invalid_tenant_id`).

The policies (`migrations/rls.ts` → `enableTenantRls`), applied by the DDL compiler on PostgreSQL only:

```sql
ALTER TABLE "posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "posts" FORCE ROW LEVEL SECURITY;          -- also applies to the owner's queries
CREATE POLICY "tenant_isolation" ON "posts" AS RESTRICTIVE FOR ALL
  USING (...) WITH CHECK (...);                        -- reads NULLIF(current_setting('app.tenant_id', true), '')::uuid
CREATE POLICY "tenant_access" ON "posts" AS PERMISSIVE FOR ALL USING (true) WITH CHECK (true);
```

The recorder also enforces tenant-safe keys (`schema/migration.ts`): unique indexes start with the tenant column, the table gets a unique `(tenant, id)` key, and a foreign key between two tenant tables is composite, so a row cannot point at another tenant's parent. These hold on MySQL, MariaDB and SQLite too, which have no row-level security.

### 3.6 Query builder and SQL

```mermaid
classDiagram
  %% From a fluent query to SQL text and parameters.
  class Builder {
    +where(column, value) Builder
    +whereHas(name, constrain) Builder
    +wherePolicy(filter, options) Builder
    +search(term, columns, exactColumns) Builder
    +filter(column, operator, operand) Builder
    +sort(spec) Builder
    +with(paths) Builder
    +limit(count) Builder
    +offset(count) Builder
    +get() Promise
    +paginate() Promise
    +cursorPaginate() Promise
    +count() Promise~number~
  }
  class SelectAst {
    +table string
    +alias string
    +where List~WhereNode~
    +joins List~JoinNode~
    +orderBy List~OrderNode~
  }
  class Grammar {
    <<interface>>
    +dialect Dialect
    +supportsReturning boolean
    +supportsUpdateReturning boolean
  }
  class SqlFragment {
    +parts
  }
  Builder ..> SelectAst : builds
  SelectAst ..> SqlFragment : compileSelect
  Grammar ..> SqlFragment : renders
```

1. `Builder` collects conditions; `#ast()` wraps the developer's conditions in parentheses before adding scopes, so an `orWhere` cannot escape the tenant condition.
2. `#compile()` runs `assertSelectScoped`, then `compileSelect`, and marks the fragment as checked.
3. The grammar renders placeholders and engine differences. Values are always parameters; names come from the schema snapshot.

| Grammar | `supportsReturning` | `supportsUpdateReturning` |
|---|---|---|
| `mysqlGrammar` | no | no |
| `mariadbGrammar` | yes (not with `DB_CONNECTION=mysql`) | no |
| `postgresGrammar` | yes | yes |
| `sqliteGrammar` | yes | yes |

**Request-driven methods** (`search`, `filter`, `sort`) take names as strings, check them against the schema (`unknown_column`), and limit sizes (`sort_too_long`, `in` list size, search length). `contains` is literal: `%` and `_` are not wildcards.

**Policy filters.** `wherePolicy(filter, { actor })` binds a portable `QueryFilter` from the contracts (`query/bind.ts` → `bindFilter`) and compiles it with two-valued, NULL-safe SQL (ADR-0008): a comparison with NULL is false, `ne` is the exact opposite of `eq`, and a null actor value never matches. `query/evaluate.ts` evaluates the same filter in memory, and property tests keep the two equal (`test/query/equivalence.property.test.ts`).

**Aggregates** (`aggregates.ts`): `count`, `sum`, `avg`, `min`, `max`, group by and time buckets (RFC-0014). Too many groups raises `AggregateTooManyGroupsError`; a count beyond 2^53 raises `AggregateOutOfRangeError`.

### 3.7 `Model` (`database/orm/model.ts`)

`Model(table)` builds a class whose columns come from the schema snapshot. Options cover `fillable`, hidden fields, casts, scopes, global scopes and `connection`.

| Method | Notes |
|---|---|
| `create(input)` / `forceCreate` | `create` accepts only fillable fields, else `MassAssignmentError` |
| `save()` | Insert or update of the dirty columns |
| `delete()` / `forceDelete()` / `restore()` | Soft delete when the table has `deleted_at` |
| `belongsTo`, `hasMany`, `belongsToMany` | Relations, allow-listed for `?include=` |
| `find`, `findOrFail`, `where`, `with`, `paginate` | Delegate to the builder |

Insert (`#insert`): stamp the tenant, create a UUIDv7 id for `uuid` keys, set timestamps, cast values, generate slugs (retrying on a taken slug), assert the row belongs to the active tenant, compile and run. Update (`#update`): write only dirty columns; refuse a changed primary key or tenant column; the `WHERE` holds both `id` and the tenant, so a write can only touch your own row. After either, `#announce` queues the model event with `afterCommit`, so listeners never see rolled-back data. Outside production, loading a relation one row at a time raises `LazyLoadingError` (N+1 guard).

### 3.8 The migration pipeline (v2)

```mermaid
classDiagram
  %% The pieces between a migration file and the database.
  class Migration {
    +up(schema) void
    +down(schema) void
  }
  class SchemaOperation {
    +type string
  }
  class Replay {
    +migrations List~ReplayedStep~
    +state SchemaState
  }
  class ReplayedStep {
    +name string
    +before SchemaState
    +up List~SchemaOperation~
    +down List~SchemaOperation~
    +after SchemaState
  }
  class RanMigration {
    +migration string
    +batch number
    +checksum string
    +progress number
    +undoProgress number
  }
  Migration ..> SchemaOperation : records
  Replay *-- ReplayedStep
  ReplayedStep o-- SchemaOperation
  ReplayedStep ..> RanMigration : recorded as
```

1. Running `up()` against the recorder writes down operations. Nothing touches a database.
2. `schema/apply.ts` folds operations into a `SchemaState` and refuses impossible changes early (unknown table, a required column without default on an existing table, a missing foreign key target).
3. `migrationChecksum(step)` hashes the canonical `up` and `down` operations, so an edited migration is noticed.

**The replay sandbox.** Replaying a migration executes its code, also right after a `git pull`. So `migrations/sandbox.ts`:

1. checks every file is a real file inside the folder, with no `package.json` or `node_modules`;
2. parses each file (`oxc-parser`) and allows imports only of `@strutvane/framework/schema` and relative `.ts` files in the folder;
3. starts a child with `node --permission`, read access only to the folder and the framework, frozen intrinsics, no code from strings, a scrubbed environment and a timeout (default 10 s, `DB_MIGRATION_REPLAY_TIMEOUT`);
4. accepts back only well-formed operations (`schema/snapshot.ts` → `parseOperations`).

**Generated artifacts** (`schema/generate/artifacts.ts` → `buildArtifacts`), written atomically:

| File | Content |
|---|---|
| `.strutvane/types/models.d.ts` | `Post`, `NewPost`, `PostPatch`, `PostJson` per table |
| `.strutvane/resources.json` | Fields, search, sort, filters, relations for the API and UI |
| `.strutvane/schema.json` | The runtime snapshot the ORM loads at boot (strictly parsed) |
| `.strutvane/sql/schema.<engine>.sql`, `migrations.<engine>.sql` | Readable SQL |

Model files are read as syntax trees, never run (`generate/model-options.ts`, `relation-ast.ts`), to learn `fillable` and relations. Hidden and secret columns are never searchable, sortable or filterable.

### 3.9 The runner (`migrations/runner.ts`)

| Function | Behaviour |
|---|---|
| `migrate(connection, replay, options)` | Lock, ensure table, check drift, pre-flight, run pending in a new batch (`--step` gives each its own) |
| `rollback` | Last batch, last `step` migrations, or one `batch` |
| `reset` | All, newest first |
| `refresh` | Reset then migrate |
| `fresh` | Drop every table, then migrate |
| `migrationStatus` | Ran, pending, drift |

**Lock** (`runner-sql.ts` → `migrationLock`), on one pinned connection: PostgreSQL `pg_try_advisory_lock(hashtext('strutvane:migrate:' || database))` polled every 100 ms; MySQL/MariaDB `GET_LOCK`; SQLite already allows one writer. Without `--isolated` a held lock is the error `migration_locked`; with it the command does nothing and says so.

**Atomicity** differs by engine:

| Engine | Unit of atomicity | After a failure |
|---|---|---|
| PostgreSQL, SQLite | One migration: statements and its ledger row in one transaction | Nothing of that migration applied |
| MySQL, MariaDB | One statement (DDL commits itself) | `progress` records how far it got; next run resumes |

SQLite table rebuilds (`ddlTransaction`) switch foreign keys off outside the transaction, run `PRAGMA foreign_key_check` before commit, and switch them on again.

**Resume on MySQL/MariaDB.** A process can die between a statement and its record. `statement-effect.ts` checks `information_schema` to see whether the next statement already took effect. If the server had *refused* that statement (`resume-marks.ts` → `rejected_at`) but the object exists, the runner will not adopt it (`migration_interrupted`). It never guesses.

### 3.10 Model-first pieces

- `defineModel(name, fields, options)` (`model/define-model.ts`) returns frozen data: fields, relations, `timestamps`, `softDeletes`, `tenant`, `audit`, table and labels.
- `field.*` kinds: `string`, `text`, `email`, `url`, `uuid`, `integer`, `bigInteger`, `decimal`, `float`, `boolean`, `enum`, `date`, `datetime`, `json`, `belongsTo`, `hasMany`; modifiers such as `unique`, `default`, `min`, `max`, `regex`, `searchable`, `filterable`, `sortable`, `hidden`, `readOnly`, `writeOnce`, `sensitive`.
- `planMigration` (`migrations/planner.ts`): resolve rename candidates (never guessed: `--rename` or `--separate`), classify destructive changes (blocked without `--allow-destructive`), let drizzle-kit diff only prompt-free inputs, add tenant RLS statements.
- `createRepository` (`data/repository.ts`): every statement of a tenant model carries the tenant and runs with it set; references must be visible rows of the same tenant; the policy filter applies to reads and writes; a written row must still match the check or the transaction rolls back (`PolicyViolationError`, 403).
- `data/values.ts`: canonical decimals, big integers, dates, datetimes and UUIDs, so both engines store and compare the same text.

---

## 4. Flows in detail

### 4.1 CRUD list with filters and a policy filter

```mermaid
sequenceDiagram
  %% GET /api/posts?search=hello&filter[status][eq]=draft&sort=-created_at&page[size]=20
  autonumber
  participant C as Client
  participant K as Application
  participant R as ResourceController
  participant Q as listForRequest
  participant B as Builder
  participant X as Connection
  participant D as Database
  C->>K: GET /api/posts with query string
  K->>K: auth stages, then runWithTenant
  K->>R: index(ctx)
  R->>R: resolvedPolicy() and authorize viewAny
  R->>R: readAccess(ctx, policy) for includes and fields
  R->>R: scopeConstraints(policy, user) and indexConstraints(ctx)
  R->>Q: model.paginate(query, constraints, access)
  Q->>B: applyFilter, applySearch, applySort
  alt any invalid parameter
    Q-->>C: 422 validation_failed listing every problem
  end
  Q->>B: applyConstraint for each policy constraint
  Q->>B: limit(size + 1), offset, get()
  B->>B: scope conditions, then assertSelectScoped
  B->>X: run(fragment, tenantId)
  opt PostgreSQL tenant statement
    X->>D: BEGIN and set_config app.tenant_id
  end
  X->>D: SELECT with parameters
  D-->>X: rows
  X-->>B: rows (COMMIT when it opened a transaction)
  B-->>Q: hydrated models
  Q->>Q: hasMore from the extra row, conceal includes
  Q-->>R: page data and meta
  R->>R: allows view, row by row
  R-->>C: 200 with data and meta
```

1. The kernel authenticates and wraps the request in the tenant scope (steps 1 to 2).
2. `index` picks the policy: the controller's own, then `app/policies`, then the generated fallback, else deny all. `viewAny` must pass (steps 3 to 4).
3. Includes are authorised before any row is read: each related resource needs its own `viewAny` and applies its own scope (step 5).
4. The policy's list scope becomes constraints: `'all'` adds nothing, `'none'` adds a condition no row meets (step 6).
5. `listForRequest` parses the query. Unknown or repeated parameters, fields that are not allowed, bad page sizes and pages deeper than 10,000 rows are collected and reported together (steps 7 to 9). Search words are AND-ed; each word is OR-ed across searchable columns.
6. Constraints are AND-ed on, so a client filter can only narrow them (step 10).
7. One row more than the page size is fetched to know `hasMore`. `page[total]=true` adds a count first (step 11).
8. The builder adds tenant, soft-delete and global scopes, checks the tree, and runs (steps 12 to 18).
9. As a second check, `view` is applied to each row. If one is dropped, totals are removed from `meta` so they cannot reveal hidden rows (steps 19 to 22).

### 4.2 Create inside a transaction

```mermaid
sequenceDiagram
  %% POST /api/posts handled by ResourceController.store()
  autonumber
  participant R as ResourceController
  participant M as Model
  participant X as Connection
  participant D as Database
  participant L as Listeners
  R->>R: authorize create, then validate the body
  R->>R: massAssignable, assertReferencesVisible, prepareForStore
  R->>R: assertPivotParentsUpdatable, assertLinkIsNew, assertUnique
  R->>M: model.transaction(fn)
  M->>X: transaction()
  X->>D: BEGIN
  R->>M: createFromValidated(values)
  M->>M: applyTenant, uuid, timestamps, casts, slugs
  M->>X: run INSERT with tenantId
  X->>D: set_config app.tenant_id once
  X->>D: INSERT
  D-->>M: new row (RETURNING or read back by key)
  M->>X: afterCommit(dispatch post.created)
  R->>R: assertStillReachable(view)
  alt check fails
    X->>D: ROLLBACK
    Note over X,L: queued event is dropped
  else check passes
    X->>D: COMMIT
    X->>L: run after-commit callbacks
  end
  R-->>R: 201 with Location header
```

1. Nothing is written until authorization, validation, mass-assignment, reference visibility and uniqueness pass (steps 1 to 3). A required `user_id` or `owner_id` to `users` that the client may not send is set to the signed-in user.
2. `model.transaction` opens `BEGIN` (steps 4 to 6).
3. The model prepares the row and inserts it; a unique or foreign key failure becomes a named violation error, then a 422 (steps 7 to 12).
4. The event is queued, not sent (step 13).
5. The new row must still be visible under the policy, else everything rolls back and the event is dropped (steps 14 to 15).
6. After `COMMIT` and after the connection is released, listeners run (steps 16 to 18).

`update` follows the same shape with `visible()` first (an invisible record answers 404), `authorize update`, then `assertStillReachable(['view', 'update'])`, so an update cannot move a row out of the caller's reach. `destroy` maps a still-referenced row to 409 `record_in_use`.

### 4.3 `node strut migrate`

```mermaid
sequenceDiagram
  %% The v2 command from typing it to the drift report.
  autonumber
  participant U as Developer
  participant S as schemaCommands
  participant W as ReplayChild
  participant L as migrationLock
  participant N as Runner
  participant D as Database
  U->>S: node strut migrate
  S->>S: requireForce in production
  S->>S: approveMigrations (files and static gate)
  S->>W: start sandboxed child with manifest
  W-->>S: recorded operations
  S->>S: replayRecorded into SchemaState
  S->>D: open migration connection (DB_MIGRATION credentials)
  S->>N: migrationStatus and checkTenancy
  S->>L: migrate(connection, replay)
  L->>D: advisory lock or GET_LOCK
  N->>D: ensure migrations table, read ran rows
  N->>N: drift check, lint, assertSafeOnData
  loop each pending migration
    N->>D: statements from upSql
    N->>D: insert or update ledger row
  end
  L->>D: release lock
  S->>S: fillModels and syncArtifacts
  S->>S: announceResources (routes/resources.gen.ts)
  S->>D: introspect and schemaDrift
  opt new seeders in development, or --seed
    S->>D: run seeders
  end
  S-->>U: result and drift warnings
```

1. In production the command needs `--force` (steps 1 to 2). `--pretend` prints SQL and changes nothing.
2. Migrations are gated and replayed in the sandbox (steps 3 to 6).
3. A separate connection opens with the owner credentials (step 7).
4. In a teams app, a pending migration that would leave a modelled table without the tenant column stops the run before any SQL (step 8).
5. The runner takes the lock, checks for edited or missing migrations (`migration_changed`, `migration_file_missing`) and refuses a required column without default on a table with rows (steps 9 to 12; the lock is released at step 15).
6. Each migration runs and is recorded (steps 13 to 14).
7. Models get `fillable` and relations, `.strutvane/` is regenerated, resource routes are written (a hand-edited `resources.gen.ts` is never overwritten), and the live schema is compared (steps 16 to 20).

### 4.4 `node strut make:migration`

```mermaid
sequenceDiagram
  %% Creating a migration (no database is involved).
  autonumber
  participant U as Developer
  participant C as makeMigration
  participant F as Files
  U->>C: node strut make:migration create_posts_table --seeder
  C->>C: check the name, is the project migration-first
  alt migration-first
    C->>C: read config tenancy
    C->>C: migrationFirstFiles(name, time, options)
    alt a migration already creates the table
      C-->>U: error migration_exists
    else
      C->>F: write timestamped migration, model, seeder, factory
      C->>F: register seeder in database.seeder.ts
    end
  else model-first or --sql
    C->>F: write a hand-written stub
  end
  C-->>U: next step is node strut migrate
```

1. The name decides the shape: `create_x_table` makes a table and `app/models/x.ts`; `add_y_to_x_table` alters; anything else is blank (steps 1 to 3).
2. In a teams app `create_*_table` gets `t.tenant()`, or `{ global: true }` with `--global`.
3. A second "create" for the same table is refused because every later `migrate` would fail (step 5).
4. `node strut migrate` in the **model-first** stack instead writes the SQL file itself from the model diff (section 3.10).

### 4.5 RLS tenant setting per request

```mermaid
sequenceDiagram
  %% One tenant request on PostgreSQL, outside and inside a transaction.
  autonumber
  participant K as Application
  participant B as Builder
  participant X as Connection
  participant P as PostgreSQL
  K->>K: leaveTenantFreeScope, then runWithTenant(tenantId)
  K->>B: handler queries Post
  B->>X: run(fragment, tenantId)
  X->>X: guardStatement
  X->>P: BEGIN
  X->>P: SELECT set_config('app.tenant_id', $1, true)
  X->>P: the statement
  P->>P: tenant_isolation policy filters rows
  P-->>X: rows
  X->>P: COMMIT
  Note over X,P: the setting ends with the transaction
  X-->>B: rows
```

1. A request never inherits a command's tenant-free scope (step 1).
2. The builder passes the tenant only for scoped tables (steps 2 to 3).
3. Outside a transaction the statement gets its own short one; inside one, `#applyTenant` sets the value once and refuses a second tenant (steps 4 to 7).
4. Because the setting is transaction-local, a pooled connection cannot carry it into the next request (steps 8 to 11).
5. MySQL, MariaDB and SQLite skip steps 5, 6 and 10: there the ORM scope and composite keys do the work.

---

## 5. Types and schemas

### 5.1 Framework ledger tables (database layer)

```mermaid
erDiagram
  %% Ledger tables written by the runner and the seeders. No foreign keys between them.
  MIGRATIONS {
    int id PK
    varchar migration UK "file name without extension"
    int batch
    varchar checksum "SHA of recorded operations"
    int progress "null when complete"
    int undo_progress "null unless rolling back"
    int rejected_at "MySQL and MariaDB only"
    varchar statements_checksum "MySQL and MariaDB only"
  }
  SEEDERS {
    varchar seeder PK
    varchar ran_at "ISO time"
  }
  STRUTVANE_MIGRATIONS {
    text name PK "model-first stack"
    text checksum
    int batch
    text applied_at
  }
```

1. `migrations` is Laravel's name. A table named `migrations` or `seeders` in your own migrations is refused (`reserved_table`).
2. `progress` is used where DDL cannot be rolled back.
3. `strutvane_migrations` belongs to the model-first migrator only.

There is **no migration lock table**: locks are advisory locks. The queue, cache, scheduler and notification tables are in [part 3](LLD-background.md). Session and identity tables belong to [auth](../auth/HLD.md). All of these are on the internal list (`schema/internal-tables.ts`), so they never get an automatic API or screen; configured names are added by `foundation/framework-tables.ts`.

### 5.2 A generated app table, as the ORM sees it

```mermaid
erDiagram
  %% Example of what t.id, t.tenant, t.foreignId, timestamps and softDeletes produce.
  TEAMS {
    uuid id PK
  }
  CUSTOMERS {
    uuid id PK
    uuid tenant_id FK
  }
  ORDERS {
    int id PK
    uuid tenant_id FK
    uuid customer_id FK
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  TEAMS ||--o{ CUSTOMERS : "owns"
  CUSTOMERS ||--o{ ORDERS : "has"
```

1. The foreign key from `orders` to `customers` is composite (`tenant_id`, `customer_id`), so it cannot cross tenants.
2. `deleted_at` turns deletes into soft deletes; `created_at` and `updated_at` are managed by the framework and not fillable.

### 5.3 Column kinds

`id`, `integer`, `bigInteger`, `string`, `text`, `slug`, `uuid`, `decimal`, `double`, `boolean`, `enum`, `date`, `timestamp`, `json`, `foreignId`. The list is closed on purpose: each kind maps to one TypeScript type, one SQL type per engine, one validation rule and one UI widget. Referential actions: `cascade`, `set null`, `restrict`, `no action`.

---

## 6. State machines

### 6.1 A migration

```mermaid
stateDiagram-v2
  %% Life of one migration file, as the runner records it.
  [*] --> Pending
  Pending --> Running : migrate takes the lock
  Running --> Ran : statements and ledger row done
  Running --> Pending : failed on PostgreSQL or SQLite (rolled back)
  Running --> Partial : failed or killed on MySQL or MariaDB
  Partial --> Running : migrate resumes
  Ran --> RollingBack : migrate rollback
  RollingBack --> Pending : down complete, row deleted
  RollingBack --> Ran : PostgreSQL or SQLite failure
  RollingBack --> HalfUndone : MySQL or MariaDB failure
  HalfUndone --> RollingBack : rollback resumes
  Ran --> Drifted : file edited or removed
  Drifted --> Ran : file restored
```

1. `Partial` means `progress` is not null. `HalfUndone` means `undo_progress` is not null; `migrate` refuses until the rollback finishes (`migration_partial`).
2. `Drifted` stops `migrate`: history is never rewritten silently.

### 6.2 A transaction

```mermaid
stateDiagram-v2
  %% One Connection.transaction(), including nested savepoints.
  [*] --> Acquiring
  Acquiring --> Open : BEGIN
  Acquiring --> [*] : signal fired while waiting
  Open --> Savepoint : nested transaction
  Savepoint --> Open : RELEASE on success
  Savepoint --> Open : ROLLBACK TO on throw
  Open --> Committing : work resolved
  Open --> RollingBack : work threw
  Open --> Cancelled : statement aborted
  Cancelled --> RollingBack : COMMIT refused
  Committing --> AfterCommit : connection released
  RollingBack --> Released : rollback hooks run
  AfterCommit --> Released
  Released --> [*]
```

1. `Cancelled` is sticky: later statements and `COMMIT` are refused, and if the statement may still be running the connection is destroyed instead of sending `ROLLBACK`.
2. A failing after-commit callback makes `transaction()` reject, but the data stays committed, so callbacks must be safe to retry.

---

## 7. Errors

**ORM** (`database/orm/errors.ts`, `constraint-errors.ts`, `abort.ts`), with the HTTP mapping from `http/errors.ts`:

| Error / code | HTTP | Meaning |
|---|---|---|
| `model_not_found` | 404 | No row, soft-deleted, or another tenant's (never 403) |
| `mass_assignment` | 422 | Field not fillable, unknown or framework-managed |
| `invalid_value` (`CastError`) | 422 | Value does not fit the column |
| `unique_violation` | 422 (one field or combination) or 409 `conflict` | Duplicate |
| Reference violation, row missing | 422 `not_found` on the key | Parent does not exist |
| Reference violation, in use | 409 `record_in_use` | Children still point at it |
| Value violation | 422 | CHECK, range, length |
| `tenant_required` | 403 | Tenant table used with no tenant |
| `tenant_mismatch`, `tenant_scope_missing` | 500 | A bug in application code |
| `invalid_tenant_id` | 400 | Not a UUID |
| `unknown_column` and other request-shaped usage codes | 400 `bad_request` | Bad page, cursor, sort, filter, too many `in` values |
| `unknown_relation`, `invalid_relation_path`, `invalid_select`, `invalid_scopes`, `not_a_model`, `invalid_aggregate`, `invalid_page`, `sort_too_long`, `lazy_loading`, `aggregate_format` | mostly 500 | Developer mistakes, message says the fix |
| `aggregate_too_many_groups` | 422 | Over the group limit |
| `aggregate_out_of_range` | 500 | Number cannot be exact |
| `query_aborted`, `query_timed_out` | 503 | Signal or `timeout(ms)` |

The problem sent to a client never carries the ORM's message, because it can name real columns.

**Schema** (`schema/errors.ts`): `invalid_identifier`, `table_exists`, `unknown_table`, `column_exists`, `unknown_column`, `index_exists`, `unknown_index`, `invalid_column`, `invalid_default`, `invalid_foreign_key`, `invalid_slug_source`, `not_allowed_in_create`, `invalid_migration`, `duplicate_migration`, `async_migration`, `index_not_portable`, `invalid_tenancy`, `invalid_snapshot`, `unknown_method`, `migration_error`.

**Sandbox** (`migrations/sandbox.ts`): `migration_symlink`, `migration_outside_folder`, `migration_forbidden_import`, `migration_forbidden_code`, `migration_forbidden_file`, `migration_syntax`, `replay_timeout`, `replay_failed`.

**Runner** (`migration-error.ts`): `migration_file_missing`, `migration_changed`, `migration_statements_changed`, `migration_partial`, `migration_interrupted`, `migration_failed`, `rollback_failed`, `migration_locked`, `migration_not_portable`, `not_null_without_default`, `reserved_table`.

**Boot and configuration:** `no_connection`, `unknown_connection`, `database_not_configured`, `privileged_database_role`, `invalid_schema_snapshot`, `config_file_unreadable`.

---

## 8. Configuration resolution

Order: `config/database.ts` values override `.env`, key by key (`foundation/database.ts` → `databaseEnv`), then `databaseSettings` validates.

| Key | Default | Meaning |
|---|---|---|
| `DB_CONNECTION` | `mysql` (or from the URL scheme) | Engine |
| `DB_URL` | none | Full URL; its TLS parameters are stripped and re-checked |
| `DB_HOST`, `DB_PORT`, `DB_SOCKET` | `127.0.0.1`, 3306 or 5432 | Where |
| `DB_DATABASE` | `strutvane`, or `database/database.sqlite` | Name or file |
| `DB_USERNAME`, `DB_PASSWORD` | `root` or `postgres` | Login |
| `DB_SSLMODE`, `DB_SSL_CA` | see TLS rules | TLS |
| `DB_UNSAFE_NO_TLS`, `DB_UNSAFE_PRIVILEGED_ROLE` | false | Explicit opt-outs; only `true/1/false/0` accepted |
| `DB_QUERY_CANCEL` | false | Server-side cancel |
| `DB_MAX_CANCELS` | 2 (0 to 64) | Cancel connections per pool |
| `DB_STATEMENT_TIMEOUT_MS` | 5,000 (0 = none, warns) | Server limit |
| `DB_CLIENT_CHECK_INTERVAL_MS` | 1,000 | PostgreSQL 14+ |
| `DB_RELEASE_CEILING_MS` | none | Force-close bound for aborted statements |
| `DB_MIGRATION_URL`, `DB_MIGRATION_USERNAME`, `DB_MIGRATION_PASSWORD` | runtime login | Owner role |
| `DB_MIGRATION_LOCK_TIMEOUT` | 10 s | `250ms`, `30s`, `2min` or ms |
| `DB_MIGRATION_REPLAY_TIMEOUT` | 10 s (1 s to 10 min) | Sandbox |
| `DB_TEST_DATABASE` | none | Used under testing |
| `DB_<NAME>_DRIVER`, `DB_<NAME>_*` | none | Extra connections declared in `config/database.ts` `connections` |

Tenancy comes from `config/tenancy.ts` (`enabled`, `column`, default `tenant_id`), read by `configureTenancy()` at boot and by the schema commands.

---

## 9. Extension points

| Point | How |
|---|---|
| Model behaviour | Casts, scopes, global scopes, `connection` option, relations on the class |
| Extra databases | `config/database.ts` `connections`, then `db.connection('name')` |
| Query observation | `Connection.onQuery` (inspector and observability style tools) |
| Model events | `post.created`, `post.updated`, `post.deleted`, after commit (domain events in the [integration map](../../17-integration-map.md)) |
| Custom API behaviour | Own controller extending `ResourceController` (`indexConstraints`, `prepareForStore`, `prepareForUpdate`, `policy`); your controller replaces the generated one |
| Pre-query hook (model-first) | `resource.beforeQuery` hook can only narrow the policy filter (`http/policy-filter.ts`) |
| Add-on tables | Package migrations, run with the app's (`ctx.packageMigrations`) |
| Token overrides | `DatabaseConnectionToken`, `DatabaseManagerToken` |

---

## 10. Tests

| Area | Where |
|---|---|
| Configuration, errors, safety, lazy driver | `test/database/config.test.ts`, `connection-errors.test.ts`, `access-errors.test.ts`, `connection-safety.test.ts`, `lazy-driver.test.ts` |
| ORM behaviour and types | `test/database/orm/`, `orm-types.test.ts` |
| Schema recorder, DDL, metadata, sandbox | `test/schema/` |
| Runner | `test/migrations/v2/`, `migrator.test.ts`, `planner.test.ts`, `statement-rejection.test.ts` |
| Policy SQL equals in-memory evaluation | `test/query/equivalence.property.test.ts`, `grammar-equivalence.property.test.ts` |
| Model-first repository and RLS | `test/data/repository.test.ts`, `rls.test.ts`, `pg-timeouts.test.ts` |

SQL is tested against real engines, not mocks. Configuration for performance, soak and tripwire runs: `vitest.perf.config.ts`, `vitest.soak.config.ts`, `vitest.tripwire.config.ts`.

---

## 11. Limits and open items

- **Two stacks coexist.** Rollback, `fresh` and resume exist only for migration-first projects. The model-first runner has no rollback.
- **Row-level security is PostgreSQL only.** Other engines rely on the ORM scope and composite keys.
- **MySQL and MariaDB** commit each DDL statement; a failed migration can be partly applied and must resume.
- **No automatic statement retry.** Retrying is the caller's job.
- **Offset pagination** in the resource API is bounded at 10,000 rows deep and 100 per page. Use `cursorPaginate` for more.
- **Doc differences.** The hub and `CLAUDE.md` summary say models are the source of truth with auto-diffed SQL; the code does that only for the model-first stack, and the v2 flow is migration-first ([v2 blueprint](../../18-v2-blueprint.md)). `connectDatabase` (`database/connect.ts`) still throws `NotImplementedError` for MySQL; that is the old v1 path, while the v2 path has a full MySQL driver.

### References

[ADR-0007 tenancy RLS rules](../../adr/0007-tenancy-rls-enforcement-rules.md) · [ADR-0008 two-valued policy semantics](../../adr/0008-policy-predicates-two-valued-semantics.md) · [ADR-0009 rename resolution](../../adr/0009-migration-engine-owns-rename-resolution.md) · [RFC-0007 database connections](../../rfcs/0007-database-connections.md) · [RFC-0009 model relations](../../rfcs/0009-model-relations-in-resources.md) · [RFC-0011 many-to-many in the manifest](../../rfcs/0011-manifest-many-to-many.md) · [RFC-0014 aggregates and abort](../../rfcs/0014-query-aggregates.md) · [framework package spec](../../06-package-framework.md)
