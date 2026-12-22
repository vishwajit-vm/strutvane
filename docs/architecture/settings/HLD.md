# Settings: High-Level Design

> **npm:** `@strutvane/settings` · **Version read:** 0.0.0 (first release will be 0.1.0)
> **Code read from:** the snapshot of branch `feat/settings-0.1`
> **Laravel equivalent:** `spatie/laravel-settings` · **Status:** not released, built on the branch
> **Other files:** [LLD](LLD.md) · [architecture index](../README.md)

## 1. At a glance

Settings gives an app **typed values stored in the database**. You declare a group once in code (names, types, defaults), then read and write it anywhere on the server. A small JSON API serves the same groups to a UI.

| Scope | Who owns the values | Example |
|---|---|---|
| `app` | One set for the whole app | Site name, items per page |
| `tenant` | One per team | Invoice prefix |
| `user` | One per user | Theme, notification choice |

Fields can be marked `.secret()`: they are encrypted in the database and in the cache, and are **never sent over HTTP**.

## 2. Where it sits

```mermaid
%% Settings among its neighbours.
flowchart LR
  dev(["Developer"]):::actor
  user(["Signed-in user"]):::actor
  groups["app/settings: group declarations"]:::app
  set["@strutvane/settings"]:::pkg
  fw["@strutvane/framework: hooks, cache, encrypter, database"]:::pkg
  auth["A PermissionProvider such as @strutvane/auth"]:::pkg
  db[("settings and tenant_settings")]:::ext
  dev --> groups
  groups -- "defineSettings, s.*" --> set
  user -. "HTTP /api/_settings" .-> fw
  fw -. "hook http.onRequest: settings.serve" .-> set
  set -- "can(actor, permission) via PermissionProviderToken (contracts)" --> auth
  set -- "container tokens: database, cache, encrypter" --> fw
  fw --> db
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The developer declares groups in `app/settings/`.
2. HTTP requests are answered from the `http.onRequest` hook, not from app routes. The hook runs after identity, so the actor and tenant are known.
3. Permissions come from whatever `PermissionProvider` is bound. Without one, every request is refused.
4. No add-on is imported directly.

## 3. Responsibilities and non-goals

| It does | It does not (0.1) |
|---|---|
| Declare and validate groups | Generate settings screens *(planned)* |
| Store, cache, encrypt | Tenant overrides of app groups *(planned)* |
| Serve list, read, update | Admin access to another user's settings *(planned)* |
| Optimistic locking | Emit `settings.updated` events *(planned)* |

## 4. Building blocks

```mermaid
%% Components inside the package.
flowchart TB
  def["define.ts and fields.ts: groups and field types"]:::pkg
  prov["provider.ts"]:::pkg
  hand["http/handler.ts"]:::pkg
  man["manager.ts: SettingsManager"]:::pkg
  val["values.ts: merge and resolve"]:::pkg
  sec["secrets.ts: encrypt per owner"]:::pkg
  cache["cache.ts"]:::pkg
  store["store: SQL and tables"]:::pkg
  prov --> hand
  prov --> man
  hand --> man
  hand --> def
  man --> val
  val --> def
  man --> sec
  man --> cache
  man --> store
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Declarations are pure code and checked at boot.
2. The manager is trusted server code. Permission checks live only in the HTTP handler.

## 5. Key flows

### 5.1 Read a group in server code

```mermaid
%% defaults overlaid with stored values, cached per owner.
sequenceDiagram
  autonumber
  participant A as AppCode
  participant M as SettingsManager
  participant C as Cache
  participant S as Store
  A->>M: get(billingSettings, owner)
  M->>M: resolve the owner from the scope
  M->>C: get(owner, group)
  alt not cached
    M->>S: read row
    M->>C: put row
  end
  M->>M: defaults then stored values, decrypt secrets
  M-->>A: typed values
```

1. and 2. A tenant group uses the active tenant. Naming another tenant is an error.
3. to 6. The **stored row** is cached, with secrets still encrypted. Inside a transaction, or with `{ fresh: true }`, the cache is skipped.
7. and 8. A stored value that no longer passes its field is ignored, so the default shows.

### 5.2 Change a group over HTTP

```mermaid
%% PATCH /api/_settings/billing with optimistic locking.
sequenceDiagram
  autonumber
  participant C as Client
  participant K as FrameworkKernel
  participant H as SettingsHandler
  participant M as SettingsManager
  C->>K: PATCH values and revision
  K->>H: http.onRequest after auth.identity
  H->>H: signed in, rate limit, group visible
  H->>H: may update
  H->>H: read bounded JSON body
  H->>M: write(group, values, owner, revision)
  alt revision is stale
    M-->>C: 409 stale_record
  else
    M->>M: validate, seal secrets, store
    M-->>C: 200 new snapshot
  end
```

1. and 2. The kernel calls the hook. The package stops the chain for its own paths only.
3. and 4. A group the caller may not view answers like a missing one. Changing needs the update permission, and app groups cannot be changed from inside a tenant.
5. The body is size-limited and parsed with a strict reader.
6. to 10. If the stored revision differs from the one the client read, the answer is 409. Otherwise the new values are saved and returned.

### 5.3 List groups

`GET /api/_settings` returns only the groups the caller has view permission for, with a flag saying whether they may edit.

### 5.4 Who may see and change a group

```mermaid
%% The visibility rules of the HTTP API.
flowchart TB
  req["Signed-in request"]:::app
  owner{"Is there an owner for this scope here?"}:::pkg
  view{"Has view permission?"}:::pkg
  upd{"Has update permission?"}:::pkg
  nf["404 not found"]:::ext
  ro["Read only"]:::pkg
  rw["Read and write"]:::pkg
  req --> owner
  owner -- "no" --> nf
  owner -- "yes" --> view
  view -- "no" --> nf
  view -- "yes" --> upd
  upd -- "no, or app group inside a tenant" --> ro
  upd -- "yes" --> rw
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. App groups always have an owner. Tenant groups need tenancy and a trusted tenant. User groups need an actor of type `user`.
2. A group you may not view looks like it does not exist.
3. App settings are shared by every team, so nobody changes them from inside one.

| Scope | Owner reference | Stored in |
|---|---|---|
| `app` | none | `settings`, scope `app`, empty owner |
| `user` | user id | `settings`, scope `user` |
| `tenant` | tenant id (UUID) | `tenant_settings` |

## 6. Data it owns

```mermaid
%% Two tables written by the installer migration.
erDiagram
  SETTINGS {
    varchar id PK
    varchar scope "app or user"
    varchar owner_id "empty for app"
    varchar group_name
    text payload
    int revision
    int updated_at
  }
  TENANT_SETTINGS {
    varchar id PK
    uuid tenant_id
    varchar group_name
    text payload
    int revision
    int updated_at
  }
```

1. One row per owner and group. `payload` is JSON: `{ v: 1, values, secrets }`.
2. `tenant_settings` is created only with tenancy, and on PostgreSQL gets row-level security.
3. `updated_at` is epoch milliseconds.

## 7. Configuration

`config/settings.ts` (unknown keys refused):

| Key | Default | Meaning |
|---|---|---|
| `http` | `true` | Serve the API |
| `path` | `/api/_settings` | Last segment starts with `_`; reserved prefixes refused |
| `cacheTtl` | `60` (0 off) | Seconds |
| `cacheStore` | app default | Which cache store |
| `rateLimit` | `120` per actor per minute, or `false` | API limit |
| `maxBodyBytes` | `65536` | Largest PATCH body |

`.env`: `SETTINGS_CACHE_TTL` (default 60).

## 8. Security

- **Permissions** `settings_<group>.view` and `.update` (configurable). No provider means deny all.
- **Secrets** are encrypted with the app keyring (AES-256-GCM through the framework `Encrypter`) and bound to the owner, group and key, so a copied value cannot be opened elsewhere. The API shows only `{ set: true }`, and errors never echo secret content.
- **Tenant isolation** in code, plus row-level security on PostgreSQL. Tenant groups are hidden for isolation strategies other than shared, or when the actor's tenant differs from the request's.
- **Safe JSON:** prototype keys refused, depth limit, no NUL characters.
- **Responses** are `private, no-store`.

## 9. Failure handling

| What goes wrong | Result |
|---|---|
| Cache fails | Warning, read from the database |
| Secret cannot be decrypted | Field reads as `null` or its default, warning with the name only |
| Stored value no longer valid | Ignored, default used, warning |
| Two writers | Revision check, up to 3 attempts, then `409` |
| Bad default or duplicate group name | Boot fails |
| Secret fields but no encrypter | Boot fails |

A read right after another process writes can briefly see the cached value. Use `{ fresh: true }` for decisions that must see the latest.

## 10. Install and enable

`node strut install:settings` writes `config/settings.ts`, the migration `2026_12_13_000000_create_settings_tables.ts`, an example group `app/settings/general.ts`, `app/settings/index.ts`, `app/providers/settings.provider.ts`, the env key, and registers the provider and config. Then `node strut migrate` and grant `settings_general.view` and `settings_general.update`. Uninstall removes the registrations and env key; it keeps files and stored data.

## 11. Decisions and references

- `RFC.md` in the package (draft): design, threat model, gaps, open questions.
- [Integration map](../../17-integration-map.md) (rows for `SettingsToken`, `SettingsGroupsToken` and the `settings.serve` hook are still to be added).
- Open questions: a class policy as well as role permissions; per-tenant user preferences; tenant overrides of app groups; configurable table names.
- Open work: generated screens, events, cross-owner admin access, hub RFC port, tooling manifest target, release setup.
