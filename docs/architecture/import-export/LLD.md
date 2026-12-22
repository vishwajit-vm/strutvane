# @strutvane/import-export: Low-Level Design

> - **npm:** `@strutvane/import-export` 0.1.0 (released)
> - **Read from:** the `main` snapshot of `strutvane-import-export`
> - **Laravel equivalent:** `maatwebsite/excel`, Filament import and export
> - **Other file:** [HLD](HLD.md). Index: [../README.md](../README.md)

## 1. Source layout

```text
src/
  index.ts            # the single public entry
  service.ts          # createImportExport(): upload, inspect, dryRun, start, resume, export, download
  config.ts           # defineImportExport() and importable()
  access.ts           # Access: system or actor, row filters, field rules
  jobs.ts             # job store on ORM models
  migration.ts        # migrationSource() for the four tables
  audit.ts            # export audit events and the logger hook
  cells.ts            # output cells and the formula guard
  errors.ts           # ImportExportError, codes and statuses
  messages.ts         # English catalog, error definitions, registerImportExportErrors()
  limits.ts           # DEFAULT_LIMITS and resolveLimits()
  source.ts           # format detection by magic bytes, readRows()
  import/
    run.ts            # runImport(): modes, chunks, savepoints, upsert, reference checks
    mapping.ts        # headings, autoMap(), resolveMapping()
    rows.ts           # prepareRow(), missingRequired(), applyRules()
  export/
    run.ts            # exportRows(): keyset pages, CSV or XLSX stream, audit
  model/
    columns.ts        # describeColumns(): which columns are importable and exportable
    coerce.ts         # coerceCell(): text to typed value
  csv/
    parse.ts          # streaming RFC 4180 parser, delimiter sniffing
    write.ts          # quoting, CRLF, UTF-8 BOM
  xlsx/
    read.ts           # first worksheet, shared strings, date formats
    write.ts          # streaming single-sheet writer
  zip/
    read.ts           # defensive ZIP reader
    write.ts          # streaming ZIP writer
  xml/
    tokenize.ts       # small DTD-free XML tokenizer
```

## 2. Public API

One subpath: `@strutvane/import-export`.

| Group | Exports |
|---|---|
| Access | `systemAccess`, `actorAccess`, `accessFromPermissions`, `accessActor`, `accessActorId`, `assertAllowed`, `mayRead`, `columnsFor`, types `Access`, `AccessFilters`, `FieldRules`, `FieldPermissions` |
| Config | `defineImportExport`, `importable`, types `ImportExportConfig`, `ResolvedConfig`, `ResolvedModel`, `ImportableModel`, `ImportableOptions`, `RowSchema` |
| Service | `createImportExport`, `CONTENT_TYPES`, types `ImportExportService`, `ImportExportServiceOptions`, `UploadInput`, `Inspection`, `CallContext`, `RunOptions`, `ExportRequest` |
| Engines | `runImport`, `exportRows`, `exportColumns`, `autoMap`, `resolveMapping`, types `ImportOptions`, `ImportResult`, `ChunkProgress`, `RowFailure`, `OnRowError`, `ExportOptions`, `ColumnMapping`, `ResolvedMapping` |
| Columns and cells | `describeColumns`, `neutralizeFormula`, `unescapeFormulaPrefix`, `toOutputCell`, types `ColumnDescriptor`, `ModelColumns`, `ModelLike`, `CellValue`, `OutputCell`, `OutputKind` |
| Audit | `auditToLogger`, `exportAuditEvent`, types `AuditHook`, `ExportAuditEvent`, `ExportAuditFacts`, `ExportOutcome` |
| Errors and schema | `ImportExportError`, `isImportExportError`, `ImportExportErrorCode`, `IMPORT_EXPORT_ERRORS`, `IMPORT_EXPORT_MESSAGES_EN`, `registerImportExportErrors`, `defaultMessages`, `migrationSource`, `MIGRATION_NAME`, `TABLES`, `DEFAULT_LIMITS`, `ImportLimits`, `ByteSource`, `FileFormat` |

## 3. Module by module

### 3.1 Service and jobs

```mermaid
classDiagram
  %% The service and the job records it keeps.
  class ImportExportService {
    <<interface>>
    +upload(model string, file UploadInput, context CallContext) Promise~ImportJob~
    +inspect(jobId string, context CallContext) Promise~Inspection~
    +dryRun(jobId string, options RunOptions) Promise~ImportResult~
    +start(jobId string, options RunOptions) Promise~ImportResult~
    +resume(jobId string, context CallContext) Promise~ImportResult~
    +job(jobId string, context CallContext) Promise~ImportJob~
    +failures(jobId string, context CallContext) Promise~List~
    +saveMapping(model string, name string, mapping, context CallContext) Promise~void~
    +mappings(model string, context CallContext) Promise~List~
    +export(request ExportRequest) Promise~ExportJob~
    +download(exportId string, context CallContext) Promise
  }
  class ImportJob {
    +string id
    +string model
    +string status
    +string format
    +string fileKey
    +string fileSha256
    +number nextRow
    +number failed
    +string errorCode
  }
  class ExportJob {
    +string id
    +string status
    +List~string~ columns
    +number rowCount
  }
  ImportExportService ..> ImportJob
  ImportExportService ..> ExportJob
```

1. `jobs` (in `jobs.ts`) reads and writes through ORM models, so tenant scoping and RLS apply.
2. A record id that is not a UUID is "not found". An actor only finds its own jobs.
3. Saved mappings are looked up by model and name, without an actor filter, and are limited to 100 in a list. Mapping names must be 1 to 100 letters, digits, spaces, `-`, `_` or `.`.

### 3.2 Access

```mermaid
classDiagram
  %% The two kinds of caller.
  class Access {
    <<union>>
    +string kind
  }
  class SystemAccess {
    +string actorId
  }
  class ActorAccess {
    +Actor actor
    +object can
    +AccessFilters filters
    +FieldRules fields
  }
  Access <|-- SystemAccess
  Access <|-- ActorAccess
```

1. `can` holds `import`, `update` and `export`. `filters` holds `view`, `export`, `create`, `update` and `referenceView`.
2. `accessFromPermissions` calls `can()` and `filterFor()` for `.view`, `.export`, `.create`, `.update`. Allowed means `can()` is true or the filter is not `false`. `export` needs both export and view rights. A `null` actor gives `401 import_export_forbidden`.
3. Readable fields come from `filterableFields`; writable ones from an optional `writableFields`.

### 3.3 Columns and coercion

`describeColumns(model)` reads the schema and model settings: **exportable** excludes tenant (`tenant` flag or `tenant_id`) and hidden columns; **importable** is `fillable`, not `id`, `created_at`, `updated_at`, `deleted_at`, not tenant, and not hidden unless listed in `allowHidden`. A column is optional if nullable, defaulted or a slug.

| Kind | `coerceCell` accepts |
|---|---|
| integer types | whole numbers, `.0` allowed; 32-bit range for `integer`; ids at least 1 |
| `decimal` | within precision and scale (default 8, 2), kept as a string |
| `double` | finite numbers, exponent allowed |
| `boolean` | `true yes y 1 on` / `false no n 0 off` |
| `date` / `timestamp` | `YYYY-MM-DD` / ISO-like with optional zone |
| `json` | valid JSON |
| `enum` | exact or case-insensitive match |
| `uuid` | lower-cased |
| text | trimmed, within column length |

An empty cell gives `null` (nullable), skipped (optional) or `required`.

## 4. Flows in detail

### 4.1 `runImport` (`import/run.ts`)

```mermaid
flowchart TB
  %% Choosing the transaction shape.
  s["runImport()"]:::pkg --> t{"tenantId given?"}:::pkg
  t -- "yes" --> tn["runWithTenant"]:::pkg
  t -- "no" --> m{"mode and onError"}:::pkg
  tn --> m
  m -- "commit and skip" --> c["one transaction per chunk<br/>onChunk inside it"]:::pkg
  m -- "dry-run" --> d["one transaction, always rolled back"]:::pkg
  m -- "commit and rollback" --> r["one transaction, rolled back if any row fails"]:::pkg

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A thrown internal `Rollback` ends a dry run or atomic import.
2. A chunk that fails is rolled back and its counts are removed from the result.

### 4.2 One row

```mermaid
sequenceDiagram
  %% writeRow() for one spreadsheet row.
  autonumber
  participant L as processChunk
  participant R as prepareRow
  participant W as writeRow
  participant DB as Database
  L->>R: cells and mapping
  R-->>L: typed values or issues
  L->>W: prepared row
  W->>W: extra rules and duplicate key check
  W->>DB: savepoint
  W->>DB: find existing by upsert key within update filter
  W->>DB: reference checks
  alt new row
    W->>DB: check required, fill, save, check create filter
  else existing
    W->>DB: fill, save, check update filter
  end
  W-->>L: created, updated or issues
```

1. Cells are read by column position.
2. Text kinds have the formula apostrophe removed, then are coerced.
3. The row goes to the writer.
4. `applyRules` runs the model's Standard Schema; unknown output keys are `unknown_field`. A repeated match key in the file is `duplicate_key`.
5. Each row is a nested transaction.
6. Upsert keys must be readable and importable (or the primary key).
7. Referenced ids must exist and be visible (up to 10000 answers are cached).
8. New rows need all required columns.
9. After `save`, the row must satisfy the caller's filter, else `forbidden` and rollback. `fill()` also applies the ORM's mass-assignment and tenant rules.
10. The outcome is counted.

`rowIssues()` maps database errors: unique violation to `unique`, foreign key to `invalid_reference`, value violations to `invalid`, mass assignment to `unknown_field`. Database messages are never copied. Anything else is not a row problem and aborts.

### 4.3 Service commit (`service.ts` → `commit()`)

1. `assertAllowed(access, 'import')`, find the job, refuse dry-run records.
2. Resolve options: call values, then stored job options, then a saved mapping by name.
3. `claimImport` writes `status: running` and a new `claim_token` (completed jobs refuse).
4. Recompute the SHA-256 (`file_changed` if different), save options on a fresh start.
5. Resume from `next_row` with the carried counts.
6. `onChunk`: `assertClaim`, save progress, record failures.
7. Finish: `completed`, or `failed` with `rows_failed` when rolled back; clear the token.
8. Any throw sets `status: failed` with the error code.

### 4.4 Readers

```mermaid
flowchart LR
  %% The path of bytes to rows.
  b["stored bytes"]:::ext --> d["detectFormat by magic bytes"]:::pkg
  d -- "text" --> c["parseCsv<br/>strict UTF-8, streaming"]:::pkg
  d -- "zip" --> z["ZipReader with budgets"]:::pkg
  z --> x["XmlTokenizer (no DTD)"]:::pkg
  x --> x2["readXlsx first sheet"]:::pkg
  c --> rows["rows with row numbers"]:::pkg
  x2 --> rows

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. OLE2 `.xls` files are refused with a hint.
2. XLSX is read into memory (bounded by `maxFileBytes`) because ZIP needs random access.
3. CSV delimiter is `, ; tab |`, given or sniffed. Blank rows are skipped.
4. Date-formatted numbers become ISO text. Formulas are never evaluated (the cached value is used).

### 4.5 Export (`export/run.ts`)

`exportRows` checks permission, resolves columns (`exportColumns`), checks each `where` key is exportable, then streams `cursorPaginate(100, cursor)` pages with `where` equality, then the `view` and `export` `wherePolicy` filters. XLSX stops at 1048575 data rows with `too_many_rows`; CSV has no limit unless `maxRows`. CSV output is batched at 64 KiB with an optional BOM. The `finally` block reports the audit outcome (`completed`, `failed`, `stopped`).

### 4.6 Upload and inspect, function by function

```mermaid
sequenceDiagram
  %% service.ts upload() and inspect().
  autonumber
  participant A as app
  participant S as service
  participant D as disk
  participant Src as source_ts
  participant J as jobs_ts
  A->>S: upload(model, file, access)
  S->>S: assertAllowed import, config.model
  S->>D: put(imports uuid.upload, limited stream)
  S->>Src: readHead then detectFormat
  S->>J: createImport(size, sha256, format)
  A->>S: inspect(jobId)
  S->>Src: readRows, header plus 5 rows
  S-->>A: headings, autoMap, columns, sample
```

1. The app hands over the body and the caller's access.
2. An unregistered model is `model_not_registered`.
3. `limited()` throws `file_too_large` as soon as the count passes the limit.
4. A failure deletes the stored object.
5. The display name is stripped of paths and control characters.
6. The mapping screen asks.
7. Rows are read with the model's limits.
8. `columnsFor` narrows the offered columns to what the caller may write.

### 4.7 Commit, function by function

```mermaid
sequenceDiagram
  %% service.ts commit() driving runImport().
  autonumber
  participant S as commit
  participant J as jobs_ts
  participant D as disk
  participant R as runImport
  S->>J: findImport and claimImport
  S->>D: stream and hash the file
  S->>R: runImport(commit, onChunk)
  loop each chunk, one transaction
    R->>R: prepareRow and writeRow
    R->>J: assertClaim
    R->>J: updateImport progress, recordFailures
  end
  R-->>S: ImportResult
  S->>J: completed or failed, clear claim
```

1. The claim gives this run a new token.
2. A different hash is `file_changed`.
3. Resume passes `resumeAfterRow` and the previous counts.
4. Rows run inside savepoints.
5. A newer run makes this one stop, and its chunk rolls back.
6. Progress is committed with the data it describes.
7. The result returns.
8. The job stores the outcome.

### 4.8 Export and download, function by function

```mermaid
sequenceDiagram
  %% service.ts export() and download().
  autonumber
  participant A as app
  participant S as service
  participant J as jobs_ts
  participant X as exportRows
  participant D as disk
  A->>S: export(request)
  S->>S: assertAllowed, exportColumns, audit refusals
  S->>J: createExport(running)
  S->>X: exportRows(columns, where, access)
  X->>D: put(exports id.format)
  S->>J: updateExport(completed, row count, file name)
  A->>S: download(exportId)
  S->>J: findExport for this caller
  S->>D: get(file key)
  S-->>A: fileName, contentType, body
```

1. The app asks.
2. A refused export is audited with the code.
3. The job row exists before data is read.
4. The generator does not read anything until pulled.
5. A failure deletes the partial file and marks the job `failed`.
6. The file name is `<model>-<date>.<format>`.
7. Later.
8. Unfinished or foreign jobs are `job_not_found`.
9. The stored file is streamed.
10. Your route sets the response headers.

## 5. Types and schemas

Tables: see [HLD 6](HLD.md#6-data-it-owns). Further columns: `imports` has `disk`, `file_name`, `file_size` (bigint), `created_rows`, `updated_rows`, `failed_rows`, `error_code`, `started_at`, `finished_at` and timestamps; `exports` has `disk`, `file_name`, `error_code`, `started_at`, `finished_at`. `failed_import_rows.import_id` cascades on delete. `actor_id` is indexed on `imports` and `exports`.

```ts
interface ImportResult { dryRun; format; mapping; ignoredHeadings; processed; created; updated; failed; failures; truncated; rolledBack; lastRow }
```

```mermaid
erDiagram
  %% All columns created by migrationSource(). tenant_id is added by t.tenant() in tenancy apps.
  IMPORTS ||--o{ FAILED_IMPORT_ROWS : "cascade delete"
  IMPORTS {
    uuid id PK
    varchar model
    varchar status
    bool dry_run
    varchar format
    varchar disk
    varchar file_key
    varchar file_name
    bigint file_size
    varchar file_sha256
    jsonb options
    int next_row
    int processed_rows
    int created_rows
    int updated_rows
    int failed_rows
    varchar error_code
    varchar claim_token
    varchar actor_id
    timestamptz started_at
    timestamptz finished_at
  }
  FAILED_IMPORT_ROWS {
    int id PK
    uuid import_id FK
    int row
    jsonb issues
  }
  EXPORTS {
    uuid id PK
    varchar model
    varchar status
    varchar format
    jsonb columns
    varchar disk
    varchar file_key
    varchar file_name
    int row_count
    varchar error_code
    varchar actor_id
    timestamptz started_at
    timestamptz finished_at
  }
  IMPORT_MAPPINGS {
    int id PK
    varchar model UK
    varchar name UK
    jsonb mapping
    varchar actor_id
  }
```

1. All four also have the usual timestamp columns.
2. `(model, name)` is unique on `import_mappings`.

## 6. State machines

See [HLD 5.3](HLD.md#53-job-lifecycle).

## 7. Errors

| Code | HTTP | Meaning |
|---|---|---|
| `file_too_large` | 413 | Over `maxFileBytes` |
| `unsupported_format` | 415 | Not CSV or XLSX |
| `model_not_registered` | 404 | Model not in the config |
| `job_not_found` | 404 | No such job for this caller |
| `job_not_resumable`, `file_changed` | 409 | Finished, taken over, dry run, or file differs |
| `import_export_forbidden` | 403 (401 with no actor) | Not allowed |
| `too_many_dry_runs` | 429 | Over the hourly cap |
| `too_many_rows`, `too_many_columns`, `cell_too_long`, `invalid_encoding`, `malformed_file`, `unsafe_file`, `empty_file`, `duplicate_header`, `unknown_source_column`, `unknown_column`, `duplicate_mapping`, `column_not_importable`, `column_not_exportable`, `invalid_upsert_key`, `invalid_option` | 422 | File, mapping or option problem |

`ImportExportError` extends the framework's `StrutvaneError`, so the HTTP layer renders RFC 9457 problems. Row issue codes (`required`, `invalid_integer`, `unique`, `invalid_reference`, `forbidden`, `duplicate_key`, `not_found` and so on) are not thrown; they are entries in the report.

## 8. Configuration resolution

`defineImportExport` checks folder names (lower-case letters, digits, `-`, `_`, `/`, no `..`), model keys (`^[a-z][a-z0-9_-]{0,63}$`), numeric ranges, and merges `limits` (global, then per model; every limit must be a positive integer). Columns are read lazily from the schema on first use.

## 9. Extension points

| Point | How |
|---|---|
| Extra row validation | `rules` (Standard Schema) |
| Audit sink | `onAudit` (default: logger, `audit: true`) |
| Custom permissions | `actorAccess(...)` with your own filters |
| Clock | `now` (dry-run window) |
| Use engines directly | `runImport`, `exportRows` |

## 10. Tests

`test/`: `cells`, `csv`, `field-access`, `import`, `row-issues`, `service`, `units`, `xlsx`, with helpers for bytes, database and XLSX files. Run `npm test`.

## 11. Limits and open items

- No installer, console commands, UI or queue execution.
- The dry-run cap is per process.
- `failures()` returns at most 100 rows even though `maxReportedErrors` allows more in the run result.
- No retention: uploaded and exported files and job rows stay until the app removes them.
- From reading `service.ts` (not tested here): a run with `onError: 'rollback'` that rolled back still stores `next_row` and the failed count, so calling `start` or `resume` on the same job processes no new rows. Upload the file again to retry.
- Peer: `@strutvane/framework ^0.4.0 || ^0.5.0`.
