# RFC-0027: New public surface in framework 0.5.5, 0.5.6 and 0.5.7 (migration errors, `ResourceCatalog`, generated-resource access, teams generators, the https rule, browser 404s)

- **Status:** Accepted (2026-12-28, delegated by the project lead; decision #157). A retroactive record: everything in §1–§9 has shipped (§10 Q6). **Amendment 1** (2026-12-29, decision #173) records the 0.6 surface of §10 Q2, Q3, Q4 and Q6. **Amendment 2** (2027-01-01, decision #176) records the additive `ResourceDescription.global` mark
- **Created:** 2026-12-20
- **Revised:** 2026-12-20, after the review on [hub#64](https://github.com/vishwajit-vm/strutvane/pull/64): rewritten against the published code
- **Affects:** `@strutvane/framework` (contracts, core tokens, migrations, schema builder, ORM model options, console generators and reports, the generated CRUD resource's access, related checks, the HTTP error renderer, start checks), `@strutvane/auth` 0.5.4 (consumer of the new token, §3.3.3), the skeleton (`.env.example`, §5), create-strutvane (the installer half of B-14, not changed here)
- **Amends:**
  - [RFC-0003](0003-errors-and-messages.md): new codes registered with a catalog title while developer-facing CLI messages and hints stay in code (§4.1), and a second rendering of a 404 for browsers (§4.2);
  - [docs/17 §3](../17-integration-map.md#3-container-tokens-who-provides-what-who-uses-it-and-what-happens-if-its-missing): one container-token row, and one read of the app's `config/auth.ts` by the framework that the map did not list, recorded as a time-boxed exception that moves in 0.6 (§3.3.4; §10 Q2, [framework#84](https://github.com/vishwajit-vm/strutvane-framework/issues/84));
  - [docs/09 §1.4](../09-cli-reference.md#14-exit-codes): what exit code 5 covers (§3.4).
- **Source:** acceptance runs 2026-12-13 (D-19) and 2026-12-15 teams (B-01, B-02, B-03, B-04, B-10, B-11, B-14, B-18, B-26); [strutvane-framework#53](https://github.com/vishwajit-vm/strutvane-framework/issues/53) (interrupted MySQL migrations); the security review of 0.5.6 (H-1, related checks)
- **Read against (the published code is the truth):**
  - framework **v0.5.7** (npm `latest`, gitHead `6e21c65`); history from tags **v0.5.5** (`dcd5a7f`) and **v0.5.6** (`74168d4`, the merge of [framework#57](https://github.com/vishwajit-vm/strutvane-framework/pull/57));
  - auth **v0.5.4** (npm `latest`, gitHead `bf16657`).

## Summary

Three patch releases widened the framework's public surface without an RFC. This RFC writes that surface down as shipped, so reviewers can accept it as the record, or ask for changes in 0.6:

1. **0.5.5.** New stable codes on `MigrationError` and `SchemaError`, a new `MigrationEvent`, a `location` on `SchemaError`, two resume columns on the MySQL/MariaDB `migrations` table, and the rule that a statement the server refused is never adopted on resume.
2. **0.5.6.** A new contract `ResourceCatalog` and token `ResourceCatalogToken`; an **opt-in** setting `generatedResources` (`'admin-only'` by default, `'role-map'` to let the role map decide) with a new boot code `invalid_generated_resources`; two new codes (`database_permission_denied`, `tenant_column_missing`); two new root exports (`currentTeam`, `hasTeamRole`); generator flags for teams apps; a `migrate` refusal for **pending** migrations that leave a modelled team table without a tenant column; and related checks (includes, foreign keys, pivots) that use the related model's served policy.
3. **0.5.7.** `APP_REQUIRE_HTTPS` and one https rule for `APP_URL` (with a `doctor` check `app-url-https`); an HTML 404 for browser navigations with `Vary: Accept`; `OPTIONS` answered `204` on routed paths; a third constructor argument on `TenantRequiredError`; and new fields in `node strut permissions --json`.

No default access changed in 0.5.x: a generated resource without a policy file still serves admins only unless the app opts in (§3.3).

## 1. Motivation

- **D-19:** `t.name()`, `.notNullable()` and other Laravel/Knex names failed with "t.name is not a function". Developers need the file, the line and the right method.
- **framework#53:** on MySQL/MariaDB, DDL commits on its own. A run killed between a statement and its progress record left the next `migrate` failing on "Duplicate column name". Resuming must be safe and must never adopt a change someone else made.
- **B-01, B-03, B-04:** in a teams app the generators wrote tables, policies and seeders that tenancy then refused at runtime.
- **B-02:** with teams on, a generated resource without a policy served nobody: the team `owner` got 403, the platform admin `tenant_required`. The role map in `config/auth.ts` never reached these resources, and the provider didn't know each resource's tenant and owner columns, so its tenant-wildcard bound and `{ own: true }` grants failed closed.
- **B-14:** a missing database GRANT showed "Unexpected error … report the bug".
- **B-11:** a production app with an `http://` `APP_URL` started silently and sent its session cookie without `Secure`; one check spelled "https" one way, the cookie another.
- **B-18:** an API-only app answered a browser's wrong address with a raw JSON document, and a CORS preflight with `405`.
- **B-26:** seeders run without a tenant, and the `tenant_required` error suggested a fix that does not cover model queries.
- **Security review of 0.5.6 (H-1):** a related check (an `?include=`, a written foreign key) could be looser than the related model's own API.

## 2. Design: 0.5.5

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

`OrmUsageError` (its `code` is a `string`) gains `invalid_model_options` for `Model(table, options)` when `options` isn't an object. An unknown option key (`fillabel`, Eloquent's `guarded`) is a Node warning `STRUTVANE_UNKNOWN_MODEL_OPTION` in 0.5.x, announced to become `invalid_model_options` in 0.6 (§10 Q3). *(0.6: done, Amendment 1 §A2.1.)*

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

"Refused" means a server errno on an allowlist of "already exists / doesn't exist" errors (1050, 1051, 1054, 1060, 1061, 1022, 1068, 1091, 1146, 1826; MariaDB 1005 only with InnoDB errno 121). A connection error, timeout, shutdown or killed query is not a refusal. A refused **drop** whose object is gone is still recorded and skipped. Rollbacks get the same check and are marked as started before their first statement.

Two nullable columns are added to `migrations` on MySQL/MariaDB only: `rejected_at` (the statement the server last refused) and `statements_checksum` (`up:<sha256>` / `down:<sha256>` of the run's statement list). `migrate` adds them to an existing table in one `ALTER`, waiting at most 30 s for the metadata lock. Older framework versions keep working with the wider table.

### 2.4 Schema builder guard

`schema`, `t` and every column builder are wrapped so an unknown method throws `unknown_method` with a fix. Side effect: inside a migration, `typeof t.someMethod === 'function'` is now `true` for any name; calling an unknown one throws. TypeScript still refuses the same calls.

## 3. Design: 0.5.6 and 0.5.7

### 3.1 Contract `ResourceCatalog` (`@strutvane/framework/contracts`, 0.5.6)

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
  readonly ownerColumn?: string     // inferred: 'owner_id', else 'user_id', referencing users
  readonly global?: true            // Amendment 2: marked { global: true }, no tenantColumn
}

export interface ResourceCatalog {
  describe(type: string): ResourceDescription | undefined
}
```

Rules (normative, from the contract's TSDoc and the shipped implementation):

- **Field names** are column names. Two aliases are reserved: `tenantId` means `tenantColumn`, `ownerId` means `ownerColumn`. The framework puts both aliases on every record it passes to `PermissionProvider.can()` and maps them back when it turns a `filterFor()` result into a query. A provider must not invent other aliases.
- **Type** is `camelCase(singular(table))`: `order_items` → `orderItem`.
- **`undefined`** for a type with no table, an internal table (framework and identity tables), and a type **two tables share** (§3.3.2).
- **Columns** are described only for `text` (string, text, slug, enum), `uuid`, `integer` (id, integer, bigInteger, foreignId), `float` (double) and `boolean` columns. Dates, decimals and JSON are never described, so a rule can't compare them. This does **not** make memory and SQL agree on every comparison (text under MySQL/MariaDB's default case-insensitive collations does not); what holds is the narrow-only guarantee of §8.
- **Owner column** is inferred, not declared: `owner_id`, else `user_id`, when it references `users` (the same columns the generated API fills from the signed-in user). `node strut permissions` prints it (§3.7.5) so a developer can check it before opting in.
- **Global** *(Amendment 2, after 0.6.0)*: `global: true` only for a table created or marked `{ global: true }` that has no described `tenantColumn`; see §B1.

### 3.2 Token `ResourceCatalogToken` (`@strutvane/framework/core`, 0.5.6)

```ts
export const ResourceCatalogToken: Token<ResourceCatalog> = token<ResourceCatalog>('strutvane.resources')
```

- The v2 `Application` binds it among its defaults, only if nothing is bound yet: a provider's own binding wins.
- Its answers are derived from the registered schema and the ORM's tenant column, memoised per schema registration, so they are always the current boot's. Read it lazily (after boot): the schema isn't known before.
- The v1 runtime doesn't bind it. A consumer checks `container.has(ResourceCatalogToken)` first.

### 3.3 Who may use a generated resource without a policy file

#### 3.3.1 The opt-in `generatedResources` (0.5.6)

A generated CRUD resource **without** `app/policies/<model>.policy.ts`:

| `generatedResources` | Admins (`hasAdminRole`) | Everyone else |
|---|---|---|
| unset or `'admin-only'` (**the default**; what every release before 0.5.6 did) | Everything | Refused |
| `'role-map'` (opt in) | Everything | The bound `PermissionProvider` decides: `can(actor, '<type>.<ability>')` for `viewAny`, `create`; `can(actor, '<type>.<ability>', { type, id, record })` for `view`, `update`, `delete`, `restore`; lists use `filterFor(actor, '<type>.view', type)`. Without a provider: admins only again |
| anything else | Boot stops: `invalid_generated_resources` (§3.4) | |

- **Where it is read:** `auth.generatedResources` in the app's config tree when the app lists `auth` there, else the default export of the plain-data `config/auth.ts`, which the framework imports itself. A file that can't be loaded counts as the default (the auth package reports it). The value is bound under an internal token at boot; outside an app, or when never bound, the answer is `'admin-only'` (fail closed). *(0.6: read from `config/api.ts`, the token public in `/core`; Amendment 1 §A1.1–§A1.2.)*
- **Why opt in:** in an app whose roles grant `*` patterns (the skeleton's `member` has `*.viewAny`, `*.view`, `*.create`), switching on upgrade would hand those roles every policy-less resource without anyone deciding it. `node strut permissions` lists, per role, what the opt-in would open before it is turned on (§3.7.5).
- **Lists stay fail closed:** a provider filter the list query can't express exactly is narrowed, never widened (an unsupported part of an `and` lists nothing; an unsupported `or` branch is dropped; a missing or null actor value matches nothing). Every listed row is still checked with `view`, and the page's `total` is left out whenever a row was dropped. A class policy, once written, decides alone. `node strut models` and `node strut permissions` describe the fallback in force.

#### 3.3.2 Two tables, one resource type (0.5.6)

`describe()` never picks one of two tables that map to the same type (`people` and `persons` → `person`). Both are **not described**: the catalog answers `undefined` for the type, the role map never applies to either (admins only, and the provider is never asked about them), boot logs one warning per type naming the tables and the two fixes (rename a table, or write a policy file), and `node strut permissions` shows the tables as "not described: admins only". There is no `resource_type_conflict` code; whether 0.6 turns the warning into a boot error is §10 Q3. *(0.6: a boot error, `ambiguous_resource_type`, only with `'role-map'` and a policy-less generated resource; Amendment 1 §A2.2.)*

#### 3.3.3 How auth 0.5.4 consumes the catalog (decided by shipping)

Option (a) of this RFC's first draft shipped in `@strutvane/auth` 0.5.4 (`src/policy/catalog.ts`, `src/resource-catalog.ts`):

- `createPermissionProvider(policies, { …, catalog })` takes a lazy `catalog: () => ResourceCatalog | undefined` and builds a schema per resource type on first use.
- Auth's service provider passes `catalog` **only when `generatedResources` is exactly `'role-map'`** in its auth settings (`generatedResourcesOptIn`). Without the opt-in auth never reads the catalog, so `permissions.can()` from hand-written routes, screens and other packages is unchanged too.
- **Precedence:** the policy's own schema, then an explicit `schemas` entry, then the catalog. The catalog only fills a gap.
- **Checks (fail closed):** a description of another type, of an internal type or table (identity, tenancy, audit, framework bookkeeping), with an unsafe table name or a column listed twice gives no schema; a column with an unsafe name or unknown type is left out; `tenantColumn` must be a listed `text` or `uuid` column, else the resource counts as platform-wide; `ownerColumn` must be a listed `text`, `uuid` or `integer` column, else `{ own: true }` never matches.
- **Types:** `text`→`text`, `uuid`→`uuid`, `integer`→`int4`, `float`→`float8`, `boolean`→`bool`. An integer past 2^31−1 (actor id or row value), a value of the wrong type or a non-UUID actor id on a `uuid` owner column compares as unknown, which only narrows.
- **Range:** auth 0.5.4 requires `@strutvane/framework` `^0.5.6` as peer dependency and `strutvane.compat`. Where nothing is bound under the token (the v1 runtime), resources without a policy behave as before.

#### 3.3.4 What the framework reads from `config/auth.ts` (0.5.6; not on the integration map before this RFC)

Two read-only reads, both from the `auth` config tree or the imported `config/auth.ts`:

1. `generatedResources` at boot (`readGeneratedResources`, §3.3.1);
2. the **names** of `roles` (admin roles left out) for the `node strut permissions` report (`roleNames`, §3.7.5).

Role *decisions* still reach the framework only through `PermissionProvider`. But docs/17 said "the framework never reads role names", and D23 allows only listed connections. docs/17 §3 lists the read as a **time-boxed exception**, not a pattern to copy: it moves in 0.6 (the setting to a framework config file, role names from an optional `PermissionProvider` member; 0.6 still reads the old key with a deprecation warning, 0.7 stops), so D23's list of connections does not grow (§10 Q2, [framework#84](https://github.com/vishwajit-vm/strutvane-framework/issues/84)). *(0.6: moved; only a deprecated fallback remains until 0.7; Amendment 1 §A1.4.)*

#### 3.3.5 Related checks use the related model's served policy (0.5.6)

Includes, written foreign keys (`view` on the referenced row) and pivot writes (`update` on both parents) are checked with the policy the **related model's own API** is served under, resolved as boot resolves it: the serving controller's `policy`, else `app/policies`, else its `fallbackPolicy()`. Fail closed:

- a model served by controllers whose policies differ, or by one with none: admins only in related checks;
- a model served behind a route gate (`can:…`, or a role-style alias: `role`, `roles`, `permission`, `permissions`, `ability`, `abilities`, `admin`, `gate`): admins only in related checks, because a route gate can't be replayed for an include or a foreign key;
- a model no route serves: `app/policies`, else admins only.

A related check is never looser than the related model's own API. This can narrow existing apps (§5).

### 3.4 New codes and their exit codes

| Code | Thrown as | Where | CLI exit | HTTP |
|---|---|---|---|---|
| `migration_*` (every `MigrationErrorCode`, including the new `migration_interrupted`, `migration_statements_changed` and the resume-column `migration_locked`) | `MigrationError` | `migrate`, `migrate:*` | **1** | — |
| `SchemaError` codes (including the new `unknown_method`, `migration_error`) | `SchemaError` | migration replay, `make:migration`, `migrate` | **3** (also `migration_error`: the replay runs the migration's code to build the schema before any SQL, so its failure is a problem in the app's migration file, the same class as an invalid model definition; a migration that fails against the database is `MigrationError`, exit 1) | — |
| `tenant_column_missing` | issue code inside `ValidationError` (CLI code `validation_failed`), one issue per table, `path: [table]` | `migrate`, `migrate:fresh`, `migrate:refresh` in a teams app, before any SQL (§3.6) | **3** | — |
| `invalid_generated_resources` | `BootError` | boot, any command that loads the app | **3** | — |
| `insecure_configuration` (existing code, new cause: `APP_REQUIRE_HTTPS`, §3.7.1) | `BootError` | `start`, `dev`, before the port opens | **3** | — |
| `database_permission_denied` | `DatabaseAccessError` (`code`, `hint`, `grants: readonly string[]`; not exported) | `migrate`, `migrate:*`, `db:seed` on PostgreSQL `42501`, MySQL/MariaDB 1044, 1142, 1143, 1227 | **5** | Unchanged: a request that meets a missing GRANT stays 500 `internal_error`; role and database names are not for API clients |

The CLI maps these by error name (`src/console/framework/errors.ts`): `DatabaseAccessError` → 5; `MigrationError` and `SeederError` (a run that failed against the database) → 1; every other hinted error (`BootError`, `SchemaError`, `SandboxError`) → 3; `ValidationError` → 3. *(Also `OrmUsageError` → 3, its own branch since framework#62; Amendment 1 §A2.1.)*

**Exit code 5, decided:** docs/09 §1.4 said 5 covers "connection, migration failure", but the shipped CLI exits 1 for `MigrationError`, and 1 (`internal_error`) for an unreachable database or a refused login ([framework#60](https://github.com/vishwajit-vm/strutvane-framework/issues/60)). Exit codes never change meaning once released, and CI scripts already branch on the shipped behaviour, so **the documentation follows the code**: this PR changes docs/09 §1.4 to "5 = the database refused the rights a command needs (`database_permission_denied`)", and lists a failed migration under 1. framework#60 may later give connection failures their own codes and exit code. The framework's own `exit-codes.ts` TSDoc was corrected the same way ([framework#62](https://github.com/vishwajit-vm/strutvane-framework/issues/62), closed).

A wrong password (`28P01`, 1045) is deliberately not `database_permission_denied`: it's a login problem (framework#60). SQLite has no roles.

**B-10 adds no code.** Writing a `.hidden()` column stays 422 `unknown_field`, identical to an unknown name, so clients can't probe for hidden columns. The app logs one warning per column for the developer.

### 3.5 New root exports (`@strutvane/framework`, 0.5.6)

```ts
/** The team (tenant) the user acts in (`Actor.tenantId`), or undefined outside every team. */
export function currentTeam(user: AuthUser | null): string | undefined

/** True when the user acts inside a team and holds one of `roles` there. A platform role never counts. */
export function hasTeamRole(user: AuthUser | null, ...roles: readonly string[]): boolean
```

Used by the `make:policy --template team` stub.

### 3.6 Generators and the teams `migrate` check (0.5.6)

| Command | New flag / default | Writes |
|---|---|---|
| `make:migration create_*_table` | default in a teams app; `--global` | `t.tenant()` (the app's column); with `--global`, `{ global: true }` |
| `make:model` | default in a teams app; `--no-tenant` | the same |
| `make:policy` | `--template team` (the default when the table's create migration is found and has `t.tenant()`) | rules by team role: members list, view and create; owners update and delete; the row's tenant column must be the current team |
| seeder of a team table | — | skips on `migrate`, naming `node strut db:seed --class <Seeder> --tenant <team id>` |

These change only files generated from now on.

**The `migrate` check (B-01), as shipped.** In a teams app (`config/tenancy.ts` `enabled: true`), on the replayed schema, before any SQL runs:

| Table (not internal, not `{ global: true }`, without the tenant column) | `migrate` | `migrate:fresh` / `migrate:refresh` |
|---|---|---|
| Has an app model, and a migration **about to run** makes it so (creates it, or drops its tenant column) | **Refused**: `validation_failed` with one `tenant_column_missing` issue per table, exit 3; nothing is migrated | Refused (every migration is about to run) |
| Has an app model, but is **already** like that in the database | Warning naming the fix (add the column in a new migration); other migrations still run | Refused |
| Has no app model | Warning | Warning |

Rollback is never checked: a refused table can always be undone.

### 3.7 0.5.7 surface

#### 3.7.1 `APP_REQUIRE_HTTPS`

- **Values:** unset, empty, `false`, `0`, `no` or `off` (any case) mean off; **any other value means on**, so a typo fails closed.
- **On:** `node strut start` and `dev` with `APP_ENV=production` and a non-https `APP_URL` stop with `BootError` `insecure_configuration` before the port opens (exit 3).
- **Off (the 0.5.x default):** the same situation logs one error line (the finding and its fix) and the app starts.
- Other environments are not checked. Only the URL's origin is ever printed.
- **0.6** is announced to refuse by default ([framework#61](https://github.com/vishwajit-vm/strutvane-framework/issues/61); §10 Q1). The skeleton's `.env.example` lists the key, commented out with its explanation (on skeleton `main`).

#### 3.7.2 One https rule (`isHttpsAppUrl`)

"Is the app on https?" is answered in one place: `APP_URL` parses as a URL whose scheme is `https:` (the URL parser lower-cases the scheme, so `HTTPS://…` counts; a value that is not a URL is not https). The session, CSRF and maintenance-bypass cookies (`Secure` and the `__Host-` prefix), the start check, `security:check` and `doctor` all use it. Before 0.5.7 the session cookie used `appUrl.startsWith('https:')`.

**Upgrade effect:** an app whose `APP_URL` is https but not spelled with a lower-case `https:` at its very start (for example `HTTPS://app.example.com`) now gets `Secure` cookies and the session cookie name `__Host-<name>` instead of `<name>`. Its users are **signed out once** after the upgrade, because the browser still sends the old cookie name. Apps with a lower-case `https://` `APP_URL` are unchanged.

#### 3.7.3 Checks

- `node strut doctor` has a new check id **`app-url-https`**: a failure in production with a non-https `APP_URL` (doctor then exits 3, `doctor_failed`).
- `node strut security:check` reports the same text in its `https` finding. One text for `start`, `doctor` and `security:check`, so they never disagree.

#### 3.7.4 `TenantRequiredError` (`@strutvane/framework/database`)

```ts
constructor(table: string, source: 'query' | 'raw' = 'query', tenantFree?: string)
```

The optional third argument is the reason of the `runWithoutTenant(reason, …)` scope the query ran in. With it, the message of a model query adds that the scope covers hand-written SQL only and how to give the work a tenant (for `'seeders'`: `node strut db:seed --class <SeederName> --tenant <tenant id>`, or `runWithTenant` inside the seeder). The `'raw'` message also changed wording. The code stays `tenant_required`. (The root export `TenantRequiredError` is the data layer's class, unchanged.)

#### 3.7.5 `node strut permissions --json`

The `data` envelope gained, in 0.5.6, `exposure` (`{ role, where: 'platform' | 'team', model, abilities: string[] }`, what `'role-map'` gives or would give each non-admin role; abilities read `viewAny`, `create`, or `view|update|delete (all rows|some rows)`), `access` (`'admin-only' | 'role-map'`) and `rolesFound` (`false` when no non-admin role was found, which is why `exposure` is then empty); and in 0.5.7 `columns` (`{ model, table, described, tenantColumn, ownerColumn }` per policy-less generated resource; `null` when absent).

**Contract:** docs/09 §1.2 already makes `--json` a stable schema per command, so these fields are part of it. Decided at acceptance: fields may be **added** in a patch; renaming or removing one needs a minor release and an RFC (docs/09 §1.3 says so). The `abilities` strings are display text and may be reworded; tools should read `access`, `described` and the column fields.

#### 3.7.6 HTTP: browser 404s, `Vary`, `wantsJson()`

- A `GET`/`HEAD` that ends in **404**, with `text/html` in `Accept`, that is **not** `ctx.wantsJson()` (not under the API prefix, no `json` in `Accept`, not matched by the app's `shouldRenderJsonWhen()`) gets a small HTML page: status, title and trace id, nothing else (no stack, no path, no request value). Its headers: the error's own headers first, then `content-type: text/html; charset=utf-8`, its own CSP (`default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`) and `cache-control: no-store`, so an error can add headers but never loosen these. `HEAD` gets no body. Every other client keeps problem+json. This is a second rendering of the same `Problem` (§4.2).
- **Every** `GET`/`HEAD` 404 carries `Vary: Accept`, on the HTML page and on problem+json, so a cache never hands one to the other's client.
- `ctx.wantsJson()` now reads the path the router serves (percent-decoded), so `/%61pi/…` counts as the API prefix like `/api/…`.

#### 3.7.7 HTTP: `OPTIONS`

`OPTIONS` on a path that has routes answers **204** with `Allow: <methods>, OPTIONS` (RFC 9110 §9.3.7), and no CORS headers, so a cross-origin call is still blocked while CORS is off. Before, it was 405. `OPTIONS` on an unknown path is a 404. When CORS is **on**, the CORS middleware runs first and answers a preflight from an allowed origin itself (with its CORS headers); the 204 fallback only answers what CORS did not.

#### 3.7.8 Other 0.5.7 output changes (no new surface)

`migrate` announces `registered: API /api/<resource>` without a screen or menu entry when the app's `package.json` has no `@strutvane/ui`; `migrate`'s retry line for a team seeder names `db:seed --tenant`.

## 4. Codes and messages (amends RFC-0003)

### 4.1 New codes

None of these codes reaches an API client. Their message and hint are written in code, because they carry file names, SQL and role names; `MigrationError` has no catalog at all.

**Decided at acceptance (§10 Q5):** every code below is registered in the error registry (RFC-0003 §3), so the docs site's error reference lists it, with a catalog title `errors.<code>.title`. The full message and hint stay in code: they are developer output with live details, not translated UI text. RFC-0003's changelog records this as an amendment.

| Code | Proposed title (`errors.<code>.title`) | Message (as shipped, shortened) | Hint (as shipped, shortened) |
|---|---|---|---|
| `migration_interrupted` (refused) | Migration stopped: a change made elsewhere | `<migration>` stopped while migrating: the server refused statement N of M the last time it ran, yet its change is in the database now. Something other than this migration made it, so the migration does not adopt it. | Check `<what>`. Undo that change, then run the command again. Only if this migration should own it, record it: `UPDATE migrations SET progress = N …` |
| `migration_interrupted` (unclear) | Migration interrupted | `<migration>` was interrupted: statement N of M may or may not have taken effect, and the database doesn't clearly show which. | Check `<what>`; make the database match before or after the statement; if it took effect, record it with the `UPDATE` shown |
| `migration_statements_changed` | Migration compiles differently now | `<migration>` stopped after N statement(s), and this framework version compiles it to different statements than the run that started it. | Finish it with the version that started it, then update. Or make the database match the first N statements and clear the list: `UPDATE migrations SET statements_checksum = NULL …` |
| `migration_locked` (resume columns) | Migrations table is busy | Adding the resume columns to `migrations` waited 30 s for another session using the table. | Finish or close the other session (an open transaction, a GUI client, another app's migrator), then run again. |
| `unknown_method` | Unknown migration method | `` `t.email('email')` `` doesn't exist on the table builder. | Use `t.string('email')` (or did-you-mean), the list of column types, and a link to `docs/database.md` |
| `migration_error` | Migration code failed | The migration's own error message, with `file.ts:line:col` | The migration's own hint when it has one |
| `invalid_model_options` | Invalid model options | The options of `Model('<table>', …)` must be an object such as `{ fillable: ['title'] }`. | — (in the message) |
| `invalid_generated_resources` | Invalid `generatedResources` setting | `config/auth.ts sets generatedResources to <value>.` | Use `'admin-only'` (the default: resources without a policy file serve admins only) or `'role-map'` (the roles of `config/auth.ts` decide, admins always). *(0.6: the file it came from, `config/api.ts`, and new causes; Amendment 1 §A5.)* |
| `database_permission_denied` | Database refused the role | `<Engine> refused the role` (or `the migration role`) `"<user>" on database "<db>": <driver message>` | See the rules below |
| `tenant_column_missing` (issue) | — (an issue code) | "`<table>`" has no `<column>` column and is not marked global, but teams are on (`config/tenancy.ts`), so tenancy refuses every query on it and its API, screen and menu entry could never work. … Nothing was migrated. | Add `t.tenant()` to its migration (if it already ran: `migrate:rollback` first, or add the column in a new migration). If every team may see all of it, create it with `{ global: true }`. |

`insecure_configuration` and `tenant_required` are existing codes; 0.5.7 changes only their messages (§3.7.1, §3.7.4).

**`database_permission_denied` hint, as shipped (`src/database/access-errors.ts`).** Keys carry the connection's prefix (`DB_`, `DB_REPORTS_`). "The migration role" means `<prefix>MIGRATION_USERNAME` names a user other than the app's own.

- **PostgreSQL, the app's runtime role was refused:** the hint **leads with** setting `<prefix>MIGRATION_USERNAME` / `<prefix>MIGRATION_PASSWORD` to a role that owns the database. The runtime role is offered **only** `GRANT CONNECT ON DATABASE "<db>" TO "<user>";`, and only when the driver says it can't connect. It is **never** offered schema `CREATE` or table ownership: the runtime role must own and create nothing ([ADR-0007](../adr/0007-tenancy-rls-enforcement-rules.md) rule 4, an owner can turn row-level security off).
- **PostgreSQL, the migration role was refused:** `GRANT CONNECT ON DATABASE …`, `GRANT USAGE, CREATE ON SCHEMA "<schema>" TO "<role>";`, or `ALTER TABLE "<table>" OWNER TO "<role>";`, picked from the driver's message, or the steps in words when none fits.
- **MySQL/MariaDB:** `GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON \`<db>\`.* TO '<user>'@'<host>';` (not `ALL PRIVILEGES`) for the account the server named, with `_` and `%` in the database name escaped so the grant matches exactly one database. When the app's own account was refused, the hint leads with the `<prefix>MIGRATION_*` advice and offers the grant as the alternative. When the message names no account, or a name would need any other escaping, no statement is written; the hint says what to grant and how to find the account (`SELECT CURRENT_USER();`).
- Identifiers are quoted (`"…"` doubled for PostgreSQL). Statements are printed, never run. `grants` holds the same statements; the `--json` envelope carries only `code`, `message` and `hint` today ([framework#59](https://github.com/vishwajit-vm/strutvane-framework/issues/59) asks for `data.grants`).

### 4.2 Amendment to RFC-0003: a 404 can be `text/html` for a browser (0.5.7)

RFC-0003 §1 makes every error a problem+json `Problem`. From framework 0.5.7 a **404** has a second rendering of the same `Problem`: when the request is a `GET`/`HEAD` with `text/html` in `Accept` and the app doesn't answer it as JSON (`wantsJson()` false), the body is the HTML page of §3.7.6 (status, title, trace id) instead of problem+json. The `Problem` itself (status, code, trace id) is unchanged, and so are the server logs.

What clients must know: a client that sends `text/html` in `Accept` **without** `json` and outside the API prefix may receive `text/html` for a 404. A client that wants the problem body sends `Accept: application/problem+json` (or any `json`), or calls under the API prefix; then nothing changes. Responses that may differ carry `Vary: Accept`. Other statuses are not affected. RFC-0003's changelog records this amendment as proposed by this RFC.

## 5. Compatibility

**Widened unions.** Adding members to `MigrationErrorCode`, `SchemaErrorCode` and `MigrationEvent` breaks only code that switches over them exhaustively (a `never` check fails to compile). Decided: document these unions as open in their TSDoc ("new codes may arrive in any release; keep a default branch"), as RFC-0003 already says for clients reading `code`.

**`migrations` table (MySQL/MariaDB, 0.5.5).** Two nullable columns, added automatically; older versions ignore them. A downgrade keeps working.

**Schema builder guard (0.5.5).** `typeof t.x === 'function'` is now true for any name. No known app relies on feature-testing builder methods.

**`generatedResources` (0.5.6).** No default changed: without the setting, a policy-less generated resource serves admins only, as before. A value other than the two names stops the boot (`invalid_generated_resources`); no app had the key before 0.5.6. With `'role-map'`, roles with `*` patterns reach every policy-less resource: the upgrade note says to run `node strut permissions` first and to check the inferred owner column.

**auth 0.5.4.** Needs framework `^0.5.6`; install both together. Without the opt-in auth behaves as 0.5.3 for every caller.

**Related checks (0.5.6): can narrow existing apps.** An `?include=`, a written foreign key or a pivot write that names a model served behind a route gate (`can:…`, a role-style alias), or by controllers with different policies, is admins only now (403 or the include refused for others). It used to be checked with the model's `app/policies` file or not at all. Fix: put the rule in the related model's policy instead of on the route.

**The teams `migrate` check (0.5.6).** Only a **pending** migration that leaves a modelled team table without a tenant column is refused (exit 3). Tables already migrated like that only warn, so an existing app keeps migrating; `migrate:fresh` / `migrate:refresh` do refuse them (they run every migration again). The second half of the old open question (allowing `schema.table(name, fn, { global: true })` so an existing table can be marked global without a rollback) stays open: §10 Q4. *(0.6: allowed, Amendment 1 §A3.)*

**Same-type tables (0.5.6).** Two tables sharing one resource type are both not described (admins only) and warn at boot. An app that relied on the role map for one of them must rename a table or write a policy file.

**`APP_REQUIRE_HTTPS` (0.5.7).** Off by default in 0.5.x: production with a non-https `APP_URL` logs an error line and starts. The skeleton's `.env.example` should list the key (follow-up). 0.6 is announced to refuse by default (§10 Q1).

**One https rule (0.5.7): one-time sign-out for some apps.** Apps whose https `APP_URL` was not spelled with a lower-case `https:` at the very start get `Secure` cookies and the `__Host-` session cookie name; their users sign in again once. The upgrade notes must say so.

**`TenantRequiredError` (0.5.7).** An optional third constructor argument; code that constructs it with two arguments is unchanged. The message text changed (messages are not a stable contract).

**`permissions --json` (0.5.6, 0.5.7).** Additive fields (§3.7.5).

**HTTP (0.5.7).** A browser navigation to an unknown page gets HTML instead of JSON (§4.2); every GET/HEAD 404 gains `Vary: Accept`; `OPTIONS` on a routed path answers 204 instead of 405; `/%61pi/…` is treated as the API path by `wantsJson()`.

## 6. Process note

0.5.5 to 0.5.7 widened public unions, the `migrations` table, a contract, a token, a config key, CLI JSON and HTTP behaviour without an RFC. Adopted at acceptance (§10 Q6, framework#86): the framework's PR template asks "does this add an export, a code, a contract, a token, a config or env key, CLI JSON fields or an HTTP behaviour?", and a yes needs an RFC PR on the hub before the version PR merges. A short RFC like this one is enough for patch-sized surface. A CI step that diffs the public exports against the last release backs the question. *(As built: against the committed `public-api.json`; Amendment 1 §A4.)*

## 7. Alternatives

- **Hand auth a list of tables at boot instead of a token.** Rejected: the schema is known only after boot, and auth builds its provider in `register()`. A lazy token keeps install order irrelevant.
- **Put `ResourceCatalog` inside `PermissionProvider` (the framework passes the description with every call).** Smaller surface, but every `can()` and `filterFor()` call would carry the schema, and other consumers (a future audit or export add-on) couldn't reuse it.
- **Describe every column type.** Rejected: dates and decimals compare differently in memory and SQL.
- **A new `hidden_field` code for B-10.** Rejected: it would let clients probe for hidden column names (same rule as `include_not_allowed`).
- **Let the role map decide by default in a patch (this RFC's first draft, "option A").** Not shipped: it would open resources to `*` roles on `npm update`. Shipped as the opt-in instead; the 0.6 default is §10 Q1.
- **`describe()` returns the first table of an ambiguous type.** Rejected: it could describe the wrong table. Shipped: neither is described.
- **Refuse `migrate` for every unscopable modelled table, also already-migrated ones (the first draft's reading).** Not shipped: it would block unrelated migrations, which may be the very fix.

## 8. Security considerations

- **Nothing opens by default.** `generatedResources` defaults to `'admin-only'`; a typo stops the boot; auth wires the catalog only with the opt-in, so `can()` from other callers is unchanged.
- **Fail closed everywhere:** an unknown or ambiguous type returns `undefined`; an absent `tenantColumn` means platform-wide, which keeps tenant wildcards away; a provider filter the framework can't express exactly lists nothing; every row is checked with `view`.
- **The list guarantee is narrow-only, not equivalence.** The role-map list path renders a provider filter into list conditions itself (`scopeFromFilter` in `role-map-policy.ts`), a second SQL renderer outside auth's ADR-0008 property suite, and text under MySQL/MariaDB's default case-insensitive collations does not compare the same in SQL and in memory. What the shipped code guarantees: the filter is only ever narrowed, every listed row is re-checked with `view` in memory, and the page's `total` is omitted whenever a row was dropped, so a list never shows or counts a row `view` refuses. This is a recorded exception to ADR-0008's "each renderer gets its own property run" (decision #157): the property suite for this path is [framework#85](https://github.com/vishwajit-vm/strutvane-framework/issues/85), and **any change that makes `'role-map'` the default is gated on it** (§10 Q1).
- **Replaceable binding.** Any provider can bind its own `ResourceCatalog` before the default. Auth 0.5.4 checks every description (§3.3.3): a wrong `tenantColumn` can only narrow; a wrong but well-typed `ownerColumn` could widen `{ own: true }` grants, which is why the owner column is printed by `node strut permissions` for the developer to check. Code that rebinds the token has the same trust as code that binds `PermissionProvider`.
- **Integer width.** The catalog's `integer` covers 32-bit and 64-bit columns; auth compares as `int4`, and a value past 2^31−1 compares as unknown (never matches).
- **Related checks** are never looser than the related model's own API (§3.3.5).
- **No new information to clients.** `database_permission_denied` stays CLI-only; HTTP still answers 500 without role or database names. Hidden columns stay `unknown_field`. The HTML 404 shows only status, title and trace id, under a CSP that allows no script, request or framing, with `no-store`.
- **The runtime role is never told to create or own** (§4.1, ADR-0007 rule 4).
- **`APP_REQUIRE_HTTPS`** fails closed on unknown values; the printed `APP_URL` is its origin only, so credentials pasted into it are never logged.
- **Resume never adopts foreign changes.** A refused create is blocked by the `rejected_at` mark; a mismatched object is `unclear`; a changed statement list stops. The hints print the manual `UPDATE` but never run it.
- **SQL in hints** quotes identifiers. It is printed, never executed.

## 9. Decided by shipping (were open questions in the first draft)

1. **How auth consumes the token:** option (a), a lazy `catalog` option, only with the opt-in (§3.3.3).
2. **Default access:** opt-in `generatedResources: 'role-map'`, default `'admin-only'` (§3.3.1). Options A/B/C are withdrawn.
3. **B-01 on existing apps:** on `migrate`, refuse only for pending migrations; already-migrated tables and unmodelled tables warn; `migrate:fresh` / `migrate:refresh` refuse already-migrated modelled tables too, because they run every migration again (§3.6).
4. **Type-name collisions:** neither table is described; boot warns; no new code (§3.3.2).
5. **Exit code 5:** only `database_permission_denied`; docs/09 follows the code (§3.4).

## 10. Questions for the lead (answered 2026-12-28)

All six were answered on 2026-12-28 by the coordinator on the project lead's delegation ("wherever you need my permission … I approve"), taking the most conservative option consistent with D1–D24, ADR-0007/0008 and docs/17 (decision #157).

1. **0.6 defaults:** does `generatedResources` default to `'role-map'` in 0.6, or stay opt-in? Does 0.6 refuse a non-https production `APP_URL` by default ([framework#61](https://github.com/vishwajit-vm/strutvane-framework/issues/61))?
   - **Decision:** `generatedResources` **stays opt-in** (`'admin-only'` default) in 0.6; a later flip needs its own RFC and the property suite of [framework#85](https://github.com/vishwajit-vm/strutvane-framework/issues/85). `APP_REQUIRE_HTTPS` **refuses by default in 0.6** (framework#61), and `.env.example` documents the opt-out. Why: a flip would silently give `*` roles every policy-less resource; refusing plaintext production URLs is secure by default.
2. **The framework reading `config/auth.ts` (§3.3.4):** keep it and add a kind of connection, or move it?
   - **Decision: move it** in 0.6: `generatedResources` to a framework-owned config file, role names from an optional `PermissionProvider` member (a contract change, so a short RFC first); 0.6 reads the old key with a deprecation warning, 0.7 stops ([framework#84](https://github.com/vishwajit-vm/strutvane-framework/issues/84)). Until then docs/17 §3 records it as a time-boxed exception. Why: D23's six connections stay six, and no ADR has to widen docs/17 §2.
3. **Other announced 0.6 changes:** `invalid_model_options` for unknown `Model()` keys; should the ambiguous-type warning become a boot error?
   - **Decision:** yes to `invalid_model_options` in 0.6. The ambiguous type becomes a boot error **only** when `generatedResources` is `'role-map'` and the type has no policy file; otherwise it stays a warning ([framework#86](https://github.com/vishwajit-vm/strutvane-framework/issues/86)). Why: the warning case already fails closed (admins only); stopping boot there would break apps for no security gain.
4. **`schema.table(name, fn, { global: true })`:** allow it?
   - **Decision:** allow it, and make `node strut permissions` and `doctor` list every global table (framework#86). Why: it is an explicit change in a reviewed migration, and the rollback-only path pushes people to riskier manual SQL; listing global tables keeps the widening visible.
5. **Catalogs for CLI errors:** move CLI messages and hints into catalogs, or keep them in code with a registered title?
   - **Decision:** keep them in code with a registered catalog title (§4.1), recorded as an RFC-0003 amendment. Why: they carry live file names, SQL and role names for developers; translating them adds risk and no user value.
6. **Retroactive record:** accept this RFC as the record of shipped surface, and adopt §6's PR-template rule?
   - **Decision:** accept it, and adopt §6's rule, backed by a CI step that diffs the public exports against the last release so it is enforced rather than only asked (framework#86). Why: 0.5.5–0.5.7 showed that a question alone was skipped.

## Amendment 1 (2026-12-29): the 0.6 surface of §10 Q2, Q3, Q4 and Q6

- **Status:** Accepted (2026-12-29, by the coordinator on the project lead's delegation of 28 Dec; decision #173), after an architecture review.
- **Implementation:** [framework#113](https://github.com/vishwajit-vm/strutvane-framework/pull/113) (Q2, closes [framework#84](https://github.com/vishwajit-vm/strutvane-framework/issues/84)) and [framework#112](https://github.com/vishwajit-vm/strutvane-framework/pull/112) (Q3, Q4, Q6, closes [framework#86](https://github.com/vishwajit-vm/strutvane-framework/issues/86)). Target: framework **0.6.0**. By §6's rule this amendment merges before the 0.6.0 version PR.
- **Read against:** the PR heads `6a7739a` (#113) and `43130fd` (#112), not yet merged. Where a PR changes before it merges, the PR must still match this section, or this section is amended again.
- **Amends, besides this RFC:** [RFC-0001](0001-contracts-v0.md) (one optional `PermissionProvider` member, §A1.3); [docs/17 §2–§3](../17-integration-map.md#3-container-tokens-who-provides-what-who-uses-it-and-what-happens-if-its-missing) (tokens may carry a read-only value; a token row; the `config/auth.ts` exception narrowed to a deprecated fallback that 0.7 removes); [docs/09 §2](../09-cli-reference.md#2-project-commands) (`permissions --json` `globalTables`, doctor check `global-tables`).

§10 decided *what* 0.6 does. This amendment records *how*, as built, including the surface the two PRs add: one contract member, one public token and type, two codes (one new, one with a new cause), one schema option and type, one `--json` field, one doctor check, and the public-API check. §1–§9 stay the record of 0.5.5–0.5.7; where 0.6 changes them, a note there points here.

### A1. `generatedResources` moves to `config/api.ts`; role names from the provider (§10 Q2)

#### A1.1 Where the setting is read (0.6; replaces §3.3.1 "Where it is read")

`config/api.ts` is the framework's file for API settings that are not routing ([RFC-0010](0010-api-versions.md) §4), so the setting needs no new config file name. At boot, after every provider's `register()`:

| `config/api.ts` (`api` in the config tree, else the file itself, plain data or `defineConfig`) | `config/auth.ts` (`auth` in the tree, else the plain-data file; **deprecated**) | Result |
|---|---|---|
| unset | unset | `'admin-only'` (unchanged default; §10 Q1 keeps it opt in) |
| set | unset | its value |
| unset | set | its value, plus one warning per boot naming `config/api.ts` |
| set, same value | set | the value, plus one warning per boot to remove the old key once auth reads the token (§A1.2) |
| set, different value | set | **boot stops:** `invalid_generated_resources`, naming both values (the agree-warn / disagree-stop rule RFC-0010 §4 gives auth's `config/api.ts` keys) |

- A value other than `'admin-only'` or `'role-map'` in either file stops the boot with `invalid_generated_resources`; the message now names the file it came from.
- A `config/api.ts` that throws when loaded stops the boot (it is the framework's own file). A `config/auth.ts` that can't be loaded counts as not setting the key, as in 0.5.6: auth reports its own file, and the framework's file is the authority.
- `config/api.ts` is read even when the app's `config/index.ts` doesn't list it, as `config/tenancy.ts` is.
- The exported `ApiConfig` type (the shape of `config/api.ts`) gains `readonly generatedResources?: GeneratedResourcesAccess`, so a typed `config/api.ts` accepts the key. The same goes for whatever type the v2 `defineConfig` uses for `config/api.ts`, if it has one. Additive. **Merge condition of framework#113:** not there at `6a7739a`, and the public-API check can't see a new interface member (§A4).
- **0.7 stops reading `config/auth.ts`** for this key: a value left only there is then ignored, so the app falls back to `'admin-only'` (fail closed). The 0.6 warning says so.

#### A1.2 `GeneratedResourcesToken` and `GeneratedResourcesAccess` (public in `@strutvane/framework/core`, 0.6)

```ts
export type GeneratedResourcesAccess = 'admin-only' | 'role-map'
export const GeneratedResourcesToken: Token<GeneratedResourcesAccess> =
  token<GeneratedResourcesAccess>('strutvane.generatedResources')
```

Both existed since 0.5.6 as internal names in the HTTP layer, with the same key. 0.6 moves them to `/core` and exports them, because a permission package needs the opt-in and may not read a framework config file (docs/17 §2):

- **Provided by** the framework's v2 `Application`, bound by value in the kernel's `boot()`, which runs after every provider's `register()` and before any other provider's `boot()`. The value is the one §A1.1 resolved.
- **Used by** `@strutvane/auth` (planned in auth's next minor, [strutvane-auth#50](https://github.com/vishwajit-vm/strutvane-auth/issues/50)): it wires the `ResourceCatalog` into its role map only when the token resolves to `'role-map'` (§3.3.3), read lazily (in `boot()` or later, as the catalog already is). Auth must not read `config/api.ts` for this key.
- **Unbound** (the v1 runtime, or read before boot): consumers check `container.has(GeneratedResourcesToken)` and treat a missing binding as `'admin-only'`, which is narrower.
- **Packages never bind it.** It is the app's setting, not a service, and the framework enforces that. Its own decisions (the generated controller's fallback policy, the ambiguity check of §A2.2) use the value it resolved at boot, never a later lookup of the token. The kernel's start checks (`KERNEL_CHECKS`, after every provider's `boot()`) stop the boot with `invalid_generated_resources` if the token no longer resolves to that value. So the framework and the packages that read the token always act on one answer. **Merge condition of framework#113:** at `6a7739a` the generated policy looks the token up on every call.
- **Why the type is in `/core`, not `/contracts`:** it is the token's value type, a two-member string union, and the only readers resolve the token from `/core` anyway. No contract interface uses it. Moving it to `/contracts` later, re-exported from `/core`, would be additive.

#### A1.3 `PermissionProvider.roleNames()` (optional, `@strutvane/framework/contracts`, 0.6)

```ts
interface PermissionProvider {
  // … can, filterFor, filterableFields? as before
  /** The role names this provider knows. For reports only, never for decisions. */
  roleNames?(): Promise<readonly string[]>
}
```

- **Used only by `node strut permissions`** (and its `--json`), to ask `can()` / `filterFor()` once per role what `'role-map'` gives (§3.7.5). No authorization decision reads it.
- **Async, no arguments.** A provider backed by a remote service may await its lookup. It has no actor or tenant argument because the report asks about every role.
- **The framework cleans the answer:** admin roles (`hasAdminRole`), duplicates, empty strings and anything that is not a string are dropped, and the rest is sorted. Dropped values are never printed.
- **If it throws**, the error propagates and the `permissions` command fails. It never prints a partial report that could pass for a complete one.
- **Without the member**, 0.6 still reads the keys of `roles` from the auth config tree or `config/auth.ts`. This is deprecated, but nothing is logged at boot, because only a release of the provider can fix it (a refinement of §10 Q2's "with a deprecation warning", which still holds for `generatedResources`). The `permissions` report itself should say, in one line, that the names came from `config/auth.ts` and that 0.7 stops reading them, so 0.7's empty report (`rolesFound: false`) surprises nobody. It is not a merge condition and may follow in 0.6.x.
- **Contract change:** an optional member, so every existing provider still type-checks (an RFC-0001 amendment). Auth implements it from its role-map keys in its next minor ([strutvane-auth#50](https://github.com/vishwajit-vm/strutvane-auth/issues/50)). [RFC-0001](0001-contracts-v0.md)'s contract table records the member.

#### A1.4 What changes for the record of 0.5.x (§3.3.4)

The two reads of §3.3.4 stop being a source in 0.6: `generatedResources` comes from `config/api.ts` (§A1.1), role names from `roleNames()` (§A1.3). What remains until 0.7 is a **deprecated fallback** to the old keys, warned for `generatedResources`. docs/17 §3 records the token row and narrows its exception line to that fallback, so D23's six connections stay six. Nothing may copy the fallback as a pattern. 0.7 removes it, and the docs/17 line with it.

**The deprecation warning** goes through the app's logger (`logger.warn`, the default channel), not the `deprecations` channel: the skeleton sets `LOG_DEPRECATIONS_CHANNEL=null`, so a warning there would never be seen. This is the same choice RFC-0010 §5 made for its usage log. (Proposed [ADR-0020](../adr/0020-versioning-branches-and-support-policy.md) §8 would add a stable warning code and `STRUTVANE_DEPRECATIONS`. It is not accepted, and when it is, this warning follows it.)

### A2. Model options and ambiguous types become boot errors where §10 Q3 said (0.6)

#### A2.1 `invalid_model_options` for unknown keys

An unknown key in `Model(table, options)` (`fillabel`, Eloquent's `guarded`) throws `OrmUsageError('invalid_model_options')` when the model file is imported. The message keeps the did-you-mean or the Eloquent pointer and lists the options. Boot stops and the CLI exits **3** through the CLI's existing `OrmUsageError` branch ([framework#62](https://github.com/vishwajit-vm/strutvane-framework/issues/62)): `--json` carries `code` and `message`, with no separate hint. That branch is not in §3.4's list, which this amends: `OrmUsageError` → 3. framework#112 should add one CLI-level test: a model file with an unknown key, imported during boot, exits 3 and not `boot_failed`. The 0.5.x Node warning `STRUTVANE_UNKNOWN_MODEL_OPTION` is removed. It was never an exported name or a framework error code. This replaces the second sentence of §2.1's `OrmUsageError` paragraph from 0.6. Why: an ignored `fillable` or `hidden` silently changes what the API accepts or returns.

#### A2.2 `ambiguous_resource_type` (new `BootError`, exit 3)

§3.3.2 stays as written, with one exception. Boot stops with **`ambiguous_resource_type`** when **both** of these hold:

1. `generatedResources` resolves to `'role-map'` (§A1.1), and
2. a table of the clashing pair is served by a generated resource (`.strutvane/resources.json`) whose model is **not governed**.

A model is **governed** when `app/policies` has its policy, or `app/http/controllers/<model>.controller.ts` exists (that controller's own `fallbackPolicy()` decides). This is the rule `node strut permissions` already uses (`fallbackOf` plus the policy lookup). **Merge condition of framework#112:** at `43130fd` the rule exists twice (`governedModels` in `ambiguous-resource-types.ts`, and `fallbackOf` with `discover` in `inspect.ts`). The PR moves it into one helper that both call, so the report and the boot can't drift apart.

In every other case, boot logs the 0.5.6 warning and goes on: the default `'admin-only'`, every model governed, or no generated resource serving the tables. Those cases already fail closed (admins only), so stopping boot would break apps for no security gain (§10 Q3). The message names the models and both fixes (a policy file per model, or renaming a table in a new migration; while migrating, write the policies first or set `'admin-only'`). No API client sees the code.

### A3. `schema.table(name, fn, { global: true })` (§10 Q4, 0.6)

#### A3.1 API (`@strutvane/framework/schema`)

```ts
export interface AlterTableOptions {
  readonly global?: true
}
interface SchemaBuilder {
  table(table: string, define: (t: Blueprint) => void, options?: AlterTableOptions): void
}
// SchemaOperation's 'alterTable' member gains: readonly options?: AlterTableOptions  (present only when given)
```

- **Only `{ global: true }`.** These are refused with `SchemaError` `invalid_migration`, never ignored:
  - `{ global: false }`: a table can't be unmarked in place, because a tenant scope that appears on upgrade would hide rows other code relies on. To make it tenant data again, create a new table with `t.tenant()` and copy the rows.
  - `internal`: create-only, as before.
  - any other key, or options that are not an object.
- **A table with a tenant column is refused** with `invalid_tenancy`, whether the column already exists or the same call adds it, the same as `schema.create(…, { global: true })`. The mark is applied before the blueprint runs, so a marked table can never gain a tenant column later.
- **No SQL on any engine.** A global table has no tenant column, so it never had a tenant RLS policy (ADR-0007), and there is nothing to add or drop. The mark lives in the replayed schema state, like `schema.create`'s. Rolling back the migration that set it removes it, because the state is replayed. The replay sandbox's answer is parsed fail closed.
- The teams `migrate` warning for an already-migrated, modelled table without a tenant column (§3.6) and the ORM's unscopable-table message now name this fix instead of a rollback. That closes the second half of the old open question in §5.

#### A3.2 Global tables stay visible

Marking a table global widens who may read it, so it is always listed:

- **`node strut permissions`** prints a "Global tables" line when there is one. Its `--json` `data` gains **`globalTables: string[]`** (sorted table names, always present, `[]` when none). The field is additive, which §3.7.5 allows even in a patch.
- **`node strut doctor`** adds the check **`global-tables`** (status `ok`, with the table names and a hint to confirm each is meant to be shared) when at least one table is global. The hint should also say that the rows already in the table become readable by every team. It never fails the doctor run, because a global table is a deliberate, reviewed choice.

### A4. The public-surface rule, enforced (§6, §10 Q6)

- **PR template.** The framework's `.github/PULL_REQUEST_TEMPLATE.md` (repo-owned, not synced) asks §6's question as seven checkboxes: an export, an error code, a contract, a container token, a config or env key, a `--json` field, an HTTP behaviour. A yes links a hub RFC PR (or an amendment like this one), which merges before the version PR.
- **The check.** `scripts/public-api.mjs` reads the built `.d.mts` of every `package.json` `exports` entry that has a string `types` condition (at `43130fd` it skips one without it, so `./package.json` is skipped; it should fail instead on any other subpath whose types it can't read) with the TypeScript checker (aliases resolved) and lists each export as `value`, `type` or `value+type`. `--check` compares that list with the committed **`public-api.json`** and fails on any added (`+`), removed (`-`) or re-kinded (`~`) name. The failure says how to update the snapshot (`--write`) and that an RFC PR is needed. `npm run ci` ends with `--check`, so the synced workflows enforce it without a workflow change.
- **Decided: compare with the committed snapshot, not with the last release's tarball** (this refines §10 Q6's "against the last release"). The gate needs no network and answers the same on every machine. Every release commit passes `--check`, so the snapshot at each release tag *is* that release's surface. The diff of `public-api.json` between two tags is the surface change between them, and every change to the file shows up in a reviewed PR.
- **What it does not catch.** It checks names and kinds only. Interface members (such as §A1.3), parameters (§A3.1), union members (§5), `--json` fields, config and env keys, error codes and HTTP behaviour still depend on the template question and review. A signature-level report can extend the check later. It is not required for 0.6.
- **Merge order.** Once #112 merges, every open framework PR that changes exports (#113, the 0.6.0 train branches) fails `--check` until it runs `node scripts/public-api.mjs --write` and commits the result. That is intended. #112 and #113 also touch the same boot code: whichever merges second adopts the three-argument `readGeneratedResources`, the ambiguity warning's new wording (no `config/auth.ts`), the boot-time value of §A1.2, and test fixtures that set `generatedResources` in `config/api.ts`.

### A5. Codes added or changed by this amendment (amends §3.4 and §4.1)

| Code | Thrown as | Where | CLI exit | Title (`errors.<code>.title`) | Message (as built, shortened) |
|---|---|---|---|---|---|
| `invalid_model_options` (new cause: unknown key) | `OrmUsageError` | importing a model file, so boot and every command that loads models | **3** | Invalid model options | `` Model('<table>', { <key>: … }) is not a model option. `` did-you-mean or the Eloquent pointer, the list of options, "Remove or rename the key." |
| `ambiguous_resource_type` (new) | `BootError` | boot (§A2.2) | **3** | Two tables share a resource name | The tables `<a>` and `<b>` share the resource name "`<type>`", so the role map can't apply to them, yet `<Model> (<table>)` has no policy file. Hint: a policy file per model (`node strut make:policy <Model>`), or rename a table in a new migration |
| `invalid_generated_resources` (new causes: the two files disagree; the token was rebound after boot, §A1.2; the message names the file) | `BootError` | boot (§A1.1) | **3** | Invalid `generatedResources` setting | `config/api.ts sets generatedResources to '<a>', but config/auth.ts sets it to '<b>'.` Hint: keep one answer in `config/api.ts`. Unknown values: `<file> sets generatedResources to <value>.` |
| `invalid_migration`, `invalid_tenancy` (existing `SchemaError` codes, new causes) | `SchemaError` | migration replay (§A3.1) | **3** | unchanged | the refusals of §A3.1 |

**Registry (§4.1, §10 Q5).** §10 Q5's decision stands: every CLI code of this RFC, `ambiguous_resource_type` included, is registered with a catalog title. Framework 0.5.5–0.5.7 shipped without registering any of them, and #112 doesn't either. Registering them one by one would split one job, so **0.6.0 is not blocked on it**: the codes are registered together in one framework change before **0.7.0** ([framework#116](https://github.com/vishwajit-vm/strutvane-framework/issues/116)), and the docs site's error reference lists them from then on. This is not a security default: no API client sees these codes.

### A6. Decisions to confirm in the two PRs, resolved

Each PR body listed decisions for review. Each adopts the PR's choice unless it conflicts with D1–D24, an accepted ADR or a security default. None does. Four are adopted with a stated refinement: #113 Q1 (`ApiConfig`, §A1.1), #113 Q7 (a line in the report, §A1.3), #112 Q1 (§A5) and #112 Q5 (§A4). Separately, the review asked for three merge conditions: #113 types `ApiConfig` and enforces the boot-time value (§A1.1, §A1.2); #112 keeps one "governed" helper (§A2.2).

**[framework#113](https://github.com/vishwajit-vm/strutvane-framework/pull/113) (Q2):**

| # | The PR's choice | Resolution |
|---|---|---|
| 1 | The file is `config/api.ts` | **Adopted with a refinement.** RFC-0010 §4 already makes it framework-owned for non-routing API settings, so no new file name is needed. Refinement: `ApiConfig` gains the key, a merge condition (§A1.1) |
| 2 | Read `config/api.ts` even when `config/index.ts` doesn't list it; if it throws, boot stops; a throwing `config/auth.ts` counts as unset | **Adopted.** It matches `config/tenancy.ts`. Failing on the framework's own file is fail closed, and auth reports its own file (§A1.1) |
| 3 | Disagreement stops boot, reusing `invalid_generated_resources`; agreement warns | **Adopted.** It is RFC-0010 §4's rule, and a reused code needs no new registry entry (§A5) |
| 4 | The deprecation warning goes to the default log (`logger.warn`), not the `deprecations` channel | **Adopted.** That channel is `null` in the skeleton, and RFC-0010 §5 made the same choice. Proposed ADR-0020 is not in force (§A1.4) |
| 5 | `GeneratedResourcesToken` becomes public | **Adopted.** Without it auth can't learn the opt-in and would never wire the catalog (narrower, but broken). Recorded in docs/17 §3. "Packages never bind it" is enforced by a boot check (§A1.2) |
| 6 | `roleNames()` is async with no arguments; a throw fails the report | **Adopted.** A report never prints partial data (§A1.3) |
| 7 | The `config/auth.ts` fallback for role names stays silent | **Adopted with a refinement.** Nothing is logged at boot, because only a provider release can fix it. The `permissions` report should say where the names came from (§A1.3) |

**[framework#112](https://github.com/vishwajit-vm/strutvane-framework/pull/112) (Q3, Q4, Q6):**

| # | The PR's choice | Resolution |
|---|---|---|
| 1 | `ambiguous_resource_type` is not added to the error registry, like every other CLI code of this RFC; one follow-up registers them all | **Adopted with a refinement.** §10 Q5 stands. The follow-up is required before 0.7.0, and 0.6.0 is not blocked (§A5) |
| 2 | A model is covered by a policy file **or its own controller**, the `permissions` rule; tables no generated resource serves never stop boot | **Adopted.** The stricter reading would stop boot for controllers whose `fallbackPolicy()` already decides, so the role map's promise isn't broken there. One helper for report and boot is a merge condition (§A2.2) |
| 3 | `schema.table` accepts only `{ global: true }`; no unmarking in place; `internal` stays create-only | **Adopted.** Unmarking in place would hide rows on upgrade, and rollback undoes the mark (§A3.1) |
| 4 | Marking a table global runs no SQL on any engine | **Adopted.** A global table has no tenant column, so it never had a tenant RLS policy (ADR-0007 is unaffected). Covered by compile tests on all four dialects (§A3.1) |
| 5 | The check compares with the committed `public-api.json`, not the last release's tarball | **Adopted with a refinement of §10 Q6's wording.** Equivalent at every release tag, needs no network, and is reviewed in each PR. Its limits are recorded (§A4) |
| 6 | `permissions --json` field `globalTables`; doctor check id `global-tables`, shown only when a table is global | **Adopted** (§A3.2) |
| 7 | The Q6 changeset is a patch | **Adopted.** It costs one CHANGELOG line, it records the process change, and it folds into 0.6.0 anyway |

### A7. Compatibility (0.6.0, a minor: breaking changes allowed under plain 0.x, decision #137)

- **`invalid_model_options`:** an app with an unknown model option key, which 0.5.x warned about, stops booting until the key is fixed. The upgrade note says how.
- **`ambiguous_resource_type`:** only apps with `'role-map'` and a policy-less generated resource on a clashing table. Apps on the default don't change.
- **`generatedResources`:** nothing breaks in 0.6, because the old key still works with a warning. 0.7 removes it.
- **Mixed versions with auth:** with auth ≤ 0.5.x, which reads only its own `config/auth.ts` key, keep the key in both files with the same value until auth reads the token. The changeset says so. If the app sets `'role-map'` only in `config/api.ts`, an older auth never wires the catalog, so tenant wildcards and `{ own: true }` grants match nothing on policy-less resources. That is narrower, never wider.
- **`roleNames()`, `AlterTableOptions`, `SchemaOperation.alterTable.options`, `globalTables`, `global-tables`:** additive. Code that switches over `SchemaOperation` and rebuilds `alterTable` members by hand must carry `options` along.
- **Follow-ups outside the framework:** auth reads the token and implements `roleNames()` ([strutvane-auth#50](https://github.com/vishwajit-vm/strutvane-auth/issues/50)). The skeleton ships `config/api.ts`, listed in `config/index.ts`, with `generatedResources: 'admin-only'` and its comment, and takes the key out of `config/auth.ts`; create-strutvane re-vendors it and writes the opt-in there ([strutvane-skeleton#25](https://github.com/vishwajit-vm/strutvane-skeleton/issues/25)). The strutvane-docs 0.6 upgrade guide covers every item of this section.
- **Upgrade notes** also repeat §3.7.2's one-time sign-out for apps upgrading from before 0.5.7. The `APP_REQUIRE_HTTPS` default flip (§10 Q1, framework#61) is a separate 0.6 change, outside this amendment.

### A8. Security considerations

- **Nothing opens by default.** `generatedResources` still defaults to `'admin-only'`. A typo in either file stops the boot. Disagreeing files stop the boot, so the framework never acts on an answer the app didn't give consistently.
- **Fail closed:** an unbound token means `'admin-only'`; a throwing `config/api.ts` stops the boot; 0.7's removal of the fallback falls back to `'admin-only'`.
- **`roleNames()` decides nothing.** A provider that lies there changes only the report, never access. Non-string values are dropped, never printed.
- **The token** carries the app's setting. Rebinding it has the same trust as binding `PermissionProvider` (§A1.2).
- **Global tables** widen reads only through an explicit line in a reviewed migration. Unlike `schema.create(…, { global: true })`, which starts empty, `schema.table(…, { global: true })` makes the rows **already in the table** readable by every team at once. The refusal checks the app's configured tenant column, so a table that records ownership under another column, or through a foreign key to the tenants table, is not refused: the migration's reviewer decides. Global tables can't be unmarked in place, and `permissions` and `doctor` always list them.
- **`invalid_model_options`** stops a model whose `fillable` or `hidden` would otherwise be silently lost.
- **`ambiguous_resource_type`** stops boot only where the developer's opt-in would silently not apply. Every other case stays admins only.
- **The public-API check** backs review. It doesn't replace it, and its limits are listed in §A4.
- No new information reaches API clients: every code in §A5 is CLI or boot only.

## Amendment 2 (2027-01-01): `ResourceDescription.global`

- **Status:** Accepted (2027-01-01, by the coordinator on the project lead's delegation of 28 Dec; decision #176), the way decision #173 accepted Amendment 1. This amendment is additive only: one optional member of a value the framework produces.
- **Implementation:** [framework#171](https://github.com/vishwajit-vm/strutvane-framework/pull/171) (fixes [framework#170](https://github.com/vishwajit-vm/strutvane-framework/issues/170)). Consumer: [strutvane-auth#56](https://github.com/vishwajit-vm/strutvane-auth/pull/56) (for [strutvane-auth#51](https://github.com/vishwajit-vm/strutvane-auth/issues/51)). Target: the first framework release after 0.6.0 that carries framework#171. The PR text says 0.6.1, but its changeset is `minor`, so the release that ships it records the number. By §6's rule this amendment merges before that version PR.
- **Read against:** the PR head `5510452`, not yet merged. If the PR changes before it merges, it must still match this section, or this section is amended again.
- **Why:** in a teams app with `generatedResources: 'role-map'`, a team role got 403 on `{ global: true }` tables (categories, countries). Before this mark, a provider could only see "no `tenantColumn`", which §3.1 tells it to read as platform-wide. So it could not tell data every team may read on purpose (§A3.2) from a table that only lacks a tenant column. The framework already knew which tables are global. `describe()` now says so.

### B1. Contract and rule (amends §3.1)

```ts
export interface ResourceDescription {
  // … §3.1 unchanged …
  readonly global?: true
}
```

- **Rule (normative):** the framework's catalog (`createResourceCatalog().describe()` and `describeTable()`) sets `global: true` only for a table created or marked `{ global: true }` (`schema.create`, or `schema.table` per §A3.1) that has **no** described `tenantColumn`. It never appears next to `tenantColumn`. The schema refuses that pair, and a snapshot that holds it anyway is described as team data, the narrower reading. Every other resource is described exactly as before, without the member. The mark is read whether teams are on or off, and descriptions stay frozen.
- **Meaning for providers:** `global: true` marks shared data that every team may read by design. A provider *may* let tenant roles read such a resource. It must keep treating a resource with neither `tenantColumn` nor `global` as platform-wide (fail closed). The mark never widens writes by itself. `@strutvane/auth` (strutvane-auth#56) lets a tenant role's `viewAny` / `view` wildcards reach a global resource, and nothing more: writes, `scope: 'any'` roles, unmarked tables and `wildcardExclude` stay closed.

### B2. Compatibility

- **Additive.** The new member is optional, on a value the framework produces. Every existing provider and every replacement catalog (§8 "Replaceable binding") still type-checks, and a provider that ignores the member behaves exactly as before.
- **Public-API check (§A4):** the check lists names and kinds only, so a new interface member doesn't change `public-api.json`. This section and the framework PR template's "contract" checkbox are the record.
- **Mixed versions:** auth releases that don't read `global` keep answering 403 for tenant roles on global tables (narrower, never wider). An auth that reads it, running on a framework that never sets it, sees no change.

### B3. Security considerations

- **Reads only, and only through the provider.** The mark grants nothing itself. Global tables are already readable by every team at the data layer (no tenant scope, §A3, ADR-0007), and stay listed by `permissions` and `doctor` (§A3.2). Access still goes through `PermissionProvider`.
- **A replacement catalog** that sets `global` wrongly can widen reads only as far as the bound provider allows for global resources (auth: reads only). That is the same trust as binding `PermissionProvider` itself.
- **Fail closed:** the mark is absent wherever the framework can't prove both conditions, including a snapshot that also holds a tenant column.

### B4. Not changed

- The framework's `roleMapPolicy`: it puts every ability and the list scope to the bound provider, which reads the catalog itself through `ResourceCatalogToken`. Copying the read-only rule into the policy would put one decision in two places that could drift. The policy's own table-level rule ("not described → admins only") is untouched.
- The record aliases (§3.1): a global table has no tenant column, so `recordFor()` passes no `tenantId` alias.
- `node strut permissions --json`, the codes of §4.1 and §A5, docs/17 (no new connection: the catalog is already read through `ResourceCatalogToken`), and RFC-0001 (`ResourceCatalog` isn't in its table).

## Changelog

- 2026-12-20: created (Draft), against framework 0.5.5 and the open framework#57.
- 2026-12-20: revised after the review on hub#64. Read against the published framework 0.5.7 and auth 0.5.4: the 0.5.6 default-access change is recorded as the shipped opt-in (`generatedResources`, `invalid_generated_resources`); the B-01 refusal as shipped (pending migrations only); same-type tables as shipped (neither described); auth's option (a) as decided; the 0.5.7 surface added (§3.7); an exit code per code, with docs/09 §1.4 corrected; the `database_permission_denied` hint as shipped (never `CREATE` for the runtime role); the ADR-0008 claim narrowed to what holds; the HTML 404 recorded as an RFC-0003 amendment (§4.2); the framework's reads of `config/auth.ts` listed in docs/17 and flagged (§10 Q2). Renamed from `0027-framework-0.5.5-0.5.6-surface.md`.
- 2026-12-28: **accepted** on the project lead's delegation (decision #157) after an architecture review. §10 answered; the `config/auth.ts` read recorded as a time-boxed exception that moves in 0.6 (framework#84); the second list renderer recorded as an ADR-0008 exception gated by framework#85; why `migration_error` exits 3; `OPTIONS` with CORS on; the `migrate:fresh` case in §9; follow-ups linked (framework#62 done, skeleton `.env.example` done, framework#84–#86); docs/09 and RFC-0003 updated.
- 2026-12-29: **Amendment 1** accepted on the project lead's delegation (decision #173) after an architecture review: the 0.6 surface of framework#112 and framework#113. `generatedResources` in `config/api.ts` with a deprecated `config/auth.ts` fallback until 0.7; `GeneratedResourcesToken`/`GeneratedResourcesAccess` public in `/core`; optional `PermissionProvider.roleNames()`; `invalid_model_options` for unknown keys; `ambiguous_resource_type`; `schema.table(…, { global: true })` with `AlterTableOptions`; `globalTables` and the `global-tables` doctor check; the public-API snapshot check. The fourteen decisions the two PRs asked to confirm are resolved in §A6. The review's findings are folded in: three merge conditions (§A1.1, §A1.2, §A2.2), the RFC-0001 table, the `OrmUsageError` exit path, the follow-up issues framework#116, strutvane-auth#50 and strutvane-skeleton#25, and existing rows of a newly global table (§A8). docs/17 §2–§3 and docs/09 updated.
- 2027-01-01: **Amendment 2** accepted on the project lead's delegation (decision #176): `ResourceDescription.global?: true`, set by the framework's catalog only for `{ global: true }` tables without a described tenant column ([framework#171](https://github.com/vishwajit-vm/strutvane-framework/pull/171), framework#170). Additive; providers that ignore it are unchanged; auth reads it for read wildcards only (strutvane-auth#56). §3.1 notes the member.
