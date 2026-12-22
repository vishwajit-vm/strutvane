# Backup: High-Level Design

> **npm:** `@strutvane/backup` · **Version read:** 0.0.0 (first release will be 0.1.0)
> **Code read from:** the snapshot of branch `feat/backup-0.1`
> **Laravel equivalent:** `spatie/laravel-backup` · **Status:** not released, built on the branch
> **Other files:** [LLD](LLD.md) · [architecture index](../README.md)

## 1. At a glance

Backup puts the app's database and chosen storage files into one **encrypted** file on a storage disk, keeps a sensible history, and lets you **prove** the backup works with a restore drill.

| Command | What it does |
|---|---|
| `backup:run [--only=database\|storage]` | Make a backup |
| `backup:list` | List this app's backups |
| `backup:verify [id]` | Decrypt and check without restoring |
| `backup:clean [--dry-run]` | Apply retention |
| `backup:drill [id]` | Restore into a throwaway target and check |
| `backup:restore <id> --force` | Replace the app's data |
| `backup:extract <id> --to=folder` | Decrypt to a new folder |
| `backup:monitor` | Fail when backups or drills are too old |

Supported databases: SQLite, PostgreSQL, MySQL and MariaDB (default connection only).

## 2. Where it sits

```mermaid
%% Backup and what it touches.
flowchart LR
  ops(["Developer or scheduler"]):::actor
  bk["@strutvane/backup"]:::pkg
  fw["@strutvane/framework: console, scheduler, storage, events, config"]:::pkg
  tools["pg_dump, mysqldump and friends"]:::ext
  db[("App database")]:::ext
  disk[("Backup disk")]:::ext
  files[("Storage disks to include")]:::ext
  app["App listeners"]:::app
  ops -- "node strut backup commands" --> bk
  bk -- "commands, schedule, container tokens" --> fw
  bk -- "child processes" --> tools
  tools --> db
  bk -- "disk API" --> disk
  bk -- "disk list and get" --> files
  bk -. "domain events backup.succeeded and others" .-> app
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Commands and the scheduler are the only entry points. There is no HTTP route.
2. Server databases are dumped by their own client tools; SQLite uses Node's built-in module.
3. Files are read and written through the framework's storage disks, so cloud disks work.
4. Results are announced as domain events; the app decides how to alert people.

## 3. Responsibilities and non-goals

| It does | It does not (0.1) |
|---|---|
| Full encrypted backups | Incremental backups or point-in-time recovery |
| Retention, verify, drill, restore, extract | Several database connections at once |
| Health check by command | Re-encrypt old archives, or copy to a second disk *(planned)* |
| | Back up `.env` (it holds the key) |
| | Per-tenant restore |

## 4. Building blocks

```mermaid
%% Main parts of the package.
flowchart TB
  cmds["commands.ts"]:::pkg
  prov["provider.ts"]:::pkg
  man["manager.ts: BackupManager"]:::pkg
  eng["database: sqlite, pgsql, mysql"]:::pkg
  proc["process.ts: safe child tools"]:::pkg
  arc["archive.ts and manifest.ts"]:::pkg
  cry["crypto.ts and keys.ts"]:::pkg
  sto["storage.ts and retention.ts"]:::pkg
  chan["channel.ts: backpressure"]:::pkg
  prov --> man
  prov --> cmds
  cmds --> man
  man --> eng
  eng --> proc
  man --> arc
  arc --> cry
  man --> sto
  man --> chan
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Commands are thin. `BackupManager` holds the logic and is available as a container token.
2. An archive is a chain: frame the entries, gzip, then encrypt. Reading reverses it through one strict reader.

## 5. Key flows

### 5.1 Make a backup

```mermaid
%% backup:run streams, so large databases do not need to fit in memory.
sequenceDiagram
  autonumber
  participant C as Command
  participant M as BackupManager
  participant E as DatabaseEngine
  participant A as ArchiveStream
  participant D as BackupDisk
  C->>M: run(only)
  M->>M: load key and resolve database target
  M->>E: dump()
  E-->>A: database bytes
  M-->>A: storage files
  A->>D: put encrypted stream
  alt anything fails
    M->>D: delete partial archive
    M->>M: status and event backup.failed
  else
    M->>M: status and event backup.succeeded
  end
```

1. and 2. A missing or weak key stops before anything is read.
3. to 5. The dump and the files stream into one archive. The dump tool's exit code decides success.
6. to 9. A failed run leaves no partial file and records why.

### 5.2 Drill and restore

```mermaid
%% Verify first, then act.
sequenceDiagram
  autonumber
  participant C as Command
  participant M as BackupManager
  participant D as BackupDisk
  participant E as DatabaseEngine
  C->>M: drill or restore
  M->>D: read the whole archive and check it
  alt any check fails
    M-->>C: error, nothing changed
  end
  M->>D: read again, pinned to what was verified
  M->>E: feed the database bytes
  E-->>M: checks or result
  opt restore with files
    M->>D: third pass writes storage files
  end
```

1. A real restore also needs `--force`, the phrase `restore <id>`, and in production `BACKUP_ALLOW_RESTORE=true`.
2. to 4. Every tag and checksum is checked before anything is replaced.
5. to 7. The second pass must see the same header and checksums. A drill loads into a temporary database that is dropped afterwards.
8. and 9. Files are restored only after the database succeeded.

### 5.3 Clean and monitor

Retention keeps the newest archive of each of the last N days, ISO weeks and months, and always the newest. Before deleting, `clean` checks that each archive it keeps really is one of this app's. `monitor` checks age, the last run and the last drill, and exits with code 3 when something is wrong.

## 6. Data it owns

No database tables. On the backup disk:

```text
<path>/<name>/<environment>/<date-time>-<key id>-<random>.svbak   # one archive per run
<path>/<name>/<environment>/status.json                           # last run and drill, codes and times only
```

A note: the command help text in `commands.ts` still shows the path without the environment folder. The code writes it with the environment.

### 6.1 Life of an archive

```mermaid
%% What can happen to one archive on the backup disk.
stateDiagram-v2
  [*] --> Writing
  Writing --> Stored : run succeeds
  Writing --> Gone : run fails and removes it
  Stored --> Checked : verify or drill passes
  Stored --> Gone : retention deletes it
  Checked --> Gone : retention deletes it
  Stored --> Ignored : not authentic
```

1. There is never a half archive left behind by a failed run.
2. `Ignored` archives are left in place so a person can look at them.

### 6.2 Events the app can listen to

| Event | When | Payload |
|---|---|---|
| `backup.succeeded` | after a run | id, disk, key, bytes, duration, database, files |
| `backup.failed` | a run failed | id, code, message, duration |
| `backup.cleaned` | after clean | deleted ids, kept count |
| `backup.drill.succeeded` | drill passed | id, checks, duration |
| `backup.drill.failed` | drill failed | id, code, message, duration |
| `backup.restored` | after restore | id, database, files |

A listener that throws is only logged. It never turns a good backup into a failed one.

## 7. Configuration

`config/backup.ts` (unknown keys refused): `enabled`, `name`, `disk`, `path`, `database`, `storage` (disk to key prefixes), `retention` (7 daily, 4 weekly, 6 monthly), `schedule` (run 01:30, clean 02:30, drill Sunday 03:30, or `false`), `timeoutMinutes` (60), `monitor` (26 hours, 8 days), `tools`, `limits`, `tempDirectory`.

| `.env` key | Meaning |
|---|---|
| `BACKUP_KEY` | Encryption key, generated at install. Keep a copy off the server |
| `BACKUP_PREVIOUS_KEYS` | Old keys, for reading old archives |
| `BACKUP_DISK` | Backup disk |
| `BACKUP_ALLOW_RESTORE` | Allow restore in production |
| `BACKUP_DB_URL` (or `BACKUP_DB_USERNAME`, `BACKUP_DB_PASSWORD`) | Credentials for dumping |
| `BACKUP_DRILL_DB_URL` | Server for drills; required in production for PostgreSQL and MySQL |

## 8. Security

- **Encrypted and authenticated.** AES-256-GCM in chunks, with a fresh key per archive derived by HKDF. The archive name is authenticated too, so renaming is detected.
- **A separate key.** `BACKUP_KEY` may not equal `APP_KEY`.
- **Strict reader.** Only plain files, allowed paths, size and entry limits, per-entry SHA-256.
- **Safe tools.** No shell, passwords only in the child environment, minimal environment, secrets scrubbed from error output.
- **Guarded restore and drill.** Production needs explicit switches, and drills must use a limited role.
- **Private disk only.** A public disk stops the boot.
- **Private temp folders** removed after each operation.

## 9. Failure handling

| What goes wrong | Code |
|---|---|
| No key, bad key, key equals `APP_KEY` | `backup_key_missing`, `backup_key_invalid`, `backup_key_reuses_app_key` |
| Unknown key for an old archive | `backup_key_unknown` |
| Dump tool missing or failing | `backup_tool_missing`, `backup_tool_failed` |
| Too slow or interrupted | `backup_timeout`, `backup_aborted` |
| Changed or damaged archive | `backup_archive_tampered`, `backup_archive_mismatch` |
| Disk problem | `backup_storage_failed` |

MySQL restores are not transactional. A SQLite restore keeps the old database file aside.

## 10. Install and enable

`node strut install:backup` writes `config/backup.ts`, generates `BACKUP_KEY`, adds the other env keys and registers the provider and config. Then save a copy of the key elsewhere, choose a disk on another machine, run `backup:run` and `backup:drill`. Uninstall keeps the keys and archives.

## 11. Decisions and references

- `RFC.md` in the package (draft): format, keys, retention, drills, tenancy, failure table.
- [ADR folder](../../adr/) for tenancy and row-level security (ADR-0007); [integration map](../../17-integration-map.md).
- Open: second offsite disk, rekey command, booting the app against a drill database, a separate signing key, framework seams (database settings resolver, process-tree helper, disk visibility, prefix listing, ranged reads), tooling manifest target, hub RFC port.
