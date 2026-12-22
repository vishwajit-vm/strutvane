# Comments: High-Level Design

> **npm:** `@strutvane/comments` · **Version read:** 0.0.0 (first release will be 0.1.0)
> **Code read from:** the snapshot of branch `feat/comments-0.1`
> **Laravel equivalent:** comment packages such as `beyondcode/laravel-comments` · **Status:** not released, built on the branch
> **Other files:** [LLD](LLD.md) · [architecture index](../README.md)

## 1. At a glance

Comments lets people discuss **any record** of the app: an invoice, a ticket, a project. It adds threads with one reply level, `@mentions`, eight fixed reactions, soft delete and moderation, behind one JSON API.

| Question | Answer |
|---|---|
| What can take comments? | Tables listed under `subjects` in `config/comments.ts` |
| Who can read a thread? | Someone whose record policy allows `view` |
| Who can write? | Someone with `view` **and** `comment` on the record |
| Who moderates? | The `Comment` policy's `moderate` (denies everyone by default) |
| Is a UI included? | No. A comments tab is *(planned)* |

A body is stored as the plain text the author typed. It is never turned into HTML. An exported parser turns it into a **token tree** that a UI renders as text.

## 2. Where it sits

```mermaid
%% Comments among its neighbours.
flowchart LR
  user(["Signed-in user"]):::actor
  app["App models and policies"]:::app
  com["@strutvane/comments"]:::pkg
  fw["@strutvane/framework: ORM, HTTP, notifications, rate limits, events"]:::pkg
  db[("comments and comment_reactions")]:::ext
  other["Listeners in the app or other add-ons"]:::app
  user -. "HTTP /api/comments" .-> com
  app -- "SubjectResolverToken: modelResolver" --> com
  com -- "allows() on view, comment, moderate" --> app
  com -- "container tokens and subpaths" --> fw
  com -. "domain event comments.mentioned" .-> other
  com -. "notification comment-mentioned" .-> fw
  fw --> db
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Users talk to the package over HTTP.
2. The app tells the package how to load records by binding a resolver, so its own model scopes apply.
3. Policies in the app decide every action.
4. Mentions produce a domain event and, optionally, a notification.

## 3. Responsibilities and non-goals

| It does | It does not (0.1) |
|---|---|
| Store threads with one reply level | Nest replies deeper |
| Resolve mentions and notify | Offer mention autocomplete |
| Reactions from a closed set of eight | Free-form emoji |
| Soft delete, moderation | Keep an edit history or resolve threads |
| Parse a safe Markdown subset | Produce HTML |
| Rate-limit writes and reactions | Clean up after a hard-deleted record (see section 9) |

## 4. Building blocks

```mermaid
%% Components inside the package.
flowchart TB
  prov["provider.ts"]:::pkg
  http["http: handlers, request, respond"]:::pkg
  lim["limiter.ts"]:::pkg
  svc["service.ts: CommentsService"]:::pkg
  subj["subjects.ts: how records load"]:::pkg
  body["body.ts: text checks"]:::pkg
  ment["mentions.ts: resolver"]:::pkg
  note["notify.ts: event and notification"]:::pkg
  md["markdown.ts: token tree"]:::pkg
  store["store.ts: two tables"]:::pkg
  prov --> http
  prov --> svc
  http --> lim
  http --> svc
  svc --> subj
  svc --> body
  svc --> ment
  svc --> note
  svc --> store
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `CommentsService` does every authorization check. HTTP only parses and formats.
2. `markdown.ts` is for readers of bodies. The server stores text and does not render.

## 5. Key flows

### 5.1 Post a comment with a mention

```mermaid
%% From request to stored comment and notification.
sequenceDiagram
  autonumber
  participant C as Client
  participant H as Handlers
  participant S as CommentsService
  participant P as Policies
  participant D as Database
  C->>H: POST thread with body
  H->>H: signed in and rate limit
  H->>S: post(user, table, id, input)
  S->>D: load the record the app way
  S->>P: view then comment
  S->>S: check body and parent
  S->>P: may the author mention each id
  S->>D: insert comment
  S->>S: emit comments.mentioned and notify
  S-->>H: comment
  H-->>C: 201
```

1. and 2. Guests get 401. Too many requests get 429 with `Retry-After`.
3. to 5. A record the user may not view looks like a missing one (404). No `comment` ability is 403.
6. Every body problem is reported at once.
7. Ids that do not resolve are silently dropped, so a client cannot probe which users exist.
8. and 9. The comment is committed first. A failing listener or notification is only logged.

### 5.2 Read a thread

```mermaid
%% Cursor paged, oldest first.
sequenceDiagram
  autonumber
  participant C as Client
  participant S as CommentsService
  participant D as Database
  C->>S: GET thread with cursor and limit
  S->>S: same access checks
  S->>D: page of comments by id
  S->>D: reaction counts and own reaction
  S-->>C: data, next_cursor, permissions
```

1. and 2. Same record checks as writing, without `comment`.
3. A flat list in insertion order. Replies carry `parent_id`, and always come after their root.
4. One grouped query counts reactions.
5. `permissions` tells a UI which buttons to show.

### 5.3 Delete and moderate

```mermaid
%% Who may delete a comment.
sequenceDiagram
  autonumber
  participant C as Client
  participant S as CommentsService
  participant P as Policies
  C->>S: DELETE comment
  alt already deleted
    S-->>C: 204
  end
  S->>P: author with comment ability
  S->>P: else Comment policy moderate
  alt neither
    S-->>C: 403
  end
  S->>S: erase body and mentions, remove reactions
  S-->>C: 204
```

1. to 3. Deleting twice is a no-op.
4. and 5. The author needs `view` and `comment`. A moderator needs `view` and `moderate`.
6. to 8. The row stays so the thread keeps its shape, and `deleted_by` records who.

## 6. Data it owns

```mermaid
%% The two tables.
erDiagram
  COMMENTS ||--o{ COMMENT_REACTIONS : "has"
  COMMENTS ||--o{ COMMENTS : "replies to"
  COMMENTS {
    int id PK
    uuid tenant_id "with tenancy"
    varchar subject_type
    varchar subject_id
    int parent_id "root comment"
    varchar author_type
    varchar author_id
    text body
    varchar format
    jsonb mentions
    jsonb notified
    int posted_at
    int edited_at
    int removed_at
    varchar removed_by
  }
  COMMENT_REACTIONS {
    int id PK
    uuid tenant_id
    int comment_id FK
    varchar user_type
    varchar user_id
    varchar reaction
    int reacted_at
  }
```

1. A comment points at its record by table name and key, not by foreign key.
2. One reaction per user per comment (unique index). Deleting a comment row cascades to its reactions.
3. Times are epoch milliseconds. Both tables are internal, so no generated API can write them.

## 7. Configuration

`config/comments.ts` (unknown keys refused):

| Key | Default |
|---|---|
| `enabled` | `true` |
| `path` | `/api/comments` |
| `subjects` | `{}` (each: `model`, `plainRows`) |
| `maxLength`, `maxLines`, `maxBodyBytes` | 5,000, 500, 32 KiB |
| `formats` | `text`, `markdown` |
| `mentions` | enabled, table `users`, model `User`, ability `view`, max 10 |
| `notifications` | mentions on, via `database` |
| `rateLimits` | 30 writes and 60 reactions per minute per user |
| `moderationPolicy` | `Comment` |
| `messages` | overrides of the English catalog |

`.env`: `COMMENTS_ENABLED` (default `true`), `COMMENTS_MAX_LENGTH` (default 5000).

## 8. Security

- **Deny by default,** and only a literal `true` from a policy allows.
- **One 404** for unlisted table, missing, trashed, hidden or foreign record.
- **Records are loaded the app's way.** If a subject table has no resolver and no explicit `plainRows: true`, boot fails, so a policy never sees an unscoped row.
- **Mentions cannot enumerate users.** Unresolved ids are dropped quietly.
- **Safe bodies.** Control characters, bidirectional controls and invisible tag characters are refused. No HTML is ever produced; links are restricted to `http`, `https`, `mailto` and app paths.
- **Notifications carry pointers only,** never the body, and are capped at 20 per user per hour.
- **Rate limits** per user, request size caps, strict JSON.
- **Responses** are `no-store` with defensive headers and escape `<`, `>` and `&` in JSON.

## 9. Failure handling

| What goes wrong | Result |
|---|---|
| Listener or notification fails | Comment is saved, warning with name and code only |
| Mention resolver throws | No mentions, warning |
| Two reactions at once | Unique index, the loser updates the winner |
| Database not ready | `503 comments_unavailable` |
| Record hard-deleted | Its comments stay (no cleanup in 0.1). Do not reuse record keys |

## 10. Install and enable

`node strut install:comments [--tenancy | --no-tenancy]` writes `config/comments.ts`, `app/policies/comment.policy.ts`, the migration `2026_12_13_000100_create_comments_tables.ts`, the two env keys, the provider and config entry. Then run `node strut migrate`, list tables under `subjects`, add a `comment` method to each record policy, and bind `SubjectResolverToken` with `modelResolver({ invoices: Invoice, users: User })` in a provider's `register()`.

## 11. Decisions and references

- `RFC.md` in the package (draft): subjects, threads, mentions, API, body rules, gaps.
- [Integration map](../../17-integration-map.md). `NEXT.md` notes that its new tokens and the `comments.mentioned` event still need rows there.
- Open: UI tab, mention autocomplete, edit history, resolve/unresolve, cleanup on hard delete, hub RFC port, tooling manifest target, MySQL and server PostgreSQL runs.
