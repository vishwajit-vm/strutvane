# RFC-0014: Query aggregates, group by, time buckets, select and AbortSignal
- Status: Draft
- Created: 2026-12-09
- Affects: framework (ORM query builder, SQL AST and grammars, the driver contract, ORM error codes in the RFC-0003 catalog, the type generator). Consumers: `@strutvane/dashboards`, `@strutvane/charts`.
- Source: [strutvane-framework#41](https://github.com/vishwajit-vm/strutvane-framework/issues/41); dashboards RFC "Framework gaps" items 1–2 ([strutvane-dashboards#2](https://github.com/vishwajit-vm/strutvane-dashboards/pull/2)); charts engine ([strutvane-charts#2](https://github.com/vishwajit-vm/strutvane-charts/pull/2)); spike 16 findings 1–3 (`spikes/16-charts/README.md` §4).
- Read against: framework `main` at 0.4.1 (`src/database/orm/builder.ts`, `src/database/sql/*`, `src/database/db/*-driver.ts`), read 2026-12-09.

## Summary

Add to the query builder:

1. scalar aggregates `sum`, `avg`, `min`, `max` (next to the existing `count()`);
2. a grouped `aggregate({ by, values })` with plain group columns and a dialect-aware `bucket(column, 'hour' | 'day' | 'week' | 'month', { timeZone: 'UTC' })`;
3. `select(...columns)` that returns plain, typed, read-only rows instead of models;
4. `withSignal(signal)` and `timeout(ms)` so a request time limit **cancels** the query on the server where the driver allows it, with typed errors `query_aborted` and `query_timed_out`.

All four reuse the builder's single AST path (`#ast()` → `#scopeConditions()` → `#compile()` → `assertSelectScoped`). So the tenant scope, soft deletes, global scopes and `wherePolicy` apply exactly as they do for `get()`. Exact results (integer and decimal sums and averages) come back as canonical decimal text and are never rounded through a JS `number`. The change is additive.

## Motivation

The builder has only `count()`. So dashboards and charts read every matching row under a `maxRows` cap (default 20,000), aggregate in JavaScript, and refuse larger periods with a 422. They also fetch whole rows because there is no column list, and they can only *ignore* a slow query when the request time runs out (`signal.throwIfAborted()` between queries); the query keeps running and keeps holding a pooled connection. Both engines say "when the framework gains aggregate push-down, only this file changes". This RFC is that push-down.

## Design

### 1. API (TypeScript)

```ts
// Scalar aggregates: one round trip each, typed from the column.
const paid  = await Invoice.query().where('status', 'paid').sum('amount')   // string | null  ("1250.50")
const avg   = await Invoice.query().avg('amount')                           // string | null  ("312.6250")
const first = await Invoice.query().min('created_at')                       // Date | null
const n     = await Invoice.query().count()                                 // number (unchanged)

// Grouped: group keys + aggregate values, one statement.
const rows = await Invoice.query()
  .wherePolicy(filter, { actor })
  .filter('created_at', 'gte', from).filter('created_at', 'lt', to)
  .withSignal(request.signal)
  .timeout(5_000)
  .aggregate({
    by: { day: bucket('created_at', 'day', { timeZone: 'UTC' }), status: 'status' },
    values: { total: sum('amount'), invoices: count(), largest: max('amount') },
    orderBy: [['day', 'asc']],          // optional; default: every `by` key ascending, NULLs last
    limit: 10,                          // optional top N; otherwise maxGroups applies
  }, { maxGroups: 5_000 })
// rows: readonly { day: Date; status: 'draft' | 'paid'; total: string | null; invoices: number; largest: string | null }[]

// Ungrouped spec: exactly one row, also on an empty set.
const [kpi] = await Invoice.query().aggregate({ values: { total: sum('amount'), n: count() } })
// kpi = { total: null, n: 0 } when nothing matches

// Column list: plain read-only rows, casts applied, no model instances.
const slim = await Invoice.query().select('id', 'amount', 'created_at').latest().limit(50).get()
// slim: readonly Readonly<{ id: number; amount: string; created_at: Date }>[]
```

- `sum`, `avg`, `min`, `max`, `count` and `bucket` are small spec constructors exported from `@strutvane/framework/database`. They capture the column name as a `const` string literal. `aggregate()` checks every literal against `ColumnOf<TableOf<TClass>>` and the column's kind (§1.2), so a typo or `sum('title')` fails to compile.
- **Names chosen at runtime** (a chart's `?groupBy=`) must first be narrowed by a new `Model.column(name: string): ColumnOf<Table>`. It throws `unknown_column` for unknown **and hidden** columns, with the same message and hint rules as `#requestColumn`. There is no second, string-typed aggregate API.
- `aggregate()` refuses a builder that has `limit`, `offset`, `with()`, `withCount()` or `select()` (`OrmUsageError('invalid_aggregate')`): "limit 10" is ambiguous between rows and groups, so the spec's `limit` is the only one. The builder's `orderBy` is dropped, as `count()` already drops it.
- `having` is **not** in this RFC (see open question 2). Top-N uses `orderBy` + `limit` on the spec.

#### 1.1 Result types (never lose precision)

| Aggregate | Column kinds | JS type | Normalised form |
|---|---|---|---|
| `count()` / `count(col)` | any (col: non-NULL count) | `number` | exact; above `Number.MAX_SAFE_INTEGER` → `aggregate_out_of_range` |
| `sum(col)` | `integer`, `bigInteger`, `decimal` | `string \| null` | canonical decimal text, exactly the column's scale (0 for integers), no exponent, `-` sign only |
| `sum(col)` | `double` | `number \| null` | IEEE double; engines may differ in the last bits (summation order) |
| `avg(col)` | `integer`, `bigInteger`, `decimal` | `string \| null` | **computed in JS** from the exact sum and `COUNT(col)` with bigint long division: `scale + 4` decimals, rounded half away from zero, the same on every engine |
| `avg(col)` | `double` | `number \| null` | SQL `AVG` |
| `min/max(col)` | `id`, `foreignId`, `integer`, `bigInteger`, `decimal`, `double`, `date`, `timestamp` | the column's row type `\| null` | read through the same casts as row hydration (`Date`, decimal text, `YYYY-MM-DD`), model casts included |
| group key (column) | `enum`, `boolean`, `string`, `slug`, `uuid`, `integer`, `bigInteger`, `foreignId`, `decimal`, `date` | the column's row type `\| null` | same casts as rows (booleans `true`/`false` on every engine) |
| group key (`bucket`) | `timestamp` → all units; `date` → `day`/`week`/`month` | `Date` (timestamp) / `'YYYY-MM-DD'` (date) | the UTC start of the bucket |

Refused with `not_aggregatable`: `text` and `json` as group keys (large values, collation), `double` and raw `timestamp` as group keys (use `bucket`), and `boolean`, `string` and `json` in `min`/`max` (PostgreSQL has no `min(boolean)`, and text order follows the collation, which differs by engine: MySQL's default `utf8mb4_0900_ai_ci` is case-insensitive).

**Empty set:** `count` → `0`. `sum`/`avg`/`min`/`max` → `null` when no non-NULL value exists (SQL semantics; "no data" stays distinguishable from zero). This differs from Laravel's `sum()` (which returns 0), and callers who want 0 write `?? '0'`; dashboards already maps it (`acc.sum() ?? 0`). A grouped spec returns `[]`; an ungrouped spec returns one row. **Empty buckets are not invented**: zero-filling a range stays the caller's job (both consumers already have `bucketKeys`).

**How exactness is achieved per engine.** Exact aggregates are cast to text **in SQL**, so no driver type parser is involved and the builder parses one strict format (`^-?\d+(\.\d+)?$`; anything else is an internal error, fail closed):

| | SQLite (`node:sqlite`) | PostgreSQL (`pg`, PGlite) | MySQL 8.4 / MariaDB (`mysql2`) |
|---|---|---|---|
| decimal storage today | floating point (casts.ts: "SQLite hands decimals back as floating-point numbers") | `numeric(p,s)` | `DECIMAL(p,s)`; `decimalNumbers: false` |
| exact `sum` SQL | `CAST(SUM(CAST(ROUND(c * 10^s) AS INTEGER)) AS TEXT)`, then the decimal point is put back in JS | `SUM(c)::text` | `CAST(SUM(c) AS CHAR)` |
| integer overflow | SQLite `SUM()` raises "integer overflow" past int64 → `aggregate_out_of_range` | `numeric` result, unbounded | `DECIMAL(65)` result |
| `count` raw value *(today's `count()` already wraps it in `Number()`)* | number | `int8` → string (pg-types default) *(unverified for PGlite)* | number (string past 2^53: `supportBigNumbers`) |

The SQLite scaled-integer sum is exact while each stored value satisfies `|v| × 10^s < 2^53`, which is already the range where the ORM's SQLite decimal reads are exact. Values outside it can't be written today *(unverified: the write-side bound is enforced by `decimalIntegerDigits`, not re-derived here)*.

#### 1.2 Type-level column kinds

Today the generated `TableRegistry` only has row shapes, in which a `decimal` column is a `string` and so can't be told apart from `text` at the type level. The type generator gains an additive `kinds` shape (`TableShapes.kinds: { amount: 'decimal'; … }`), and the spec constraints read it. Generated types without `kinds` (an app that hasn't re-run `node strut migrate`) fall back to "any column", and the kind is still checked at run time.

### 2. Composition with scoping (the invariant)

> **Invariant S.** For every builder state `B` (any mix of `where`, `orWhere`, groups, `wherePolicy`, `filter`, `search`, `whereHas`, global scopes, `withTrashed`/`onlyTrashed`, tenant scoped or `unsafeWithoutTenancy`) and every spec `X`:
> 1. `B.aggregate(X)` compiles with the **identical `WHERE` tree** as `B.get()`. Both call `#ast(select)`; only `select`, `groupBy`, `orderBy` and `limit` differ.
> 2. `B.aggregate(X)` equals folding `X` in memory over `B.get()` (same rows, same NULL handling, same bucket assignment).
> 3. On PostgreSQL it carries the same `tenantId` run option, so RLS sees the same tenant (`#runOptions()`).

How it is enforced: aggregates add `SelectItem` kinds (`aggregate`, `bucket`) and a `groupBy` list to `SelectAst`. There is no new exit to SQL: everything goes through `#compile()`, so `assertSelectScoped` checks the tenant reference of every aggregate query exactly as for reads. `select()` likewise only replaces the `[{ kind: 'all' }]` item. How it is tested: §6.

**Per-row `view` policies cannot be pushed down.** A policy whose `view(user, record)` reads the record can't be expressed in SQL. The builder has no policy knowledge (the database layer must not import `auth`), so the caller decides. It must keep the row strategy for such models, as dashboards does today (dashboards RFC, open question 4).

### 3. Security

- **Readable fields: the caller supplies them, the builder enforces them.** The builder has no actor and no policy. `aggregate()` and `select()` take an optional `{ readable: ReadonlySet<string> }`. Every column the statement *reads as data* (aggregate arguments, group keys, bucket columns, selected columns) must be in it, or the call throws `unknown_column` with the same message as a missing column (no oracle). The caller passes `readableFieldsFor(policy, user)`. `wherePolicy` columns are exempt, because the policy itself wrote them, as today (`includeHidden: true`). Request-driven `filter()` columns stay the caller's allow-list job, as today. Exporting `readableFieldsFor` and `listScope` (dashboards gap 9) is a separate small change that this RFC recommends.
- **Hidden columns are refused** in aggregates, group keys, buckets and `select()`, whoever calls. `min(password_hash)` or `groupBy('api_token')` is an oracle with no legitimate use. `select()` returns plain objects that would serialise a hidden value, so it refuses hidden columns too.
- **No raw SQL from users.** There is no `selectRaw`/`groupByRaw`/`havingRaw`. Column names are checked against the schema snapshot and quoted by the grammar. Bucket units and the `timeZone` come from closed unions and are checked again at run time (JS callers can pass anything). Units are emitted from a fixed table and never interpolated. Result aliases (the keys of `by` and `values`) must match `^[a-z][a-z0-9_]{0,62}$`, be unique and not collide with each other, and are quoted anyway.
- **Small-group inference** (k-anonymity: a group of 1 reveals a row) is a product rule, not a builder rule. Charts' `minGroupSize` suppression stays in charts.
- **Limits.** `maxGroups` defaults to `configureOrm({ maxAggregateGroups })`, which itself defaults to 10,000 (allowed range 1–1,000,000). The statement runs with `LIMIT maxGroups + 1`, and getting more rows back throws `aggregate_too_many_groups`: refused, never truncated (the same rule as the consumers' `maxRows`). A spec `limit` (top N) replaces it. Ordering is deterministic: requested order, then every `by` key ascending, NULLs last on every engine (spike 16 finding 3: PostgreSQL sorts NULL first in `DESC` unless told `NULLS LAST`; MySQL and SQLite get `(x IS NULL), x`).
- **Timeouts.** `timeout(ms)` combines into the signal (`AbortSignal.any([signal, AbortSignal.timeout(ms)])`), so a timeout cancels the query through the same path as an abort (§4). The existing pool backstops stay: PostgreSQL `statement_timeout` and `query_timeout` from `config/database.ts`. Per-statement server hints are open question 4.

### 4. `AbortSignal`

**API.** `withSignal(signal)` and `timeout(ms)` set state on the builder, which applies to every terminal call (`get`, `first`, `count`, `sum`…, `aggregate`, `paginate`, `cursorPaginate`) and to the eager-load queries `with()` runs. The signal reaches the driver through an additive optional field: `RunOptions.signal` on `Connection.run`, and `DriverSession.run(sql, params, options?: { signal?: AbortSignal })`. Third-party drivers that ignore the new argument keep working; they just can't cancel.

**Lifecycle (every driver):**

1. Already aborted → throw before acquiring a connection.
2. Aborted while waiting in the pool → stop waiting; a connection acquired later is released untouched.
3. Aborted while the statement runs → the driver cancels on the server (table below). The query's rejection is mapped to the abort error, and the connection is **destroyed** (`release(true)`), never reused, so a late cancel can't hit the next statement on that backend (the ADR-0007 rule-5 spirit).
4. Statement already finished → its result is returned; the abort is seen by the next call.
5. Inside a transaction → the error propagates, the transaction rolls back (a failed `ROLLBACK` destroys the connection, as today).
6. **Never retried:** PostgreSQL `57014` and MariaDB `1969` are "transient" in `transient-errors.ts`. When the signal has fired they are mapped to the abort error *before* the transient check.

| Driver | Server-side cancel | Source / status |
|---|---|---|
| PostgreSQL (`pg`) | Protocol CancelRequest (backend `processID` + `secretKey`) on a fresh, unpooled socket. The running statement fails with `57014`. Fallback: `SELECT pg_cancel_backend(pid)` on a separate unpooled connection (allowed for a role's own backends). | `pg` 8.23.1: `Client#cancel(client, query)` and `client.processID` / `secretKey` exist in `lib/client.js` (read 2026-12-09) but are **not a documented public API**. `pg_cancel_backend` permissions per the PostgreSQL docs, "Server Signaling Functions" *(unverified, not re-read for this RFC)*. |
| PGlite | None: in-process WASM. The abort is checked before and after the statement only. | *(unverified whether PGlite exposes an interrupt)* |
| MySQL 8.4 / MariaDB (`mysql2`) | `KILL QUERY <threadId>` on a separate unpooled connection (same credentials; own threads need no extra privilege). The statement fails with errno 1317 (`ER_QUERY_INTERRUPTED`), and the connection is then destroyed. | `connection.threadId` exists in `mysql2` 3.24.6 `lib/base/connection.js` (read 2026-12-09). `KILL QUERY` semantics and errno *(unverified, MySQL/MariaDB docs not re-read)*. |
| SQLite (`node:sqlite`) | **Not possible.** `DatabaseSync` runs the statement synchronously on the event-loop thread, so no abort event can fire until it ends. The abort is checked before acquiring and before running; a finished result is returned (rule 4). Documented as a limitation. A worker-thread SQLite driver with `sqlite3_interrupt` would lift it. | `@types/node` 24.19.2 `sqlite.d.ts` declares no interrupt or progress-handler API (read 2026-12-09). |

**What the caller observes** (new codes for the RFC-0003 catalog, lowercase snake_case, `OrmError` subclasses):

| Code | Class | When | Product mapping |
|---|---|---|---|
| `query_aborted` | `QueryAbortedError` (`cause` = `signal.reason`) | the caller's signal fired | 503 if it escapes a handler (normally the aborting caller handles it) |
| `query_timed_out` | `QueryAbortedError` with `timedOut: true` | `timeout(ms)` fired | 503 |
| `aggregate_too_many_groups` | `OrmError` | more than `maxGroups` groups | 422 (narrow the request) |
| `aggregate_out_of_range` | `OrmError` | count past 2^53, SQLite int64 overflow, a MySQL out-of-range error | 500 |
| `not_aggregatable`, `invalid_bucket`, `invalid_aggregate` | `OrmUsageError` | wrong kind, bad unit for the column, conflicting builder state | 500 (developer error); request-driven names hit `unknown_column` first (400) |

### 5. Dialect matrix

The ORM stores timestamps as UTC on every engine: PostgreSQL `timestamptz`, MySQL/MariaDB `DATETIME(3)` with the session pinned to UTC, SQLite ISO-8601 text `YYYY-MM-DDTHH:MM:SS.mmmZ` (`casts.ts`, `timestampToDatabase`). **Weeks start on Monday (ISO 8601) everywhere.** The bucket key is emitted as text in one shape per unit and parsed by the builder into a `Date` (timestamp) or kept as `YYYY-MM-DD` (date). `c` stands for the quoted, alias-qualified column.

| Unit | SQLite | PostgreSQL (`timestamptz`; a `date` column uses `c::timestamp`) | MySQL 8.4 / MariaDB (`DATETIME(3)` UTC) |
|---|---|---|---|
| hour | `strftime('%Y-%m-%dT%H:00:00Z', c)` | `to_char(date_trunc('hour', c AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:00:00"Z"')` | `DATE_FORMAT(c, '%Y-%m-%dT%H:00:00Z')` |
| day | `strftime('%Y-%m-%d', c)` | `to_char(date_trunc('day', c AT TIME ZONE 'UTC'), 'YYYY-MM-DD')` | `DATE_FORMAT(c, '%Y-%m-%d')` |
| week | `strftime('%Y-%m-%d', c, 'weekday 0', '-6 days')` | `to_char(date_trunc('week', c AT TIME ZONE 'UTC'), 'YYYY-MM-DD')` | `DATE_FORMAT(DATE_SUB(DATE(c), INTERVAL WEEKDAY(c) DAY), '%Y-%m-%d')` |
| month | `strftime('%Y-%m-01', c)` | `to_char(date_trunc('month', c AT TIME ZONE 'UTC'), 'YYYY-MM-DD')` | `DATE_FORMAT(c, '%Y-%m-01')` |

- The day, week and month rows are spike 16's SQL, which was proven against one JS reference on 7 boundary instants. That included PostgreSQL in Los Angeles and Kiritimati (UTC+14) session zones, where a naive `date_trunc` without `AT TIME ZONE 'UTC'` puts 1 October 00:00 UTC into September. MySQL's `WEEK()` default mode starts on Sunday, so it is avoided. The **hour** row is new and must pass the same reference test. MariaDB was not in spike 16 *(unverified there; the framework's MariaDB 11.4 test engine covers it)*.
- `GROUP BY` repeats the bucket expression (no parameters inside, so `ONLY_FULL_GROUP_BY` accepts it) rather than relying on output-alias support.
- Aggregates: `COUNT(*)`, `COUNT(c)`, `SUM`, `MIN`, `MAX` and `AVG` (double only) are the same on every engine, apart from the exact-text casts of §1.1.
- **Time zone:** only `'UTC'` in this RFC. The option is typed `{ timeZone: 'UTC' }` so a later RFC can widen it without breaking callers (open question 1).

### 6. Testing plan

All suites run on the framework's five ORM engines (`test/database/orm/support/engines.ts`): MySQL 8.4, MariaDB 11.4 and PostgreSQL 18 as real servers in throwaway containers, plus PGlite and SQLite in process. **No SQL mocks.**

1. **Property tests (fast-check, already a dev dependency).** Generate rows (NULLs, negatives, max-scale decimals, boundary instants: the last millisecond of a month, Sunday 23:59:59.999 to Monday 00:00, 1 Jan, 29 Feb, hour edges), random tenants, soft-deleted rows, and random builder states (nested `where`/`orWhere`, `wherePolicy` filters with `$actor` and NULL actor attributes, `withTrashed`/`onlyTrashed`). Assert invariant S.2: `aggregate(X)` deep-equals an in-memory fold of `get()` over the same builder, using one JS bucket reference. Exact aggregates compare as strings; double sums use a relative tolerance of 1e-9.
2. **Scoping (S.1, S.3).** `toSql()` of `aggregate` and of `get` on the same builder have identical `WHERE` text and parameters. A tenant-B row never appears in tenant A's aggregates, including `orWhere` cases (the `(a OR b) AND tenant_id = ?` rule). On PostgreSQL with RLS and the app role, an aggregate with a forged condition still sees only its tenant. `assertSelectScoped` rejects a hand-built aggregate AST without a tenant reference.
3. **Precision.** `sum` over values near `10^(p-s)` and over 2^53 + 1 integers is exact on all engines. SQLite int64 overflow → `aggregate_out_of_range`. `avg` rounding (half away from zero) is identical everywhere.
4. **Security.** Hidden and non-readable columns in every position answer exactly like unknown ones (same code, same message, no hint naming them). An alias injection (`'x"; DROP'`), a bad unit or a bad time zone from JS → refused before SQL. `maxGroups + 1` groups → refused.
5. **Abort.** On PostgreSQL and MySQL/MariaDB, a slow statement (`pg_sleep(5)` / `SLEEP(5)`) aborted after 100 ms rejects with `query_aborted` within 1 s. The server shows the statement gone (`pg_stat_activity`, `SHOW PROCESSLIST`), the pool's next query succeeds on a fresh connection, and `timeout()` yields `query_timed_out`. Abort inside a transaction rolls back, and an aborted `57014` is not retried. SQLite and PGlite: pre-aborted signals throw before running; a finished statement's result is returned.
6. **Types (`*.test-d.ts`, `tsc` before Vitest).** `@ts-expect-error` on `sum('title')`, `sum('amont')`, `bucket('status', 'day')`, `bucket(dateCol, 'hour')`, `timeZone: 'Europe/Berlin'`, an `orderBy` alias that isn't in the spec, `aggregate()` after `with()`, and `select()` of a hidden column (if the type generator marks it). `expectTypeOf` checks the result rows (`string | null` for decimal sums, `Date` for timestamp buckets, enum unions for enum keys).
7. Coverage thresholds 90/90/85/90; the gate is run 3× before merge (docs/19).

## Compatibility & migration

**Additive.** There are new methods, new optional fields on `RunOptions` and `DriverSession.run`, new `SelectItem` kinds and new error codes, and nothing existing changes behaviour. It ships in the next framework minor *(the lead decides the line, e.g. 0.5.0)*, with a changeset and a docs page. The `kinds` shape in generated types appears after `node strut migrate`, and older generated types still compile. Add-ons raise their peer range to the release that has it.

**Dashboards** (`src/server/engine.ts`; its API and wire format are unchanged):
- `aggregateOver`: `count` keeps `count()`, and `sum/avg/min/max` become the scalar methods (or one `aggregate({ values })` for a stat plus its comparison).
- `computeTrend`: one `aggregate({ by: { start: bucket(dateField, interval) }, values })`. This replaces both the per-bucket `COUNT(*)` loop (`PER_BUCKET_COUNT_LIMIT`) and the row read; zero-filling stays with `bucketStarts`.
- `computeTable`: `aggregate({ by: { key: groupBy }, values, orderBy: [[value, 'desc']], limit })`.
- `maxRows` and `payload_too_large` remain only for models with a record-reading `view`. `scope.signal` goes to `withSignal()`, and `readable` gets the policy's readable fields.
- `numbers.ts` keeps the JS `Accumulator` for the `view` path only; NULL → 0 for `sum` stays in `resultOf`.

**Charts** (`src/server/engine.ts`): the grouped path becomes one `aggregate()` with `by` = the group (a `bucket` for dates) plus the split, so `maxRows` applies only where rows are still read. Charts' `__other__` bucket needs the total too, so it runs a second, ungrouped `aggregate`. `neededColumns` becomes `select()` wherever rows are still read. Spike-16 bucket SQL in charts, if any remains, is deleted in favour of the framework's.

## Alternatives

1. **Expose Drizzle's query builder or `selectRaw`.** Rejected: it bypasses `#scopeConditions()` and `assertSelectScoped`, the exact guarantees the consumers depend on, and lets strings become SQL.
2. **Return `number` for sums and averages (Laravel/PDO style).** Rejected: decimal money sums would round silently. `bigint` for integer sums was considered; it doesn't serialise with `JSON.stringify` and doesn't cover decimals, so one exact representation (text) wins.
3. **Bucket in JS over `select()`ed rows.** Rejected as the main path: it still reads every row, which is today's scaling limit. It remains the fallback for record-reading `view` policies.
4. **One generic `aggregate()` only, no scalar methods.** Rejected: `Invoice.query().sum('amount')` is the Laravel shape developers expect; the scalar methods are thin wrappers over it.
5. **Rely on server-side timeouts only.** Rejected: SQLite has none, PostgreSQL's is per pool and not per request, and only a client-driven cancel frees the connection when the caller gives up.

## Open questions

1. **Named time zones** (`timeZone: 'Europe/Berlin'`): PostgreSQL handles it with `AT TIME ZONE`; MySQL's `CONVERT_TZ` returns NULL without the time-zone tables loaded (rows would vanish silently), and SQLite has no tz database. Options: PostgreSQL only, fixed UTC offsets only, or JS bucketing for non-UTC. Charts' catalogue item F7 asks for it.
2. **`having`** (for example "customers with more than 10 invoices"): typed against `values` aliases only. Defer until a consumer needs it?
3. **`pg` cancel API:** use the undocumented `Client#cancel`, or always `pg_cancel_backend` (one extra connection with auth, but documented)? Either way, worth asking node-postgres for a supported `AbortSignal`.
4. **Per-statement server timeouts** as defence in depth: MySQL's `/*+ MAX_EXECUTION_TIME(ms) */` hint, MariaDB's `SET STATEMENT max_statement_time=s FOR …`, PostgreSQL's `SET LOCAL statement_timeout` inside the tenant transaction. Worth the per-engine code?
5. **Integer sums as `string`:** acceptable DX, or should `integer` (32-bit) sums return `number` when they fit, with `aggregate_out_of_range` otherwise?
6. **`select()` with `with()`:** refused in v1. Laravel allows it if the keys are selected; should the builder add the keys automatically?
7. **Configurable week start** (Sunday-start locales): out of scope for now. Does the UI need it before per-user time zones?
