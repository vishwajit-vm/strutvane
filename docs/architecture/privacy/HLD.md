# Privacy: High-Level Design

> **npm:** `@strutvane/privacy` · **Version read:** 0.0.0 (first release will be 0.1.0)
> **Code read from:** the snapshot of branch `feat/privacy-0.1`
> **Laravel equivalent:** GDPR packages such as `spatie/laravel-personal-data-export` · **Status:** not released, built on the branch
> **Other files:** [LLD](LLD.md) · [architecture index](../README.md)

## 1. At a glance

Privacy gives an app the mechanics that data-protection laws expect. It is **not legal advice**: retention periods and lawful bases stay the app owner's decision.

| Feature | What a person gets |
|---|---|
| Export | "Send me a copy of my data", confirmed, built by a job, downloaded once |
| Erasure | "Delete my data", confirmed, a cooling-off period, then erased |
| Consent | Versioned yes and no records per purpose |
| Retention | Old data removed on a schedule |
| Audit | A chain of hashed entries that shows tampering |

The key idea is the **source**: the app declares every place that holds personal data. Nothing is guessed. A source must also say what erasure does with it.

## 2. Where it sits

```mermaid
%% Privacy among its neighbours.
flowchart LR
  subject(["User"]):::actor
  admin(["Privacy admin"]):::actor
  app["App sources, policy, tenants, reauth"]:::app
  pr["@strutvane/privacy"]:::pkg
  fw["@strutvane/framework: ORM, queue, mail, storage, signer, keyring, notifications"]:::pkg
  db[("requests, consents, audit")]:::ext
  disk[("Private export disk")]:::ext
  subject -. "HTTP /api/privacy" .-> pr
  admin -. "HTTP /api/privacy/admin" .-> pr
  app -- "PrivacyRegistryToken and other tokens" --> pr
  pr -- "container tokens and subpaths" --> fw
  pr -. "events privacy.request.changed and consent.changed" .-> app
  fw --> db
  fw --> disk
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Users manage their own requests. Admins act only when the policy allows.
2. The app registers sources on the registry token.
3. Jobs, mail, storage and signing come from the framework.
4. No add-on is imported; other packages can register sources through the same token.

## 3. Responsibilities and non-goals

| It does | It does not (0.1) |
|---|---|
| Collect and erase from registered sources | Discover tables by itself |
| Confirm with a mailed code or re-authentication | Ship a UI *(planned)* |
| Keep consent history | Offer a cookie banner *(planned)* |
| Run retention | Include uploaded files in exports *(planned)* |
| Keep an audit chain without personal data | Crypto-shredding *(planned)* |

## 4. Building blocks

```mermaid
%% Main parts.
flowchart TB
  http["http handlers"]:::pkg
  svc["service.ts: PrivacyService"]:::pkg
  reg["source.ts: PrivacyRegistry"]:::pkg
  tab["table-source.ts"]:::pkg
  exp["exporter.ts"]:::pkg
  era["eraser.ts"]:::pkg
  files["files.ts: encrypted export files"]:::pkg
  store["store.ts"]:::pkg
  aud["audit.ts and refs.ts"]:::pkg
  note["notify.ts"]:::pkg
  http --> svc
  svc --> exp
  svc --> era
  exp --> reg
  era --> reg
  tab --> reg
  svc --> files
  svc --> store
  svc --> aud
  svc --> note
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Every rule lives in `PrivacyService`: HTTP, jobs and commands all call it.
2. The package registers two sources of its own: consents and requests.

## 5. Key flows

### 5.1 Export

```mermaid
%% From request to one time download.
sequenceDiagram
  autonumber
  participant U as User
  participant S as PrivacyService
  participant M as Mailer
  participant J as ExportJob
  participant D as PrivateDisk
  U->>S: POST requests kind export
  S->>M: mail a confirmation code
  U->>S: POST confirm with code
  S->>J: queue privacy.export
  J->>S: runExport
  S->>S: collect every source
  S->>D: write encrypted file
  S-->>U: notify export ready
  U->>S: GET request shows signed link
  U->>S: GET download
  S->>D: read, then delete
  S-->>U: JSON attachment
```

1. to 3. An export is all of a person's data, so it is confirmed like an erasure (unless configured `none`).
4. to 7. A job reads each source in turn. Any failing source fails the export; partial files are not offered.
8. to 12. The link works for a few minutes, only for the data subject, and only once.

### 5.2 Erasure

```mermaid
%% Confirm, wait, erase.
sequenceDiagram
  autonumber
  participant U as User
  participant S as PrivacyService
  participant J as EraseJob
  participant X as Sources
  U->>S: POST requests kind erasure
  U->>S: confirm
  S->>J: queue delayed by cooling off
  Note over U,S: the user can still cancel
  J->>S: runErasure
  S->>X: erase in order, account last
  alt a source failed
    S->>J: retry later, up to 3 runs
  else all done
    S->>S: cancel open exports, forget the user id
  end
```

1. to 4. The default cooling-off is 72 hours.
5. and 6. Each source runs in its own transaction and must be safe to run twice.
7. to 10. After success only a pseudonym remains in the package's own tables.

### 5.3 Admin request

An admin files a request for a user (`create` in the policy, with `kind` and `userId`). Inside a team it reaches only that team's data, never a global account. The confirmation code goes to the admin.

## 6. Data it owns

```mermaid
%% Three internal tables. All carry the tenant column with tenancy.
erDiagram
  PRIVACY_REQUESTS ||--o{ PRIVACY_AUDIT : "recorded in"
  PRIVACY_REQUESTS {
    int id PK
    varchar kind
    varchar status
    varchar user_type
    varchar user_id "cleared after erasure"
    varchar subject_ref "pseudonym"
    varchar file_key
    text report
  }
  PRIVACY_CONSENTS {
    int id PK
    varchar user_id
    varchar purpose
    bool granted
    varchar version
  }
  PRIVACY_AUDIT {
    int id PK
    int seq UK
    varchar event
    varchar subject_ref
    varchar prev_hash
    varchar hash
  }
```

1. Requests are kept as proof, but lose the user id after an erasure.
2. Consents are append-only; after erasure the id is replaced by the pseudonym.
3. The audit table holds no personal data: only pseudonyms, names, counts and codes.

### 6.1 Request states at a glance

```mermaid
%% Both kinds of request in one picture.
stateDiagram-v2
  [*] --> awaiting_confirmation
  awaiting_confirmation --> pending : export confirmed
  awaiting_confirmation --> scheduled : erasure confirmed
  awaiting_confirmation --> cancelled
  pending --> running
  scheduled --> running
  running --> ready : export
  running --> completed : erasure
  running --> failed
  ready --> downloaded
  ready --> expired
```

1. An export with confirmation `none` or `reauth` starts at `pending`.
2. `downloaded`, `expired`, `completed`, `failed` and `cancelled` are final and pruned after `requestsDays`.

## 7. Configuration

`config/privacy.ts` (unknown keys refused): `enabled`, `path`, `users` (type, table, email column), `exports` (disk, linkMinutes 10, keepHours 72, maxBytes 25 MiB, sourceTimeoutSeconds 60, confirmation `code`), `erasure` (confirmation `code` or `reauth`, codeMinutes 30, maxAttempts 5, coolingOffHours 72, mailer), `consent.purposes`, `retention` (requestsDays 365, per source overrides), `notifications.via`, `rateLimits` (5 per hour requests, 30 per minute consents), `adminPolicy`, `maxBodyBytes`, `messages`.

`.env`: `PRIVACY_ENABLED`, `PRIVACY_EXPORT_DISK`, `PRIVACY_COOLING_OFF_HOURS`.

## 8. Security

- **Confirmation** by mailed code (hashed with a key derived from `APP_KEY`, limited attempts) or the app's re-authentication.
- **Encrypted exports** on a private disk; a public disk stops the boot. Download links are signed, short, single use.
- **Deny by default** for admins. Users only reach their own requests; unknown ids look like missing ones.
- **Audit chain** keyed by HMAC. `privacy:audit-verify` finds changed, removed or reordered rows. Rows cut from the end still verify, so keep the printed head somewhere else.
- **Error messages never quote data**: logs carry names and codes only.
- **Rate limits** per user and strict JSON bodies.

## 9. Failure handling

| What goes wrong | Result |
|---|---|
| Confirmation mail cannot be sent | Request cancelled, `privacy_unavailable` |
| A source fails | Retry after 5 then 10 minutes; after 3 runs the request is `failed` with a report |
| Worker dies | A run older than 30 minutes can be taken over |
| Queue down | Request stays due; `privacy:process` picks it up |
| Export too large | Failed, nothing offered |
| Tenancy on and no `--tenant` | Commands explain what to pass |

## 10. Install and enable

`node strut install:privacy` writes `config/privacy.ts`, the admin policy, `app/providers/privacy-sources.provider.ts` (with a `users` example), the migration, env keys, providers and config. Then `node strut migrate`, declare every table with personal data, and check `node strut privacy:sources`. Uninstall keeps files and tables.

## 11. Decisions and references

- `RFC.md` in the package (draft). [ADR-0007 and ADR-0008](../../adr/) on tenancy and policies; [integration map](../../17-integration-map.md) (rows for the new tokens and events still to be added).
- Open: UI, files in exports, data inventory from column markers, crypto-shredding, MySQL and server PostgreSQL runs, hub RFC port, tooling manifest target.
