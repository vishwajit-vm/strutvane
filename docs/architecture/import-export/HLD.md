# @strutvane/import-export: High-Level Design

> - **npm:** `@strutvane/import-export` 0.1.0 (released)
> - **Read from:** the `main` snapshot of `strutvane-import-export`
> - **Laravel equivalent:** `maatwebsite/excel`, and Filament's import and export actions
> - **Other file:** [LLD](LLD.md). Index: [../README.md](../README.md)

## 1. At a glance

B2B apps live on spreadsheets. `@strutvane/import-export` reads CSV and XLSX files into models and writes model data out, while applying the caller's permissions.

| Feature | Summary |
|---|---|
| Formats | CSV and XLSX, read and written by the package's own code (no third-party spreadsheet library) |
| Import | Upload, inspect, dry run, run, resume, upsert, per-row report |
| Export | Streamed to a storage disk, then downloaded; every export audited |
| Jobs | Stored in four tables, resumable per chunk |
| Safety | Deny by default registry, field and row rules, file limits, formula guard |

It is a **library**. It has no service provider, routes, screens, CLI commands or installer. Your app writes the routes and calls the service.

## 2. Where it sits

```mermaid
flowchart LR
  %% The library is called by app code. Permissions are handed in, not looked up.
  user(["User"]):::actor
  routes["App routes and scripts<br/>config/import-export.ts"]:::app
  ie["@strutvane/import-export"]:::pkg
  fw["@strutvane/framework<br/>ORM, storage, errors, logger"]:::pkg
  auth["PermissionProvider<br/>(from @strutvane/auth)"]:::pkg
  db[("Database")]:::ext
  disk[("Storage disk")]:::ext

  user -. "HTTP (your routes)" .-> routes
  routes -- "createImportExport(), service calls" --> ie
  routes -- "passes the provider to accessFromPermissions()" --> auth
  ie -- "contracts (types): PermissionProvider,<br/>Actor, QueryFilter, Logger, StorageDisk" --> fw
  ie -- "ORM calls" --> db
  ie -- "StorageManager put and get" --> disk

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The app constructs the service and passes its `StorageManager` and logger.
2. The app builds an `Access` object for each call. There is no default: forgetting it is a type error.
3. The package never imports another add-on.

**Framework subpaths imported:**

| Subpath | Used for |
|---|---|
| `@strutvane/framework` | `detectMime`, `StorageManager` (type) |
| `@strutvane/framework/contracts` | `PermissionProvider`, `Actor`, `QueryFilter`, `Logger`, `StorageDisk`, `StandardSchemaV1`, `AuditEvent` |
| `@strutvane/framework/core` | `StrutvaneError`, `uuidv7`, `humanize`, `renderIssues`, messages and error registry types |
| `@strutvane/framework/database` | `ModelBase`, `runWithTenant`, `defaultConnection`, violation error classes |
| `@strutvane/framework/schema` | `migration` (in the generated migration text) |

**Mechanisms used:** 1 contracts only. It binds no container token and registers no hook or event. Its `package.json` `strutvane` block declares only `compat`, with no installer or commands. **Not used:** container tokens, hooks, domain events, installer contributions, HTTP + manifest.

## 3. Responsibilities and non-goals

**Does:** validate and import rows safely, export rows the caller may see, keep job records.

**Not built** *(planned)*: an installer, `import` and `export` console commands, background execution through the framework queue (imports run inside your call), a UI screen. Also out of scope: legacy `.xls`, ZIP64, more than the first worksheet, evaluating formulas.

## 4. Building blocks

```mermaid
flowchart TB
  %% Inside the library.
  service["ImportExportService<br/>service.ts"]:::pkg
  config["defineImportExport<br/>config.ts"]:::pkg
  access["Access<br/>access.ts"]:::pkg
  imp["Import engine<br/>import/run, mapping, rows"]:::pkg
  exp["Export engine<br/>export/run.ts"]:::pkg
  cols["Column rules<br/>model/columns, coerce"]:::pkg
  jobs["Job store<br/>jobs.ts, migration.ts"]:::pkg
  fmt["Readers and writers<br/>source, csv, xlsx, zip, xml"]:::pkg
  audit["audit.ts"]:::pkg

  service --> config
  service --> access
  service --> imp
  service --> exp
  service --> jobs
  imp --> cols
  exp --> cols
  imp --> fmt
  exp --> fmt
  exp --> audit

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The **service** adds files, jobs and tenancy around the two engines.
2. The engines can be used alone (`runImport`, `exportRows`).

## 5. Key flows

### 5.1 Upload and inspect

```mermaid
sequenceDiagram
  %% The file is stored before anything reads it as data.
  autonumber
  participant A as App route
  participant S as Service
  participant D as Disk
  participant J as Jobs
  A->>S: upload(model, file, access)
  S->>D: put under a generated key, size checked while streaming
  S->>D: read first bytes and detect the format
  S->>J: create import job with size and SHA-256
  S-->>A: job
  A->>S: inspect(jobId)
  S-->>A: headings, suggested mapping, columns, 5 sample rows
```

1. The caller must be allowed to import.
2. The key never contains the client's file name. A file over the limit is refused mid-stream.
3. The format comes from the bytes, not the name or MIME type. A bad file is deleted.
4. The job records size and checksum.
5. The job is returned.
6. The mapping screen asks for details.
7. Only fields the caller may write are offered.

### 5.2 Dry run and commit

```mermaid
sequenceDiagram
  %% A dry run performs real writes and rolls them back. A commit works in chunks.
  autonumber
  participant A as App route
  participant S as Service
  participant J as Jobs
  participant E as Import engine
  participant DB as Database
  A->>S: dryRun(jobId)
  S->>E: mode dry-run
  E->>DB: write every row, then ROLLBACK
  E-->>A: report
  A->>S: start(jobId)
  S->>J: claim the job with a fresh token
  S->>S: compare file SHA-256
  loop chunks of 500 rows
    E->>DB: BEGIN, rows in savepoints
    E->>J: check claim, save progress and failures
    E->>DB: COMMIT
  end
  S->>J: mark completed or failed
  S-->>A: result
```

1. The app asks for a dry run.
2. The same code runs as a real import.
3. Everything is rolled back, so database-only checks (unique, references) are included.
4. The report lists rows and issues.
5. The app starts the import.
6. Claiming replaces any older claim.
7. A changed file is refused.
8. Each chunk is one transaction, each row a savepoint.
9. The claim token is checked, then progress is written **in the same transaction** as the data.
10. Commit.
11. The job records the outcome.
12. The result returns.

### 5.3 Job lifecycle

```mermaid
stateDiagram-v2
  %% The status column of an import job. Export jobs use running, completed, failed.
  [*] --> pending : upload
  pending --> running : start claims it
  running --> completed : all chunks committed
  running --> failed : error or rolled back
  failed --> running : resume claims it
  running --> running : resume after a crash, new token
  completed --> [*]
```

1. A completed job cannot be claimed again.
2. A process that lost its claim stops at its next chunk.

### 5.4 Export

```mermaid
sequenceDiagram
  %% Export is written to the disk as a stream, then downloaded.
  autonumber
  participant A as App route
  participant S as Service
  participant X as Export engine
  participant DB as Database
  participant D as Disk
  A->>S: export(model, format, access, where)
  S->>S: check permission and columns, audit refusals
  S->>X: exportRows
  loop 100 rows per cursor page
    X->>DB: query with tenant scope and view and export filters
    X->>D: CSV or XLSX bytes
  end
  X->>X: emit audit event
  S-->>A: export job
  A->>S: download(exportId)
  S-->>A: file name, content type, stream
```

1. The app asks for an export.
2. Exporting needs the `export` permission, not just `view`.
3. The engine starts.
4. Keyset pagination keeps memory flat.
5. Bytes are written as they are produced.
6. One audit event records columns, filter **names**, row count and outcome.
7. The job is returned.
8. Only the owner (or system access) finds it.
9. The stream is served by your route.

## 6. Data it owns

```mermaid
erDiagram
  %% Tables created from migrationSource(). tenant_id appears in tenancy apps (t.tenant()).
  IMPORTS ||--o{ FAILED_IMPORT_ROWS : "has"
  IMPORTS {
    uuid id PK
    text model
    text status
    bool dry_run
    text format
    text file_key
    text file_sha256
    jsonb options
    int next_row
    int processed_rows
    text claim_token
    text actor_id
  }
  FAILED_IMPORT_ROWS {
    int id PK
    uuid import_id FK
    int row
    jsonb issues "never cell values"
  }
  EXPORTS {
    uuid id PK
    text model
    text status
    text format
    jsonb columns
    text file_key
    int row_count
    text actor_id
  }
  IMPORT_MAPPINGS {
    int id PK
    text model UK
    text name UK
    jsonb mapping
    text actor_id
  }
```

1. All four are **internal** tables: no CRUD API, screen or sidebar entry.
2. Files live on the storage disk under `imports/` and `exports/`. In tenancy apps the disk is the tenant's.

## 7. Configuration

`config/import-export.ts` via `defineImportExport`. No environment variables.

| Option | Default |
|---|---|
| `disk` | app default disk |
| `importDirectory` / `exportDirectory` | `imports` / `exports` |
| `chunkSize` | 500 (at most 5000) |
| `maxReportedErrors` | 1000 |
| `maxDryRunsPerHour` | 30 per actor |
| `limits` | 20 MiB, 100000 rows, 200 columns, 32767 chars per cell, 200 MiB inflated, ratio 200, 1000 ZIP entries, 1000000 shared strings |
| `models` | **empty means nothing can be imported or exported** |

Per model: `uniqueBy`, `allowHidden`, `rules` (any Standard Schema), `exportColumns`, `resourceType`, `referenceTypes`, `limits`.

## 8. Security

| Risk | Protection |
|---|---|
| Exporting a table by accident | Models must be registered; `export` is its own permission |
| Reading hidden columns | Hidden, secret and tenant columns are never exported; unreadable fields look like unknown ones |
| Writing protected columns | Only `fillable` columns, never system or tenant columns; `allowHidden` is explicit |
| Row-level access | Filters applied to reads and rechecked after writes; invisible rows are "not found" |
| Learning through references | Referenced ids are checked with the referenced resource's `view` filter |
| Probing by repeated dry runs | Capped per actor per hour (in process memory) |
| Spreadsheet formula injection | Text starting like a formula is prefixed with `'` |
| Zip bombs and XXE | Streaming inflation with ratio and size budgets; XML with a DOCTYPE is refused |
| Tampered file between steps | SHA-256 compared before running |
| Report leaking data | Reports and audit events never hold cell or filter values |

## 9. Failure handling

| Failure | Result |
|---|---|
| Row invalid | Savepoint rolled back, issue in the report, import continues (`skip`) |
| `onError: 'rollback'` and any row fails | Nothing written, job `failed` with `rows_failed` |
| Database lost mid-chunk | Chunk rolled back, job `failed`, `resume()` continues after the last committed chunk |
| Two runs of one job | The older one stops (`job_not_resumable`) |
| Export fails or client leaves | Partial file deleted on failure; audit says `failed` or `stopped` |

## 10. Install and enable

`node strut add import-export` only installs the package today. Then:

1. Write `config/import-export.ts`.
2. Create a migration from `migrationSource({ tenancy })` in `database/migrations/` and run `node strut migrate`.
3. Create the service with `createImportExport({ config, storage, logger })`.
4. Optionally call `registerImportExportErrors(registry)` so the codes render with their messages.

## 11. Decisions and references

- [RFC-0003](../../rfcs/0003-errors-and-messages.md): error codes and catalogs.
- [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md) and [ADR-0008](../../adr/0008-policy-predicates-two-valued-semantics.md): tenancy and filter semantics.
- [Integration map](../../17-integration-map.md): only contracts are used.
- The repository's `README.md` states the same limits as section 3 (no installer, no commands).
