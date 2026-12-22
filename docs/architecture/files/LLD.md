# @strutvane/files: Low-Level Design

> - **npm:** `@strutvane/files` 0.1.0 (merged, waiting for npm)
> - **Read from:** the `main` snapshot of `strutvane-files`
> - **Laravel equivalent:** `Storage` cloud disks, Spatie media library
> - **Other file:** [HLD](HLD.md). Index: [../README.md](../README.md)

## 1. Source layout

```text
src/
  index.ts              # main entry
  manager.ts            # createFileManager(): every file operation
  records.ts            # FileRecord, FileRecordStore, MemoryFileStore
  disk.ts               # disk capability interfaces, putSpooled(), clampExpiry()
  keys.ts               # safe keys, tenant prefix, staging key, Content-Disposition
  rules.ts              # FileRules, resolveRules(), rulesFingerprint()
  validate.ts           # pure size, type and dimension checks
  mime.ts               # magic-byte detection and type sets
  inspect.ts            # inspectUpload(): size, type, image sanitising
  spool.ts              # temp file with hash and size limit
  scan.ts               # VirusScanner contract and policy
  quota.ts              # tenant and owner quota guards and memory counters
  retry.ts              # exponential backoff with full jitter
  fields.ts             # fileField, imageField, filesField
  variants.ts           # variant specs, keys and job payload
  image-processor.ts    # ImageProcessor interface
  errors.ts             # StrutvaneError subclasses and issue codes
  messages.ts           # FILES_MESSAGES_EN
  size.ts               # "10MB" parsing and formatting
  storage-metadata.ts   # object metadata shared by S3 and Azure
  config.ts             # planCloudDisks() (not exported in this version)
  s3/
    index.ts            # ./s3 entry
    client.ts           # createS3Client()
    disk.ts             # S3Disk: put, multipart, presign, resumable
  azure/
    index.ts            # ./azure entry
    factory.ts          # createAzureBlobDisk(): managed identity, key, connection string
    disk.ts             # AzureBlobDisk: SAS URLs, block uploads
  images/
    index.ts            # ./images entry
    sharp-processor.ts  # createSharpImageProcessor()
    variants.ts         # runVariantJob()
  clamav/
    index.ts            # ./clamav entry
    scanner.ts          # clamd INSTREAM client
  sql/
    index.ts            # ./sql entry
    client.ts           # SqlClient, sqliteClient(), identifier quoting
    store.ts            # SqlFileStore, SqlQuotaCounter, SqlOwnerQuotaCounter
    migration.ts        # filesMigrations() with RLS
```

## 2. Public API

| Subpath | Exports |
|---|---|
| `.` | `createFileManager` and its input types; `fileField`, `imageField`, `filesField`, `isFileId`; `resolveRules`, `ensureResolved`, `rulesFingerprint`, `serializeRules`, `parseStoredRules`, `resolveCount`, `DEFAULT_RULES`, `DEFAULT_IMAGE_TYPES`; `detectMime`, `mimeMatches`, `baseMime`, `extensionFor`, `isSafeInline`, type sets; `generateFileKey`, `assertSafeKey`, `assertTenantKey`, `sanitizeFileName`, `contentDisposition`, `stagingKey`, `tenantPrefix`, `joinKey`; `inspectUpload`, `spool`, `spoolFromPath`, `readHead`, `toWebStream`; `checkFile`, `checkSize`, `checkType`, `checkDimensions`; quota guards and memory counters; `MemoryFileStore`, `FILE_STATUSES`; `scanWithPolicy`; `withRetry`, `backoffDelay`, `isTransientError`, `statusOf`; `createVariantJob`, `resolveVariants`, `variantKey`; `parseSize`, `formatSize`; errors; `FILES_MESSAGES_EN`; metadata helpers |
| `./s3` | `S3Disk`, `createS3Client` |
| `./azure` | `AzureBlobDisk`, `createAzureBlobDisk` |
| `./images` | `createSharpImageProcessor`, `runVariantJob` |
| `./clamav` | `createClamAvScanner`, `parseClamdReply` |
| `./sql` | `SqlFileStore`, `SqlQuotaCounter`, `SqlOwnerQuotaCounter`, `sqliteClient`, `filesMigrations`, `filesMigration`, `filesUploadBindingMigration` |

`FileManager` methods: `store`, `commit`, `replace`, `detach`, `get`, `open`, `temporaryUrl`, `url`, `createDirectUpload`, `confirmDirectUpload`, `createResumableUpload`, `presignResumableParts`, `resumableUploadStatus`, `completeResumableUpload`, `abortResumableUpload`, `scanStored`, `markScanned`, `cleanup`.

## 3. Module by module

### 3.1 Manager and records

```mermaid
classDiagram
  %% The manager and the record it keeps.
  class FileManager {
    <<interface>>
    +store(input StoreInput) Promise~FileRecord~
    +commit(input AttachInput) Promise~List~
    +replace(input AttachInput) Promise~List~
    +detach(input object) Promise~List~
    +temporaryUrl(tenantId string, fileId string) Promise~string~
    +createDirectUpload(input DirectUploadInput) Promise~DirectUpload~
    +confirmDirectUpload(input ConfirmInput) Promise~FileRecord~
    +cleanup(options CleanupOptions) Promise~CleanupReport~
  }
  class FileRecord {
    +string id
    +string tenantId
    +string disk
    +string key
    +number size
    +string contentType
    +string sha256
    +string status
    +string scanStatus
    +string visibility
    +string ownerId
    +string resource
    +string rulesFingerprint
  }
  class FileRecordStore {
    <<interface>>
    +insert(record) Promise~void~
    +get(tenantId, id) Promise~FileRecord~
    +update(tenantId, id, from, patch) Promise~FileRecord~
    +findDuplicate(tenantId, query) Promise~FileRecord~
    +listByKey(tenantId, disk, key) Promise~List~
    +attach(list) Promise~void~
    +detach(tenantId, filter) Promise~List~
    +findStale(tenantId, query) Promise~List~
    +remove(tenantId, id) Promise~bool~
  }
  FileRecordStore <|.. MemoryFileStore
  FileRecordStore <|.. SqlFileStore
  FileManager o-- FileRecordStore
  FileManager ..> FileRecord
```

1. `FileManagerOptions`: `disks`, `defaultDisk`, `store` are required; `quota`, `ownerQuota`, `resumable`, `scanner`, `scanPolicy`, `imageProcessor`, `tempDir`, `dedupe`, `clock`, `id`, `logger`, `onEvent` are optional. An unknown `defaultDisk` throws at creation.
2. `update` only changes a row whose status is in `from`.

### 3.2 Disks

```mermaid
classDiagram
  %% Optional capabilities a disk can add on top of the contracts StorageDisk.
  class StorageDisk {
    <<interface>>
    +put(key, body, options) Promise~StoredFile~
    +get(key) Promise~ReadableStream~
    +stat(key) Promise
    +delete(key) Promise~void~
    +url(key) Promise~string~
    +temporaryUrl(key, options) Promise~string~
  }
  class SpoolAwareDisk {
    <<interface>>
    +putFile(key, file, options) Promise~StoredFile~
  }
  class PresigningDisk {
    <<interface>>
    +presignUpload(key, options) Promise~DirectUploadTarget~
  }
  class ResumableDisk {
    <<interface>>
    +number minPartSize
    +number maxPartSize
    +number maxParts
    +createMultipartUpload(key, options) Promise~string~
    +presignUploadPart(key, uploadId, n, options) Promise~DirectUploadTarget~
    +listUploadedParts(key, uploadId) Promise~List~
    +completeMultipartUpload(key, uploadId, parts, options) Promise~void~
    +abortMultipartUpload(key, uploadId) Promise~void~
  }
  StorageDisk <|-- SpoolAwareDisk
  StorageDisk <|-- PresigningDisk
  StorageDisk <|-- ResumableDisk
  SpoolAwareDisk <|.. S3Disk
  PresigningDisk <|.. S3Disk
  ResumableDisk <|.. S3Disk
  SpoolAwareDisk <|.. AzureBlobDisk
  PresigningDisk <|.. AzureBlobDisk
  ResumableDisk <|.. AzureBlobDisk
```

| | S3Disk | AzureBlobDisk |
|---|---|---|
| Upload | single PUT up to 64 MiB, else multipart (16 MiB parts, min 5 MiB) | `uploadFile`, 8 MiB blocks, concurrency 4 |
| Integrity | SHA-256 sent as a checksum and metadata | stored metadata |
| Signed URL | default 300 s, max 3600 s | default 300 s, max 3600 s, HTTPS, read only |
| Direct upload | signed length, `If-None-Match` when conditional writes are on | create-only SAS |
| Resumable | exact `Content-Length` per part, server lists parts | one SAS per block, server commits the block list after size checks |

`maxExpirySeconds` raises or lowers the cap. Azure prefers managed identity (user delegation key) over account keys.

### 3.3 Inspection pipeline

```mermaid
flowchart TB
  %% inspectUpload(): the order of checks.
  a["spooled file"]:::pkg --> b{"size within rules?"}:::pkg
  b -- "no" --> x["422 issues"]:::ext
  b -- "yes" --> c["detectMime(head)"]:::pkg
  c --> d{"type allowed?"}:::pkg
  d -- "no" --> x
  d -- "not an image, BMP or active content" --> ok["use as is"]:::app
  d -- "raster image" --> e["sharp: header pixel cap, decode,<br/>rotate, strip metadata"]:::pkg
  d -- "other image and stripping on" --> x
  e --> f["check dimensions"]:::pkg
  f --> g["spool the cleaned copy"]:::app

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Without a processor, an image with `stripMetadata: true` fails with `ImageProcessorMissingError`.
2. A corrupt image is `file_corrupt`; too many pixels is `image_dimensions_invalid`.

`detectMime` reads up to 4100 bytes; anything unknown is `application/octet-stream`. `ACTIVE_CONTENT` covers HTML, SVG and XML; `EXECUTABLE_CONTENT` covers Windows, ELF, Mach-O and OLE (`x-cfb`) files; `SAFE_INLINE_TYPES` covers common images, PDF, audio and video.

### 3.4 Fields, rules, quota

- `fileField`, `imageField`, `filesField` are framework `FieldType`s: column per dialect (an id, or a JSON array of ids), a Standard Schema validator, JSON Schema and a widget name.
- `resolveRules` validates rules and freezes them; `rulesFingerprint` is SHA-256 of canonical JSON with sorted accept list.
- `createQuotaGuard` reserves with one atomic counter call, returns a release function that runs once, and counts even unlimited tenants. `createOwnerQuotaGuard` does the same per user within a tenant.

## 4. Flows in detail

### 4.1 `store()`

1. `ensureResolved(rules)`, check `resource` segment and `ownerId`.
2. `spool()` unless already spooled (over the limit gives `file_too_large`).
3. `inspect()`.
4. With `dedupe` and a private file, look up a committed, safe duplicate of the same tenant and disk.
5. `scanWithPolicy`.
6. `reserve()` quotas.
7. Insert the record `uploading` (release quota if the insert fails).
8. Reuse the duplicate's key only if the object still exists with the same size, else `putSpooled`.
9. `update` to `pending`, emit `files.stored`.
10. On any error, `rollback()` removes the object (unless shared), the row and releases quota; if that fails the row stays for cleanup.

### 4.2 Direct and resumable uploads

```mermaid
sequenceDiagram
  %% finalizeUploaded(): shared by confirm and complete.
  autonumber
  participant M as manager
  participant D as disk
  participant I as inspect
  participant S as scanner
  participant R as store
  M->>D: stat staging
  alt missing
    M-->>M: upload incomplete, keep row
  end
  M->>D: get, spool with rules maxSize
  M->>I: inspect
  M->>M: detected type equals declared type
  M->>S: scan
  M->>M: adjust quota by size change
  M->>D: putSpooled final object
  M->>R: update uploading to pending
  M->>D: delete staging
```

1. The staging object is looked up.
2. A missing object is `upload_incomplete`; a wrong size is rejected and rolled back.
3. The object is spooled with the maximum size.
4. It passes the same checks as a server upload.
5. A different type from the declared one is rejected.
6. A scanner outage keeps the upload; malware rolls it back.
7. Re-encoding may change the size, so quota is adjusted.
8. The final object is written with server-set headers.
9. A lost race with cleanup removes what was written.
10. Staging is deleted (quietly).

`createResumableUpload` picks a part size: at least 8 MiB (or `resumable.partSize`), the disk minimum and `size / maxParts`, rounded up to a MiB. `presignResumableParts` allows up to 100 parts per call (`maxPartsPerRequest`). `resumableUploadStatus` reports uploaded and missing parts; a part of the wrong size counts as missing. `completeResumableUpload` skips assembly if the staging object already exists, so a retry after a scanner outage works. `abortResumableUpload` claims the row first, then rolls back.

`confirmDirectUpload` and `completeResumableUpload` are idempotent: a `pending` or `committed` record is returned as is.

### 4.3 `commit`, `replace`, `detach`

`commitInto` checks each file: same resource, same owner (if it was uploaded with one), status `pending` or already `committed` for the same record and field, and the same rules fingerprint. It attaches in order, then moves `pending` to `committed` with compare-and-set. `replace` commits the new list, detaches dropped files and marks orphans `deleted`. `detach` removes attachments for a record (optionally one field) and marks files without other attachments `deleted`. Pass a transaction-bound `store` to commit atomically with your record.

### 4.4 Serving

`servable()` requires status `pending` or `committed` and scan `clean` or `not-scanned`. `open` returns the record and a stream. `temporaryUrl` forces `attachment` for unsafe types or `download: true`. `url` also requires `visibility: 'public'`.

### 4.5 Scanning later

`scanStored` reads the object and calls the scanner; `markScanned` sets `clean`, or `quarantined` plus `infected` for the file and every record sharing the same bytes, and emits `files.infected`.

### 4.6 `cleanup()`

For `uploading` (1 h), `pending` (24 h), `deleted` and `quarantined` (30 days), up to `limit` rows each (default 100). Live rows are claimed first; rows still attached are skipped; shared bytes are kept; after the row is removed the quota is released and `files.purged` emitted. It returns `{ removed, failed }`.

### 4.7 Variants

`createVariantJob(record, specs)` builds plain JSON. `runVariantJob(job, { disks })` spools the original once, then for each variant decodes with the pixel cap, rotates, resizes without enlargement, converts, and writes `<name>-<variant>.<ext>` next to the original with the original's visibility. Re-running overwrites the same keys. Maximum side 10000, default quality 80.

### 4.8 The server upload, function by function

```mermaid
sequenceDiagram
  %% store() in src/manager.ts with the helpers it calls.
  autonumber
  participant M as store
  participant Sp as spool_ts
  participant In as inspect_ts
  participant Sc as scan_ts
  participant Q as quota_ts
  participant R as recordStore
  participant D as disk_ts
  M->>Sp: spool(body, maxBytes)
  Sp-->>M: SpooledFile with sha256 and head
  M->>In: inspectUpload(file, rules)
  In-->>M: InspectedUpload
  opt dedupe and private
    M->>R: findDuplicate(sha256, size, disk)
  end
  M->>Sc: scanWithPolicy(scanner, open, policy)
  M->>Q: reserve(tenant, owner, size)
  M->>R: insert(record uploading)
  M->>D: putSpooled(disk, key, file)
  M->>R: update uploading to pending
  M->>M: emit files.stored
```

1. The body is copied to a temp file (mode 0600) while hashing and counting.
2. The result knows its size, hash and first bytes.
3. Size, type and image checks run on the temp file.
4. The result may be a re-encoded copy.
5. A duplicate only shares bytes, never a record.
6. A scanner failure follows the policy; malware throws.
7. Tenant and owner quotas are reserved.
8. The row exists before the object does.
9. Disks with `putFile` get the file path, others get a stream.
10. Compare-and-set makes the file visible as `pending`.
11. The event goes to your `onEvent` callback; its errors are only logged.

The temp file is removed by `await using` or in `finally`.

### 4.9 Commit, function by function

```mermaid
sequenceDiagram
  %% commitInto() in src/manager.ts.
  autonumber
  participant C as commitInto
  participant R as recordStore
  C->>C: rulesFingerprint(input rules)
  loop each file id
    C->>R: get(tenant, id)
    C->>C: resource, owner, status, fingerprint
    opt already committed
      C->>R: listAttachments for this record and field
    end
  end
  C->>R: attach(all, with positions)
  loop each pending file
    C->>R: update pending to committed
  end
  C->>C: emit files.committed
```

1. The caller's rules are fingerprinted once.
2. Each id is loaded within the tenant.
3. A mismatch of resource or owner is "not found"; an unfinished upload is `upload_incomplete`.
4. A committed file is only accepted again for the same record and field.
5. Nothing is attached until **every** id passed.
6. Positions follow the order of `fileIds`.
7. If another commit won the race, the attachment is removed and the answer is 404.
8. One event per newly committed file.

### 4.10 Cleanup, function by function

```mermaid
sequenceDiagram
  %% cleanup() in src/manager.ts, one stale row.
  autonumber
  participant J as your scheduler
  participant M as cleanup
  participant R as recordStore
  participant D as disk
  J->>M: cleanup()
  M->>R: findStale(status, before, limit)
  M->>R: claim row, status deleted
  M->>D: abort multipart if still uploading
  M->>D: delete object and staging
  M->>R: remove(row)
  M->>M: release quota, emit files.purged
```

1. Run it on a schedule.
2. Each status has its own age limit.
3. The claim is compare-and-set, so a confirm racing with cleanup either wins or loses cleanly.
4. Unfinished multipart uploads are aborted so parts stop costing money.
5. Bytes shared by dedupe stay until the last record goes. A failed delete counts in `failed` and is retried next run.
6. The row is removed.
7. Quota is released only after the row is gone.

## 5. Types and schemas

Columns (see [HLD 6](HLD.md#6-data-it-owns)). Indexes: `(tenant_id, status, updated_at)`, `(tenant_id, sha256, size)`, `(disk, key)` (non-unique after migration 0002) and `(tenant_id, resource, record_id, field, position)` on attachments. `CHECK` constraints limit `status`, `scan_status`, `visibility` and non-negative sizes. `upload_id` and `upload_part_size` hold the resumable session.

```ts
type FileStatus = 'uploading' | 'pending' | 'committed' | 'quarantined' | 'deleted'
type ScanStatus = 'clean' | 'pending-scan' | 'infected' | 'not-scanned'
type FileEventType = 'files.stored' | 'files.committed' | 'files.infected' | 'files.deleted' | 'files.purged'
```

```mermaid
erDiagram
  %% Columns after migrations 0001 and 0002 (src/sql/migration.ts). SQLite uses text for uuid and time.
  FILES ||--o{ FILE_ATTACHMENTS : "cascade delete"
  FILES {
    uuid id PK
    uuid tenant_id "null without tenancy"
    varchar disk
    varchar key
    bigint size
    varchar content_type
    varchar sha256
    varchar original_name
    varchar visibility
    varchar status
    varchar scan_status
    int width
    int height
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
    varchar owner_id
    varchar upload_id
    bigint upload_part_size
    varchar resource
    varchar rules_fingerprint
    text rules
  }
  FILE_ATTACHMENTS {
    uuid file_id PK, FK
    uuid tenant_id
    varchar resource PK
    varchar record_id PK
    varchar field PK
    int position
    timestamptz created_at
  }
  FILE_QUOTA_USAGE {
    varchar tenant_key PK
    bigint used_bytes
  }
  FILE_OWNER_QUOTA_USAGE {
    varchar tenant_key PK
    varchar owner_id PK
    bigint used_bytes
  }
```

1. `tenant_key` is `uuid` on PostgreSQL with tenancy, otherwise `varchar(64)`.
2. `SqlFileStore.withClient(tx)` binds the store to your transaction.

With `tenancy: true` on PostgreSQL each table gets `ENABLE` and `FORCE ROW LEVEL SECURITY`, a restrictive tenant policy on `app.tenant_id` and a permissive access policy. The SQL client you pass must run with that setting; the store also filters by tenant itself.

## 6. State machines

See [HLD 5.4](HLD.md#54-file-states).

## 7. Errors

| Code | HTTP | Meaning |
|---|---|---|
| `file_too_large`, `file_too_small`, `file_empty`, `file_type_not_allowed`, `file_corrupt`, `image_dimensions_invalid`, `too_many_files`, `file_rules_mismatch`, `required` | 422 | Validation issues (with a `path`) |
| `quota_exceeded` | 422 | Over tenant or owner quota (`params.scope`) |
| `file_infected` | 422 | Malware; the signature is logged only |
| `upload_incomplete` | 400 | Confirmed before the bytes arrived |
| `storage_unavailable` | 503 (`Retry-After`) | Provider down after retries |
| `scan_unavailable` | 503 (`Retry-After`) | Scanner unreachable |
| `invalid_config` | 500 | Bad disk config (`config.ts`) |
| not found | 404 | Unknown, other tenant, not servable |

`UnsafeKeyError` is thrown for bad key segments. `FileRejectedError` is exported but not thrown by the manager.

## 8. Configuration resolution

`createFileManager` takes everything as options. `resolveRules` accepts `'10MB'` strings (binary units) and throws `RangeError` for a bad value. `planCloudDisks` (internal) accepts only `https` endpoints (or `http` on loopback) and a disk without bucket or container is reported as unconfigured with the missing variables.

## 9. Extension points

| Point | Interface |
|---|---|
| Another cloud | `StorageDisk`, plus optional `SpoolAwareDisk`, `PresigningDisk`, `ResumableDisk` |
| Another database | `FileRecordStore` |
| Quota backend | `QuotaCounter`, `OwnerQuotaCounter` |
| Scanner | `VirusScanner` |
| Image library | `ImageProcessor` |
| Events | `onEvent` |
| Retries | `RetryOptions` (default 4 attempts, base 100 ms, cap 2 s) |

## 10. Tests

`test/`: azure, binding-helpers, commit-binding, config, direct-upload-headers, images, manager, mime, quota-scan, resumable, retry-spool, rules-fields, s3, size-keys, sql and `types.test-d.ts`, with fake S3 and Azure behind the real SDK clients, real `sharp` and SQLite. `test/integration/` uses SeaweedFS, Azurite and PostgreSQL with RLS in containers (`vitest.integration.config.ts`).

## 11. Limits and open items

- No provider, installer, routes or UI; `config.ts` is not reachable from outside.
- No Google Cloud Storage disk.
- ClamAV `StreamMaxLength` must be at least your largest `maxSize`.
- Azure removes uncommitted blocks of abandoned uploads by itself.
- Add a lifecycle rule for `staging/` and never expose it publicly.
- Peers: `@strutvane/framework ^0.4.0 || ^0.5.0`; optional AWS SDK, Azure SDK, `sharp`.
