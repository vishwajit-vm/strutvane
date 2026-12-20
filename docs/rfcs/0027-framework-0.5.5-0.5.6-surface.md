# RFC-0027: New public surface in framework 0.5.5 and 0.5.6 (migration errors, `ResourceCatalog`, teams generators)

- **Status:** Draft
- **Created:** 2026-12-20
- **Affects:** `@strutvane/framework` (contracts, core tokens, migrations, schema builder, ORM model options, console generators, the generated CRUD resource's default access), `@strutvane/auth` (consumer of the new token, not changed here), create-strutvane (the installer half of B-14, not changed here)
- **Amends:** [RFC-0003](0003-errors-and-messages.md) (new codes, §4 below) and [docs/17 §3](../17-integration-map.md#3-container-tokens-who-provides-what-who-uses-it-and-what-happens-if-its-missing) (one container-token row, added in this PR)
- **Source:** acceptance runs 2026-12-13 (D-19) and 2026-12-15 teams (B-01, B-02, B-03, B-04, B-10, B-14); [strutvane-framework#53](https://github.com/vishwajit-vm/strutvane-framework/issues/53) (interrupted MySQL migrations)
- **Read against:**
  - **0.5.5:** framework `main` at dcd5a7f (merge of [framework#54](https://github.com/vishwajit-vm/strutvane-framework/pull/54)), published to npm as 0.5.5 (`latest`). Branch notes: worktree `fw-055`, `fix/0.5.5-dx-errors` db505e8.
  - **0.5.6:** [framework#57](https://github.com/vishwajit-vm/strutvane-framework/pull/57) (`fix/teams-generators` 0e8f12f, versioned 0.5.6, **open, not merged, not published**).
  - auth `origin/main` ee22043 (0.5.3) for how the role map treats an unknown schema.

## Summary

Two patch releases widen the framework's public surface. This RFC writes that surface down in one place, so reviewers can accept, change or reject it:

1. **0.5.5 (already released).** New stable codes on `MigrationError` and `SchemaError`, a new `MigrationEvent`, a `location` on `SchemaError`, two resume columns on the MySQL/MariaDB `migrations` table, and the rule that a statement the server refused is never adopted on resume.
2. **0.5.6 (PR open).** A new contract `ResourceCatalog` and token `ResourceCatalogToken`, two new codes (`database_permission_denied`, `tenant_column_missing`), two new root exports (`currentTeam`, `hasTeamRole`), three generator flags, and one **behaviour change**: a generated CRUD resource without a policy file now follows the app's role map instead of serving admins only.

0.5.5 shipped before an RFC existed. That's a process gap; §6 proposes how to avoid it next time.

## 1. Motivation

- **D-19:** `t.name()`, `.notNullable()` and other Laravel/Knex names failed with "t.name is not a function". Developers need the file, the line and the right method.
- **framework#53:** on MySQL/MariaDB, DDL commits on its own. A run killed between a statement and its progress record left the next `migrate` failing on "Duplicate column name". Resuming must be safe and must never adopt a change someone else made.
- **B-01, B-03, B-04:** in a teams app the generators wrote tables, policies and seeders that tenancy then refused at runtime.
- **B-02:** with teams on, a generated resource without a policy served nobody: the team `owner` got 403, the platform admin `tenant_required`. The role map in `config/auth.ts` says what each role may do, but never reached these resources. The provider also didn't know each resource's tenant and owner columns, so its tenant-wildcard bound and `{ own: true }` grants fail closed.
- **B-14:** a missing database GRANT showed "Unexpected error … report the bug".

## 2. Design: 0.5.5 (released)

### 2.1 Error code unions

```ts
// @strutvane/framework/database
export type MigrationErrorCode =
  | 'migration_file_missing' | 'migration_changed'
  | 'migration_statements_changed'          // new in 0.5.5
  | 'migration_partial'
  | 'migration_interrupted'                 // new in 0.5.5
  | 'migration_failed' | 'rollback_failed' | 'migration_locked'
  | 'migration_not_portable' | 'not_null_without_default' | 'reserved_table'

// @strutvane/framework/schema
export type SchemaErrorCode =
  | /* … 0.5.4 codes … */ 'invalid_snapshot'
  | 'unknown_method'                        // new in 0.5.5
  | 'migration_error'                       // new in 0.5.5

export class SchemaError extends Error {
  // new in 0.5.5: `file.ts:line:column` of the migration line, when the stack shows it
  location: string | undefined
}
```

`migration_locked` existed in 0.5.4 (another migrator holds the lock). 0.5.5 also uses it when adding the resume columns waits too long for the table's metadata lock (§2.3).

`OrmUsageError` (its `code` is a `string`) gains `invalid_model_options` for `Model(table, options)` when `options` isn't an object. An unknown option key (`fillabel`, Eloquent's `guarded`) is a Node warning `STRUTVANE_UNKNOWN_MODEL_OPTION` in 0.5.x and becomes `invalid_model_options` in 0.6.

### 2.2 `MigrationEvent`

```ts
export type MigrationEvent =
  | /* … 0.5.4 members … */
  | { readonly type: 'already-applied'; readonly migration: string; readonly index: number; readonly sql: string }
```

Emitted on resume when the next statement's effect is already in the database: the statement is recorded and skipped, not run twice.

### 2.3 Resume rules on MySQL/MariaDB

On resume the migrator checks the next statement's effect in `information_schema` (table, column, index or foreign key present or not):

| State | What happens |
|---|---|
| `pending` (database as before the statement) | Run it |
| `applied`, and it matches the statement exactly | Record it, skip it, emit `already-applied` |
| `applied`, but the server **refused this statement** last time and it creates something | Stop: `migration_interrupted`. The change was made by someone else (by hand, another app) and is never adopted |
| `unclear` (a same-named object that doesn't match) | Stop: `migration_interrupted` |
| `unknown` (a statement shape this version can't check) | Run it, as before |
| The compiled statement list differs from the run that started | Stop: `migration_statements_changed` |

"Refused" means a server errno on an allowlist of "already exists / doesn't exist" errors (1050, 1051, 1054, 1060, 1061, 1022, 1068, 1091, 1146, 1826; MariaDB 1005 only with InnoDB errno 121). A connection error, timeout, shutdown or killed query is not a refusal. A refused **drop** whose object is gone is still recorded and skipped.

Two nullable columns are added to `migrations` on MySQL/MariaDB only: `rejected_at` (the statement the server last refused) and `statements_checksum` (`up:<sha256>` / `down:<sha256>` of the run's statement list). `migrate` adds them to an existing table in one `ALTER`, waiting at most 30 s for the metadata lock. Older framework versions keep working with the wider table.

### 2.4 Schema builder guard

`schema`, `t` and every column builder are wrapped so an unknown method throws `unknown_method` with a fix. Side effect: inside a migration, `typeof t.someMethod === 'function'` is now `true` for any name; calling an unknown one throws. TypeScript still refuses the same calls.

## 3. Design: 0.5.6 (framework#57)

### 3.1 Contract `ResourceCatalog` (`@strutvane/framework/contracts`)

```ts
export type ResourceColumnType = 'text' | 'uuid' | 'integer' | 'float' | 'boolean'

export interface ResourceColumn {
  readonly name: string
  readonly type: ResourceColumnType
}

export interface ResourceDescription {
  readonly type: string             // permission name: 'project' in 'project.update'
  readonly table: string
  readonly columns: readonly ResourceColumn[]
  readonly tenantColumn?: string    // absent = platform-wide data
  readonly ownerColumn?: string     // 'owner_id' or 'user_id' referencing users
}

export interface ResourceCatalog {
  describe(type: string): ResourceDescription | undefined
}
```

Rules (normative, from the contract's TSDoc):

- **Field names** are column names. Two aliases are reserved: `tenantId` means `tenantColumn`, `ownerId` means `ownerColumn`. The framework puts both aliases on every record it passes to `PermissionProvider.can()` and maps them back when it turns a `filterFor()` result into a query. A provider must not invent other aliases.
- **Type** is `camelCase(singular(table))`: `order_items` → `orderItem`.
- **Columns** are only those whose values compare the same in memory and in SQL (text, uuid, integers, doubles, booleans). Dates, decimals and JSON are never described, so a rule can't compare them.
- **Internal tables** (framework and identity tables) are never described.

### 3.2 Token `ResourceCatalogToken` (`@strutvane/framework/core`)

```ts
export const ResourceCatalogToken: Token<ResourceCatalog> = token<ResourceCatalog>('strutvane.resources')
```

- The v2 `Application` binds it among its defaults, only if nothing is bound yet: a provider's own binding wins.
- It reads the registered schema on every call. Read it lazily (after boot); the schema isn't known before.
- The v1 runtime doesn't bind it. A consumer checks `container.has(ResourceCatalogToken)` first.

### 3.3 Default access of a generated resource (behaviour change)

A generated CRUD resource **without** `app/policies/<model>.policy.ts`:

| | 0.5.5 and before | 0.5.6 |
|---|---|---|
| Admin (`hasAdminRole`) | Everything | Everything (unchanged) |
| Other actors, a `PermissionProvider` bound | 403 | The provider decides: `can(actor, '<type>.<ability>', ref?)`; lists use `filterFor(actor, '<type>.view', type)` |
| No provider bound | Admins only | Admins only (unchanged) |

Lists stay fail closed. A provider filter the list query can't express exactly is narrowed, never widened (an unsupported part of an `and` lists nothing; an unsupported `or` branch is dropped; a missing actor value matches nothing). Every listed row is still checked with `view`. A class policy, once written, decides alone. `node strut models` and `node strut permissions` describe the fallback.

### 3.4 New codes

| Code | Thrown as | Where | Exit / HTTP |
|---|---|---|---|
| `database_permission_denied` | `DatabaseAccessError` (`code`, `hint`, `grants: readonly string[]`; not exported) | `migrate`, `migrate:*`, `db:seed` on PostgreSQL `42501`, MySQL/MariaDB 1044, 1142, 1143, 1227 | CLI exit 5. **HTTP unchanged:** a request that meets a missing GRANT stays 500 `internal_error`; role and database names are not for API clients |
| `tenant_column_missing` | issue code inside `ValidationError` (`validation_failed`), one issue per table, `path: [table]` | `migrate`, `migrate:fresh`, `migrate:refresh` in a teams app, before any SQL | CLI only. Rollback is never refused |

A wrong password (`28P01`, 1045) is deliberately not `database_permission_denied`: it's a login problem with its own message. SQLite has no roles.

**B-10 adds no code.** Writing a `.hidden()` column stays 422 `unknown_field`, identical to an unknown name, so clients can't probe for hidden columns. The app logs one warning per column for the developer.

### 3.5 New root exports (`@strutvane/framework`)

```ts
/** The team (tenant) the user acts in (`Actor.tenantId`), or undefined outside every team. */
export function currentTeam(user: AuthUser | null): string | undefined

/** True when the user acts inside a team and holds one of `roles` there. A platform role never counts. */
export function hasTeamRole(user: AuthUser | null, ...roles: readonly string[]): boolean
```

Used by the `make:policy --template team` stub.

### 3.6 Generator flags

| Command | New flag / default | Writes |
|---|---|---|
| `make:migration create_*_table` | default in a teams app; `--global` | `t.tenant()` (the app's column); with `--global`, `{ global: true }` |
| `make:model` | default in a teams app; `--no-tenant` | the same |
| `make:policy` | `--template team` (the default for a team table in a teams app) | rules by team role: members list, view and create; owners update and delete |
| seeder of a team table | — | skips on `migrate` with `node strut db:seed --class <Seeder> --tenant <team id>` |

These change only files generated from now on.

## 4. Codes and messages (amends RFC-0003)

None of these codes reaches an API client. Today their message and hint are written in code, because they carry file names, SQL and role names. `MigrationError` has no catalog at all.

**Proposal:** register every code below in the error registry (RFC-0003 §3), so the docs site's error reference lists it, with a catalog title `errors.<code>.title`. The full message and hint stay in code: they are developer output with live details, not translated UI text. Whether CLI output should also come from catalogs is open question 3.

| Code | Proposed title (`errors.<code>.title`) | Message (as shipped, shortened) | Hint (as shipped, shortened) |
|---|---|---|---|
| `migration_interrupted` (refused) | Migration stopped: a change made elsewhere | `<migration>` stopped while migrating: the server refused statement N of M the last time it ran, yet its change is in the database now. Something other than this migration made it, so the migration does not adopt it. | Check `<what>`. Undo that change, then run the command again. Only if this migration should own it, record it: `UPDATE migrations SET progress = N …` |
| `migration_interrupted` (unclear) | Migration interrupted | `<migration>` was interrupted: statement N of M may or may not have taken effect, and the database doesn't clearly show which. | Check `<what>`; make the database match before or after the statement; if it took effect, record it with the `UPDATE` shown |
| `migration_statements_changed` | Migration compiles differently now | `<migration>` stopped after N statement(s), and this framework version compiles it to different statements than the run that started it. | Finish it with the version that started it, then update. Or make the database match the first N statements and clear the list: `UPDATE migrations SET statements_checksum = NULL …` |
| `migration_locked` (resume columns) | Migrations table is busy | Adding the resume columns to `migrations` waited 30 s for another session using the table. | Finish or close the other session (an open transaction, a GUI client, another app's migrator), then run again. |
| `unknown_method` | Unknown migration method | `` `t.email('email')` `` doesn't exist on the table builder. | Use `t.string('email')` (or did-you-mean), the list of column types, and a link to `docs/database.md` |
| `migration_error` | Migration code failed | The migration's own error message, with `file.ts:line:col` | The migration's own hint when it has one |
| `invalid_model_options` | Invalid model options | The options of `Model('<table>', …)` must be an object such as `{ fillable: ['title'] }`. | — (in the message) |
| `database_permission_denied` | Database refused the role | PostgreSQL refused the role "`<user>`" on database "`<db>`": `<driver message>` | Run as a superuser or the database owner: `GRANT USAGE, CREATE ON SCHEMA "public" TO "<user>";` (or `GRANT CONNECT …`, `ALTER TABLE … OWNER TO …`, MySQL `GRANT ALL PRIVILEGES ON \`db\`.* …`). Or set `DB_MIGRATION_USERNAME` / `DB_MIGRATION_PASSWORD` to a role that owns the database |
| `tenant_column_missing` (issue) | — (issue code: `validation.tenant_column_missing`) | "`<table>`" has no `tenant_id` column and is not marked global, but teams are on, so tenancy refuses every query on it and its API, screen and menu entry could never work. Nothing was migrated. | Add `t.tenant()` to its migration (if it already ran: `migrate:rollback` first, or add the column in a new migration). If every team may see all of it, create it with `{ global: true }`. |

## 5. Compatibility

**Widened unions.** Adding members to `MigrationErrorCode`, `SchemaErrorCode` and `MigrationEvent` breaks only code that switches over them exhaustively (a `never` check fails to compile). Proposal: document these unions as open in their TSDoc ("new codes may arrive in any release; keep a default branch"), as RFC-0003 already says for clients reading `code`.

**`migrations` table (MySQL/MariaDB).** Two nullable columns, added automatically; older versions ignore them. A downgrade keeps working.

**Schema builder guard.** `typeof t.x === 'function'` is now true for any name. No known app relies on feature-testing builder methods.

**Default access (§3.3): not a plain patch change.** It opens access in a patch. From reading auth `main` (not tested end to end):

- **Apps without teams** that use `@strutvane/auth` with a role map granting resource wildcards (the skeleton's `member` has `*.viewAny`, `*.view`, `*.create`): after 0.5.6 those roles can list, view and create every generated resource that has no policy file. Before, only admins could. `{ own: true }` grants still never match until auth knows the owner column.
- **Teams apps:** inside a team, resource wildcards still don't reach these resources, because auth doesn't know their tenant column yet (open question 1). Exact grants (`project.view`) do reach them. Platform roles reach only `{ global: true }` tables (tenancy refuses team rows outside a team).
- **Apps without `@strutvane/auth`:** unchanged.

This matches what `config/auth.ts` documents, and the old behaviour was the defect. Still, deny-by-default users may not expect a patch to open resources. Options for the lead:

- **A.** Keep it in 0.5.6 with a prominent upgrade note: "write a policy file to keep a resource admin-only", plus `node strut permissions` listing the resources that newly follow the role map.
- **B.** Ship it behind a setting in 0.5.x (off by default), on by default in 0.6.
- **C.** Hold it for 0.6 entirely.

**Recommendation: A.** The resources were unusable before, the opening follows the app's own role map, and nothing opens without auth. The upgrade note must name the change as security-relevant.

**`migrate` refusal (B-01).** The check runs on the whole replayed schema. A teams app that already migrated a modelled table without a tenant column (unusable before, but present) can no longer run `migrate` at all, even for unrelated migrations, until it adds the column in a new migration. `{ global: true }` can only be set at create, so making an existing table global means rolling it back (losing its rows). See open question 4.

## 6. Process note

0.5.5 widened public unions and the `migrations` table without an RFC; 0.5.6 adds a contract and a token. Proposal: the framework's PR template asks "does this add an export, a code, a contract or a token?", and a yes needs an RFC PR on the hub before the version PR merges. A short RFC like this one is enough for patch-sized surface.

## 7. Alternatives

- **Hand auth a list of tables at boot instead of a token.** Rejected: the schema is known only after boot, and auth builds its provider in `register()`. A lazy token keeps install order irrelevant.
- **Put `ResourceCatalog` inside `PermissionProvider` (the framework passes the description with every call).** Smaller surface, but every `can()` and `filterFor()` call would carry the schema, and other consumers (a future audit or export add-on) couldn't reuse it.
- **Describe every column type.** Rejected: dates and decimals compare differently in memory and SQL; ADR-0008's equivalence guarantee would break.
- **A new `hidden_field` code for B-10.** Rejected: it would let clients probe for hidden column names (same rule as `include_not_allowed`).
- **Keep generated resources admin-only and tell developers to write policies.** That is today's behaviour; acceptance found it unusable in teams apps and contrary to `config/auth.ts`.

## 8. Security considerations

- **Fail closed everywhere:** an unknown resource type returns `undefined`; an absent `tenantColumn` means platform-wide, which keeps tenant wildcards away; a provider filter the framework can't express exactly lists nothing; every row is checked with `view`.
- **Replaceable binding.** Any provider can bind its own `ResourceCatalog` before the default. A wrong `tenantColumn` only narrows (absent) or matches the real tenant column; a wrong `ownerColumn` could widen `{ own: true }` grants. Providers are trusted app code, the same trust as binding `PermissionProvider` itself, but auth should check that `ownerColumn` and `tenantColumn` are listed in `columns` with a matching type, and refuse otherwise.
- **Type-name collisions.** `describe()` returns the first table whose singular camelCase name matches. Two tables mapping to one type (`person` and `people`) would make one of them invisible to the role map or, worse, describe the wrong table. Proposal: the catalog refuses at boot when two non-internal tables share a type (a new code, `resource_type_conflict`).
- **Integer width.** The catalog's `integer` covers 32-bit and 64-bit columns (`id`, `bigInteger`, `foreignId`); auth's `int4` is 32-bit. Auth must refuse or handle ids beyond 2^31−1 rather than compare them wrongly (open question 1).
- **No new information to clients.** `database_permission_denied` stays CLI-only; HTTP still answers 500 without role or database names. Hidden columns stay `unknown_field`.
- **Resume never adopts foreign changes.** A refused create is blocked by the `rejected_at` mark; a mismatched object is `unclear`; a changed statement list stops. The hints print the manual `UPDATE` but never run it.
- **SQL in hints** quotes identifiers (`"…"` doubled for PostgreSQL, backticks and `'…'` doubled for MySQL). It is printed, never executed.

## 9. Open questions

1. **How does auth consume `ResourceCatalogToken`?** Today `createPermissionProvider(policies, { schemas })` takes eager `ModelSchema`s, built in `register()`, before the catalog has a schema. Options:
   - **(a)** auth's provider gets an optional `catalog: () => ResourceCatalog | undefined` and builds a `ModelSchema` lazily per resource type on first use (cached per boot). Mapping: `text`→`text`, `uuid`→`uuid`, `integer`→`int4` (refusing values beyond 32 bits until auth has `int8`), `float`→`float8`, `boolean`→`bool`; field `tenantId` → `tenantColumn`, `ownerId` → `ownerColumn`, other fields by column name.
   - **(b)** auth's service provider reads the catalog in `boot()` and passes `schemas` for every described resource. Simpler, but misses tables registered after boot (tests, `migrate` in the same process).
   - **Proposal: (a)**, with auth checking `container.has(ResourceCatalogToken)` so it still runs on a framework without the token (fail closed, as today). An explicit `schemas` entry or a policy's own schema wins over the catalog. Auth's `strutvane.compat` / peer range must then require framework ≥ 0.5.6.
2. **Default access:** option A, B or C (§5)?
3. **Catalogs for CLI errors:** should developer-facing CLI messages and hints move into catalogs (translatable), or stay in code with only a registered title (§4 proposal)?
4. **B-01 on existing apps:** should 0.5.x warn, rather than refuse, when the unscopable modelled table was created by a migration that already ran, and refuse only for pending ones? And should `schema.table(name, fn, { global: true })` be allowed, so an existing table can be marked global without a rollback?
5. **`resource_type_conflict`:** accept the boot check proposed in §8?

## Changelog

- 2026-12-20: created (Draft).
