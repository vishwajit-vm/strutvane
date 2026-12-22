# Privacy: Low-Level Design

> **npm:** `@strutvane/privacy` · **Version read:** 0.0.0
> **Code read from:** the snapshot of branch `feat/privacy-0.1`
> **Laravel equivalent:** GDPR packages for Laravel · **Status:** not released
> **Other files:** [HLD](HLD.md) · [architecture index](../README.md)

## 1. Source layout

```text
src/
  index.ts          # public barrel
  provider.ts       # PrivacyServiceProvider: routes, commands, schedule, jobs, wiring
  service.ts        # PrivacyService: every operation and check
  source.ts         # PrivacyRegistry, definePrivacySource, PrivacyRegistryToken
  table-source.ts   # tableSource for one table
  builtins.ts       # privacy.consents and privacy.requests sources
  exporter.ts       # buildExport
  eraser.ts         # eraseAll
  files.ts          # encrypted export files
  store.ts          # requests and consents tables
  audit.ts          # hash chain
  refs.ts           # pseudonyms and keys from APP_KEY
  confirm.ts        # codes, ErasureCodeMail, PrivacyReauthToken
  notify.ts         # notifications and domain events
  json.ts           # safe copy of source data
  limiter.ts        # per user rate limits
  policy.ts         # admin policy question
  orm.ts            # typed bridge and raw statements
  settings.ts       # config/privacy.ts
  commands.ts       # four privacy commands
  messages.ts       # English catalog
  errors.ts         # codes and PrivacyProblem
  tokens.ts         # PrivacyToken, PrivacyTenantsToken
  installer.ts      # install:privacy and uninstall
  install/stubs.ts  # config, policy, sources provider, migration
  http/
    handlers.ts     # thirteen handlers
    request.ts      # bounded JSON reading
    respond.ts      # JSON, problems, export download
```

## 2. Public API

Entry points `.`, `./provider`, `./installer`.

| Group | Exports |
|---|---|
| Sources | `definePrivacySource`, `tableSource`, `PrivacyRegistry`, `PrivacyRegistryToken`, types `PrivacySource`, `PrivacySubject`, `EraseRule`, `RetentionRule`, `SourceContext`, `ExportTooLargeError` |
| Service | `PrivacyService`, `PrivacyToken`, `PrivacyTenantsToken`, `PrivacyReauthToken` |
| Constants | `EXPORT_FORMAT` (`strutvane.privacy.export/1`), `CONSENTS_SOURCE`, `REQUESTS_SOURCE`, `REQUEST_EVENT`, `CONSENT_EVENT`, `EXPORT_READY_TYPE`, `ERASURE_SCHEDULED_TYPE`, `AUDIT_EVENTS` |
| Errors and config | `PrivacyProblem`, `PROBLEM_STATUS`, `PRIVACY_PROBLEM_CODES`, `resolveSettings`, `PRIVACY_MESSAGES_EN`, `toPlainData`, `SourceDataError` |

`/provider` also exports `EXPORT_JOB` (`privacy.export`) and `ERASE_JOB` (`privacy.erase`).

App code can call `app.make(PrivacyToken).hasConsent(user, 'newsletter')` (true only for a grant of the current version) and `privacyRef(type, id)`.

**Framework subpaths:** `@strutvane/framework`, `/contracts`, `/core`, `/database`, `/queue`, `/console`, `/devkit`, `/schema`.

## 3. Module by module

### 3.1 Service and collaborators

```mermaid
%% The service and what it is given.
classDiagram
  class PrivacyService {
    +request(ctx, kind)
    +confirm(ctx, id, code, admin)
    +cancel(user, id, admin)
    +download(ctx, id, peek)
    +runExport(id) RunOutcome
    +runErasure(id) RunOutcome
    +processDue()
    +prune(tenant)
    +verifyAudit()
  }
  class PrivacyStore {
    +create(input)
    +transition(id, from, changes, extra) Promise~bool~
    +recordConsent(user)
  }
  class AuditChain {
    +append(entry)
    +verify()
    +about(refs)
  }
  class ExportFiles {
    +write(tenant, id, text)
    +read(tenant, id, key)
    +delete(tenant, id, key)
  }
  class PrivacyRegistry {
    +register(sources)
    +list()
  }
  PrivacyService --> PrivacyStore
  PrivacyService --> AuditChain
  PrivacyService --> ExportFiles
  PrivacyService --> PrivacyRegistry
```

1. State changes go through `transition`, a single `UPDATE` that only works from the expected statuses.

### 3.2 Sources

`definePrivacySource` checks: name `^[a-z][a-z0-9_.-]{0,63}$`, `collect` function, `erase` with `run` or a `retain` reason, `scope` (`tenant` default, `global`), `order` (100), `retention` days 1 to 36500. Duplicate names throw.

`tableSource` exports by keyset paging (500 rows), limits rows (10,000 default, up to 1,000,000) and bytes, and erases with `delete`, `anonymise` (`set`), `pseudonymise` (`columns` set to the subject's ref) or `retain`. A `global` source may not use a table with a tenant column, and a `tenant` source may not use a table without one.

### 3.3 Exporter and eraser

| | `buildExport` | `eraseAll` |
|---|---|---|
| Order | registry order | registry order |
| Scope | tenant sources once per tenant, global outside any | same |
| On failure | throws `ExportFailure` | records `failed`, continues |
| Limits | total bytes, per-source time | per-source time signal |

### 3.4 Keys (`refs.ts`)

From the app keyring: subject pseudonym `p1_` + HMAC of `type:id`; a separate audit key and code key. Old keys are still used to verify after a rotation.

## 4. Flows in detail

### 4.1 `#create`

1. One open request per kind and user, else `privacy_request_open`.
2. `reauth` mode is checked before anything is written.
3. Status is `pending` (export with no code) or `awaiting_confirmation`.
4. If two were filed at once, the older wins and the new one is cancelled.
5. Audit `request.created`, then send the code, schedule, or queue.

### 4.2 `confirm`

1. Admin side: `viewAny` first, so a non-admin learns nothing.
2. Only the person who asked can confirm.
3. A missing code is a `422` and uses no attempt; a wrong one is counted atomically and cancels at `maxAttempts`.
4. Export: `pending` and queue. Erasure: `scheduled` with `scheduled_for`, queued with delay, notification.

### 4.3 `runExport` and `runErasure`

```mermaid
%% Claim, work, finish, only while still holding the claim.
sequenceDiagram
  autonumber
  participant J as Job
  participant S as PrivacyService
  participant T as Store
  J->>S: run(id)
  S->>T: transition waiting to running
  alt not claimed
    S->>T: take over a stale running request
  end
  S->>S: do the work
  S->>T: transition from running with my started_at
```

1. and 2. A job is idempotent: anything not due is skipped.
3. and 4. A claim older than 30 minutes can be taken over.
5. and 6. The final write only lands if `started_at` is still ours; otherwise a new export file is deleted.

### 4.4 `download`

1. Verify the signed URL with purpose `privacy:download:<id>`.
2. Subject only; export must be `ready` and unexpired; `reauth` mode asks again.
3. `HEAD` only checks and does not use the link.
4. Atomically mark `downloaded`, read and decrypt, then always delete the file.

### 4.5 `prune` (command and daily schedule)

Source retention rules, expired exports, expired codes, old finished requests.

### 4.6 After a successful erasure

```mermaid
%% service.ts afterErasure and the final transition.
sequenceDiagram
  autonumber
  participant S as runErasure
  participant E as eraseAll
  participant T as Store
  participant A as AuditChain
  S->>E: every source in order
  E-->>S: outcomes
  S->>T: cancel open exports and delete their files
  S->>T: forgetUser in each tenant
  S->>T: complete and clear user_id
  S->>A: erasure.completed
```

1. and 2. A `retain` source is reported with its reason.
3. A copy of the data must not outlive its erasure.
4. Only the pseudonym stays in older requests.
5. and 6. The request forgets the subject in the same step that completes it. If the cleanup fails, the run is retried.

### 4.7 Audit chain

1. `append` reads the last row, sets `seq` and `prev_hash`, hashes a fixed JSON list of all fields with HMAC under the audit key, and inserts.
2. A unique violation on `seq` means another writer won; it retries up to 8 times.
3. `verify` pages through rows in order and reports the first break as `sequence`, `link`, `hash` or `unknown_key`.
4. `about(refs)` returns a subject's entries, at most 10,000.

## 5. Types and schemas

```mermaid
%% Columns from install/stubs.ts.
erDiagram
  PRIVACY_REQUESTS {
    int id PK
    varchar kind
    varchar status
    varchar user_type
    varchar user_id
    varchar subject_ref
    varchar requested_by
    varchar requester_id
    varchar scope
    varchar confirm_hash
    int confirm_attempts
    int run_attempts
    int scheduled_for
    int expires_at
    int downloaded_at
    varchar file_key
    text report
  }
  PRIVACY_CONSENTS {
    int id PK
    varchar user_type
    varchar user_id
    varchar purpose
    bool granted
    varchar version
    varchar source
    int recorded_at
  }
  PRIVACY_AUDIT {
    int id PK
    int seq UK
    varchar event
    varchar request_id
    varchar subject_ref
    varchar actor_kind
    text details
    varchar key_id
    varchar prev_hash
    varchar hash
  }
```

Times are epoch milliseconds in big integers. Indexes on `(user_type, user_id)`, `status`, `(user_type, user_id, purpose)`, unique `seq`, `subject_ref`; all led by the tenant column with tenancy. The export file key is `privacy-exports/<id>-<32 hex>.json.enc`.

## 6. State machines

```mermaid
%% Export requests.
stateDiagram-v2
  [*] --> awaiting_confirmation : needs code or reauth
  [*] --> pending : no confirmation
  awaiting_confirmation --> pending : confirmed
  awaiting_confirmation --> cancelled : cancel, expiry, attempts
  pending --> running : job claims
  running --> ready : file written
  running --> pending : retry
  running --> failed : 3 runs
  ready --> downloaded : download
  ready --> expired : keepHours passed
  ready --> cancelled : cancel or erasure
```

```mermaid
%% Erasure requests.
stateDiagram-v2
  [*] --> awaiting_confirmation
  awaiting_confirmation --> scheduled : confirmed
  awaiting_confirmation --> cancelled
  scheduled --> cancelled : before it starts
  scheduled --> running : due
  running --> scheduled : retry
  running --> completed
  running --> failed : 3 runs
```

1. An erasure that has started can no longer be cancelled.

## 7. Errors

| Code | Status | Code | Status |
|---|---|---|---|
| `privacy_invalid_config` | 500 | `privacy_request_open` | 409 |
| `privacy_unauthenticated` | 401 | `privacy_invalid_state` | 409 |
| `privacy_forbidden` | 403 | `privacy_confirmation_failed` | 422 |
| `privacy_not_found` | 404 | `privacy_reauth_required` | 403 |
| `privacy_validation_failed` | 422 | `privacy_link_invalid` | 403 |
| `privacy_invalid_query` | 400 | `privacy_export_gone` | 410 |
| `privacy_unsupported_media_type` | 415 | `privacy_tenant_required` | 403 |
| `privacy_payload_too_large` | 413 | `privacy_unavailable` | 503 |
| `privacy_rate_limited` | 429 | | |

Issue codes: `invalid_json`, `not_an_object`, `unknown_member`, `required`, `invalid_type`, `invalid_kind`, `invalid_user`, `invalid_code`.

### Routes (prefix `/api/privacy`)

| Route | Who |
|---|---|
| `GET`, `POST /requests` | the user |
| `GET /requests/{id}`, `POST .../confirm`, `.../cancel`, `GET .../download` | the user |
| `GET /consents`, `PUT /consents/{purpose}` | the user |
| `GET`, `POST /admin/requests` | policy `viewAny`, `create` |
| `GET /admin/requests/{id}`, `POST .../confirm`, `.../cancel` | policy `viewAny`, then `create` or `cancel` |

The admin list takes only `status`, `cursor`, `limit` (1 to 100, default 25).

## 8. Configuration resolution

1. `register()` validates config (unknown keys fail), always binds the registry, then adds routes, commands and schedule when enabled.
2. Without tenancy `privacy:process` runs every 15 minutes; `privacy:prune` daily. With tenancy the app must schedule them per `--tenant`, and boot warns.
3. `boot()` checks the export disk (exists, not public, no `url`), requires `PrivacyReauthToken` for `reauth`, registers built-in sources and queue jobs, and warns if codes would go to the `log` mailer outside development.

## 9. Extension points

| Point | How |
|---|---|
| Declare data | `register()` on `PrivacyRegistryToken` |
| Cover every team | bind `PrivacyTenantsToken` |
| Re-authentication | bind `PrivacyReauthToken` |
| React | events `privacy.request.changed`, `privacy.consent.changed` |
| Admin rights | `viewAny`, `create`, `cancel` on `PrivacyRequest` |

Commands: `privacy:sources`, `privacy:process`, `privacy:prune`, `privacy:audit-verify` (exit code 3 when broken).

## 10. Tests

| File | Covers |
|---|---|
| `test/export.test.ts`, `download.test.ts`, `erasure.test.ts` | the flows |
| `test/sources.test.ts`, `audit.test.ts` | sources and chain |
| `test/http.test.ts`, `hardening.test.ts` | API and attack cases |
| `test/rls.test.ts` | row-level security on PGlite |
| `test/settings.test.ts`, `installer.test.ts`, `provider.test.ts`, `types.test-d.ts` | config, install, wiring |

## 11. Limits and open items

- A user erasure reaches only the team it was filed in unless `PrivacyTenantsToken` is bound.
- Uploaded files are not part of exports.
- Custom sources must honour `ctx.maxBytes` and scope themselves.
- With the `code` mode, the download itself relies on the session; `reauth` asks again.
- Open: UI, data inventory, crypto-shredding, MySQL and server PostgreSQL runs, hub RFC port, `docs/17` rows, tooling manifest target.
