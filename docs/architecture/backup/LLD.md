# Backup: Low-Level Design

> **npm:** `@strutvane/backup` · **Version read:** 0.0.0
> **Code read from:** the snapshot of branch `feat/backup-0.1`
> **Laravel equivalent:** `spatie/laravel-backup` · **Status:** not released
> **Other files:** [HLD](HLD.md) · [architecture index](../README.md)

## 1. Source layout

```text
src/
  index.ts          # public barrel
  provider.ts       # BackupServiceProvider: disk checks, commands, schedule, token
  commands.ts       # the eight backup:* commands
  manager.ts        # BackupManager: run, list, verify, clean, drill, restore, extract, health
  settings.ts       # config/backup.ts validation
  keys.ts           # BACKUP_KEY keyring and key ids
  crypto.ts         # header and chunked AES-256-GCM
  archive.ts        # entry framing, gzip, strict reader
  manifest.ts       # manifest shape and path grammar
  storage.ts        # archive ids, listing, files to include
  retention.ts      # which archives to keep
  channel.ts        # bounded hand-off from reader to restore tool
  process.ts        # start tools, kill trees, scrub output
  temp.ts           # private temp folders
  events.ts         # event names and payloads
  errors.ts         # codes, hints, BackupError
  tokens.ts         # BackupManagerToken
  installer.ts      # install:backup and uninstall
  install/stubs.ts  # config template
  database/
    engine.ts       # DatabaseEngineDriver interface
    target.ts       # which database and which credentials
    sqlite.ts       # VACUUM INTO, checks, swap restore
    pgsql.ts        # pg_dump, pg_restore, drill checks
    mysql.ts        # mysqldump, mysql, drill checks
```

## 2. Public API

Entry points `.`, `./provider`, `./installer`.

`.` exports: `BackupManager`, `BackupManagerToken`, `VERSION`, `resolveSettings`, `CONFIG_KEY`, `BackupError`, `isBackupError`, `HINTS`, `BACKUP_EVENTS`, the event payload types, and types `Manifest`, `ManifestEntry`, `ArchiveInfo`, `RunResult`, `DrillResult`, `DrillCheck`, `HealthReport`, `BackupStatus`.

`VERSION` in `manager.ts` is `0.1.0` while `package.json` says `0.0.0`. A test allows that until the first release.

**Framework subpaths:** `@strutvane/framework`, `/contracts`, `/core`, `/console`, `/database`, `/schedule`, `/devkit`.

```ts
run({ only?, signal? })            // RunResult
list()                             // ArchiveInfo[]
verify(id?, { signal? })           // { archive, manifest, keyId }
clean({ dryRun? })                 // { deleted, kept, ignored }
drill(id?, { signal? })            // DrillResult
assertRestoreAllowed(id, { force, confirmation })
restore(id, { force, confirmation, only?, signal? })
extract(id, to, { signal? })       // { archive, folder, entries }
health()                           // HealthReport
status()                           // BackupStatus
```

## 3. Module by module

### 3.1 Manager and engines

```mermaid
%% The manager and the engine drivers.
classDiagram
  class BackupManager {
    +run(options) Promise~RunResult~
    +verify(id) Promise~object~
    +drill(id) Promise~DrillResult~
    +restore(id, options) Promise~object~
    +health() Promise~HealthReport~
  }
  class DatabaseEngineDriver {
    <<interface>>
    +dump(context) Promise~Dump~
    +drill(context, body, manifest) Promise~List~
    +restore(context, body) Promise~object~
  }
  class Dump {
    +body stream
    +tool string
    +tables() object
    +done() Promise~void~
  }
  class Channel {
    +write(bytes) Promise~void~
    +end()
    +fail(error)
    +abandon()
  }
  BackupManager --> DatabaseEngineDriver : per engine
  DatabaseEngineDriver ..> Dump
  BackupManager ..> Channel : feeds restore
```

1. Engines are swappable; tests inject fakes through `engines`.
2. `Channel` holds at most 4 chunks, so a slow restore tool slows the reader.

### 3.2 Archive format

```text
header (56 bytes): "SVBACKUP" | version 1 | AEAD 1 | gzip 1 | 0 | chunk 65536 | key id (8) | salt (32)
body: sealed chunks of 65536 bytes + 16 byte tag, last chunk marked final
      AAD = header + archive id
plaintext (gzip): "SVBI" 1
  entry: 'F' | path length (u16) | path | (u32 length + data)* | u32 0
  end:   'E' | u32 manifest length | manifest JSON
```

| Module | Job |
|---|---|
| `crypto.ts` | `encryptStream`, `decryptStream`, `parseHeader`; file key `HKDF-SHA256(key, salt)`, nonce is a counter plus a final flag |
| `archive.ts` | `frameEntries`, `archiveStream`, `readArchive` (entry count, byte limit, duplicates, checksums, manifest equality, no trailing data) |
| `manifest.ts` | paths allowed: `database/database.sqlite`, `database/dump.pgdump`, `database/dump.sql`, `storage/<disk>/<key>` |

### 3.3 Database target (`target.ts`)

1. `config/database.ts` keys override `DB_*`, checked by the framework's `databaseSettings`.
2. Credential precedence: `BACKUP_DB_URL`, `BACKUP_DB_USERNAME`, `DB_MIGRATION_URL`, `DB_MIGRATION_USERNAME`, else `DB_*`.
3. A different user never inherits the runtime password.
4. Database names starting with `-`, containing `=`, looking like a URL or holding control characters are refused; the `strutvane_drill_` prefix is reserved.
5. `BACKUP_DRILL_DB_URL` carries nothing over from the app's connection except the engine.

### 3.4 Engines

| Engine | Dump | Drill | Restore |
|---|---|---|---|
| SQLite | `VACUUM INTO`, integrity check, row counts | temp copy: integrity, foreign keys, row counts | check new file, move old files aside, rename |
| PostgreSQL | `pg_dump --format=custom` | `createdb`, `pg_restore`, table and row-level security checks, `dropdb` | `pg_restore --clean --if-exists --single-transaction` |
| MySQL, MariaDB | `mysqldump` or `mariadb-dump` single transaction | create database, load, count tables, drop | load with `--binary-mode --local-infile=0` |

In production, drills check that the drill role is limited before loading any SQL.

### 3.5 Tools (`process.ts`)

`startTool` resolves the program on `PATH`, spawns without a shell, gives a minimal environment, keeps a 4 KB stderr tail scrubbed of secrets, and kills the whole process tree on abort.

## 4. Flows in detail

### 4.1 run()

```mermaid
%% manager.ts run().
sequenceDiagram
  autonumber
  participant R as run
  participant S as storageEntries
  participant A as archiveStream
  participant D as disk
  R->>R: privateTempDir, keyring, newArchiveId
  R->>R: resolveTarget
  R->>A: entries generator
  A->>S: storage files
  A->>D: put(key, stream, private)
  alt ok
    R->>D: write status.json
    R->>R: emit backup.succeeded
  else error
    R->>D: delete the key
    R->>R: emit backup.failed
  end
  R->>R: remove temp dir
```

1. Nothing configured to back up raises `backup_nothing_to_back_up`.
2. A timeout signal of `timeoutMinutes` is combined with Ctrl+C.
3. to 5. The manifest is built from what was actually written.
6. to 11. A status write that fails only warns, and a failing event listener only warns.

### 4.2 Reading (verify-then-act)

1. `#verifyPass` reads everything, saving header and manifest.
2. Later passes use `expect: manifest` and require the same header bytes, else `backup_archive_mismatch`.
3. `drill` streams the database entry into the engine; `restore` then streams files through `disk.put`, private unless the target disk is public.
4. `#assertRestorableFiles` refuses files outside configured prefixes or inside the backup folder before anything is written.

### 4.3 clean()

1. `selectForDeletion` on this app's archives.
2. Each kept archive must authenticate its first chunk; failures are dropped from consideration and the selection runs again.
3. Only archives the first selection also gave up are deleted.
4. Emits `backup.cleaned`.

### 4.4 health()

Problems reported: cannot list, newest unreadable, `status.json` unreadable or dated in the future, no backup, backup too old, last run failed, no drill, drill failed or too old.

### 4.5 extract()

A new folder (`0700`) is required. Each entry is written with the exclusive flag inside it; on any failure the folder is removed.

### 4.6 drill()

```mermaid
%% Verify, then load into a throwaway target.
sequenceDiagram
  autonumber
  participant M as drill
  participant R as read
  participant C as Channel
  participant E as engine
  M->>R: verify pass
  M->>M: engine family must match the app
  M->>E: drill(context, channel, manifest)
  M->>R: second pass, database entry only
  R->>C: write chunks
  C->>E: dump bytes
  E-->>M: checks
  M->>M: status.json and event
```

1. The first check is named `archive` in the result.
2. A PostgreSQL archive cannot be drilled by a MySQL app.
3. to 6. `feed()` runs reader and consumer together. If the tool fails, its error wins.
7. and 8. Any failed check makes the drill fail; the command exits with code 3.

### 4.7 restore()

```mermaid
%% Real restore: database first, files second.
sequenceDiagram
  autonumber
  participant X as restore
  participant R as read
  participant E as engine
  participant D as storageDisk
  X->>X: assertRestoreAllowed
  X->>R: verify pass
  X->>X: files must lie inside configured prefixes
  X->>E: restore from database entry
  X->>D: put each file while reading
  X->>X: event backup.restored
```

1. Production switch, `--force` and the typed phrase.
2. and 3. Nothing has changed yet at this point.
4. Files are restored only after the database succeeded.
5. A file becomes public only when both the manifest and the target disk say so. A failure mid-file ends the upload with an error.

### 4.8 Retention algorithm

`selectForDeletion(archives, retention)` sorts newest first and keeps an archive when it is the newest of a new day, a new ISO week or a new month, while that rule still has room. The newest archive is always kept.

```mermaid
%% Data shapes around storage and retention.
classDiagram
  class ArchiveInfo {
    +id string
    +key string
    +size number
    +createdAt Date
    +keyId string
  }
  class RetentionSettings {
    +daily number
    +weekly number
    +monthly number
  }
  class BackupKeyring {
    <<interface>>
    +current BackupKey
    +previous List~BackupKey~
    +byId(id) BackupKey
  }
  class Manifest {
    +id string
    +createdAt string
    +database ManifestDatabase
    +entries List~ManifestEntry~
  }
  BackupKeyring ..> ArchiveInfo : matches keyId
```

1. An archive is "own" when its key id is in the keyring and it is not dated more than one hour ahead.

### 4.9 Choosing the client programs

`programs()` in `mysql.ts` uses a `tools` override first, else looks on `PATH` for `mariadb-dump` and `mariadb` for MariaDB targets, and `mysqldump` and `mysql` for MySQL, falling back to the other pair. Allowed override names are `pg_dump`, `pg_restore`, `psql`, `createdb`, `dropdb`, `mysqldump`, `mariadb-dump`, `mysql`, `mariadb`.

## 5. Types and schemas

| Type | Fields |
|---|---|
| `Manifest` | `format`, `version`, `id`, `createdAt`, `app`, `environment`, `versions`, `database`, `tenancy`, `entries` |
| `ManifestEntry` | `path`, `kind`, `size`, `sha256`, and for files `disk`, `key`, `contentType`, `visibility` |
| `ArchiveInfo` | `id`, `key`, `size`, `createdAt`, `keyId` |

Archive id: `yyyy-mm-dd-hhmmss-<16 hex key id>-<16 hex random>`. No database tables.

## 6. State machines

```mermaid
%% Life of one archive.
stateDiagram-v2
  [*] --> Writing : backup run
  Writing --> Stored : success
  Writing --> Deleted : failure removes it
  Stored --> Verified : verify or drill passes
  Stored --> Ignored : not authentic or foreign
  Stored --> Deleted : retention
  Verified --> Deleted : retention
```

1. `Ignored` archives are left in place and reported.

## 7. Errors

| Code | Meaning |
|---|---|
| `backup_invalid_config` | A setting or database value is wrong |
| `backup_key_missing`, `_invalid`, `_reuses_app_key`, `_unknown` | Key problems |
| `backup_tool_missing`, `_tool_failed` | Dump or restore tools |
| `backup_timeout`, `_aborted` | Stopped |
| `backup_storage_failed` | Disk |
| `backup_database_unsupported` | Engine or in-memory SQLite |
| `backup_not_found` | No such archive |
| `backup_archive_invalid`, `_tampered`, `_mismatch`, `_too_large` | Archive checks |
| `backup_drill_failed` | A drill check failed |
| `backup_restore_refused`, `_failed` | Restore |
| `backup_extract_refused` | Extract target |
| `backup_nothing_to_back_up` | Nothing configured |

Each carries a fix hint (`HINTS`). `backup:drill` and `backup:monitor` exit with code 3 on failed checks.

## 8. Configuration resolution

1. `register()` resolves settings, refuses a public disk, adds commands and schedule (`onOneServer().withoutOverlapping()`).
2. `boot()` checks that the backup disk and every `storage` disk exist, then binds the token.
3. `name` becomes a slug. `storage` prefixes may not point into the backup folder.
4. Cron strings are validated with the framework's `parseCron`.
5. Secrets are read with `app.env()` when a command runs, never from cached config.
6. Anything other than `local`, `development`, `dev`, `testing`, `test` counts as production for the guards.

## 9. Extension points

| Point | How |
|---|---|
| Alerts | listen to `backup.succeeded`, `backup.failed`, `backup.cleaned`, `backup.drill.succeeded`, `backup.drill.failed`, `backup.restored` |
| Run from code | `app.make(BackupManagerToken)` |
| Tool paths | `tools` |
| Cloud disk | any framework disk, for example from [files](../files/HLD.md) |

Connections used: container tokens (storage, logger, clock, event bus), domain events, console and schedule, installer.

## 10. Tests

| File | Covers |
|---|---|
| `test/run.test.ts`, `restore.test.ts`, `edges.test.ts` | manager flows on SQLite |
| `test/archive.test.ts`, `crypto.test.ts` | format, tampering, fuzzed parsers |
| `test/database.test.ts`, `process.test.ts` | engines with a stand-in tool, process handling |
| `test/servers.test.ts` | real PostgreSQL, MySQL, MariaDB, only with `BACKUP_TEST_DOCKER=1` |
| `test/hardening.test.ts`, `settings.test.ts`, `provider.test.ts`, `types.test-d.ts` | hardening, config, wiring, types |

## 11. Limits and open items

- Only the default connection; no incremental or point-in-time recovery.
- MySQL restores are not transactional.
- Outside production, PostgreSQL and MySQL drills default to the app's own server.
- Listing a local disk walks the whole disk, which is slow for millions of files.
- Disks added by a provider with `extend()` have no visibility to check.
- The key that decrypts also authenticates; a separate signing key is an open question.
- Open: offsite copy, `backup:rekey`, boot-the-app drill, hub RFC port, tooling manifest target.
