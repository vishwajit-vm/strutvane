# Comments: Low-Level Design

> **npm:** `@strutvane/comments` · **Version read:** 0.0.0
> **Code read from:** the snapshot of branch `feat/comments-0.1`
> **Laravel equivalent:** comment packages for Laravel · **Status:** not released
> **Other files:** [HLD](HLD.md) · [architecture index](../README.md)

## 1. Source layout

```text
src/
  index.ts          # public barrel
  provider.ts       # CommentsServiceProvider: routes, loaders, resolver, service
  service.ts        # CommentsService: thread, post, edit, remove, react (all checks)
  store.ts          # CommentStore: the two tables, reaction counts
  orm.ts            # typed bridge to the framework Model()
  subjects.ts       # SubjectResolverToken, modelResolver, loaderFor
  mentions.ts       # MentionResolverToken, policyMentionResolver, noMentions
  notify.ts         # comments.mentioned event and comment-mentioned notification
  body.ts           # checkBody, mentionedIds
  markdown.ts       # parseCommentBody, safeHref (token tree, no HTML)
  limiter.ts        # per-user per-minute limiter over RateLimitStoreToken
  policy.ts         # may(): fail-closed policy question
  names.ts          # regexes, REACTIONS, keyText, modelNameFor
  settings.ts       # config/comments.ts validation
  messages.ts       # English message catalog and formatMessage
  errors.ts         # problem codes, CommentsProblem
  tokens.ts         # CommentsToken
  installer.ts      # install:comments and uninstall
  install/stubs.ts  # config, policy, migration sources
  http/
    handlers.ts     # six handlers, parsePage
    request.ts      # bounded JSON body reading and issues
    respond.ts      # inert JSON, problem+json
```

## 2. Public API

Entry points `.`, `./provider`, `./installer`.

| Group | Exports |
|---|---|
| Service | `CommentsService`, `CommentsToken`, `actorOf`, `view`, `may` |
| Subjects | `SubjectResolverToken`, `modelResolver`, `loaderFor` |
| Mentions | `MentionResolverToken`, `policyMentionResolver`, `noMentions`, `createMentionDispatcher`, `mentionNotification`, `MENTIONED_EVENT`, `MENTION_NOTIFICATION_TYPE`, `MENTION_RATE_LIMIT` |
| Bodies | `checkBody`, `mentionedIds`, `parseCommentBody`, `safeHref`, `SPAN_WINDOW`, `MAX_HREF` |
| Storage | `CommentStore`, `COMMENTS_TABLE`, `REACTIONS_TABLE`, `MAX_LIMIT`, `DEFAULT_LIMIT`, `MAX_NOTIFIED` |
| HTTP | `createHandlers`, `parsePage`, `readJsonObject`, `json`, `problemResponse`, `inertJson` |
| Other | `createLimiter`, `resolveSettings`, `REACTIONS`, `isReaction`, `CommentsProblem`, `PROBLEM_STATUS`, `COMMENTS_MESSAGES_EN` |

`/provider` also re-exports `MentionResolverToken`, `modelResolver`, `SubjectResolverToken`, `CommentsToken`.

**Framework subpaths:** `@strutvane/framework`, `/contracts`, `/core`, `/database`, `/devkit`, `/schema` (generated migration).

## 3. Module by module

### 3.1 Service and collaborators

```mermaid
%% The service and everything injected into it.
classDiagram
  class CommentsService {
    +thread(user, table, id, page) Promise~ThreadView~
    +post(user, table, id, input) Promise~CommentView~
    +edit(user, table, id, commentId, input) Promise~CommentView~
    +remove(user, table, id, commentId) Promise~void~
    +react(user, table, id, commentId, reaction) Promise~CommentView~
  }
  class CommentStore {
    +page(subject, cursor, limit)
    +find(subject, id)
    +create(input)
    +edit(row, changes)
    +remove(row, by, at)
    +reactions(ids, reader)
    +react(commentId, user, reaction, at)
  }
  class MentionResolver {
    <<interface>>
    +resolve(ids, context) Promise~List~
  }
  class MentionDispatcher {
    <<interface>>
    +dispatch(comment, userIds, tenantId) Promise~void~
  }
  class SubjectResolver {
    <<interface>>
    +has(table) bool
    +find(table, id) Promise~object~
  }
  CommentsService --> CommentStore
  CommentsService --> MentionResolver
  CommentsService --> MentionDispatcher
  CommentsService ..> SubjectResolver : loader per table
```

1. The service is independent of HTTP and takes a user, so app code using `CommentsToken` gets the same checks.
2. A resolver may only **narrow** the mentioned ids. The service intersects the answer with the ids in the body.

### 3.2 Loading subjects

`loaderFor(table, resolver, plainRows)` returns:

1. `resolver.find(table, keyValue(id))` when the app's resolver knows the table,
2. else a plain row through `Model(table)` when `plainRows` is `true`,
3. else `undefined`, and the provider throws `comments_invalid_config` at boot.

`modelResolver` calls `Model.query().find(id)`, so scopes, soft deletes and casts apply.

### 3.3 Body checks and the token parser

`checkBody`: refuse lone surrogates; convert line endings; NFC; trim; then `required`, `too_long`, `too_many_lines`, `invalid_characters`, `bidi_control` (all collected).

`mentionedIds(text, limit)` matches `<@id>` in linear time and stops after `limit + 1`.

`parseCommentBody(body, { format, mentions })` returns block tokens (`paragraph`, `code_block`) with inline tokens (`text`, `strong`, `em`, `code`, `link`, `mention`, `break`). Closing markers are found with precomputed tables, so hostile input stays linear. Nesting depth is at most 2, and a span closes within 1,000 characters.

### 3.4 Limiter

Keys are `comments:<kind>:<actor type>:<actor id>`, window 60 seconds, stored in the framework's rate-limit store. `retryAfter` is the key's TTL (at least 1).

## 4. Flows in detail

### 4.1 Access check (`#access`)

```mermaid
%% Every read and write starts here.
sequenceDiagram
  autonumber
  participant S as access
  participant L as loader
  participant P as may
  S->>S: actorOf(user)
  S->>S: table listed and id matches KEY_TEXT
  S->>L: load(id)
  S->>S: not missing and not trashed
  S->>S: key from record.id
  S->>P: view
```

1. No usable id means 401.
2. Else 404.
3. A load error is warned at most once a minute.
4. Soft-deleted records take no comments.
5. The thread is filed under the record's own key, not the URL spelling.
6. A refusal is 404.

`#writable` adds `comment` and answers 403 without it.

### 4.2 post()

1. `#writable`.
2. `commentIdOf(parent_id)`, `invalid_id` if malformed.
3. `#content`: body, format (default `text`), mention count, then `#resolve`.
4. A parent must exist on the same subject and be live. A reply to a reply uses the root id.
5. `store.create`.
6. `#notify`: ids not already in `notified`, at most 50 per comment ever, are marked first then dispatched.

### 4.3 dispatch()

```mermaid
%% notify.ts after the commit.
sequenceDiagram
  autonumber
  participant D as dispatch
  participant B as EventBus
  participant N as NotificationManager
  D->>D: drop the author
  opt listeners exist
    D->>B: emit comments.mentioned
  end
  opt notifications enabled and manager bound
    D->>N: send comment-mentioned
  end
```

1. Nobody is notified about mentioning themselves.
2. and 3. The payload is `commentId`, `subjectType`, `subjectId`, `author`, `userIds`, with tenant and actor options.
4. and 5. `database` and `broadcast` get the pointers, `mail` a fixed sentence.

### 4.4 Reactions

1. `#writable` (so a read-only user cannot react).
2. Unknown names are `invalid_reaction`; the comment must be live (`comments_deleted`, 409).
3. `store.react` updates the user's row or inserts it, and handles `UniqueViolationError` by updating the winner.
4. Counts come from one `GROUP BY` statement through `unsafeRaw`, with a tenant condition and tenant option when the table has a tenant column.

### 4.5 edit() and remove()

```mermaid
%% service.ts
sequenceDiagram
  autonumber
  participant S as CommentsService
  participant T as CommentStore
  participant D as Dispatcher
  S->>S: writable access
  S->>T: find comment on this subject
  alt edit
    S->>S: must be the author and not removed
    S->>T: replace body, format, mentions
    S->>D: notify only new mentions
  else remove
    S->>S: author with comment, or moderator
    S->>T: erase body, mark removed, clear reactions
  end
```

1. and 2. A comment id from another record is "not found".
3. to 6. Another person's comment cannot be edited, even by a moderator.
7. to 9. Removing twice does nothing the second time.

```mermaid
%% Token tree and notification data.
classDiagram
  class BlockToken {
    +type string
    +children List~InlineToken~
    +text string
  }
  class InlineToken {
    +type string
    +text string
    +href string
    +id string
  }
  class MentionedPayload {
    +commentId string
    +subjectType string
    +subjectId string
    +userIds List~string~
  }
  BlockToken o-- InlineToken
```

1. A UI walks the tree and builds its own elements, so no HTML string exists.
2. The payload and notification carry pointers, never the body.

`safeHref` allows `https`, `http` and `mailto` URLs without credentials, and app paths such as `/invoices/1`, at most 2,048 characters.

## 5. Types and schemas

```mermaid
%% Columns as written by install/stubs.ts.
erDiagram
  COMMENTS {
    int id PK
    uuid tenant_id
    varchar subject_type "64"
    varchar subject_id "128"
    int parent_id "nullable"
    varchar author_type "32"
    varchar author_id "128"
    text body
    varchar format "16"
    jsonb mentions
    jsonb notified
    int posted_at
    int edited_at
    int removed_at
    varchar removed_by "16"
  }
  COMMENT_REACTIONS {
    int id PK
    int comment_id FK "cascade"
    varchar user_type "32"
    varchar user_id "128"
    varchar reaction "32"
    int reacted_at
  }
  COMMENTS ||--o{ COMMENT_REACTIONS : "has"
```

Indexes (led by the tenant column with tenancy): `(subject_type, subject_id)`, `(parent_id)`, `(author_type, author_id)`; unique `(comment_id, user_type, user_id)`.

API shapes: `CommentView` is `id`, `parent_id`, `author`, `body` (null once deleted), `format`, `mentions`, `reactions`, `my_reaction`, `posted_at`, `edited_at`, `deleted`, `deleted_by`, `own`. `ThreadView` is `data`, `next_cursor`, `permissions { comment, moderate }`.

Reactions: `thumbs_up`, `thumbs_down`, `laugh`, `hooray`, `confused`, `heart`, `rocket`, `eyes`.

## 6. State machines

```mermaid
%% Life of one comment.
stateDiagram-v2
  [*] --> Live : post
  Live --> Live : edit or react
  Live --> Removed : author or moderator deletes
  Removed --> Removed : delete again is a no op
```

1. A removed comment keeps its id, parent, author and times. Body, mentions and reactions are erased.
2. Editing or reacting to a removed comment answers 409.

## 7. Errors

| Code | Status | Meaning |
|---|---|---|
| `comments_invalid_config` | 500 | Bad setting, or a subject that cannot be loaded |
| `comments_unauthenticated` | 401 | No usable user |
| `comments_forbidden` | 403 | No `comment`, not the author, not a moderator |
| `comments_not_found` | 404 | Hidden or missing |
| `comments_validation_failed` | 422 | Body issues |
| `comments_invalid_query` | 400 | Only `cursor` and `limit`, once each |
| `comments_unsupported_media_type` | 415 | Not JSON |
| `comments_payload_too_large` | 413 | Over `maxBodyBytes` |
| `comments_rate_limited` | 429 | With `Retry-After` |
| `comments_deleted` | 409 | Comment already removed |
| `comments_tenant_required` | 403 | No team |
| `comments_unavailable` | 503 | Unexpected failure |

Issue codes (`comments.issue.*`): `invalid_json`, `not_an_object`, `unknown_member`, `required`, `invalid_type`, `too_long`, `too_many_lines`, `invalid_characters`, `bidi_control`, `invalid_format`, `invalid_id`, `invalid_parent`, `too_many_mentions`, `invalid_reaction`. At most 20 per response.

### Routes

| Route (prefix `/api/comments`) | Name | Body |
|---|---|---|
| `GET /{subjectType}/{subjectId}` | `comments.index` | query `cursor`, `limit` (1 to 100, default 50) |
| `POST /{subjectType}/{subjectId}` | `comments.store` | `body`, `parent_id`, `format` |
| `PATCH .../{commentId}` | `comments.update` | `body`, `format` |
| `DELETE .../{commentId}` | `comments.destroy` | none |
| `PUT .../{commentId}/reaction` | `comments.react` | `reaction` |
| `DELETE .../{commentId}/reaction` | `comments.unreact` | none |

## 8. Configuration resolution

1. `register()` reads config key `comments`, then `resolveSettings` (unknown top or nested keys throw).
2. `subjects` is a null-prototype object; `comments` and `comment_reactions` are refused.
3. Ranges: `maxLength` 1 to 20,000; `maxLines` 1 to 5,000; `maxBodyBytes` 1,024 to 262,144; `mentions.max` 0 to 50; rate limits 1 to 10,000.
4. `boot()` loads each subject's loader (fails if impossible), binds the default `MentionResolver` unless the app bound one, and binds `CommentsToken`.
5. If mentions are on but users cannot be loaded, a warning is logged and nobody can be mentioned.

## 9. Extension points

| Point | How |
|---|---|
| Load records your way | bind `SubjectResolverToken` |
| Own mention rules | bind `MentionResolverToken` before boot |
| React to mentions | listen to `comments.mentioned` |
| Moderation | `Comment` policy `moderate(user, { subjectType, subjectId, subject })` |
| Translations | `messages` |
| Render bodies | `parseCommentBody` |

Connections used: container tokens (`PolicyRegistryToken`, `RateLimitStoreToken`, `NotificationManagerToken`, `NotificationsConfigToken`, `EventBusToken`, `LoggerToken`, `ClockToken`), domain event, HTTP, installer.

## 10. Tests

| File | Covers |
|---|---|
| `test/http.test.ts` | routes, access, tenancy attack cases |
| `test/store.test.ts`, `test/loading.test.ts` | storage and subject loading |
| `test/body.test.ts`, `test/markdown.test.ts`, `test/request.test.ts` | bodies, parser, JSON reading (fuzzed) |
| `test/mentions.test.ts` | resolution and notification |
| `test/rls.test.ts` | PostgreSQL row-level security on PGlite |
| `test/settings.test.ts`, `test/installer.test.ts`, `test/provider.test.ts`, `test/types.test-d.ts` | config, install, wiring, types |

## 11. Limits and open items

- One reply level only.
- Comments stay when a record is hard-deleted; keys should never be reused.
- No edit history (app can listen to model events).
- No mention autocomplete, no UI.
- Open: hub RFC port, `docs/17` rows for the new tokens and event, tooling manifest target, MySQL and server PostgreSQL runs.
