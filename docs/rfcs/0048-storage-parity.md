# RFC-0048: Storage parity with Laravel's File Storage (disk operations, scoped / read-only / read-through disks, on-demand disks, storage drivers from packages, fakes, `storage:unlink`, local permissions, FTP/SFTP)

- **Status:** Accepted (the project lead, 2027-01-01: "Accept as recommended"; decision #178). Q1–Q4 take the recommended answers (see §14).
- **Created:** 2027-01-01
- **Affects:**
  - `@strutvane/framework`: the storage contract (`/contracts`, additive and optional only), `src/storage/` (disks, manager, signing, serving), `config/filesystems.ts`, a storage driver registry (`StorageDriverRegistryToken`, framework#204), the `Storage` facade, a new console command `storage:unlink`, three new problem codes;
  - `@strutvane/storage` (repo `strutvane-storage`): a follow-up that implements the new optional disk methods natively on its cloud disks, and adds FTP and SFTP drivers (§9). Nothing in this RFC forces a change there: every new method has a framework fallback.
- **Amends (on acceptance):** [RFC-0002](0002-file-storage-and-uploads.md) §5 (disks and the manager), [RFC-0003](0003-errors-and-messages.md) (three codes, §8), [RFC-0029](0029-framework-extension-points.md) §5.3 (exposure of derived disks, §4.4), and [docs/17](../17-integration-map.md) (a container-token row for `StorageDriverRegistryToken`, §4.1).
- **Closes:** framework#204 (storage drivers from packages, §4.1).
- **Related:** ADR-0007 (tenancy), RFC-0002 (storage keys, signed links, served types), RFC-0029 §5.3 (`isPrivate`), RFC-0042 X1 (`parseJsonSafely`).
- **Read against:** framework `origin/main` `37e1c00` (0.7.1 line). File references are to that commit.

## Summary

Laravel's File Storage chapter is the feature set developers coming from Laravel expect. The framework already has disks (`local`, `memory`), the manager, tenant disks, uploads, public serving, signed links and `storage:link`; the cloud drivers live in `@strutvane/storage`. This RFC closes the rest of the gap:

| # | What | Where |
|---|---|---|
| S1 | **Disk operations**: `copy`, `move`, `copyTo` / `moveTo` (cross-disk, streamed), `prepend` / `append`, `json`, `missing`, `deleteMany`, `files` / `allFiles`, `directories` / `allDirectories`, `makeDirectory` / `deleteDirectory`, `getVisibility` / `setVisibility`, `path` (local disks only), `download` / `response` (safe HTTP responses), response content type and disposition on `temporaryUrl` (§2) | framework |
| S2 | **Disk wrappers**: `scoped` (a prefix on any disk), `readOnly` (writes refused with a problem code), `read-through` (primary + fallback, copy on read) (§3) | framework |
| S3 | **`Storage.build(config)`**: on-demand disks, validated exactly like `config/filesystems.ts` (§4); **storage drivers from packages** (`StorageDriverRegistryToken`, framework#204), so `config/filesystems.ts` and `FILESYSTEM_DISK` can name `s3`, `azure-blob`, `gcs` (§4.1) | framework |
| S4 | **`Storage.fake()` / `Storage.persistentFake()`** with `assertExists`, `assertMissing`, `assertCount`, `assertDirectoryEmpty`, `assertEmpty` (§5) | framework |
| S5 | **`node strut storage:unlink`** (§6) | framework |
| S6 | **Local permissions**: file and folder modes per visibility, in config (§7) | framework |
| S7 | **`buildTemporaryUrlsUsing()`**: a custom temporary-URL builder per disk (§2.6) | framework |
| S8 | **FTP and SFTP drivers** (§9) | `@strutvane/storage` (specified here, built there) |

**The design rule:** the contract stays backward compatible. Every new `StorageDisk` method is **optional**. The framework wraps any disk in a `Filesystem` view that calls the disk's native method when it has one and a generic, streaming fallback when it doesn't, so a disk written against today's contract (an add-on's, or an app's own) gets every operation on the day this ships, and a driver can add native versions (S3 `CopyObject`, batch deletes) later without anyone changing code.

## 1. Parity table

"Laravel" is the Laravel 12 File Storage chapter as of 2027-01-01. *(unverified: method names checked against the Laravel 12 documentation from memory, not re-read for this RFC; the review should check the table against the current chapter.)*

| Laravel | Strutvane | Where | Notes |
|---|---|---|---|
| `Storage::disk('s3')` | `Storage.disk('s3')` | framework | Now returns a `Filesystem` (a `StorageDisk` plus every operation below). |
| `put`, `putFile`, `putFileAs`, `writeStream` | `put(key, body, options)`, `UploadedFile.store()` | framework (exists) | Bodies may be streams; keys never come from client names (RFC-0002 §4). |
| `get`, `readStream` | `get(key)` (a stream) | framework (exists) | |
| `json` | `json(key, { maxBytes })` | framework (**new**) | `undefined` when missing; parsed with `parseJsonSafely` (prototype keys and depth bombs refused); 10 MiB cap by default. |
| `exists`, `missing` | `exists`, `missing` | framework (`missing` **new**) | |
| `download($path, $name, $headers)` | `download(key, { name, headers })` | framework (**new**) | A `Response`: always an attachment, safe `Content-Disposition`, `nosniff` (§2.5). |
| `response()` | `response(key, { name, headers })` | framework (**new**) | Inline only for display-only types (RFC-0002 served types); everything else downloads. |
| `url` | `url(key)` | framework (exists) | |
| `temporaryUrl($path, $exp, ['ResponseContentType' => …, 'ResponseContentDisposition' => …])` | `temporaryUrl(key, { expiresInSeconds, contentType, contentDisposition })` | framework (options **new**); add-on (already has them) | The overrides are signed into the link (§2.4). |
| `temporaryUploadUrl` | `presignUpload` on `@strutvane/storage` disks | add-on (exists) | Unchanged by this RFC. |
| `buildTemporaryUrlsUsing` | `disk.buildTemporaryUrlsUsing(builder)` | framework (**new**) | §2.6. |
| `size`, `lastModified`, `mimeType`, `checksum` | `stat(key)` → `size`, `createdAt`, `contentType`, `sha256` | framework (exists) | One call instead of four. |
| `path` | `path(key)` | framework (**new**) | Local disks only; any other disk refuses with `storage_operation_unsupported`. |
| `prepend`, `append` | `prepend(key, data, { separator })`, `append(…)` | framework (**new**) | Streams the old contents; not atomic against a concurrent writer (§2.2). |
| `copy`, `move` | `copy(from, to)`, `move(from, to)` | framework (**new**) | Same disk. Native on `local` (`move` is a rename) and `memory`. |
| *(no direct equivalent; done by hand with `readStream` + `writeStream`)* | `copyTo(target, key, targetKey?)`, `moveTo(…)` | framework (**new**) | Streamed; refused across tenants (§2.3). |
| `delete($path)` / `delete([$a, $b])` | `delete(key)` / `deleteMany(keys)` | framework (`deleteMany` **new**) | All keys are validated before anything is deleted. |
| `files`, `allFiles` | `files(dir)`, `allFiles(dir)` | framework (**new**) | Bounded (10,000 keys by default); `list()` with a cursor stays the way to walk huge folders. |
| `directories`, `allDirectories` | `directories(dir)`, `allDirectories(dir)` | framework (**new**) | Semantics on object stores: §2.1. |
| `makeDirectory`, `deleteDirectory` | `makeDirectory(dir)`, `deleteDirectory(dir)` | framework (**new**) | `deleteDirectory('')` (the whole disk) is refused. |
| `getVisibility`, `setVisibility` | `getVisibility(key)`, `setVisibility(key, v)` | framework (**new**) | |
| `Storage::build([...])` | `Storage.build(config)` | framework (**new**) | §4. |
| `Storage::set($name, $disk)` | `storage.set(disk)` | framework (**new**) | Used by the fakes; also for tests and custom wiring. |
| `Storage::extend('dropbox', fn)` | `storage.extend(disk)` | framework (exists) | Registers a disk instance. Config-driven custom drivers stay out of scope (§10). |
| `Storage::fake`, `Storage::persistentFake`, `assertExists`, `assertMissing`, `assertCount`, `assertDirectoryEmpty` | `Storage.fake`, `Storage.persistentFake` and the same assertions, plus `assertEmpty` | framework (**new**) | Assertions are async (every disk call is). §5. |
| `scoped` driver | `{ driver: 'scoped', disk, prefix }` / `scopedDisk(disk, prefix)` | framework (**new**) | §3.1. |
| `'read-only' => true` | `readOnly: true` / `readOnlyDisk(disk)` | framework (**new**) | §3.2. |
| *(not in Laravel as a driver, as far as this RFC knows; unverified)* | `{ driver: 'read-through', primary, fallback }` / `readThroughDisk(…)` | framework (**new**) | For moving from one disk to another without a big-bang copy. §3.3. |
| Local `permissions` (`file` / `dir` × `public` / `private`) | `permissions` on a local disk | framework (**new**) | Opt-in in 0.8 (question Q1). §7. |
| `storage:link`, `storage:unlink` | `node strut storage:link`, `node strut storage:unlink` | framework (`unlink` **new**) | §6. |
| `s3` driver (and S3-compatible) | `@strutvane/storage` | add-on (exists) | Azure and GCS as well. |
| `ftp`, `sftp` drivers | `@strutvane/storage` | add-on (**specified here**, §9) | Optional peer dependencies, like the S3 SDK. |

## 2. S1: disk operations

### 2.1 The contract (`src/contracts/storage.ts`): optional methods only

```ts
/** Options for temporaryUrl(). */
export interface TemporaryUrlOptions {
  /** 1 second to 7 days. Default 300. */
  readonly expiresInSeconds?: number
  /** The Content-Type the link answers with. Active content is still sent as a download. */
  readonly contentType?: string
  /** `inline` or `attachment`, optionally with a file name: `attachment; filename="q1.pdf"`. */
  readonly contentDisposition?: string
}

/** Options for directories(). */
export interface DirectoryOptions {
  /** Every level below `dir`, not only the next one. Default false. */
  readonly recursive?: boolean
}

export interface StorageDisk {
  // … the eight existing members, unchanged, except:
  temporaryUrl(key: string, options?: TemporaryUrlOptions): Promise<string>
  /** True when every write is refused (a `readOnly` disk). Absent: writable. */
  readonly readOnly?: boolean
  // Optional natives. A disk implements the ones its backend does better than get + put:
  copy?(from: string, to: string): Promise<StoredFile>
  move?(from: string, to: string): Promise<StoredFile>
  deleteMany?(keys: readonly string[]): Promise<void>
  setVisibility?(key: string, visibility: FileVisibility): Promise<void>
  directories?(dir: string, options?: DirectoryOptions): Promise<readonly string[]>
  makeDirectory?(dir: string): Promise<void>
  deleteDirectory?(dir: string): Promise<void>
  /** An absolute file-system path. Only disks with real files implement it. */
  path?(key: string): string
}
```

**Alignment with `@strutvane/storage`'s `CopyingDisk`.** The add-on's optional capability (storage PR #24: `copy(from, to): Promise<StoredFile>`, `move(from, to): Promise<StoredFile>`, detected by `isCopying(disk)`) has exactly the signatures of the optional `copy?` / `move?` above. So the add-on's cloud disks satisfy the framework contract as they are, and the `Filesystem` view calls their server-side copy instead of streaming through the app, with no change on either side. Once this ships, the add-on can type its disks against the framework's `StorageDisk` and drop its own interface (or keep it as an alias).

Widening `temporaryUrl`'s options is compatible for both sides: callers may pass more, and an implementation typed with the old `{ expiresInSeconds }` still satisfies the interface (method parameters are bivariant).

**Directories.** A directory is a key prefix up to a `/`. `dir` is written like a key without a trailing `/` (`'invoices/2026'`); `''` means the disk's top level for listing and is refused where it would mean "everything" (`deleteDirectory('')`). Results are full paths from the disk's top level, sorted (`directories('invoices')` → `['invoices/2026', 'invoices/2027']`), as Laravel's are.

- On a **local** disk, directories are real folders: an empty folder made with `makeDirectory` is listed.
- On **object stores** (and in the generic fallback), a directory exists while at least one file key lies under it. `makeDirectory` validates the name and does nothing (a key can't end with `/`, so there is no marker object), and a directory disappears with its last file. This is the S3 console's model, and it means `directories()` can differ between a local disk and a bucket holding the same files only by empty folders.
- The generic fallback derives directories from a listing of every file under `dir`. It is bounded like `files()` (§2.2) and fails with a message pointing at `list()` past the bound. A driver that can list with a delimiter (S3 `ListObjectsV2` with `Delimiter: '/'`) implements `directories` natively (§9.1).

### 2.2 The `Filesystem` view (framework, `src/storage/filesystem.ts`)

`Filesystem` is `StorageDisk` with every operation required, plus helpers that need no driver support. `filesystem(disk)` returns the view of any disk, and the framework's own factories (`createLocalDisk`, `createMemoryDisk`, the wrappers of §3, the fakes) and the manager (`disk()`, `forTenant()`, `build()`) return views, so app code never calls it.

```ts
export interface Filesystem extends StorageDisk {
  copy(from: string, to: string): Promise<StoredFile>
  move(from: string, to: string): Promise<StoredFile>
  copyTo(target: StorageDisk, key: string, targetKey?: string): Promise<StoredFile>
  moveTo(target: StorageDisk, key: string, targetKey?: string): Promise<StoredFile>
  prepend(key: string, data: string | Uint8Array, options?: { readonly separator?: string }): Promise<StoredFile>
  append(key: string, data: string | Uint8Array, options?: { readonly separator?: string }): Promise<StoredFile>
  json(key: string, options?: { readonly maxBytes?: number }): Promise<unknown>
  missing(key: string): Promise<boolean>
  deleteMany(keys: readonly string[]): Promise<void>
  files(dir?: string, options?: ListAllOptions): Promise<readonly string[]>
  allFiles(dir?: string, options?: Omit<ListAllOptions, 'recursive'>): Promise<readonly string[]>
  directories(dir?: string, options?: DirectoryOptions): Promise<readonly string[]>
  allDirectories(dir?: string): Promise<readonly string[]>
  makeDirectory(dir: string): Promise<void>
  deleteDirectory(dir: string): Promise<void>
  getVisibility(key: string): Promise<FileVisibility>
  setVisibility(key: string, visibility: FileVisibility): Promise<void>
  path(key: string): string
  download(key: string, options?: FileResponseOptions): Promise<Response>
  response(key: string, options?: FileResponseOptions): Promise<Response>
  buildTemporaryUrlsUsing(builder: TemporaryUrlBuilder | undefined): void
}
```

**How the view works.** It forwards every member of the disk, bound to the disk, so a driver's own capabilities (`presignUpload` on an `@strutvane/storage` disk), its private class fields and `instanceof` keep working, and it adds the operations above. Each operation validates its keys (`assertSafeKey`), refuses writes on a `readOnly` disk before touching anything, then calls the disk's native method when present, else the fallback:

| Operation | Fallback (streams; never buffers a whole file, except `json`) |
|---|---|
| `copy` | `stat` + `get` → `put` with the source's content type and visibility |
| `move` | `copy`, then `delete(from)` (a crash in between leaves both: copy before delete, never the reverse) |
| `copyTo` / `moveTo` | the same, reading from this disk and writing to `target` |
| `prepend` / `append` | one stream of `data + separator + old` (or `old + separator + data`) → `put`; only `data` when the file is missing |
| `deleteMany` | every key validated first, then `delete` one by one |
| `files` / `allFiles` | pages of `list(dir + '/')`, at most `max` keys (default 10,000), else an error naming `list()` |
| `directories` | derived from `allFiles` (§2.1) |
| `makeDirectory` | validates, does nothing |
| `deleteDirectory` | pages of `list()` + `deleteMany` until empty; stops with an error if a page repeats (a disk whose delete does nothing must not loop forever) |
| `setVisibility` | `get` → `put` with the new visibility (same bytes, same type) |
| `getVisibility` | `stat`, or the not-found error |
| `path` | refused: `storage_operation_unsupported` |

`copy(k, k)` and `move(k, k)` are no-ops that return the file's `stat`. `prepend` / `append` read the old file while the new one is written; local disks write to a temporary file and rename it into place, so the reader never sees its own output. Two concurrent appends to one key can lose one of them (last writer wins), which Laravel's implementation does too: this is not a log writer (use the logger, ADR-0022).

Native versions in the framework: `local` has `move` (a rename, falling back to copy + delete across devices), `setVisibility` (the metadata, and the mode of §7), `directories`, `makeDirectory`, `deleteDirectory` and `path`; `memory` has `copy`, `move`, `deleteMany` and `setVisibility`.

**The contract's own members go through the view too.** `put`, `get`, `exists`, `stat`, `delete`, `list` and `url` are wrapped like the new operations: keys validated (`assertSafeKey` / `assertSafePrefix`) and writes refused on a `readOnly` disk before the disk is called, so a package disk that declares `readOnly: true` or forgets key validation is still covered. The view can't be frozen or made non-extensible (a library deep-freezing container values would otherwise break `instanceof` on every disk).

### 2.3 Cross-disk copies and tenants

`copyTo(target, key, targetKey = key)` reads from this disk and writes to `target` in one stream. **Tenant rule:** when either side is a tenant disk (`forTenant()`, or a wrapper built on one), both sides must belong to the **same tenant**; otherwise the call fails with `storage_cross_tenant` (403) before anything is read. A tenant disk's keys are confined to `tenants/<id>/` (ADR-0007), and without this rule `forTenant(a).copyTo(storage.disk(), 'x', 'tenants/<b>/x')` would write into tenant B's space through an API that is meant to confine tenant A. Code that really moves files between tenants (an admin tool) does it on the unscoped disk with full keys, where holding the unscoped disk is the explicit permission.

**The same stored file.** `disk.moveTo(disk, key)`, or a move between a disk and a scoped, tenant or read-only alias of the same folder, would copy a file onto itself and then delete it. Wrappers record what they sit on, and `copyTo` / `moveTo` resolve both sides to the base disk and full key first: the same stored file is a no-op that returns its `stat`.

### 2.4 Response overrides on signed links

`temporaryUrl(key, { contentType, contentDisposition })` puts two parameters into the link, `response-content-type` and `response-content-disposition` (S3's names), **inside the signature**: the signer already signs the whole query string, and `verifySignedUrl` now reads these two parameters back when present. A link made without them fails verification if someone adds them, and a link made with them fails if someone changes or removes them.

Both are validated when the link is made (a `TypeError` naming the fix) and again when it is served:
- `contentType` must pass `isStorableContentType` (one type, no comma, quote or control character). When serving, it goes through `servedType()` like a stored type, so **an override can never make active content (HTML, SVG, scripts) inline**: it is still an `application/octet-stream` attachment.
- `contentDisposition` must be `inline` or `attachment` (any case), optionally followed by `; filename="…"` or `; filename=token`, at most 255 characters, no control characters. It is parsed and written back by the framework (§2.5), never copied into a header. `inline` is honoured only when the served type may be inline.

### 2.5 `download()` and `response()`

Both return a web `Response` that streams the file, with:
- `Content-Type` from `servedType()` (the stored type for display-only types, else `application/octet-stream`);
- `Content-Disposition` built by the framework: `attachment` for `download`, `inline` only when the served type allows it for `response`, with `filename="<ASCII fallback>"` and, for non-ASCII names, `filename*=UTF-8''<percent-encoded>` (RFC 6266 / RFC 8187). The name is `options.name` or the key's last segment, passed through `sanitizeFileName` (no path parts, control or bidi characters), and the ASCII fallback replaces `"`, `\`, `;`, `%` and anything outside printable ASCII with `_`;
- `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: private, no-store`, `Content-Length` when known.

`options.headers` may add headers. Names must be RFC 9110 tokens and values may not contain CR, LF or NUL (a `TypeError`, so header injection can't happen through a file name or a caller's value). The security headers above, `Content-Type`, `Content-Disposition` and `Content-Length` **can't be overridden**: a caller that wants a different disposition uses `name` or `response()`. A missing file is the not-found error (`FileNotFoundError`; the HTTP layer answers 404).

### 2.6 `buildTemporaryUrlsUsing(builder)`

Laravel's hook for disks that can't sign links themselves, or apps that route downloads through their own controller:

```ts
Storage.disk('local').buildTemporaryUrlsUsing(({ key, expiresAt }) =>
  URL.signedRoute('files.show', { key }, { expiresAt }),
)
```

The builder receives `{ disk, key, expiresInSeconds, expiresAt, contentType?, contentDisposition? }` after the key and every option are validated (so a builder never sees a traversal key or an expiry past 7 days) and must return a string (else a `TypeError`). `undefined` removes it. The builder belongs to that disk view: on a scoped or tenant disk it receives the scoped key, and setting it on one disk never changes another.

## 3. S2: disk wrappers

### 3.1 `scoped`

```ts
// config/filesystems.ts
disks: {
  s3: { driver: 's3', … },                          // from @strutvane/storage
  videos: { driver: 'scoped', disk: 's3', prefix: 'path/to/videos' },
}
// or in code
const videos = scopedDisk(storage.disk('s3'), 'path/to/videos')
```

Every key is stored under `<prefix>/` on the parent disk; results (`stat`, `list`, `files`, `directories`) come back with the prefix removed, and anything a parent returns outside the prefix is dropped. The prefix is validated with `assertSafePrefix` (so no `..`, no leading `/`, no backslash, lowercase segments), and every key is validated before the prefix is added, so **no key can leave the prefix** (a property test joins random keys and prefixes and checks every parent key starts with the prefix). Scopes nest. `forTenant()` is now `scopedDisk(disk, 'tenants/<id>')` plus the tenant mark of §2.3: one implementation of prefix confinement instead of two.

A scoped disk keeps the parent's `name` (its signed links are the parent's links, served by the parent's route), `exposure` and `readOnly`, and calls the parent's operations with prefixed keys, so the parent's native `copy` or `directories` is used.

### 3.2 `readOnly`

`readOnly: true` on any configured disk, or `readOnlyDisk(disk)` in code, gives a disk whose `put`, `delete`, `deleteMany`, `copy`, `move`, `prepend`, `append`, `setVisibility`, `makeDirectory`, `deleteDirectory`, and the source side of `moveTo`, all fail with **`storage_read_only` (403)** before touching the parent. It is enforced by the wrapper, not by convention:
- the wrapper is a new object that only has the contract's read members; it does **not** forward the parent's extra capabilities (a `presignUpload` would be a write), and it never exposes the parent;
- `readOnly: true` is set on the disk, so the `Filesystem` view and `copyTo` refuse early, and a target that declares `readOnly` is refused by `copyTo` even if its own `put` would not check.

`path()` still answers on a read-only local disk (it is a location, not a write). What a program does with the path afterwards is outside the disk API, as in Laravel.

### 3.3 `read-through`

```ts
disks: {
  legacy: { driver: 'local', root: 'storage/app/old', readOnly: true },
  media: { driver: 'read-through', primary: 's3', fallback: 'legacy', throwOnPromotionFailure: false },
}
```

For moving to a new disk without copying everything first. Reads look at `primary`, and on a miss at `fallback`; a file found only on the fallback is **promoted** (copied to the primary, streamed) and then served from the primary.

| Member | Behaviour |
|---|---|
| `get`, `url`, `temporaryUrl`, `copy`, `move`, `setVisibility` | primary; on a miss, promote from the fallback, then primary |
| `exists`, `stat`, `getVisibility` | primary, else fallback; no promotion (a check should not write) |
| `put`, `prepend`, `append`, `makeDirectory` | primary only |
| `delete`, `deleteMany`, `deleteDirectory` | **both** disks: a file deleted only from the primary would come back on the next read. A read-only fallback therefore makes deletes fail loudly, which is deliberate (an erasure that can't complete must not report success) |
| `list`, `files`, `directories` | primary only (merging two paginated listings is not worth its cost; documented) |
| `path` | primary's path, without promotion (it is synchronous) |

**Promotion failure** (the primary refuses the write, or the copy breaks): with `throwOnPromotionFailure: true` the read fails with that error; with `false` (the default, as the read can still be answered) the file is served from the fallback and the error goes to the optional `onPromotionFailure(error, key)` callback (the framework logs nothing itself here: storage code has no logger dependency). A half-written promotion never becomes visible: disks write atomically (RFC-0002), and the framework's `local` and `memory` disks do.

The two disks must belong to the same tenant (or neither to one); otherwise construction fails with `storage_cross_tenant`. `exposure` is `'private'` only when both are private. `readOnly` is the primary's.

**No promotion when read-only.** A promotion is a write. `promote: false` (option) serves fallback files from the fallback and writes nothing; it is set automatically when the entry is `readOnly: true`, when the primary is read-only, and when a read-through disk is wrapped with `readOnlyDisk()` (the wrapper reads through a non-promoting twin), so a read-only disk can never be made to write by reading it.

## 4. S3: `Storage.build(config)`

```ts
const disk = Storage.build({ driver: 'local', root: 'storage/imports/2027-01' })
```

An on-demand disk from the same config shape as one entry of `config/filesystems.ts`, **validated by the same function** (`buildConfiguredDisk`): unknown drivers refused, roots resolved against the project root, a local root that is, contains or sits inside a configured local disk's root refused (it would reach that disk's files, private ones included), the signing secret of the configured disks, `exposure` computed by `diskExposure`, `readOnly` and `permissions` honoured, `scoped` and `read-through` resolved against the manager's disks. **Roots are confined:** an on-demand local root must be inside `<project>/storage`, outside `storage/framework`, `storage/logs`, every disk's metadata folder and every web-served folder (compared after resolving links, as the file system compares). A root built from data could otherwise point at `config/` (code on the next boot) or `public/` (stored XSS). Configured disks are not confined (the config is the operator's). The disk is not registered (as in Laravel). Its name is `ondemand` unless given, and may not be the name of a configured disk, so its signed links can never be mistaken for another disk's. Its signed links are not served by the app (no route is mounted for an on-demand disk); use a configured disk for links, or `buildTemporaryUrlsUsing`.

A manager created in code without a config (`createStorageManager({ default, disks })`) has no project root and refuses `build()` with a message saying so.

### 4.1 Storage drivers from packages (framework#204)

Before this RFC, `config/filesystems.ts` knew only `local` and `memory`, and a cloud disk needed the add-on to rebind `StorageManagerToken` (which turned off the framework's own disk building, nesting checks, exposure and signed mounts). Laravel's `Storage::extend('dropbox', fn)` lets any package add a driver name that config entries use. The framework gets the same, shaped like the cache and mail driver registries (`src/cache/drivers.ts`, `src/mail/drivers.ts`):

```ts
// a package's provider
override register(app: Application): void {
  app.make(StorageDriverRegistryToken).extend('gcs', (settings, context) => createGcsDisk(settings, context))
}

// config/filesystems.ts in the app
default: env.string('FILESYSTEM_DISK', 'local'),   // may be 'gcs'
disks: { gcs: { driver: 'gcs', bucket: env.string('GOOGLE_CLOUD_STORAGE_BUCKET') } }
```

- **Registry** (`src/storage/drivers.ts`): `StorageDriverRegistry.extend(driver, factory)`, `factories`, `seal()`; token `StorageDriverRegistryToken` (`strutvane.storage.drivers`), bound when the app is created so providers can use it in `register()`, sealed when storage is built. Each failure is a `BootError` naming the fix: a name that isn't `/^[a-z][a-z0-9_-]{0,63}$/` (`invalid_storage_driver_name`), no factory (`invalid_storage_driver`), a built-in name (`local`, `memory`, `scoped`, `read-through`) or a second registration of a name (`duplicate_storage_driver`: silently swapping a disk would change where files go), registration after boot (`storage_driver_after_boot`).
- **Factory:** `(settings, { name, root, exposure }) => StorageDisk`, **synchronous** (boot is; a driver that needs an SDK returns a disk that loads it on first use, as the add-on already does). `settings` is the whole config entry, unchecked: the driver validates it. `exposure` is computed by the framework from the entry (`diskExposure`, RFC-0029 §5.3).
- **Checks on what a factory returns:** it must be a disk named `context.name`, and it may not declare `exposure: 'private'` when the framework computed `'public'` (fail closed). A factory that throws stops boot with `invalid_filesystems_config`, naming the disk, the driver and the factory's message, never the settings (they may hold credentials).
- **Unknown drivers still fail closed:** a disk whose driver nobody registered stops boot with `invalid_filesystems_config`, and the message lists the available drivers and says `node strut add storage`.
- **What the framework still does for package disks:** exposure, `readOnly` wrapping, `scoped` / `read-through` disks built on them, `default` / `FILESYSTEM_DISK`, `isPrivate()`. **What it doesn't:** the local nesting check (not a folder) and signed-link mounts (the framework can't serve a bucket; the driver signs its own links, as the add-on does).
- **Integration map:** one new container-token row in docs/17 (`StorageDriverRegistryToken`, provided by the framework, used by `@strutvane/storage` and any storage add-on), added with this RFC's acceptance.
- **Add-on follow-up:** `@strutvane/storage` registers `s3`, `azure-blob` and `gcs` with `extend()` instead of (or besides, during a transition) rebinding `StorageManagerToken`. Nothing breaks if it keeps rebinding: a bound manager still wins, as today.

## 5. S4: fakes

```ts
test('the report is stored', async () => {
  await app.run(async () => {
    const disk = Storage.fake('reports')
    await generateReport()
    await disk.assertExists('2027/01/q1.pdf')
    await disk.assertCount('2027/01', 1)
    await disk.assertMissing('tmp/q1.pdf')
  })
})
```

- `Storage.fake(name?)` replaces the disk `name` (default: the default disk) **in the current app's manager only** with a fresh in-memory disk and returns it. Like `Mail.fake()` and `Http.fake()`, nothing global changes, so two test apps never share a fake. Disks derived from the faked one (`scoped`, `read-through`) are rebuilt on their next use and see the fake.
- `Storage.persistentFake(name?)` does the same with a local disk at `storage/framework/testing/disks/<name>` that is **not** cleared, as in Laravel. `name` must be a plain disk name (`[a-z0-9_-]`), so it can't point the folder elsewhere.
- The fake keeps the replaced disk's `exposure`, so `isPrivate()` answers as in production. `temporaryUrl` works on the in-memory fake with a random per-fake secret (the link is a string to assert on; no route serves it). `path()` works on the persistent fake only.
- Assertions, all async and throwing `AssertionError`: `assertExists(keyOrKeys, content?)`, `assertMissing(keyOrKeys)`, `assertCount(dir, n, { recursive })`, `assertDirectoryEmpty(dir)`, `assertEmpty()` (the whole disk).
- `storage.set(disk)` (Laravel's `Storage::set`) is what the fakes use; it replaces or adds a disk under `disk.name`.

## 6. S5: `node strut storage:unlink`

Removes each link `storage:link` makes (`links` in `config/filesystems.ts`, else `public/storage`). It removes **only symbolic links and junctions**, never a real file or folder (those fail with `storage_link_exists` and are left alone), refuses a link path outside the app folder (`storage_link_outside_app`, as `storage:link` does), and reports `removed` or `missing` per link (running it twice succeeds). The target folder and its files are never touched.

## 7. S6: local permissions

```ts
local: {
  driver: 'local',
  root: 'storage/app/private',
  permissions: {
    file: { public: 0o644, private: 0o600 },
    dir: { public: 0o755, private: 0o700 },
  },
},
```

When set, a local disk `chmod`s each file after writing it (by the file's visibility), again on `setVisibility`, and creates folders with the `dir` mode of the disk's default visibility. Laravel's defaults are the values above. Validation at boot (`invalid_filesystems_config`): whole numbers from `0` to `0o777`; **no world-writable mode** (`0o002`); **no `private` mode that grants anything to "other"** (`0o007`), since that would make a private file readable by every account on the machine. On Windows `chmod` only toggles the read-only flag; the setting is accepted and has no further effect there (documented).

**Default:** unset, which keeps today's behaviour (the process umask decides). Whether 0.8 should turn Laravel's defaults on for every local disk is question Q1.

## 8. Problem codes (RFC-0003) and catalog

| Code | Status | Title | When |
|---|---|---|---|
| `storage_read_only` | 403 | Storage is read-only | A write on a `readOnly` disk (§3.2) |
| `storage_cross_tenant` | 403 | Files can't move between workspaces | `copyTo` / `moveTo` / `read-through` across tenants (§2.3) |
| `storage_operation_unsupported` | 501 | Not supported by this storage | `path()` on a disk without local files (§2.1) |

Each has an English `title` and `detail` in the framework catalog (`src/storage/catalog.ts`), registered with the framework's codes. Developer mistakes (an unsafe key, a bad option, a listing past its bound) stay `TypeError` / `UnsafeKeyError` / `Error` with a message that says how to fix them, as the storage module does today.

## 9. S8 and the add-on follow-up (`@strutvane/storage`)

### 9.1 Native methods for the cloud disks

None of this is required for the framework release; each item only makes an operation faster or cheaper on that backend. Method list, per disk (S3 and S3-compatible, Azure Blob, GCS):

| Method | S3 | Azure Blob | GCS |
|---|---|---|---|
| `copy(from, to)` | `CopyObject` (multipart `UploadPartCopy` past 5 GB), metadata directive `COPY` | `Copy Blob` / `Put Blob From URL` (sync for small blobs) | `objects.rewrite` |
| `move(from, to)` | native `copy` then `DeleteObject` (no rename exists) | native `copy` then delete | `objects.move` where available, else `rewrite` + delete |
| `deleteMany(keys)` | `DeleteObjects`, 1,000 keys per request, errors per key surfaced | Blob Batch delete (256 per batch) | JSON API batch delete |
| `directories(dir, { recursive })` | `ListObjectsV2` with `Delimiter: '/'` (non-recursive); recursive derived from keys | `listBlobsByHierarchy('/')` | `objects.list` with `delimiter: '/'` |
| `deleteDirectory(dir)` | list + `DeleteObjects` pages | list + batch delete | list + batch delete |
| `setVisibility(key, v)` | the package's existing visibility model (object tag / metadata read by its signed-link layer; ACLs only where the bucket allows them, since `BucketOwnerEnforced` disables ACLs) | metadata (Azure has no per-blob public ACL) | object ACL, or metadata under uniform bucket-level access |
| `makeDirectory(dir)` | no-op (inherit the fallback) | no-op | no-op |
| `path(key)` | not implemented (the framework answers `storage_operation_unsupported`) | not implemented | not implemented |
| `temporaryUrl` options | already supported (`ResponseContentType`, `ResponseContentDisposition`); switch validation to the framework's exported `parseContentDisposition` so both layers accept and refuse the same values | already supported (`rsct`, `rscd`); same | already supported (`response-content-type`, `response-content-disposition`); same |

Each native method keeps the contract's rules: keys validated before any request, idempotent deletes, tenant prefixes applied by the framework wrappers (never by the driver), and a test in the package's contract suite comparing it with the framework fallback on the same files.

### 9.2 FTP and SFTP drivers belong in the add-on

**Decision proposed:** `@strutvane/storage` adds `driver: 'ftp'` and `driver: 'sftp'`, with `basic-ftp` and `ssh2-sftp-client` (over `ssh2`) as **optional peer dependencies**, loaded lazily on first use, exactly like the S3 SDK today. Why not the framework:
- the framework has no network-protocol dependencies and keeps it that way (install size, supply chain: `ssh2` has an optional native build step, which would need an entry in every app's install-script allowlist);
- FTP and SFTP are used by a minority of apps (partner file drops, legacy exchanges), which is the add-on's audience;
- the add-on already has the retry, spool and error-mapping code a remote disk needs.

Specification for the add-on's RFC and implementation:
- **Config:** `{ driver: 'sftp', host, port?, username, password?, privateKey?, passphrase?, hostFingerprint, root?, timeoutMs?, maxConnections?, visibility?, permissions? }` and `{ driver: 'ftp', host, port?, username, password, root?, secure: 'implicit' | 'explicit' | false, timeoutMs?, passive?: true }`. Secrets come from `.env` keys, never inline literals (`.env.example` lists the keys without values).
- **Security defaults:** SFTP refuses to connect without `hostFingerprint` (SHA-256; no trust-on-first-use), supports key auth first; FTP defaults to `secure: 'explicit'` (FTPS) and refuses plain FTP unless `secure: false` is set explicitly, with a boot warning; TLS certificates verified. The host is resolved through the framework's vetted fetch rules where they apply (no private addresses unless allowed), since host names may come from tenant settings.
- **Semantics:** keys map to paths under `root` with the same validation; writes go to a temporary name and are renamed into place (atomic where the server supports rename); metadata (content type, sha256, visibility) is stored in a sidecar tree beside `root` like the local disk's, because neither protocol stores it; `temporaryUrl` has no native meaning and is served by the add-on's signed-link route; `exposure` is `'private'` unless configured; `directories`/`makeDirectory`/`deleteDirectory` are native (real folders); `setVisibility` maps to `chmod` with the disk's `permissions`; connections are pooled with a cap and always closed on shutdown; every operation has a deadline.
- **Tests:** against real servers in containers (an SFTP server and an FTPS server), never mocks, including a wrong fingerprint, a dropped connection mid-upload (no partial file visible), and path traversal attempts through keys.

## 10. Out of scope

- Merged listings for read-through disks (§3.3).
- Streaming `Range` requests in `response()` / signed links (a later item; today the whole file is sent).

## 11. Security model and threat notes

| Threat | Defence | Test |
|---|---|---|
| Path traversal through a key, a scoped prefix, a `dir` or a fake name | every key and `dir` through `assertSafeKey` / `assertSafePrefix` before use; local paths also checked to stay inside the root (exists); fake names `[a-z0-9_-]` | property tests over random keys and prefixes; attack list (`..`, `%2e%2e`, backslashes, absolute paths, Windows device names, trailing dots) on every new operation |
| Escaping a tenant through copy, move or read-through | tenant mark on tenant disks and everything built on them; cross-tenant calls refused before reading (§2.3) | A → B, A → unscoped, unscoped → A, read-through A/B all refused |
| Writing through a read-only disk | wrapper object without write members or forwarded capabilities; early `readOnly` checks in every operation and in `copyTo` targets | every write member, `presignUpload` absence, reflection (`Object.keys`, prototype) can't reach the parent |
| Header injection or XSS through downloads | framework-built `Content-Disposition`, sanitised names with an ASCII fallback, header names/values validated, security headers not overridable, `servedType()` for the type | CR/LF/NUL in names and headers, quotes and `;` in names, RFC 8187 encoding, SVG/HTML always attachment |
| Forged or altered signed-link overrides | overrides inside the signed query; validated again when served; `servedType()` applied to the override | add, change, drop each parameter → 403; override to `text/html` → attachment |
| A custom builder leaking bad input | the builder runs after validation and must return a string | traversal keys and out-of-range expiries never reach it |
| Unbounded memory or loops | `json` capped (10 MiB default); `files`/`directories` bounded; `deleteDirectory` stops on a repeated page | large file refused by `json`; a disk whose delete does nothing |
| World-readable private files | `permissions` validation refuses "other" bits on private modes and world-writable modes | boot refuses them; modes applied on put and `setVisibility` (POSIX only) |
| A package driver claiming a public disk is private, or a factory error leaking credentials | the framework computes exposure and refuses a private claim on a public entry; factory errors are reported with the factory's message only, never the settings | a lying driver stops boot; a secret in the settings is absent from the boot error |
| A driver silently replacing another (where files go changes) | built-in names reserved, each name once, registration sealed at boot | duplicate, built-in and late registrations are `BootError`s |
| Removing real files with `storage:unlink` | only links/junctions removed; paths inside the app | real folder at the link path untouched |

## 12. Compatibility and migration

- **Contract:** additive; every new member is optional. Existing disks compile and work unchanged.
- **Return types:** `StorageManager.disk()` / `forTenant()` and `createLocalDisk()` / `createMemoryDisk()` / `tenantDisk()` return `Filesystem`, a subtype of `StorageDisk`: callers keep compiling. A hand-written object implementing `StorageManager` (none known; add-ons and tests use `createStorageManager`) must add `set()` and `build()` and return `Filesystem` views (wrap with `filesystem()`).
- **Identity:** `storage.disk('x')` returns the same view object on every call until `set()` replaces the disk. A disk registered with `extend()` is reached through its view; `instanceof` and the disk's own extra members keep working through it.
- **Behaviour:** none changes unless a new option is used. `permissions` is opt-in (Q1). `forTenant()` keeps its keys, listings and cursors exactly (it is now built on `scopedDisk`; the existing tenant tests pass unchanged).
- **Changeset:** `minor` for `@strutvane/framework`.

## 13. Alternatives considered

1. **Make the new methods required in the contract.** Breaks every disk outside the framework on upgrade (add-on disks, app disks, test doubles), for no gain over a fallback. Rejected.
2. **Free functions only (`copy(disk, a, b)`) instead of a view.** Keeps objects untouched but loses Laravel's `Storage.disk('s3').copy()` shape and makes native methods harder to prefer. Rejected; the functions exist internally and the view is the public face.
3. **A wrapper object that copies members instead of forwarding.** Loses driver capabilities, private class fields and `instanceof`. Rejected for a forwarding view.
4. **FTP/SFTP in the framework.** Rejected (§9.2).
5. **Memory for `persistentFake` too.** Would not persist across runs, which is the point of Laravel's persistent fake. Rejected.

## 14. Questions answered by the lead

Answered 2027-01-01 ("Accept as recommended", decision #178): **Q1 yes** (local permissions on by default in 0.8, with an upgrade note), **Q2 `deleteMany`**, **Q3 501**, **Q4 delete from both disks**. Also confirmed: `Storage.build()` local roots stay confined to `storage/`, and `StorageDriverRegistryToken` gets a row in docs/17.


- **Q1.** Turn Laravel's local permissions (`0644`/`0600`, `0755`/`0700`) on by default in 0.8? Recommended: yes in 0.8, with an upgrade note (private files becoming `0600` can break a setup where another OS account reads the storage folder, such as a backup agent).
- **Q2.** `deleteMany` as a separate method (recommended, keeps `delete(key)` unchanged) versus `delete(key | keys)` as in Laravel.
- **Q3.** Status of `storage_operation_unsupported`: 501 (recommended: the server can't do it) versus 500.
- **Q4.** Read-through deletes from both disks (recommended, §3.3) versus primary only with a tombstone.

## Review log

- 2027-01-01: accepted by the lead with the recommended answers (decision #178).
- 2027-01-01: drafted, with the framework implementation on `feat/storage-parity` (framework PR linked from the hub PR).
- 2027-01-01: after the security review of the implementation: contract members validated by the view (§2.2), `copyTo`/`moveTo` onto the same stored file (same disk, a view, a scoped/tenant/read-only alias) are no-ops instead of copy-then-delete (§2.3), no promotion on read-only read-through disks (§3.3), `build()` root confinement (§4), driver error messages redacted of setting values (§4.1), scoped listings pass opaque parent cursors through (§3.1), local files created with their final mode before they are renamed into place and destructive local operations refuse paths that leave the root through a link (§7).
- 2027-01-01: added §4.1 storage drivers from packages (framework#204) and the `CopyingDisk` alignment (§2.1); removed "config-driven custom drivers" from out of scope.
