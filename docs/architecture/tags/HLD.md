# Tags: High-Level Design

> **npm:** `@strutvane/tags` · **Version read:** 0.0.0 (first release will be 0.1.0)
> **Code read from:** the snapshot of branch `feat/tags-0.1`
> **Laravel equivalent:** `spatie/laravel-tags` · **Status:** not released, built on the branch
> **Other files:** [LLD](LLD.md) · [architecture index](../README.md)

## 1. At a glance

Tags let people label records ("priority: high", "topic: renewals") and then find every record with a label. A tag belongs to one team (tenant), has a name, a slug, an optional type and a sort order. Records are linked to tags through one small **pivot table per taggable model**, for example `post_tag`.

| Question | Answer |
|---|---|
| How does app code use it? | `tags().attach(post, ['Security'], { type: 'topic' })` and `withAnyTags(Post.query(), [...])` |
| How does a client use it? | A JSON API under `/api/_tags` |
| Who may do what? | Only what `app/policies/tag.policy.ts` and the record's own policy allow |
| How is a model made taggable? | A config line plus `node strut tags:pivot <table>` |
| Is there a UI? | No. Tag widgets are *(planned)* |

## 2. Where it sits

```mermaid
%% Tags among its neighbours.
flowchart LR
  dev(["Developer"]):::actor
  user(["Signed-in user"]):::actor
  app["App models and controllers"]:::app
  pol["app/policies: tag and record policies"]:::app
  tags["@strutvane/tags"]:::pkg
  fw["@strutvane/framework: ORM, relations, HTTP, console"]:::pkg
  db[("tags and pivot tables")]:::ext
  dev -- "install:tags and tags:pivot" --> tags
  app -- "tags() via container token" --> tags
  user -. "HTTP /api/_tags" .-> tags
  tags -- "belongsToMany, whereHas (contracts)" --> fw
  tags -- "allows() via PolicyRegistryToken" --> pol
  fw --> db
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The developer installs it and generates one pivot migration per model.
2. App code talks to `TagService` through the `tags()` helper.
3. HTTP clients use the `/api/_tags` routes, which check policies.
4. All storage goes through the framework ORM. The package imports no other add-on.

## 3. Responsibilities and non-goals

| It does | It does not (0.1) |
|---|---|
| Own the `tags` table and normalise every name | Offer a UI *(planned)* |
| Link and unlink records, create missing tags by name | Support `?include=tags` or `filter[tags]` on the generated CRUD API |
| Query records by any or all tags | Provide `withoutTags` |
| Serve a policy-guarded JSON API | Translate names, merge tags, change a tag's type, count tags |
| Generate pivot migrations | Emit domain events on link changes |

**Why a pivot per model instead of one polymorphic `taggables` table?** The framework has no morph relations. Per-model pivots give real foreign keys, cascading deletes, and composite `(tenant, key)` keys, so the database itself refuses a link between two teams. A `taggables` mode can be added later without changing the public API *(planned)*.

## 4. Building blocks

```mermaid
%% Components inside the package.
flowchart TB
  prov["provider.ts"]:::pkg
  svc["service.ts: TagService"]:::pkg
  http["http: handlers, query, respond"]:::pkg
  inp["input.ts: body checks"]:::pkg
  slug["slug.ts: names and slugs"]:::pkg
  qh["query.ts: withAnyTags, withAllTags"]:::pkg
  poli["policy.ts: guard"]:::pkg
  cmd["commands.ts: tags:pivot"]:::pkg
  orm["orm.ts: models and relation"]:::pkg
  prov --> svc
  prov --> http
  prov --> cmd
  http --> svc
  http --> poli
  svc --> inp
  inp --> slug
  qh --> slug
  svc --> orm
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `TagService` is the one place links change. App code and HTTP both call it.
2. The HTTP layer adds policy checks through a **guard**. App code is trusted like the ORM and skips policies.
3. `slug.ts` is the single normalisation, used for names, search and query helpers.

## 5. Key flows

### 5.1 Attach names to a record from app code

```mermaid
%% attach() resolves references, creates missing tags, then links, all in one transaction.
sequenceDiagram
  autonumber
  participant A as AppCode
  participant S as TagService
  participant D as Database
  A->>S: attach(post, names, type)
  S->>S: validate names and derive slugs
  S->>D: load record in current tenant
  S->>D: BEGIN
  S->>D: read current links
  S->>D: find tags by slug and type
  S->>D: insert missing tags
  S->>S: check maxTagsPerRecord
  S->>D: attach new links
  S->>D: COMMIT
  S-->>A: attached, detached, tags
```

1. to 3. Input is checked, then the record is loaded. Missing means `tags_not_found`.
4. to 9. Everything runs in one transaction. Already linked tags are skipped, so a retry changes nothing. If two writers create the same tag, the loser re-reads the winner's row.
10. and 11. The result lists what changed and the visible tags now.

### 5.2 Change a record's tags over HTTP

```mermaid
%% PUT /api/_tags/posts/42: view then update on the record, then tag rules.
sequenceDiagram
  autonumber
  participant C as Client
  participant H as Handlers
  participant P as Policies
  participant S as TagService
  C->>H: PUT /api/_tags/posts/42
  H->>H: signed in and tenant present
  H->>P: view the record
  alt hidden, missing or unlisted table
    H-->>C: 404
  end
  H->>P: update the record
  alt not allowed
    H-->>C: 403
  end
  H->>H: check body
  H->>S: change(record, sync, refs, guard)
  S->>P: view each tag, create new ones
  S-->>H: result
  H-->>C: 200 data and meta
```

1. and 2. Guests get 401, requests without a team get 403 before anything else.
3. and 4. A hidden record looks exactly like a missing one.
5. and 6. Changing tags needs `update` on the record.
7. to 9. The guard asks the tag policy about each tag. Hidden tags behave like missing ones.
10. to 11. The answer lists the tags the caller may see.

### 5.3 Query records by tag

`withAllTags(Post.query(), ['security', 'release-notes'])` adds one `whereHas` per tag. `withAnyTags` adds one `whereHas` with `slug IN (...)`. The app's model declares `tags() { return this.belongsToMany(Tag, 'post_tag') }`, and tenant scope applies inside the subquery.

### 5.4 Make a table taggable

```mermaid
%% node strut tags:pivot writes one migration.
sequenceDiagram
  autonumber
  participant Dev as Developer
  participant Cmd as tags_pivot
  participant Sch as SchemaSnapshot
  Dev->>Cmd: node strut tags:pivot posts
  Cmd->>Sch: read posts and tags columns
  Sch-->>Cmd: key kind and tenant column
  Cmd->>Cmd: write migration post_tag
  Cmd-->>Dev: print config line and model relation
```

1. and 2. The command needs the tables to be migrated already.
3. and 4. It picks `foreignId` or `foreignUuid`, and adds the tenant column when tags have one. An existing file is kept.

## 6. Data it owns

```mermaid
%% The tags table and one generated pivot.
erDiagram
  TAGS ||--o{ POST_TAG : "linked by"
  POSTS ||--o{ POST_TAG : "linked by"
  TAGS {
    int id PK
    uuid tenant_id "with tenancy"
    varchar type "empty string when untyped"
    varchar name
    varchar slug
    int sort_order
    timestamptz created_at
    timestamptz updated_at
  }
  POST_TAG {
    int id PK
    uuid tenant_id "with tenancy"
    int post_id FK
    int tag_id FK
  }
```

1. `tags` is unique on `(tenant, type, slug)`.
2. `type` is `''`, not NULL, because a unique index treats NULLs as different.
3. The pivot's foreign keys cascade, so deleting a record or a tag removes its links. `post_id, tag_id` is unique.
4. Both tables are `{ internal: true }`: no generated API can write them and skip the name rules.

## 7. Configuration

`config/tags.ts` (unknown keys are refused; there are no `.env` keys):

| Key | Default | Meaning |
|---|---|---|
| `models` | `{}` | Taggable tables, each with optional `model`, `pivot`, `foreignKey` |
| `types` | `null` | Allowed tag types; `null` allows any valid name |
| `scripts` | `null` | Alphabets slugs may use; `null` allows any single one |
| `maxTagsPerRecord` | `50` (1 to 500) | Cap per record |
| `path` | `/api/_tags` | Last segment must start with `_` so it never meets a resource route |
| `routes` | `true` | Serve the HTTP API |

## 8. Security

- **Deny by default.** No policy, no access. A policy that throws denies.
- **Tenant isolation.** ORM scope, PostgreSQL row-level security, and composite foreign keys.
- **Hidden means missing.** Same 404 for unlisted table, foreign record and hidden record. A hidden tag is reported as `unknown_tag`.
- **One slug rule.** Slugs are always derived, never sent. Invisible characters are removed, mixed alphabets are refused, names with control or bidirectional characters are refused.
- **Framework tables** (users, sessions, teams and others) can not be made taggable.
- **Hardened responses:** `no-store`, `nosniff`, frame denial.
- Note: `delete` on a `Tag` removes it from every record, including records the caller cannot edit. Grant it carefully.

## 9. Failure handling

| What goes wrong | Result |
|---|---|
| Duplicate tag name in a type | `409 tags_duplicate` (or reuse when attaching by name) |
| Two writers create the same tag or link | Unique index settles it, the loser re-reads |
| Missing `tags` or pivot table | Warning at boot, `503 tags_unavailable` on requests |
| Too many tags on a record | `422` with `too_many_tags`, nothing changes |
| Invalid config | Boot fails with `tags_invalid_config` |
| Database error | `503 tags_unavailable` with a name-and-code-only log line |

## 10. Install and enable

`node strut install:tags [--tenancy | --no-tenancy]` writes `config/tags.ts`, `app/policies/tag.policy.ts` (denies all), the `create_tags_table` migration, and registers `TagsServiceProvider` and the `tags` config. It never overwrites your files. Then: `node strut migrate`, `node strut tags:pivot posts`, `node strut migrate`, list `posts: {}` under `models`, and write your policy. Uninstall removes the provider and config entry and keeps files and tables.

## 11. Decisions and references

- `RFC.md` in the package (draft): storage choice, Unicode rules, HTTP API, threat model, framework gaps.
- [ADR folder](../../adr/) for tenancy and policy semantics; [integration map](../../17-integration-map.md).
- Open (from `RFC.md` section 9 to 10 and `NEXT.md`): UI widgets, morph relations, `whereDoesntHave`, includable internal tables, list filters, pivot events, model registry, row lock for the per-record cap (the cap is soft under concurrency), MySQL and server PostgreSQL runs, hub RFC port, tooling manifest target, release order.
