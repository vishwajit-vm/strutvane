# RFC-0014: Query aggregates, group by, time buckets, row selection and AbortSignal
- Status: Accepted (2026-12-12, by the project lead; revised after the architecture review on hub#35, 2026-12-09)
- Created: 2026-12-09
- Affects: framework (ORM query builder, SQL AST and grammars, the driver contract, `Connection` transaction/session state, a scoped-query helper in `auth`, ORM error codes and their HTTP mapping in the RFC-0003 catalog, the type generator). Consumers: `@strutvane/dashboards`, `@strutvane/charts`.
- Source: [strutvane-framework#41](https://github.com/vishwajit-vm/strutvane-framework/issues/41); dashboards RFC "Framework gaps" items 1, 2 and 9 ([strutvane-dashboards#2](https://github.com/vishwajit-vm/strutvane-dashboards/pull/2)); charts engine ([strutvane-charts#2](https://github.com/vishwajit-vm/strutvane-charts/pull/2)); spike 16 findings 1–3 (`spikes/16-charts/README.md` §4).
- Read against: framework `main` at 0.4.1, read 2026-12-09. File references are `packages/framework/src/...`.

## Summary

Add to the query builder:

1. scalar aggregates `sum`, `avg`, `min`, `max` (next to `count()`);
2. a grouped `aggregate({ by, values })` with plain group columns and a dialect-aware `bucket(column, 'hour' | 'day' | 'week' | 'month', { timeZone: 'UTC' })`;
3. `selectRows(...columns)`, which returns plain, typed, read-only rows;
4. `withSignal(signal)` and `timeout(ms)`, so a request time limit **cancels** the query on the server where the driver allows it (`query_aborted`, `query_timed_out`).

Add one helper above `database`, `scopedQuery(Model, { policy, user })`. It returns a builder with the policy's list scope applied and its readable fields bound. It is the canonical way for add-ons to authorize aggregates exactly like the CRUD API.

Everything reuses the builder's single AST path (`#ast()` → `#scopeConditions()` → `#compile()` → `assertSelectScoped`). So the tenant scope, soft deletes, global scopes and row filters apply exactly as they do for `get()`. Exact results are never rounded through a JS `number`. The change is additive.

## Motivation

The builder has only `count()`. So dashboards and charts read every matching row under a `maxRows` cap (default 20,000), aggregate in JavaScript, and refuse larger periods with a 422. They fetch whole rows because there is no column list. When the request time runs out they can only *ignore* the slow query, which keeps running and keeps holding a pooled connection. Both engines say "when the framework gains aggregate push-down, only this file changes". This RFC is that push-down.

## Design

### 1. API (TypeScript)

```ts
// Scalar aggregates: one round trip each, typed from the column.
const paid  = await Invoice.query().where('status', 'paid').sum('amount')   // string | null  ("1250.50")
const avg   = await Invoice.query().avg('amount')                           // string | null  ("312.6250")
const first = await Invoice.query().min('created_at')                       // Date | null

// The canonical authorized path for add-ons and controllers (§3):
const query = await scopedQuery(Invoice, { policy, user })   // listScope applied, readable fields bound
const rows = await query
  .wherePolicy(providerFilter, { actor })                    // optional extra filter (PermissionProvider)
  .filter('created_at', 'gte', from).filter('created_at', 'lt', to)
  .withSignal(request.signal).timeout(5_000)
  .aggregate({
    by: { day: bucket('created_at', 'day', { timeZone: 'UTC' }), status: 'status' },
    values: { total: sum('amount'), invoices: count(), largest: max('amount') },
    orderBy: [['total', 'desc']],       // optional; ties and the default order: every `by` key ascending, NULLs last
    limit: 10,                          // optional top N (≤ maxGroups)
  }, { maxGroups: 5_000 })
// rows: readonly { day: Date; status: 'draft' | 'paid'; total: string | null; invoices: number; largest: string | null }[]

// Ungrouped spec: exactly one row, also on an empty set ({ total: null, n: 0 }).
const [kpi] = await Invoice.query().aggregate({ values: { total: sum('amount'), n: count() } })

// Column list: plain read-only rows, casts applied, no model instances.
const slim = await Invoice.query().selectRows('id', 'amount', 'created_at').latest().limit(50).get()
// slim: readonly Readonly<{ id: number; amount: string; created_at: Date }>[]
```

- `sum`, `avg`, `min`, `max`, `count` and `bucket` are spec constructors exported from `@strutvane/framework/database`. They capture the column as a `const` literal, and `aggregate()` checks it against `ColumnOf<TableOf<TClass>>` and the column's kind (§1.2). A typo or `sum('title')` fails to compile.
- **Names chosen at runtime** (a chart's `?groupBy=`) are narrowed by `Model.column(name: string, options: { readable: ReadonlySet<string> }): ColumnOf<Table>`. `readable` is **required** there. An unknown, hidden or non-readable name throws `unknown_column`, with the same message and hint rules as `#requestColumn`.
- **Paging.** The scalar aggregates follow `count()`: they ignore the builder's `limit`, `offset` and `orderBy` (`withoutPaging`, builder.ts:1263). Laravel's scalar aggregates behave the same in effect, because a single aggregate row isn't limited. `aggregate()` **refuses** a builder that has `limit`, `offset`, `with()`, `withCount()` or `selectRows()` (`invalid_aggregate`), because "limit 10" would be ambiguous between rows and groups. The spec `limit` is the only one, and it must be ≤ `maxGroups`.
- **Why `selectRows` and not `select`.** Eloquent's `select()` returns partial *models*. Returning plain rows under the same name would break Laravel expectations, so this RFC names the plain-row form `selectRows()` and leaves the name `select()` free for Eloquent-style partial models later (open question 6). `selectRows()` refuses hidden columns (plain objects would serialise them) and refuses `with()`/`withCount()` in v1.
- `having` is not in this RFC (open question 2).

#### 1.1 Result types (never lose precision)

| Aggregate | Column kinds | JS type | Normalised form |
|---|---|---|---|
| `count()` / `count(col)` | any (`col`: non-NULL count) | `number` | exact; above `Number.MAX_SAFE_INTEGER` → `aggregate_out_of_range` |
| `sum(col)` | `integer`, `bigInteger`, `decimal` | `string \| null` | canonical decimal text at exactly the column's scale (0 for integers), no exponent |
| `sum(col)` | `double` | `number \| null` | IEEE double; the last bits may differ by engine (summation order) |
| `avg(col)` | `integer`, `bigInteger`, `decimal` | `string \| null` | **computed in JS** from the exact sum and `COUNT(col)` with bigint division: `scale + 4` decimals, half away from zero, identical on every engine |
| `avg(col)` | `double` | `number \| null` | SQL `AVG` |
| `min/max(col)` | `id`, `foreignId`, `integer`, `bigInteger`, `decimal`, `double`, `date`, `timestamp` | the column's row type `\| null` | read through the row-hydration casts (model casts included) |
| group key (column) | `enum`, `boolean`, `string`, `slug`, `uuid`, `integer`, `bigInteger`, `foreignId`, `decimal`, `date` | the column's row type `\| null` | same casts as rows (booleans `true`/`false` everywhere) |
| group key (`bucket`) | `timestamp` → every unit; `date` → `day`/`week`/`month` | `Date` / `'YYYY-MM-DD'` | the UTC start of the bucket |

Refused with `not_aggregatable`: `text` and `json` as group keys, `double` and a raw `timestamp` as group keys (use `bucket`), and `boolean`, `string` and `json` in `min`/`max`. PostgreSQL has no `min(boolean)`, and text order follows the collation, which differs by engine (MySQL's default `utf8mb4_0900_ai_ci` is case-insensitive). On **SQLite**, exact `sum`/`avg` of a `decimal` column with precision > 15 are also refused (see below).

**Empty set:** `count` → `0`; `sum`/`avg`/`min`/`max` → `null` when no non-NULL value exists (SQL semantics; this differs from Laravel's `sum()`, which returns 0, and callers who want 0 write `?? '0'`). A grouped spec returns `[]`; an ungrouped spec returns one row. Empty buckets are not invented: zero-filling stays with the caller (`bucketKeys` in both consumers).

**Exactness per engine.** The *selected* exact value is cast to text in SQL, so no driver type parser is involved, and the builder parses one strict format (`^-?\d+(\.\d+)?$`; anything else is an internal error, fail closed). **Ordering never uses the text:** `ORDER BY` repeats the numeric expression *before* the cast (§1.3).

| | SQLite (`node:sqlite`) | PostgreSQL (`pg`, PGlite) | MySQL 8.4 / MariaDB (`mysql2`) |
|---|---|---|---|
| decimal storage today | `NUMERIC` affinity, held as REAL, ~15 significant digits (schema/ddl/ddl.ts:373) | `numeric(p,s)` | `DECIMAL(p,s)`; `decimalNumbers: false` |
| numeric sum expression *N* | `SUM(CAST(ROUND(c * 100) AS INTEGER))` for scale 2 (the power of ten is emitted as an **integer literal** computed in JS, `10n ** BigInt(scale)`) | `SUM(c)` | `SUM(c)` |
| selected as | `CAST(N AS TEXT)`; the decimal point is put back in JS | `N::text` | `CAST(N AS CHAR)` |
| overflow | SQLite `SUM()` raises "integer overflow" past int64 → `aggregate_out_of_range` | `numeric`, unbounded | `DECIMAL(65)` |

**The SQLite limit, stated precisely.** The write path bounds only the *integer* digits of a decimal (casts.ts:180, ddl.ts:311 `CHECK (abs(c) < 10^digits)`), while `COLUMN_LIMITS.precision` allows 65 (schema/columns.ts:227). Above about 15 significant digits a SQLite decimal is already approximate when stored, so no SQL can sum it exactly. The scaled-integer sum is exact when `precision ≤ 15`, because then `|v| × 10^s < 10^15 < 2^53` and `ROUND` recovers the exact scaled integer. For `precision > 15` on SQLite, exact `sum`/`avg` throw `not_aggregatable`, and the message says to use PostgreSQL or MySQL or a `double` column. `min`/`max` stay allowed: they return the stored value, approximate as every read of that column already is.

#### 1.2 Type-level column kinds

Today the generated `TableRegistry` only has row shapes, so a `decimal` column is a `string` there and can't be told apart from `text`. The type generator gains an additive `kinds` shape (`TableShapes.kinds: { amount: 'decimal'; … }`) that the spec constraints read. Without it (types generated before this change), any column type-checks and the kind is checked at run time.

#### 1.3 Ordering

- The default order is every `by` key ascending, NULLs last.
- A requested order may name a `by` key, `count`, an exact or double `sum`, or `min`/`max`. It is compiled to the **numeric expression** (`SUM(c)`, the SQLite scaled-integer `SUM`, `MIN(c)`), never to the text cast.
- NULLs sort last on every engine: PostgreSQL gets `NULLS LAST`; MySQL and SQLite get `(x IS NULL), x` (spike 16 finding 3).
- Ties are broken by the `by` keys ascending.
- **Ordering by an exact `avg` is refused in v1** (`invalid_aggregate`). The JS-rounded value can't be reproduced as a SQL sort key on every engine: SQLite would divide floats, and PostgreSQL and MySQL would divide with different precision. To get a top N by average, fetch the groups without `limit` (bounded by `maxGroups`) and sort them in JS. Ordering by a `double` `avg` uses `AVG(c)`.

### 2. Composition with scoping (the invariant)

> **Invariant S.** For every builder state `B` (any mix of `where`, `orWhere`, groups, `wherePolicy`, `filter`, `search`, `whereHas`, the `scopedQuery` constraints, global scopes, `withTrashed`/`onlyTrashed`, tenant scoped or `unsafeWithoutTenancy`, **and relation builders** such as a `belongsToMany` join) and every spec `X`:
> 1. `B.aggregate(X)` compiles with the **identical `WHERE` and `JOIN` trees** as `B.get()`. Both call `#ast(select)`; only `select`, `groupBy`, `orderBy` and `limit` differ.
> 2. `B.aggregate(X)` equals folding `X` in memory over `B.get()` (same rows, same NULL handling, same bucket assignment, same top-N order).
> 3. On PostgreSQL it carries the same `tenantId` run option, so RLS sees the same tenant (`#runOptions()`).

**How it is enforced.** Aggregates add the `SelectItem` kinds `aggregate` and `bucket`, plus a `groupBy` list, to `SelectAst`. There is no new exit to SQL: `#compile()` and `assertSelectScoped` check every aggregate statement exactly as they check reads. `selectRows()` only replaces the `[{ kind: 'all' }]` item. How it is tested: §6.

**Record-reading `view` policies push down through `viewScope`.** `Policy.viewScope` is the SQL form of `view`: `listScope` throws, and boot refuses the resource, when a `view` reads the record without a `viewScope` (auth/gate.ts:76–79). So aggregates through `scopedQuery` trust `viewScope`, exactly as the CRUD API's page **total** already does. *Reviewer note:* the CRUD index additionally re-checks `view` on each returned row as defence in depth (http/app/resource-controller.ts:143). Aggregates can't do that per row, so they follow the total's rule, not the row re-check. Dashboards' open question 4 is answered by this: push down.

### 3. Security

- **The canonical authorization path is `listScope` + `readableFieldsFor`, not `wherePolicy`.** A new `scopedQuery(Model, { policy, user })` lives in `@strutvane/framework/auth`, above `database`; `database` keeps taking no actor or policy, and today nothing under `src/database` imports `src/auth` (checked). It does three things:
  - it resolves `listScope(policy, user)`: `'none'` → a builder that matches nothing, and constraints → ANDed with the same `applyConstraint` logic the CRUD API uses (database/orm/resource.ts:647, exported internally rather than copied);
  - it binds `.readableBy(await readableFieldsFor(policy, user))`;
  - it returns the builder.

  This exports what dashboards had to re-state (its gap 9). `wherePolicy` stays for the PermissionProvider's portable filters, which are ANDed on top.
- **Readable fields.** A builder with `.readableBy(fields)` checks every column the statement *reads as data* (aggregate arguments, group keys, bucket columns, `selectRows` columns, and request-driven `filter`/`sort`/`search` names). A non-readable column is answered with `unknown_column` and the same message as a missing one, so there is no oracle. The **primary key is always readable**, as in `readableMeta` (database/orm/resource.ts:683). `wherePolicy` and `viewScope` columns are exempt, because the policy itself wrote them. **Fail-closed rule:** on the request path, readable fields are required (`Model.column(name, { readable })`, or a builder from `scopedQuery`). Only literal columns written in app code may skip them (Laravel parity: app code is trusted).
- **Hidden columns are refused** in aggregates, group keys, buckets and `selectRows()`, whoever calls: `min(password_hash)` is an oracle with no legitimate use.
- **No raw SQL.** There is no `selectRaw`/`groupByRaw`/`havingRaw`. Column names are checked against the snapshot and quoted. Units and `timeZone` come from closed unions, are checked again at run time and are emitted from a fixed table. Result aliases match `^[a-z][a-z0-9_]{0,62}$`, are unique, and are quoted anyway.
- **Small-group inference** (a group of 1 reveals a row) is a product rule; charts' `minGroupSize` suppression stays in charts.
- **Limits.** `maxGroups` defaults to `configureOrm({ maxAggregateGroups })`, which defaults to 10,000 (range 1–1,000,000). The statement runs with `LIMIT maxGroups + 1`, and getting more back throws `aggregate_too_many_groups`: refused, never truncated. A spec `limit` replaces it, and must not exceed `maxGroups`.
- **Timeouts.** `timeout(ms)` is merged into the signal (`AbortSignal.any([signal, AbortSignal.timeout(ms)])`), so it cancels through §4. On PostgreSQL, a statement that already runs inside a transaction (every tenant read, §4 rule 5) also gets `SET LOCAL statement_timeout = <ms>` as a server-side backstop, at the cost of one statement. The pool's `statement_timeout`/`query_timeout` (database/connect.ts) stay as the outer bound.
- **Threat model (R3).** A threat-model section is written before the code, in the framework's security docs. It covers:
  - aggregate oracles over hidden or unreadable fields;
  - cross-tenant aggregates;
  - group-count exhaustion;
  - abort storms (connection exhaustion through cancel connections);
  - a cancel hitting the wrong statement;
  - identifier injection through aliases and units.

### 4. `AbortSignal`

**API.** `withSignal(signal)` and `timeout(ms)` apply to every terminal call (`get`, `first`, `count`, `sum`…, `aggregate`, `paginate`, `cursorPaginate`) and to the eager-load queries of `with()`. Three additive, optional fields carry the signal:
- `RunOptions.signal` on `Connection.run`;
- `Driver.acquire(options?: { signal })`;
- `DriverSession.run(sql, params, options?: { signal })`.

Third-party drivers that ignore them keep working; they just can't cancel. Taking the request's signal automatically from the request context is a later DX improvement, out of scope here.

**Lifecycle rules (every driver):**

1. Already aborted → throw before acquiring.
2. Aborted while waiting in the pool → `acquire` rejects at once. `pg`'s `Pool.connect()` can't be cancelled, so the driver races it, and a connection that arrives late is released untouched.
3. Aborted while the statement runs → the driver sends a server-side cancel (table below). **Once a cancel was sent, the connection is destroyed (`release(true)`) whatever the outcome**, so a late cancel can't hit the next statement on that backend.
4. The statement finished before the abort → its result is returned; the next call sees the abort.
5. Inside `transaction()` or `session()`: the transaction or pinned state gets a `cancelled` flag. Every later statement on it throws `query_aborted`, **COMMIT is refused** (ROLLBACK is attempted), and the connection is destroyed when the transaction or session ends. Today `transaction()` destroys only when ROLLBACK fails (connection.ts:298), and `session()` releases with `broken` only on connection failures (:329); both change to honour the flag. On PostgreSQL this is the **common** path, because every tenant read already runs in `BEGIN` / `set_config` / `COMMIT` (connection.ts:244).
6. **Never retried.** PostgreSQL `57014` and MariaDB `1969` are "transient" (database/transient-errors.ts). Once the signal fired, they map to the abort error *before* the transient check.
7. **Cancel connections are capped.** Each pool runs at most `pool.maxCancels` concurrent cancel connections (default 2). Past the cap, the driver skips the server-side cancel and destroys the connection: the server statement then runs until the `statement_timeout` backstop. So an abort storm can't exhaust `max_connections`.

| Driver | Server-side cancel | Source / status |
|---|---|---|
| PostgreSQL (`pg`) | **Protocol CancelRequest only** (backend `processID` + `secretKey`). `Client#cancel(target, query)` is called on a *new* `Client` built from the pool's own connection parameters (host or socket, port and TLS settings), and it cancels only when `query === target.activeQuery` (pg client.js:575). The promise form `client.query(sql, params)` hides the `Query` object, so the driver must submit a `Query` instance and keep it to cancel. The statement then fails with `57014`. **No `pg_cancel_backend(pid)` fallback:** under PgBouncer transaction pooling (the ADR-0007 deployment) a backend pid may already serve another client. | `pg` 8.23.1 `lib/client.js` read 2026-12-09: `cancel()`, `processID`, `secretKey` exist but are **not documented public API**. Whether the cancel socket negotiates TLS like the main connection *(unverified)*. That PgBouncer forwards a CancelRequest to the right server connection *(unverified, to be proven by the test in §6)*. |
| PGlite | None (in-process WASM): the abort is checked before and after the statement. | *(unverified whether PGlite exposes an interrupt)* |
| MySQL 8.4 / MariaDB (`mysql2`) | `KILL QUERY <threadId>` on a separate unpooled connection (same credentials), counted against `maxCancels`. The statement fails with errno 1317, and the connection is destroyed (rule 3). Behind a proxy (ProxySQL, a managed proxy) the thread id may not be the server's, so `pool.cancel: false` turns server cancel off and leaves destroy + timeout. | `connection.threadId` exists in `mysql2` 3.24.6 (read 2026-12-09). `KILL QUERY` semantics, errno and proxy behaviour *(unverified)*. |
| SQLite (`node:sqlite`) | **Not possible:** `DatabaseSync` runs synchronously on the event-loop thread, so no abort event fires until the statement ends. Checked before acquiring and before running; a finished result is returned (rule 4). A worker-thread driver with `sqlite3_interrupt` would lift this. | `@types/node` 24.19.2 `sqlite.d.ts` declares no interrupt or progress-handler API (read 2026-12-09). |

**What the caller observes.** These are `OrmError` subclasses with lowercase snake_case codes. Each gets an `ormProblem` branch in http/errors.ts and a catalog message (RFC-0003, D22):

| Code | When | HTTP |
|---|---|---|
| `query_aborted` (`QueryAbortedError`, `cause` = `signal.reason`) | the caller's signal fired | 503 if it escapes a handler (normally the aborting caller handles it) |
| `query_timed_out` (`QueryAbortedError`, `timedOut: true`) | `timeout(ms)` fired | 503 |
| `aggregate_too_many_groups` | more than `maxGroups` groups | 422 (narrow the request) |
| `aggregate_out_of_range` | count past 2^53, SQLite int64 overflow, a MySQL out-of-range error | 500 |
| `not_aggregatable`, `invalid_bucket` (`OrmUsageError`) | wrong kind, or a bad unit for the column; can come from a request | **400**: both are added to `REQUEST_SHAPED_USAGE` (http/errors.ts:149) |
| `invalid_aggregate` (`OrmUsageError`) | conflicting builder state (paging plus `aggregate()`, ordering by an exact `avg`, `limit > maxGroups`) | 500 (developer error) |

### 5. Dialect matrix

The ORM stores timestamps as UTC everywhere: PostgreSQL `timestamptz`; MySQL/MariaDB `DATETIME(3)` with the session pinned to UTC; SQLite ISO-8601 text ending in `Z` (casts.ts `timestampToDatabase`). The framework does **not** pin PostgreSQL's `TimeZone` (database/connect.ts), so no PostgreSQL bucket expression may depend on the session zone. **Weeks start on Monday (ISO 8601).** Keys are emitted as text and parsed into a `Date` (timestamp) or kept as `YYYY-MM-DD` (date). `c` is the quoted, alias-qualified column; `u` is `hour`/`day`/`week`/`month` from a fixed table.

| Unit | SQLite (timestamp or date text) | PostgreSQL `timestamptz` | PostgreSQL `date` | MySQL 8.4 / MariaDB (`DATETIME(3)` or `DATE`) |
|---|---|---|---|---|
| hour | `strftime('%Y-%m-%dT%H:00:00Z', c)` | `to_char(date_trunc('hour', c AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:00:00"Z"')` | refused (`invalid_bucket`) | `DATE_FORMAT(c, '%Y-%m-%dT%H:00:00Z')` |
| day | `strftime('%Y-%m-%d', c)` | `to_char(date_trunc('day', c AT TIME ZONE 'UTC'), 'YYYY-MM-DD')` | `to_char(date_trunc('day', c::timestamp), 'YYYY-MM-DD')` | `DATE_FORMAT(c, '%Y-%m-%d')` |
| week | `strftime('%Y-%m-%d', c, 'weekday 0', '-6 days')` | `to_char(date_trunc('week', c AT TIME ZONE 'UTC'), 'YYYY-MM-DD')` | `to_char(date_trunc('week', c::timestamp), 'YYYY-MM-DD')` | `DATE_FORMAT(DATE_SUB(DATE(c), INTERVAL WEEKDAY(c) DAY), '%Y-%m-%d')` |
| month | `strftime('%Y-%m-01', c)` | `to_char(date_trunc('month', c AT TIME ZONE 'UTC'), 'YYYY-MM-DD')` | `to_char(date_trunc('month', c::timestamp), 'YYYY-MM-DD')` | `DATE_FORMAT(c, '%Y-%m-01')` |

- **Why these are session-independent on PostgreSQL.** `timestamptz AT TIME ZONE 'UTC'` yields a `timestamp` *without* a zone. `date::timestamp` is also without a zone, and the date column never gets `AT TIME ZONE`: that would yield a `timestamptz` again, which `date_trunc` would truncate in the session zone. `date_trunc` and `to_char` on a zone-less `timestamp` don't read the session zone.
- The day, week and month rows for timestamps are spike 16's SQL. They were proven against one JS reference on 7 boundary instants, including PostgreSQL sessions in Los Angeles and Kiritimati (UTC+14), where a naive `date_trunc` puts 1 October 00:00 UTC into September. MySQL's `WEEK()` default starts on Sunday, so it is avoided. **New, and needing the same reference test:** the hour row, and the PostgreSQL date column under non-UTC sessions. MariaDB was not in spike 16 *(covered by the framework's MariaDB 11.4 test engine)*.
- `GROUP BY` repeats the bucket expression (it has no parameters, so `ONLY_FULL_GROUP_BY` accepts it).
- Only `'UTC'` is accepted as the time zone; the option is typed `{ timeZone: 'UTC' }` so it can widen later (open question 1).

### 6. Testing plan

Everything runs on the framework's five ORM engines (test/database/orm/support/engines.ts): MySQL 8.4, MariaDB 11.4 and PostgreSQL 18 as real servers in throwaway containers, plus PGlite and SQLite. **No SQL mocks.**

1. **Property tests (fast-check).** Generate:
   - rows with NULLs, negatives and max-scale decimals;
   - boundary instants (month ends, Sunday 23:59:59.999 to Monday 00:00, 29 Feb, hour edges);
   - tenants and soft-deleted rows;
   - random builder states: nested `where`/`orWhere`, `wherePolicy` with `$actor` and NULL actor attributes, `scopedQuery` constraints including `anyOf` and `'none'`, `withTrashed`/`onlyTrashed`, **relation builders** (`hasMany`, the `belongsToMany` pivot join).

   Assert S.2: `aggregate(X)` deep-equals an in-memory fold of `get()`, **including the order and membership of a top N** (by count, by exact sum with values like 9 vs 10 vs 100, and by NULL sums). Exact values compare as strings; double sums use a relative tolerance of 1e-9.
2. **Scoping (S.1, S.3).**
   - `toSql()` of `aggregate` and of `get` share their `WHERE`/`JOIN` text and parameters.
   - Tenant B never appears in tenant A's aggregates, including `orWhere` cases.
   - On PostgreSQL with RLS under the app role, a forged condition still sees only its tenant.
   - `assertSelectScoped` rejects a hand-built aggregate AST that has no tenant reference.
3. **Buckets.** Every unit × timestamp and date columns against the JS reference. On PostgreSQL, run sessions in `America/Los_Angeles` and `Pacific/Kiritimati` **for both timestamp and date columns**.
4. **Precision.**
   - `sum` near `10^(p-s)`, and over 2^53 + 1 integers, is exact.
   - SQLite precision 15 is accepted and exact; precision 16 is refused with `not_aggregatable`; int64 overflow gives `aggregate_out_of_range`.
   - `avg` rounding is identical everywhere.
5. **Security.**
   - Hidden, non-readable and unknown columns in every position give the same answer.
   - The request path without readable fields doesn't compile, and fails at run time from JS.
   - The primary key is always readable.
   - Alias, unit and time-zone injection from JS is refused before any SQL.
   - `maxGroups + 1` groups are refused.
   - `invalid_bucket` and `not_aggregatable` map to 400 through `problemResponse`.
6. **Abort.**
   - On PostgreSQL and MySQL/MariaDB, `pg_sleep(5)` / `SLEEP(5)` aborted after 100 ms rejects with `query_aborted` within 1 s; the statement is gone from `pg_stat_activity` / `SHOW PROCESSLIST`; the connection was destroyed; the next query succeeds.
   - `timeout()` gives `query_timed_out`.
   - An abort inside a transaction refuses COMMIT and rolls back; an abort inside `session()` destroys the pinned connection.
   - An aborted `57014` is not retried.
   - An abort while waiting in the pool rejects at once, and the late connection goes back to the pool.
   - **Behind PgBouncer** (transaction pooling, the spike 03 setup) the cancel stops the right statement and no other client's.
   - SQLite and PGlite: a pre-aborted signal throws; a finished result is returned.
7. **Soak (R4): abort storm.** For N minutes, start and abort concurrent aggregates at random points. The pool size, the server's connection count and the open cancel connections (≤ `maxCancels`) stay flat; nothing leaks.
8. **Types (`*.test-d.ts`, `tsc` before Vitest).** `@ts-expect-error` on:
   - `sum('title')`, `sum('amont')`;
   - `bucket('status', 'day')`, `bucket(dateCol, 'hour')`, `timeZone: 'Europe/Berlin'`;
   - an `orderBy` alias that isn't in the spec;
   - `aggregate()` after `with()`;
   - `Model.column(name)` without `readable`.

   `expectTypeOf` checks the result rows.
9. Coverage 90/90/85/90; the coordinator runs the gate 3× before merge (docs/19).

## Compatibility & migration

**Additive.** The change adds new methods and helpers, new optional fields on `RunOptions`, `Driver.acquire` and `DriverSession.run`, new AST kinds, new error codes, two new `REQUEST_SHAPED_USAGE` entries, and an internal `cancelled` flag on transaction and session state (which only changes behaviour after an abort). It ships in the next framework minor *(the lead decides the line)*, with a changeset, a docs page and a docs/20 row. Older generated types still compile. **No docs/17 row is needed:** this is the framework's own public API, which add-ons import through the existing `@strutvane/framework/database` and `/auth` subpaths (the contracts/types connection). Add-ons raise their peer range to the release that has it.

**Dashboards** (`src/server/engine.ts` and `policy.ts`; API and wire format unchanged):
- `scopedQuery()` replaces the re-stated `listScope`/readable-fields logic in `policy.ts`. The PermissionProvider filter stays as `wherePolicy`.
- `aggregateOver` uses the scalar methods.
- `computeTrend` becomes one `aggregate({ by: { start: bucket(...) }, values })`, which replaces the `PER_BUCKET_COUNT_LIMIT` loop and the row read.
- `computeTable` becomes `aggregate({ by, values, orderBy, limit })`. An `avg` top N fetches the groups without `limit` and sorts them in JS (§1.3).
- The row strategy, `maxRows` and `payload_too_large` go away. A `view` without a `viewScope` is already refused at boot, so record-reading `view` is no longer a reason to read rows (§2).
- `scope.signal` goes to `withSignal()`. The NULL → 0 mapping for `sum` stays in `resultOf`.

**Charts** (`src/server/engine.ts`):
- The grouped path becomes one `aggregate()`, with `by` = the group (a `bucket` for dates) plus the split.
- `__other__` needs the total, so it runs one extra ungrouped `aggregate`.
- Its request column names go through `Model.column(name, { readable })`, and `neededColumns` becomes `selectRows()` wherever rows are still read.
- Any copy of spike 16's bucket SQL is deleted in favour of the framework's.

## Alternatives

1. **Expose Drizzle or `selectRaw`.** Rejected: it bypasses `#scopeConditions()` and `assertSelectScoped`, and lets strings become SQL.
2. **Return `number` (Laravel/PDO style), or `bigint`.** Rejected: decimal sums would round silently, and `bigint` doesn't survive `JSON.stringify` and doesn't cover decimals.
3. **Bucket in JS over selected rows.** Rejected as the main path: it is today's scaling limit.
4. **`aggregate()` only, no scalar methods.** Rejected: `Invoice.query().sum('amount')` is the Laravel shape developers expect.
5. **Server-side timeouts only.** Rejected: SQLite has none, and PostgreSQL's pool setting is per pool, not per request.
6. **`select()` returning plain rows.** Rejected after review: it breaks Eloquent expectations (see §1).

## Open questions

1. **Named time zones:** PostgreSQL handles `AT TIME ZONE`; MySQL's `CONVERT_TZ` returns NULL without the tz tables; SQLite has no tz database. Options: PostgreSQL only, fixed offsets, or JS bucketing for non-UTC (charts catalogue F7).
2. **`having`**, typed against `values` aliases. Defer until a consumer needs it?
3. **`pg` cancel:** rely on the undocumented `Client#cancel`, or implement the CancelRequest message in the driver? Either way, ask node-postgres for a supported `AbortSignal`.
4. **MySQL/MariaDB per-statement backstops:** the `/*+ MAX_EXECUTION_TIME(ms) */` hint and MariaDB's `SET STATEMENT max_statement_time=s FOR …`. PostgreSQL's `SET LOCAL` is adopted (§3).
5. **Integer sums as `string`**, or `number` when they fit?
6. **Eloquent-style `select()`** returning partial models (keys added automatically for `with()`): a later RFC?
7. **Configurable week start** for Sunday-start locales.
8. **Ordering by an exact `avg`** in SQL, if a consumer needs a top N by average beyond `maxGroups`.

## Changes after review (2026-12-09)

The architecture review on hub#35 (accept with changes). Each cited code reference was re-checked against framework `main` 0.4.1.

1. §5: PostgreSQL `date` columns use `date_trunc(u, c::timestamp)` with no `AT TIME ZONE`. The table is split into timestamptz and date columns, a note says why both are session-independent (the framework doesn't pin `TimeZone`), and §6.3 adds non-UTC sessions for date columns.
2. §1.1/§1.3: `ORDER BY` uses the numeric expression before the text cast; ordering by an exact `avg` is refused in v1; top-N property tests are added.
3. §1.1: the SQLite exact `sum`/`avg` is refused above precision 15 (the write path bounds only integer digits; NUMERIC holds ~15 significant digits). The power of ten is an integer literal.
4. §4: the `pg_cancel_backend` fallback is dropped (PgBouncer pid reuse). The `Client#cancel` constraints are explained (`activeQuery`, a `Query` instance, the pool's host/port/TLS), and concurrent cancel connections are capped (`maxCancels`) for `pg` and `KILL QUERY`. There is a MySQL proxy opt-out.
5. §4: lifecycle rules: a signal on `Driver.acquire` (race plus late release); destroy once a cancel was *sent*; a `cancelled` flag on transaction and session state; COMMIT refused; the PostgreSQL tenant-read transaction is noted as the common path.
6. §2/§3: `listScope` + `readableFieldsFor` are the canonical path through a new `scopedQuery()` helper in `auth`, which shares `applyConstraint`. Record-reading `view` pushes down through `viewScope`, plus a reviewer note on the CRUD per-row re-check.
7. §3: readable fields are required on the request path (`Model.column(name, { readable })`, `.readableBy()` from `scopedQuery`) and optional for literals in app code; the primary key is always readable.
8. §4: `not_aggregatable` and `invalid_bucket` are added to `REQUEST_SHAPED_USAGE` (400), and the 422/503 codes get `ormProblem` branches and catalog messages.
9. §1: the paging rule: scalar aggregates ignore `limit`/`offset` like `count()`; `aggregate()` refuses them; the spec `limit` is ≤ `maxGroups`.
10. §1: `select()` is renamed `selectRows()` (Eloquent's `select` returns partial models), and a docs/20 row is added.
11. §6: added the R3 threat model, the R4 abort-storm soak, cancel behind PgBouncer, non-UTC date buckets, top-N ordering, and S.2 on relation builders.
12. Nits: PostgreSQL `SET LOCAL statement_timeout` is adopted as the `timeout()` backstop; the automatic request signal is noted as later; "no docs/17 row needed" is stated; the undocumented "database must not import auth" rule is replaced by a checked fact (no such import today).

## Implementation notes (2026-12-13, framework `feat/query-aggregates`)

Deviations from the text above, decided at implementation and kept for 0.5.0:
1. **No ROLLBACK after a cancel that hit a running statement** (rule 5): the cancelled statement may still hold the connection, so a ROLLBACK would queue behind it. The connection is destroyed instead, which rolls the transaction back on the server. ROLLBACK is still attempted when no statement was running (always on SQLite/PGlite).
2. **The caller is rejected as soon as the signal fires**, without waiting for the server to confirm the cancel.
3. **`SET LOCAL statement_timeout`** is applied only to the connection's own one-statement tenant transaction; inside an app's `transaction()` it would outlive the statement.
4. **The PostgreSQL CancelRequest is sent unencrypted**, like `pg`'s own `Client#cancel` and libpq before 17 (it carries only the backend id and a one-time key). The framework writes it itself, because `pg`'s `Client#cancel` is undocumented and deprecated (open question 3).
5. A caller's own `AbortSignal.timeout()` also yields `query_timed_out`.
6. `maxCancels` (default 2) is a driver option for now, not yet a config/`.env` key.
7. Error statuses: `aggregate_too_many_groups` 422, `aggregate_out_of_range` 500, `query_aborted`/`query_timed_out` 503 (never treated as retryable), `not_aggregatable`/`invalid_bucket` 400, `invalid_aggregate`/`invalid_select` 500.

Not in 0.5.0 (follow-ups): readable fields (`Model.column(name, { readable })`, `.readableBy()`, auth's `scopedQuery()`), `DB_*` keys for `maxCancels`/`cancel`, cancel behind PgBouncer, an encrypted cancel request, and the abort-storm soak (R4).
