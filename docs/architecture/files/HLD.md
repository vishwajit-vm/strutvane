# @strutvane/files: High-Level Design

> - **npm:** `@strutvane/files` 0.1.0 (merged, waiting for npm: publishing is blocked by an npm-side error)
> - **Read from:** the `main` snapshot of `strutvane-files`
> - **Laravel equivalent:** `Storage` cloud disks, Spatie `laravel-medialibrary`
> - **Other file:** [LLD](LLD.md). Index: [../README.md](../README.md)

## 1. At a glance

Uploads are where apps get hurt: a renamed executable, a huge image that exhausts memory, a photo with the owner's location, someone else's file id in a form. `@strutvane/files` is a **library** that handles uploads safely.

| Part | What |
|---|---|
| File manager | store, commit, replace, detach, serve, clean up |
| Cloud disks | S3 and compatible (`/s3`), Azure Blob (`/azure`) |
| Direct and resumable uploads | the browser uploads to a staging key, the server checks and rewrites |
| Field types | `fileField`, `imageField`, `filesField` |
| Images | decode with a pixel cap, strip metadata, variants (`/images`) |
| Virus scan | ClamAV (`/clamav`) |
| Records | `FileRecordStore`, SQL tables and quotas (`/sql`) |

It has **no service provider, no routes, no screens, no CLI command and no installer** in this version. Your app creates the manager and writes the routes.

## 2. Where it sits

```mermaid
flowchart LR
  %% The library among its neighbours. Labels name the integration-map mechanism.
  browser(["Browser"]):::actor
  app["App routes and jobs<br/>(permission checks live here)"]:::app
  files["@strutvane/files"]:::pkg
  fw["@strutvane/framework<br/>contracts, errors, ids"]:::pkg
  cloud[("S3, R2, MinIO<br/>or Azure Blob")]:::ext
  clam[("clamd")]:::ext
  db[("PostgreSQL or SQLite")]:::ext

  browser -. "upload, download (your routes)" .-> app
  app -- "createFileManager()" --> files
  files -- "contracts (types): StorageDisk, FieldType,<br/>DomainEvent, Logger" --> fw
  browser -. "presigned PUT to staging/" .-> cloud
  files --> cloud
  files -. "INSTREAM" .-> clam
  files --> db

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The manager checks **tenant, status and scan result** before serving. **Whether this user may see this file is your route's decision.**
2. The cloud disks implement the framework's `StorageDisk` contract. An app can add one to the framework's storage manager with `extend(disk)`.
3. File events are delivered to an `onEvent` callback you provide. They are not published on the framework's event bus automatically.

**Framework subpaths imported:**

| Subpath | Used for |
|---|---|
| `@strutvane/framework/contracts` | `StorageDisk`, `FileBody`, `StoredFile`, `PutOptions`, `FileVisibility`, `DomainEvent`, `Logger`, `FieldType` |
| `@strutvane/framework/core` | `StrutvaneError`, `ValidationError`, `NotFoundError`, `uuidv7`, `isUuidV7`, `Clock`, `systemClock`, `defineMessages`, `createMessages` |

**Mechanisms used:** 1 contracts only. It binds no token and registers no hook. Its `package.json` `strutvane` block holds only catalogue details (`id`, `name`, `category`, `tags`, `docs`) and `compat`: no installer and no commands. The integration map expects `StorageManager` cloud drivers, a `FileScanner` token and `file.uploaded` events; in this version the drivers and the scanner are plain objects you pass in.

## 3. Responsibilities and non-goals

**Does:** validate, sanitise, scan, store, attach, sign URLs, enforce quotas, clean up.

**Does not:**

| Not built | Note |
|---|---|
| Upload and download HTTP routes, UI dropzone | your app or *(planned)* |
| Per-user permission checks | your routes, before calling the manager |
| Provider and installer | removed in 0.1.0 "until those modules exist" (changelog) |
| Google Cloud Storage disk | *(planned)* |
| Running variant jobs on a queue | you call `runVariantJob` from your queue |
| Optimistic locking with a `version` column | RFC-0002 design; the code uses compare-and-set on `status` |

## 4. Building blocks

```mermaid
flowchart TB
  %% Inside the package.
  mgr["FileManager<br/>manager.ts"]:::pkg
  insp["spool, inspect, mime, rules, validate"]:::pkg
  img["images: sharp processor, variants"]:::pkg
  scan["scan.ts and clamav"]:::pkg
  quota["quota.ts"]:::pkg
  rec["FileRecordStore<br/>records.ts, sql/store.ts"]:::pkg
  disk["disks: s3, azure<br/>disk.ts, retry.ts"]:::pkg
  keys["keys.ts"]:::pkg
  fields["fields.ts"]:::pkg

  mgr --> insp
  insp --> img
  mgr --> scan
  mgr --> quota
  mgr --> rec
  mgr --> disk
  mgr --> keys
  fields --> insp

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The manager is the only place that changes file state.
2. Every outside system (disk, scanner, record store, quota counter, image processor) is behind an interface, so it can be swapped.

## 5. Key flows

### 5.1 Server upload

```mermaid
sequenceDiagram
  %% store(): everything is checked before the first byte reaches storage.
  autonumber
  participant A as App
  participant M as FileManager
  participant I as Inspect
  participant S as Scanner
  participant Q as Quota
  participant R as RecordStore
  participant D as Disk
  A->>M: store(body, tenant, resource, rules)
  M->>M: spool to a temp file, hash, size limit
  M->>I: size, magic bytes, image decode and strip
  M->>S: scan
  M->>Q: reserve bytes
  M->>R: insert row, status uploading
  M->>D: put object
  M->>R: uploading to pending
  M-->>A: FileRecord
```

1. The app passes the body and rules.
2. The body is copied to a private temp file, never held in memory, and stops at `maxSize`.
3. The type comes from the bytes. Raster images are decoded with a pixel cap and re-encoded without metadata.
4. With a scanner and the default policy, an unavailable scanner refuses the upload.
5. Tenant (and owner) quotas are reserved atomically.
6. The row is written first, so cleanup can always find what was stored.
7. The object is written with server-set type and disposition.
8. The file becomes `pending`: stored but not attached.
9. The record returns. Any failure releases quota and removes what it can.

### 5.2 Direct upload

```mermaid
sequenceDiagram
  %% The browser writes only to staging/. The server rewrites the final object.
  autonumber
  participant B as Browser
  participant A as App
  participant M as FileManager
  participant D as Cloud disk
  A->>M: createDirectUpload(type, size, rules)
  M->>M: check size and type, reserve quota
  M->>D: presign PUT to staging key
  M-->>B: url, headers, fileId
  B->>D: PUT bytes
  B->>A: confirm(fileId)
  A->>M: confirmDirectUpload
  M->>D: stat and read staging object
  M->>M: inspect and scan the real bytes
  M->>D: write final object from checked bytes
  M->>D: delete staging object
  M-->>A: record pending
```

1. The app asks for an upload slot.
2. The declared size and type must pass the rules; quota is reserved for the size.
3. The URL is signed for the staging key, with the content type and length.
4. The browser gets the URL.
5. It uploads directly to the provider.
6. It tells the app it is done.
7. The app confirms. Confirming twice returns the same record.
8. The object is read back.
9. The bytes are checked with the **rules stored at creation**; a type different from the declared one is rejected.
10. The server writes the served object with its own headers.
11. The staging copy is removed.
12. A scanner outage keeps the upload `uploading` so the client can confirm again.

Resumable uploads work the same way, with multipart parts to `staging/` and a part-size and count check before completion.

### 5.3 Commit and serve

```mermaid
sequenceDiagram
  %% A file is attached to a record only if it matches who uploaded it and why.
  autonumber
  participant A as App
  participant M as FileManager
  participant R as RecordStore
  A->>M: commit(resource, recordId, field, fileIds, rules, ownerId)
  M->>R: check resource, owner, rules fingerprint, status
  M->>R: attach, pending to committed
  M-->>A: records
  A->>M: temporaryUrl(tenant, fileId)
  M->>R: get, status and scan must allow serving
  M-->>A: short signed URL
```

1. The app commits when the record is saved.
2. A wrong resource, another user's file or another record answers **404**; different rules answer 422.
3. The file is attached and committed. A lost race detaches and answers 404.
4. The app gets the records.
5. It asks for a URL.
6. Only `pending` or `committed` files with a `clean` or `not-scanned` result are served.
7. The URL expires (default 5 minutes). Unsafe types are always `attachment`.

### 5.4 File states

```mermaid
stateDiagram-v2
  %% The status column.
  [*] --> uploading : store or direct upload started
  uploading --> pending : checked and written
  uploading --> deleted : failed, aborted or abandoned
  pending --> committed : commit
  pending --> deleted : never committed in 24 h
  committed --> deleted : detached and no other attachment
  pending --> quarantined : scan finds malware
  committed --> quarantined : scan finds malware
  deleted --> quarantined : later verdict
  deleted --> [*] : purged after retention
  quarantined --> [*] : purged after retention
```

1. All changes are compare-and-set (`from` status must match), so two workers cannot both win.
2. `cleanup()` does the time-based moves.

## 6. Data it owns

```mermaid
erDiagram
  %% Tables from filesMigrations() (0001 and 0002).
  FILES ||--o{ FILE_ATTACHMENTS : "attached by"
  FILES {
    uuid id PK
    uuid tenant_id
    text disk
    text key
    int size
    text content_type
    text sha256
    text status
    text scan_status
    text visibility
    text owner_id
    text resource
    text rules_fingerprint
    text rules
  }
  FILE_ATTACHMENTS {
    uuid file_id PK, FK
    text resource PK
    text record_id PK
    text field PK
    int position
    uuid tenant_id
  }
  FILE_QUOTA_USAGE {
    text tenant_key PK
    int used_bytes
  }
  FILE_OWNER_QUOTA_USAGE {
    text tenant_key PK
    text owner_id PK
    int used_bytes
  }
```

1. With tenancy on PostgreSQL every table gets row-level security (ADR-0007).
2. Object keys are `tenants/<id>/<resource>/<uuid>.<ext>` or `shared/...`; uploads in progress are under `staging/`.

## 7. Configuration

There is no config file wired into an app: you pass options to `createFileManager`.

| Option | Default |
|---|---|
| rules `maxSize` / `minSize` | 25 MiB / 1 byte |
| rules `accept` | `*/*` (active content and executables still refused) |
| image `maxPixels` / `stripMetadata` | 40 million / `true` |
| `scanPolicy` | `fail-closed` |
| `imageProcessor` | `auto` (sharp if installed) |
| `dedupe` | off |
| cleanup TTLs | uploading 1 h, pending 24 h, deleted and quarantined 30 days |

`src/config.ts` can plan cloud disks from `config/filesystems.ts` entries (`AWS_BUCKET`, `AZURE_STORAGE_*`), but it is not exported by any subpath in this version.

## 8. Security

| Risk | Protection |
|---|---|
| Fake type | Magic bytes decide; client name and type ignored |
| Script in a file | HTML, SVG and XML refused by default; non-safe types served as `attachment` |
| Executables | Refused by default |
| Decompression bombs | Header pixel check, then a second limit in sharp |
| Location in photos | Metadata stripped |
| Path traversal in names | Keys are generated; names are display only |
| Cross-tenant access | Tenant prefix in keys, tenant filter in every query, RLS |
| Guessing file ids | 404, never 403 |
| Stolen file id in a form | Commit binding (resource, owner, rules) |
| Client-set headers on a direct upload | Final object rewritten by the server |
| Scanner outage | Fail closed by default |
| Public access | Private by default; `url()` only for `public` records |

## 9. Failure handling

| Failure | Result |
|---|---|
| Storage throttles or is down | Up to 4 attempts with jittered backoff, then `storage_unavailable` (503) |
| Failure after quota reservation | Quota released, row and object removed, or left for `cleanup()` |
| Scanner down | `scan_unavailable` (503), or stored hidden as `pending-scan` |
| Malware | `file_infected` (422); stored files are quarantined |
| Abandoned uploads | `cleanup()` removes them and aborts multipart uploads |
| Event handler throws | Logged; the file operation succeeds |

## 10. Install and enable

```bash
npm install @strutvane/files
npm install @aws-sdk/client-s3 @aws-sdk/s3-request-presigner   # S3
npm install @azure/storage-blob @azure/identity                 # Azure
npm install sharp                                               # images
```

Then run the migrations from `filesMigrations({ dialect, tenancy, runtimeRole })`, create the manager in your provider, add routes, schedule `cleanup()`, and set a lifecycle rule that expires `staging/`. There is no `node strut` installer.

## 11. Decisions and references

- [RFC-0002](../../rfcs/0002-file-storage-and-uploads.md): the design (the package is its layer 3).
- [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md): row-level security.
- [Integration map](../../17-integration-map.md).
- **Where code and docs differ:** the package README lists upper-case error codes such as `QUOTA_EXCEEDED`, while the code uses lower-case `quota_exceeded`; the README mentions `@strutvane/core`, which now lives in the framework.
