# Settings: Low-Level Design

> **npm:** `@strutvane/settings` · **Version read:** 0.0.0
> **Code read from:** the snapshot of branch `feat/settings-0.1`
> **Laravel equivalent:** `spatie/laravel-settings` · **Status:** not released
> **Other files:** [HLD](HLD.md) · [architecture index](../README.md)

## 1. Source layout

```text
src/
  index.ts           # public barrel
  provider.ts        # createSettingsProvider, default provider, boot checks, hook
  define.ts          # defineSettings, group checks, SettingsDefinitionError
  fields.ts          # s.string, integer, number, boolean, enum, list, custom
  manager.ts         # SettingsManager: get, set, forget, snapshot, write
  values.ts          # payload format, patch checking, resolving values
  secrets.ts         # purpose-bound encryption codec
  cache.ts           # SettingsCache: cached rows per owner and group
  json.ts            # strict JSON reader and copier
  config.ts          # config/settings.ts validation
  messages.ts        # message catalog
  tokens.ts          # SettingsToken, SettingsGroupsToken
  installer.ts       # install:settings and uninstall
  install/
    stubs.ts         # config, migration, example, provider templates
    patch.ts         # pure text edits of providers.ts and config/index.ts
  http/
    handler.ts       # GET list, GET group, PATCH group
    problems.ts      # problem codes, issue(), problemResponse()
    body.ts          # bounded body reading
    limiter.ts       # in-memory fixed-window rate limit
  store/
    store.ts         # SettingsStore: parameterised SQL
    tables.ts        # createSettingsTables, RLS statements
```

## 2. Public API

Entry points `.`, `./provider`, `./installer`.

| Group | Exports |
|---|---|
| Declare | `defineSettings`, `s`, `SettingField`, `humanize`, `checkGroupDefaults`, `checkUniqueNames`, `SettingsDefinitionError`, `MAX_FIELDS`, `SETTINGS_SCOPES` |
| Use | `SettingsManager`, `SettingsOwnerError`, `SettingsToken`, `SettingsGroupsToken` |
| HTTP | `createSettingsHandler`, `DEFAULT_BASE_PATH`, `WIRE_VERSION` |
| Storage | `SettingsStore`, `SettingsCache`, `cacheKey`, `createSettingsTables`, `tenantRlsStatements`, `GLOBAL_TABLE`, `TENANT_TABLE` |
| Helpers | `readJson`, `toJsonValue`, `secretCodec`, `secretPurpose`, `readConfig`, `formatMessage`, `SETTINGS_PROBLEM_CODES`, limits (`MAX_PAYLOAD_BYTES`, `MAX_DEPTH`, `DEFAULT_*`) |

`/provider`: `createSettingsProvider({ groups?, messages? })`, `HOOK_NAME = 'settings.serve'`, `tenancyOf`, default export (groups from `SettingsGroupsToken`).

```ts
// The manager (server code, trusted: no permission checks)
get(group, owner?, { fresh? })            // typed values, secrets in clear
set(group, patch, owner?, { revision? })  // returns new values
forget(group, owner?)                     // back to defaults, revision moves on
snapshot(group, owner?)                   // values, secretsSet, revision, updatedAt
write(group, patch, owner?, { revision? })
owner(group, owner)                       // OwnerRef
```

**Framework subpaths:** `@strutvane/framework`, `/contracts`, `/core`, `/database`, `/devkit`, `/schema` (generated migration).

## 3. Module by module

### 3.1 Declarations

```mermaid
%% Field builders and groups.
classDiagram
  class SettingField {
    +default(value) SettingField
    +nullable() SettingField
    +secret() SettingField
    +label(text) SettingField
    +help(text) SettingField
    +validate(value) FieldResult
    +describe() FieldDescriptor
  }
  class SettingsGroup {
    +name string
    +scope string
    +permissions SettingsPermissions
    +fields object
    +defaults object
  }
  SettingsGroup *-- SettingField : has many
```

1. Each modifier returns a new field. A field also implements Standard Schema.
2. `defineSettings` checks the group name (`^[a-z][a-z0-9_]{0,47}$`), field names, at most 100 fields, a default on every field, permission shape `resource.action`.

| Builder | Checks and issue codes |
|---|---|
| `s.string` | max 1,000 by default; `too_short`, `too_long`, `invalid_format`, `invalid_characters`; `g`/`y` patterns refused |
| `s.integer`, `s.number` | safe integer or finite; `too_small`, `too_big` |
| `s.boolean` | `invalid_type` |
| `s.enum` | `not_in_list` |
| `s.list` | up to 100 items; `too_few_items`, `too_many_items`, `duplicate_item` |
| `s.custom` | any Standard Schema, JSON output up to 16 KiB; `invalid_value`, `too_large` |

A secret field's default, pattern and enum values are left out of `describe()`.

### 3.2 Manager and store

```mermaid
%% The service and its collaborators.
classDiagram
  class SettingsManager {
    +get(group, owner) Promise~object~
    +set(group, patch, owner) Promise~object~
    +forget(group, owner) Promise~void~
    +write(group, patch, owner) Promise~SettingsSnapshot~
  }
  class SettingsStore {
    +read(owner, group) Promise~StoredRow~
    +insert(owner, group, payload, now) Promise~bool~
    +update(owner, group, payload, revision, now) Promise~bool~
    +delete(owner, group) Promise~bool~
  }
  class SettingsCache {
    +get(owner, group) Promise~StoredRow~
    +put(owner, group, row) Promise~bool~
    +forget(owner, group) Promise~void~
  }
  SettingsManager --> SettingsStore
  SettingsManager --> SettingsCache
```

1. Every statement is parameterised. Tenant statements run inside `runWithTenant` with `unsafeRaw(TENANT_SQL_REASON)` and the tenant option.
2. Cache keys are `strutvane-settings:v1:<scope>:<sha256 of owner and group>`, with a per-tenant cache view when the store supports it.

## 4. Flows in detail

### 4.1 `#persist` (the write loop)

```mermaid
%% Read, compute, compare and swap, at most 3 times.
sequenceDiagram
  autonumber
  participant P as persist
  participant S as Store
  participant C as Cache
  loop up to 3 attempts
    P->>S: read row
    P->>P: check expected revision
    P->>P: build next payload
    alt no row yet
      P->>S: insert revision 1
    else
      P->>S: update where revision matches
    end
  end
  P->>C: after commit put the new row
```

1. and 2. A given `revision` that differs throws `stale_record`.
3. `applyChanges` seals secrets, deletes a `null` secret and drops keys no longer declared. Payloads over 65,536 bytes are refused.
4. to 6. Losing a race returns zero affected rows, so the loop re-reads. After three failures it answers `stale_record`.
7. The cache is updated after the commit; if the put fails, the key is forgotten.

`forget` stores an empty payload with the next revision, so old revisions still conflict.

### 4.2 Request handling

1. No actor: `unauthenticated`. Then the rate limiter (`<type>:<id>`, fixed 60 s window, at most 10,000 actors tracked).
2. Path must be the base path, or base path plus one group segment.
3. `ownerFor`: app groups always; tenant groups only with tenancy and a trusted tenant; user groups only for actors of type `user`.
4. No `view` permission or no owner: `not_found`.
5. `PATCH` needs `mayUpdate`; app groups cannot be updated while inside any tenant.
6. `readPatch`: content type, size, UTF-8, strict JSON, only `values` and `revision`.
7. `manager.write`; a `ValidationError` becomes `validation_failed` with paths under `values`; a `ConflictError` becomes `stale_record`.

### 4.3 Boot checks

`checkUniqueNames`, `checkGroupDefaults` (awaits async fields), tenant groups need tenancy, secret fields need `EncrypterToken`, then the handler is registered on `HTTP_HOOKS.request` after `auth.identity` unless `http` is `false`.

### 4.4 A read in detail

```mermaid
%% manager.ts snapshot()
sequenceDiagram
  autonumber
  participant M as snapshot
  participant C as SettingsCache
  participant S as SettingsStore
  participant V as values
  participant X as secretCodec
  M->>M: owner(group, input)
  alt cache usable
    M->>C: get
  else
    M->>S: read
  end
  M->>V: parsePayload
  M->>V: resolveValues
  V->>X: open each secret
  M-->>M: values, secretsSet, revision, updatedAt
```

1. A missing or mismatching owner is `SettingsOwnerError`, a programming error.
2. to 4. The cache is skipped with `fresh`, inside a transaction, or when no cache is configured.
5. An unreadable or wrong-shaped payload counts as empty and is reported.
6. Stored values that no longer validate fall back to the default.
7. The purpose string is `settings:<scope>:<owner>:<group>:<key>`.

### 4.5 Value resolution rules

| Situation | Result | Logged as |
|---|---|---|
| nothing stored | default | |
| stored value passes its field | stored value | |
| stored value fails | default | `settings.stored_value_invalid` |
| key no longer declared | ignored | `settings.stored_key_unknown` |
| secret cannot be opened | `null` if nullable, else default | `settings.secret_unreadable` |
| payload is not `{ v: 1, values, secrets }` | everything default | `settings.payload_invalid` |

### 4.6 Installer

1. Writes `config/settings.ts`, the migration (with `tenant_settings` only when tenancy is on), the example group, the group index and the provider file, never overwriting.
2. `addConfigKey` and `addProvider` edit flat lists only and are idempotent. An unexpected shape prints the lines to add by hand.
3. Without `bootstrap/providers.ts`, an older `strutvane.config.ts` app gets the provider through `ctx.config.registerProvider`.

```mermaid
%% The HTTP side types.
classDiagram
  class SettingsHandler {
    <<interface>>
    +basePath string
    +matches(request) bool
    +fetch(request, context) Promise~Response~
  }
  class SettingsRequestContext {
    +actor Actor
    +tenantId string
    +tenantStrategy string
  }
  class RateLimiter {
    <<interface>>
    +hit(key) LimitResult
  }
  class SettingsProblem {
    +code string
    +issues List~ValidationIssue~
    +status number
  }
  SettingsHandler ..> SettingsRequestContext : receives
  SettingsHandler --> RateLimiter
  SettingsHandler ..> SettingsProblem : throws
```

1. The limiter is per process and in memory, because the hook runs before route middleware.

## 5. Types and schemas

```mermaid
%% Columns of the installer migration.
erDiagram
  SETTINGS {
    varchar id PK "36"
    varchar scope "8"
    varchar owner_id "128"
    varchar group_name "48"
    text payload "mediumtext"
    int revision
    int updated_at "bigint"
  }
  TENANT_SETTINGS {
    varchar id PK
    uuid tenant_id
    varchar group_name "48"
    text payload
    int revision
    int updated_at
  }
```

Unique `(scope, owner_id, group_name)`, and `(tenant_id, group_name)`. `settings` is created `global` and `internal`, `tenant_settings` `internal`. `createSettingsTables` (tests and scripts) uses a case-sensitive collation on MySQL and MariaDB.

**Group read response:** `version` (1), `group`, `scope`, `label`, `description`, `editable`, `revision`, `updatedAt`, `values`, `secrets` (`{ set }` per secret), `fields` (descriptors).

## 6. State machines

```mermaid
%% The revision of one owner's row.
stateDiagram-v2
  [*] --> Absent : revision 0
  Absent --> Stored : first write makes revision 1
  Stored --> Stored : write makes revision plus 1
  Stored --> Emptied : forget
  Emptied --> Stored : write again
```

1. A row is never removed by `forget`, so revisions only grow.

## 7. Errors

| Code | Status | Meaning |
|---|---|---|
| `not_found` | 404 | No such group for you |
| `forbidden` | 403 | May view but not update |
| `unauthenticated` | 401 | No actor |
| `validation_failed` | 422 | Issues, at most 20 |
| `method_not_allowed` | 405 | With `Allow` |
| `unsupported_media_type` | 415 | Not JSON |
| `payload_too_large` | 413 | Over `maxBodyBytes` |
| `stale_record` | 409 | Changed by someone else |
| `rate_limited` | 429 | With `Retry-After` |
| `internal_error` | 500 | Logged by name only |

Issue codes include `unknown_setting`, `unknown_parameter`, `invalid_json`, `forbidden_key`, `too_deep`, `invalid_revision`, `values_required`, and the field codes above. Server code gets `SettingsOwnerError`, `SettingsDefinitionError`, and the core `ValidationError` and `ConflictError`.

## 8. Configuration resolution

1. `readConfig(app)` reads `settings.settings`; unknown keys and bad values throw `TypeError`.
2. `path` must end in a segment starting with `_` and must not equal or contain reserved paths (`/api`, `/api/auth`, `/auth`, `/admin`, `/storage`, `/up`, `/health`, and similar).
3. `cacheTtl` 0 to 86,400; `maxBodyBytes` 1,024 to 1,048,576; `rateLimit` 1 to 100,000 or `false`.
4. Tenancy: `tenancy.enabled === true`, column default `tenant_id`.
5. Cache is used only when `ttl > 0` and `CacheManagerToken` is bound.

## 9. Extension points

| Point | How |
|---|---|
| Add groups | `createSettingsProvider({ groups })` or bind `SettingsGroupsToken` |
| Translate messages | `messages` option |
| Custom field types | `s.custom(schema)` |
| Permissions | bind `PermissionProviderToken` |
| Hook ordering | `HOOK_NAME` for `before`/`after` |

Connections used: hooks (`http.onRequest`), contracts (`PermissionProvider`, `Problem`), container tokens (database, cache, encrypter, logger, hooks), installer.

## 10. Tests

| File | Covers |
|---|---|
| `test/fields.test.ts`, `define.test.ts`, `values.test.ts`, `json.test.ts`, `units.test.ts` | builders, payloads, fuzzed JSON reader |
| `test/manager.test.ts` | service, revisions, cache |
| `test/http.test.ts`, `security.test.ts` | API through a real application, attack cases |
| `test/migration.test.ts`, `installer.test.ts`, `provider.test.ts`, `types.test-d.ts` | migration replay, install, wiring, types |

## 11. Limits and open items

- A cached read can be briefly stale after another process writes; use `{ fresh: true }`.
- Tenants on their own database strategy are not served by tenant groups.
- User preferences are per user across tenants.
- Table names `settings` and `tenant_settings` are fixed.
- Open: generated screens, change events, cross-owner admin access, app-group tenant overrides, hub RFC port, integration-map rows, tooling manifest target.
