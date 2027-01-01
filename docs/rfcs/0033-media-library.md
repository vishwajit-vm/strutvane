# RFC-0033: `@strutvane/media-library` 0.1, media attached to any record

- **Status:** Accepted (2026-12-28, delegated by the project lead). Accepted with the amendments of the architecture review folded in (decision #165, which also resolves catalogue conflict C7 and amends D21); the implementation changes they need are listed in §17. §18 records where 0.1.0 as built differs.
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/media-library`; D21 in `docs/00-executive-summary.md` (amended). No framework change; the framework gaps it found are listed in §11 (framework#90, #91, #92 filed).
- **Blueprint:** hub package checklist item 20 ("attachments, conversions, responsive images, media manager", phase 4); `docs/research/2026-11-14-package-catalogue-v2.md` §20, conflict **C7** (`files` = disk drivers + upload pipeline + scan + quotas; `media-library` = model attachments, conversions and the media manager), extension points F5, F6, F12 and U4.
- **Related:** RFC-0002 (file storage and uploads), RFC-0003 (problem codes), RFC-0006 (queues), RFC-0029 (framework extension points: private disks, tenant directory, model catalog), ADR-0007 (tenancy and RLS), ADR-0008 (policy semantics), ADR-0022 (logging), RFC-0022 (tags: the add-on this one is shaped after), integration map §2–6.
- **Implementation:** vishwajit-vm/strutvane-media-library, branch `feat/media-library-0.1`.

## 1. Summary

spatie/laravel-medialibrary for Strutvane: "this product has a gallery of photos, this invoice has one PDF, show me a 200 px thumbnail and a responsive `srcset`." Files are attached to any record of a listed table, in **named collections with rules** (allowed types decided from the bytes, size limit, single-file or a maximum count), kept **in order**, with **custom properties**, and images get **conversions** (thumbnails, responsive widths) made **on the queue**. Files are served only after the owning record's policy says so, or through **short-lived signed links**.

```ts
// config/media.ts (written by the installer)
models: {
  products: { collections: { gallery: { accept: ['image/*'], maxSize: '8MB', conversions: ['thumb'], responsive: true } } },
  invoices: { model: 'Invoice', collections: { pdf: { accept: ['application/pdf'], single: true } } },
},
conversions: { thumb: { width: 200, height: 200, fit: 'cover', format: 'webp' } },
```

```ts
import { media } from '@strutvane/media-library'
const photo = await media().add(product, 'gallery', upload, { customProperties: { alt: 'Front' } })
const items = await media().list(product, 'gallery')                 // in order
await media().reorder(product, 'gallery', [items[2].id, items[0].id, items[1].id])
const link = await media().temporaryUrl(photo, { conversion: 'thumb' }) // 5 minutes
const srcset = await media().srcset(photo)                            // '…320w, …640w, …'
await media().clear(product)                                          // before deleting the product
```

```text
GET    /api/_media/products/42?collection=gallery     → the record's media (view on the product)
POST   /api/_media/products/42/gallery                → upload, multipart field "file" (update)
PUT    /api/_media/products/42/gallery/order          → reorder (update)
GET    /api/_media/items/<uuid>/file?conversion=thumb → the bytes (view on the product)
GET    /api/_media/items/<uuid>/url?conversion=thumb  → a signed link that works without a session
PATCH  /api/_media/items/<uuid>                       → name, custom properties (update)
DELETE /api/_media/items/<uuid>                       → delete (update)
GET    /api/_media?model=products&collection=gallery  → the media manager list (Media viewAny)
```

Defaults that keep it safe: **deny by default** (no policy, no access); the file type comes **from the bytes**, never the name or the browser, and `image/*` never matches SVG; **metadata of JPEG, PNG, GIF and WebP images (EXIF, GPS, XMP, comments) is stripped** before storage, while every other accepted type (PDF, video, office files) is stored with its metadata as uploaded; image **dimensions are checked from the header before a pixel is decoded** (decompression bombs); storage keys are **server-made UUIDs** under the tenant's prefix, never the client's name; every row is **tenant-scoped** (ORM scope, PostgreSQL row-level security); everything but raster images is served **as an attachment** with `nosniff` and a sandboxing CSP.

## 2. Goals and non-goals

### 2.1 In 0.1

| In | How |
|---|---|
| media on any record of a listed table, named collections | one polymorphic `media` table (§4), `config/media.ts` (§7) |
| collection rules: allowed types by content sniffing, max size, single-file, max count | §5.1 |
| ordering and custom properties | `order_column`; `custom_properties` (bounded JSON object, §5.3) |
| image conversions (fixed size) and responsive widths | an `ImageDriver` interface (§6); sharp driver; a pure-JS driver that probes and strips but does not resize |
| conversions on the queue | the framework queue (`QueueManagerToken`), job `media-library.conversions` (§6.3) |
| signed temporary URLs that work without a session | the framework's `UrlSigner` (`UrlSignerToken`), purpose `media:serve` (§8.3) |
| deletion cleanup | a pending → ready → deleting lifecycle, `media().clear(record)`, `node strut media:clean` (§9) |
| HTTP API and a media manager list | `app.addRoutes` under `/api/_media` in the `api` group (§8) |
| installer | `node strut install:media-library` (§10) |

### 2.2 Not in 0.1

- **The UI** (upload field, gallery, a Media page): it needs ui's field-widget registries (catalogue U4). The API is shaped for it.
- **Cloud disks, virus scanning, quotas, direct-to-cloud uploads:** `@strutvane/storage` (§3). A disk storage adds to the framework's `StorageManager` works here unchanged.
- **Video and PDF previews** (poster frames, first-page thumbnails), **watermarks**, **AVIF/HEIC input**, **animated conversions** (only the first frame of a GIF or WebP is converted).
- **Copying or moving media between records**, **media shared by several records**, **URL imports** (`addMediaFromUrl`: an SSRF surface; app code may fetch with the framework's `safeFetch` and pass the bytes).
- **Automatic cleanup when a record is deleted:** the framework has no model-deleted event an add-on can listen to (gap 2, §11). 0.1 offers `media().clear(record)` and an orphan sweep in `media:clean`.
- **Tenant-wide sweeps without naming the tenant:** `media:clean` takes `--tenant` in a tenancy app (gap 5).

## 3. Relation to `@strutvane/storage` and the framework (overlap, decided by decision #165)

RFC-0002 put attachments, image variants, EXIF stripping and signed download URLs in `@strutvane/storage`, and storage 0.1.0 (then named files) shipped them: a `files` table with `(tenant, resource, record, field)` commits, `createVariantJob`/`runVariantJob` with sharp, a quota guard, ClamAV and cloud disks. The catalogue's later conflict **C7** split the two the Laravel way (Flysystem vs spatie/laravel-medialibrary). The overlap is real, so this RFC draws the line explicitly:

| Concern | Framework 0.5.8 | `@strutvane/storage` 0.1 | `@strutvane/media-library` 0.1 |
|---|---|---|---|
| disks (`local`, `memory`), `StorageManager`, tenant prefixes, signed links on disks | ✅ | adds S3, Azure, GCS through `StorageManager.extend` | **uses** the app's `StorageManager`; never adds a driver |
| multipart parsing with limits while streaming, `UploadedFile`, `detectMime`, `mimeMatches`, `sanitizeFileName` | ✅ | | **uses** them; never re-implements |
| field-bound uploads (`field.file()`), pending → committed lifecycle per form field, quotas, virus scan, direct uploads | | ✅ | not covered (an app that needs scanning puts it in front of `add()`, §5.2) |
| model collections (named, ordered, custom properties, single-file, max count), a record's gallery, reordering | | | ✅ |
| named conversions shared by collections, responsive widths and `srcset` | | per-field variants | ✅ |
| a policy-checked file route and a media manager list | | `temporaryUrl` per file id | ✅ (owner record's policy) |

- **media-library never imports storage** (add-ons never import each other). They meet only through the framework's `StorageManager`: a disk storage registers is a disk media-library can name in `config/media.ts`.
- **What is duplicated:** both packages strip image metadata and bound image dimensions before decoding. Each needs it for its own write path, and the code can't be shared without a framework seam. This is a **time-boxed exception** to the no-duplication rule (decision #165): the framework gets a shared image probe and strip in `/storage` (gap 6, framework#92), and files and media-library delete their copies in the release that adopts it.
- **Serving rules come from the framework:** the inline/attachment decision uses the framework's `servedType()` / `isActiveContent()` and then narrows inline to the four raster types; no separate list is kept.
- **Recommendation (open question 1):** files keeps field-bound uploads; its attachment and variant API stays as is in 0.1.x and is pointed at media-library in its docs for galleries and conversions. Neither package's 0.1 is changed by this RFC.

## 4. Storage: one polymorphic `media` table (decided)

Tags chose one pure pivot per taggable model, because a tag links to many records and a pivot gets real foreign keys (RFC-0022 §3). Media is different: **each media row belongs to exactly one record**, and its **files** live outside the database, so a database cascade can't remove them anyway (deleting the record must also delete bytes on a disk). A per-model foreign-key column would buy referential integrity for the row and still leave the files behind. 0.1 therefore uses one polymorphic table, like spatie's `media`, keyed by the **table name** (a stable alias from `config/media.ts`, never a class name), and makes the lifecycle (§9) responsible for files and orphans.

**Which class and policy guard a record (decided).** With `ModelCatalogToken` bound (framework 0.6+), the record is loaded with `forTable(table).model` and authorized with that class's policy only (RFC-0029 §6.3). If `forTable` answers `undefined` (unknown, ambiguous or admin-only table), the table is refused: a boot warning, `404 media_not_found` on every route and `MediaError('media_invalid_collection')` in app code. `models.<table>.model` is then only checked against the catalog, and a mismatch stops the boot. On framework 0.5.8 the app either registers its class (`media().register(Product)`, deprecated on arrival and removed once the catalog ships, as RFC-0029 §6.4 does for tags) or sets `models.<table>.plainRows: true` (the class's global scopes then don't apply); without either, the boot fails naming the table. A record decided only by auth's role map (no policy file) can't have media in 0.1: every route denies.

*As built (0.1.0):* a catalog/config mismatch refuses the table at request time instead of stopping the boot (§18.1).

**`media`** (migration `create_media_table`, written by the installer, `{ internal: true }`):

| Column | |
|---|---|
| `id` | `t.id()` (internal; never in the API) |
| `tenant_id` | `t.tenant('<column>')` when the app has tenancy |
| `uuid` | `t.uuid('uuid')`, unique: the public id (random v4, 122 bits) |
| `model_type` | string(64): the table name of the owning record, as listed in `config/media.ts` |
| `model_id` | string(64): the **loaded record's** primary key in canonical text form (integers in base 10 without leading zeros, UUIDs in lower case), never the URL segment, so `/products/01` and `/products/1` are one gallery |
| `collection` | string(64) |
| `name` | string(255): display name (sanitised client name unless the caller gives one) |
| `file_name` | string(255): sanitised client file name, for `Content-Disposition` only |
| `mime_type` | string(127): **detected** from the bytes |
| `disk` | string(64): the disk name at upload time |
| `storage_key` | string(255): the key under the tenant's prefix (`media/<uuid>/original.<ext>`) |
| `size` | `bigInteger` (bytes, after metadata stripping) |
| `sha256` | string(64): of the stored bytes |
| `width`, `height` | integer, nullable (raster images only) |
| `custom_properties` | text: a JSON object (§5.3), `'{}'` by default |
| `conversions` | text: a JSON object of generated files (§6.2), `'{}'` by default |
| `order_column` | integer |
| `status` | string(16): `pending`, `ready` or `deleting` (§9) |
| `created_at`, `updated_at` | `t.timestamps()` |
| unique | `(uuid)` (the schema builder adds the tenant) |
| index | `(model_type, model_id, collection, order_column)`; `(status, updated_at)` for the sweep; `(model_type, collection, created_at, id)` for the manager list |

- `custom_properties` and `conversions` are `text` holding JSON, not `t.json()`: the JSON column type differs per engine (and is typed `never` in the schema builder), and the package parses and validates both on every read anyway, so a hand-edited row can't inject keys.
- `{ internal: true }`: the generated CRUD API never serves or writes `media`, so the package is the only writer: every row passed its type, size and metadata checks.
- **Tenancy:** in a tenancy app the tenant column makes the ORM scope every read and write, PostgreSQL enables the ADR-0007 RLS policies, and the files live under `tenants/<tenant>/` on the disk (`StorageManager.forTenant`), so the tenant id is part of every storage path.
- A **global** table (`{ global: true }` in a tenancy app) can own media: the media rows are still per tenant.

## 5. Collections, rules and properties

### 5.1 Rules (per collection in `config/media.ts`)

| Rule | Default | Meaning |
|---|---|---|
| `accept` | `['image/jpeg', 'image/png', 'image/webp', 'image/gif']` | detected types allowed; `image/*` style wildcards through the framework's `mimeMatches`, which **never** lets a wildcard match active content (SVG, HTML, XML). SVG must be named (`'image/svg+xml'`) and is then stored as is, never converted, and always served as a download. |
| `maxSize` | `maxFileSize` (10 MB) | `'2MB'`, `512000`; at most `MAX_FILE_SIZE` (50 MB, the bytes are held in memory, §5.2) |
| `single` | `false` | single-file collection: adding replaces the current item (the old one is deleted once the new one is ready) |
| `maxFiles` | none | the most items; one more is the issue `too_many_files` (a soft limit under concurrent uploads: no row lock, gap 7) |
| `conversions` | `[]` | names from the top-level `conversions` map, made for raster images |
| `responsive` | `false` | `true` (widths 320, 640, 960, 1280, 1920) or a list of widths; only widths smaller than the original are made |

A collection is only ever one of the listed names, per table: `add()` to an unlisted collection is `media_not_found` (HTTP) / `MediaError('media_invalid_collection')` (app code).

### 5.2 Checks on every file (`add`, upload)

1. **Size while reading:** raster images are buffered (they are probed and stripped); every other type is streamed to the disk while hashing, with sniffing on the first bytes only. Bytes are read up to the collection's `maxSize` + 1; one byte more stops the read (`file_too_large`); an empty file is `file_empty`. HTTP uploads are also bounded by `parseMultipart` limits while streaming (one file, field `file`, the collection's `maxSize`).
2. **Type from the bytes** (`detectMime`), then `accept` (`file_type_not_allowed`). The browser's type and the file extension are ignored. With stripping on, an image type the stripper can't clean (TIFF, BMP, …) is accepted only when the collection names it exactly, never through `image/*` or `*/*`, so it can't bring its GPS data in unnoticed. The same rule applies to every ISO-BMFF (`ftyp`) file, which the framework's `detectMime` reports as `video/mp4` even for HEIC/AVIF photos (gap 11, framework#90): it is accepted only when the collection names `video/mp4` exactly.
3. **Raster images** (`image/jpeg|png|gif|webp`): the header is parsed by the package's own pure-JS probe (no decoding): width × height over `images.maxPixels` (40 MP) or either side over `images.maxDimension` (12,000) is `image_too_large`; so is an animation whose frames together hold more than 1,000,000,000 pixels; more frames than `images.maxFrames` (300; GIF frames counted, APNG as declared in `acTL`, WebP `ANMF` chunks) is `too_many_frames`, because animations are served inline and every viewer's browser decodes all of them. A header that doesn't parse is `file_corrupt`. Only then may a decoder see the file.
4. **Metadata stripping** (default `images.stripMetadata: true`), always by the package's own pure-TS stripper, whichever driver is installed: the file is rewritten from its parsed structure **without re-encoding** (lossless, animation kept), keeping only image data. JPEG: an allowlist of markers (frame headers, Huffman/quantisation/arithmetic tables, restart interval, scan headers and scan data), the JFIF APP0 and Adobe APP14 **rebuilt from their fixed fields only** (their tails can hold a thumbnail or any payload), and ICC profiles (APP2); every other marker (APPn with EXIF, XMP, IPTC, JFXX thumbnails, COM, JPGn, reserved) is dropped, and a non-default EXIF **orientation is re-inserted as a minimal EXIF block holding only that tag**, so photos still display upright. PNG: critical, colour and animation chunks only, no `tEXt`/`zTXt`/`iTXt`/`eXIf`/`tIME`. WebP: image, alpha, animation and ICC chunks only, each animation frame rebuilt with its image and alpha sub-chunks only, the VP8X EXIF/XMP flags cleared. GIF: frames, graphic control and plain-text blocks and the looping extension only, no comments or foreign application extensions. Trailing bytes after the image end are dropped, which also breaks image/archive and image/script polyglots. The result is probed again and must have the same format and size, or the upload is `file_corrupt`.
5. **Name:** the display name and file name go through `sanitizeFileName` (NFC, path parts, control and bidi characters removed, ≤ 255 characters); a caller-given `name` with control or bidi characters is the issue `invalid_characters`, not silently changed.

Apps that need virus scanning or quotas run them before `add()` (or use `@strutvane/storage` for that field).

### 5.3 Custom properties

A plain JSON object: keys `^[A-Za-z][A-Za-z0-9_]{0,63}$` (so never `__proto__` or `constructor`), at most 50 keys, nesting at most 3 levels, strings at most 1,000 code points, at most 8 KB serialised. Values are strings, finite numbers, booleans, `null`, arrays and objects under the same rules. A change replaces the whole object (no deep merge). Bodies with unknown keys are refused (`unknown_key`), never filtered.

## 6. Conversions and responsive images

### 6.1 The driver interface

```ts
interface ImageDriver {
  readonly name: string
  /** false: conversions are recorded as `skipped` and never asked for. */
  readonly resizes: boolean
  /** Make one conversion from the (already stripped) original. */
  convert(input: Uint8Array, spec: ConversionSpec, limits: DecodeLimits, signal?: AbortSignal): Promise<ConvertedImage>
}
```

Stripping is not part of the driver (§5.2 step 4): it is the same pure-TS code for every driver, so an app's own driver can't weaken it.

- **`sharpDriver()`** (the default when `sharp` resolves): `sharp` is an **optional peer dependency** (`"sharp": "^0.35.0"`, `peerDependenciesMeta.sharp.optional: true`; sharp's 0.x minors can break). sharp 0.35 has **no install script**: it ships prebuilt binaries as optional platform packages (`@img/sharp-<platform>`), so it installs under the synced `strict-allow-scripts=true` without an `allowScripts` entry (checked on 2026-12-28 with `npm view sharp@0.35.6 scripts`, and by `@strutvane/storage`, which installs it the same way). Its WebAssembly build is not picked automatically (it needs an explicit `--cpu=wasm32` install) *(unverified)*. The prebuilt libvips binaries are LGPL-3.0-or-later *(unverified)*: an app that installs the optional peer takes that licence on, not this MIT package. The driver loads sharp with a dynamic `import('sharp')`; a binary that fails to load gives the boot warning, never a silent fallback. Workers run one media job at a time per process with `sharp.cache(false)`, since one 40 MP decode can take hundreds of MB. Every call sets `limitInputPixels` to `maxPixels`, `animated: false` (first frame), `failOn: 'error'`, `sequentialRead`, a 30 s timeout, auto-rotates by the EXIF orientation (the output has no metadata, so it is stored upright) and never enlarges.
- **`pureDriver`** (when sharp is missing or `images.driver: 'pure'`): **does not resize**: conversions are recorded as `skipped` with the reason `no_image_driver`, the original is still stored and served. Probing and stripping work the same as with sharp. One warning at boot says how to enable conversions (`npm install sharp`), only when a collection has conversions or responsive widths.
- An app may bind its own driver (`MediaImageDriverToken`), for example one that calls an image service.

### 6.2 What a conversion is

`config/media.ts` `conversions` is a map of names (`^[a-z][a-z0-9_-]{0,31}$`, not starting with `responsive-`) to `{ width?, height?, fit: 'cover' | 'contain' | 'inside' (default), format: 'webp' (default) | 'jpeg' | 'png', quality: 1–100 (default 80) }`; at least one of `width` and `height`, each 1–4,000. Responsive widths become entries named `responsive-<width>` in WebP.

Generated files are stored next to the original (`media/<uuid>/<name>.<ext>`) and listed in the row's `conversions` column: `{ "thumb": { "state": "done", "width": 200, "height": 200, "size": 6180, "mime": "image/webp" }, "responsive-320": { … } }`; `state` is `pending`, `done`, `failed` or `skipped`. Keys are derived, never stored as given, so a hand-edited row can't point the server at another file.

### 6.3 On the queue

After an image is stored, the package dispatches the job **`media-library.conversions`** `{ uuid }` through the app's queue (`QueueManagerToken`; the job is registered with `queue.jobs.register`, the way privacy registers its jobs), **after the transaction commits**, inside the request's tenant (the queue restores it for the worker). `config/media.ts` `queue` names the connection and queue (`MEDIA_QUEUE` in `.env`, default `default`); `queue: false` makes them in the request.

- **Idempotent:** a run regenerates every conversion that isn't `done` (keys are fixed, so a retry overwrites), and a run for a media row that is gone, `deleting` or of another tenant does nothing.
- **Failure:** a conversion that throws is recorded `failed` (logged by name and code only); the others still run; the original stays served. `tries: 3`, backoff `[10, 60]`.
- **No queue bound** (an app without the framework queue): conversions run in the request, after the response is built, and a boot warning says so.

### 6.4 `srcset`

`media().srcset(item, options?)` builds `"<url> 320w, <url> 640w, …, <url> <original width>w"` from the `done` responsive entries plus the original, each a signed link (§8.3) with the same expiry. Without responsive entries it is the original alone.

## 7. Configuration

`config/media.ts` (plain data, validated at boot; unknown keys refused, every problem names the setting):

```ts
export default defineConfig((env) => ({
  disk: env.string('MEDIA_DISK', 'local'),     // a disk configured in config/filesystems.ts
  path: '/api/_media',                          // last segment starts with _ (catalogue F12)
  maxFileSize: '10MB',                          // per-collection default, ≤ 50 MB
  urlTtlSeconds: 300,                           // signed links: 30 s – urlTtlMaxSeconds
  urlTtlMaxSeconds: 86_400,                     // the longest link app code may ask for (≤ 7 days)
  queue: { queue: env.string('MEDIA_QUEUE', 'default') },   // or false
  images: { driver: 'auto', stripMetadata: true, maxPixels: 40_000_000, maxDimension: 12_000, maxFrames: 300 },
  conversions: { thumb: { width: 200, height: 200, fit: 'cover' } },
  models: {
    products: { model: 'Product', collections: { gallery: { conversions: ['thumb'], responsive: true } } },
  },
}))
```

| `.env` key | Default | |
|---|---|---|
| `MEDIA_DISK` | `local` | the disk media is written to (`local` is private: `storage/app/private`) |
| `MEDIA_QUEUE` | `default` | the queue conversions go to |

Both go into `.env` and `.env.example` through the installer. No secrets: signing uses the app's keyring (`APP_KEY`).

- `models` keys are table names (`^[a-z][a-z0-9_]{0,62}$`); framework and identity tables (`users`, `sessions`, `teams`, queue tables…) and `media` itself are refused. `users` is refused because it is auth's internal table and its access goes through auth's user directory (RFC-0020); avatars come in a later release through that directory. `model` is the policy (model class) name, default the singular PascalCase of the table.
- `disk` must name a configured disk at boot (`media_invalid_config` otherwise). A **public** disk is refused in 0.1: media is served only after a policy check or a signed link, and a public disk would publish every file by URL. Until `StorageManager.isPrivate()` ships (gap 4, RFC-0029 §5.3), the check copies RFC-0029 §5.3's rules exactly: a `url`, `visibility: 'public'` or a `/storage` mount means public, and a disk not declared in `config/filesystems.ts` (for example one added with `extend()`) is refused, never assumed private.

## 8. HTTP API (deny by default)

Routes are added with `app.addRoutes(…, { prefix: '/api/_media', group: 'api' })`: CSRF on unsafe methods and the API rate limit. `path` in the config moves them.

### 8.1 Routes

| Route | Needs |
|---|---|
| `GET /{table}/{id}?collection=` | signed in (401); `view` on the record under its model's policy, else 404 |
| `POST /{table}/{id}/{collection}` multipart `file` (+ optional fields `name`, `custom_properties` as JSON text) | record `view` (404) and `update` (403); the collection rules (§5) |
| `PUT /{table}/{id}/{collection}/order` `{ ids: [uuid…] }` | record `view` (404) and `update` (403); exactly the collection's ids, each once (`invalid_order`) |
| `GET /items/{uuid}` | record `view`, else 404 |
| `PATCH /items/{uuid}` `{ name?, custom_properties? }` | record `view` (404) and `update` (403) |
| `DELETE /items/{uuid}` | record `view` (404) and `update` (403) |
| `GET /items/{uuid}/file?conversion=` | record `view`, else 404; a conversion that isn't `done` is 404 |
| `GET /items/{uuid}/url?conversion=` | record `view`, else 404; answers `{ url, expires_at }` |
| `GET /signed/{uuid}/{variant}?tenant=&expires=&signature=` | a valid signature (403 `media_link_invalid`), no session needed |
| `GET /?model=&collection=&cursor=&limit=` | `viewAny` on the policy target `Media` (403); newest first, keyset cursor, limit 1–100. Each row carries `uuid`, `model_type`, `model_id`, `collection`, `mime_type`, `size`, `status`, `created_at`; `name`, `file_name`, `custom_properties` and links only for items whose record `view` passes |

- **Policies:** a record's abilities come from its own model policy (`view`, `update`), exactly as tags does: whoever may change the product may change its photos. The media manager list needs `viewAny` on `{ name: 'Media' }` (`app/policies/media.policy.ts`, written by the installer, denying everything until edited): it shows that media exists on records the reader might not be allowed to open (names and properties only where the record's `view` passes), so it is an admin capability (documented in the stub). Only a literal `true` allows; a policy that throws denies.
- **Same 404, no enumeration:** an unlisted table or collection, a malformed id, a missing, trashed or foreign record, a record the caller may not `view`, a missing or foreign media uuid, and a media row that isn't `ready` all answer `404 media_not_found`.
- **Mass assignment:** exact key lists; `tenant_id`, `uuid`, `disk`, `storage_key`, `mime_type`, `size`, `model_*` are never accepted from a client.
- **Tenancy:** without a current tenant in a tenancy app every route but `/signed` answers `403 media_tenant_required` before anything else.
- **Strict parsing:** unknown or repeated query parameters, bad cursors, limits, conversion names → `400 media_invalid_query`.

### 8.2 Serving bytes

`/items/{uuid}/file` and `/signed/…` stream from the disk with: the stored (detected) `content-type`; `content-disposition: inline` **only** for `image/jpeg|png|gif|webp`, `attachment` with the sanitised file name (RFC 6266 `filename*`) for everything else, SVG and PDF included; `x-content-type-options: nosniff`; `content-security-policy: default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox`; `cross-origin-resource-policy: same-origin` (a separate SPA origin can't embed signed `<img src>`/`srcset` links; e-mail image proxies fetch server-side and are unaffected); `cache-control: private, no-store` (policy-checked) or `private, max-age=<remaining link lifetime>` (signed). The `HEAD` method and `Range` requests are not supported in 0.1.

### 8.3 Signed links

`media().temporaryUrl(item, { conversion?, expiresIn? })` signs `<path>/signed/<uuid>/<variant>?tenant=<id>` with the framework's `UrlSigner` (purpose `media:serve`, the app's keyring, so a rotated `APP_KEY` with the old key in `APP_PREVIOUS_KEYS` keeps links working until they expire). Expiry 30 s – `urlTtlMaxSeconds` (default 24 h, at most 7 days), default `urlTtlSeconds`.

- The **tenant is inside the signed URL**: the route loads the row inside that tenant only (`runWithTenant`), whatever the session's tenant, so a link serves only the file it was signed for and can't be replayed against another tenant (a changed tenant breaks the signature). Unknown or repeated query parameters are refused like a bad signature.
- A link is a **bearer token for one file and variant until it expires**: whoever has it can download (that is its purpose: `<img src>` and e-mail links). It doesn't survive the media row (deleted media → 404) and can't be widened (variant and uuid are signed).
- A bad, expired or tampered link is one `403 media_link_invalid` (no difference between "expired" and "wrong", no oracle).

### 8.4 Problems

| Code | Status | When |
|---|---|---|
| `media_invalid_config` | 500 | `config/media.ts` is wrong (named setting) |
| `media_not_installed` | 500 | `media()` without the provider |
| `media_invalid_collection` | 500 | app code names a table or collection not in `config/media.ts` |
| `media_invalid_query` | 400 | a query parameter outside its documented shape |
| `media_validation_failed` | 422 | issues: `file_required`, `file_empty`, `file_too_large`, `file_type_not_allowed`, `file_corrupt`, `image_too_large`, `too_many_frames`, `too_many_files`, `invalid_order`, `unknown_key`, `invalid_type`, `too_long`, `invalid_characters`, `too_many`, `too_deep`, `invalid_json`, `nothing_to_change` |
| `media_unauthenticated` | 401 | no signed-in user |
| `media_forbidden` | 403 | the policy said no to a visible record or to the manager list |
| `media_tenant_required` | 403 | tenancy on, no current tenant |
| `media_link_invalid` | 403 | a signed link that is bad, expired or tampered |
| `media_not_found` | 404 | §8.1 "same 404" |
| `media_unavailable` | 503 | the disk or database failed (logged by error name and code only), or the tables are missing |

Request-level errors the framework raises (413 while streaming, 415, malformed JSON) keep the framework's own problems. Titles, hints and issue messages come from one catalog (`src/errors.ts`) and never echo input.

### 8.5 Connections used (integration map §2; no new mechanism)

| # | Mechanism | Use |
|---|---|---|
| 1 | Contracts | `Actor`, `Problem`, `ValidationIssue`, `StorageDisk` |
| 2 | Container tokens | consumed: `StorageManagerToken`, `QueueManagerToken`, `UrlSignerToken`, `PolicyRegistryToken`, `LoggerToken`, `ClockToken`; `ModelCatalogToken` and `TenantDirectoryToken` when bound. Provided: `MediaServiceToken` (the `media()` service; app code only, no add-on may consume it until catalogue F9 `MediaUrlGenerator` is a framework capability) and `MediaImageDriverToken` (bound to `sharpDriver()` or `pureDriver`; the app may rebind it; no other add-on binds or consumes it) |
| 4 | Domain events | none emitted or consumed in 0.1 |
| 5 | package.json contributions | `strutvane.installer` (`install:media-library`) and `strutvane.commands` (`media:clean`, which prints through the command output). The migration is copied by the installer, not shipped through `strutvane.migrations` |
| 6 | HTTP | `app.addRoutes` under `/api/_media` in the `api` group; no screens in 0.1 |

docs/17 rows added with this RFC's acceptance: §3 (`StorageManager`, `Queue`, `ModelCatalog`, `TenantDirectory` users; new `UrlSigner`, `PolicyRegistry`, `MediaServiceToken`, `MediaImageDriverToken` rows), §6 (installer rows) and §7 (a scenario row).

## 9. Lifecycle and cleanup

```
add():   insert row (status pending) ─► put file(s) on the disk ─► status ready ─► dispatch conversions
delete:  status deleting ─► delete every file (original + conversions) ─► delete the row
```

- **The row comes first**, so a file on the disk always has a row that knows its key: a crash between the two leaves a `pending` (or `deleting`) row, never an untracked file. `add()` writes the pending row in its **own short transaction** (never the caller's), so the row is committed before any byte is written; if the caller's transaction later rolls back, the item is a normal row whose record doesn't exist, and the orphan sweep removes it. *As built (0.1.0):* this applies only when there is no caller transaction; inside one, the pending row joins it (§18.2).
- `media().delete(item)` and the `DELETE` route mark the row `deleting`, delete every file of the item (the derived original, every derivable conversion key, and whatever the disk lists under `media/<uuid>/`, rebuilt under that folder; idempotent: a missing file is fine), then delete the row. A disk failure leaves the row `deleting` (hidden from every list and route) for `media:clean` to retry.
- `media().clear(record, collection?)` deletes a record's media; apps call it where they delete the record (gap 2).
- **Single-file collections:** the previous item is deleted only after the new one is `ready`, so a failed replacement keeps the old file.
- **`node strut media:clean [--tenant=<uuid>] [--dry-run] [--older-than=60]`**:
  1. `pending` rows older than `--older-than` minutes (an upload that never finished): files and row removed;
  2. `deleting` rows: deletion retried;
  3. **orphans:** media whose record no longer exists (checked per listed table, in batches of 500, with the keys parsed to the owner table's key type so its primary-key index is used, on the raw table: trashed records and records an app's global scopes hide count as existing); removed like a delete. With tenancy on, the command refuses to run (and the app refuses to boot) when the media table has no tenant column, so one tenant's sweep can never see another's media.
  In a tenancy app `--tenant` is required (the framework has no tenant directory yet, gap 5); schedule it per tenant, or run it from a script that loops over the app's own tenant list. Every step is idempotent and safe to run on two workers at once (each row is claimed by a status change before its files are touched).

## 10. Installer

`node strut install:media-library [--tenancy | --no-tenancy]`:

1. writes `config/media.ts` and `app/policies/media.policy.ts` (deny-all; never overwriting yours);
2. writes the migration `create_media_table` (fixed name, so installing twice never makes a second copy), with the tenant column when `config/tenancy.ts` says `enabled: true` (or `--tenancy`);
3. adds `MEDIA_DISK=local` and `MEDIA_QUEUE=default` to `.env` and `.env.example` (existing keys never overwritten);
4. lists `MediaServiceProvider` in `bootstrap/providers.ts` and `media` in `config/index.ts` (the devkit's `AppPatcher`).

It prints: run `node strut migrate`; `npm install sharp` for conversions; list tables under `models`; who may manage media is the record's own policy. Idempotent and order-independent. Uninstall removes the provider, the config-index entry and the two `.env` keys, and keeps the files, the table and the stored media.

**No UI screens in 0.1.** When ui's field-widget registries exist (U4), an upload/gallery widget and a Media manager screen will be declared through the ui manifest only.

## 11. Framework gaps found (0.5.8)

| # | Gap | Effect on 0.1 | Proposed seam |
|---|---|---|---|
| 1 | No morph relations (catalogue F6) and no way to add a relation to an app's model (F5 behaviours) | a polymorphic table keyed by table name, read through the package's service; no `Product.query().with('media')` | morph relations with a morph map; model behaviours (`hasMedia()`) |
| 2 | No model-deleted event an add-on can listen to on the v2 ORM | no automatic cleanup when a record is deleted: `media().clear(record)` and the orphan sweep in `media:clean` | `<model>.deleted` domain events after commit (shared with tags gap 6, activity-log), framework#91 |
| 3 | No table → model class registry (RFC-0029 §9 `ModelCatalog`, accepted, not implemented) | records are loaded through a generic class over the table unless the app calls `media().register(Product)` | `ModelCatalogToken` |
| 4 | No public "is this disk private" answer (RFC-0029 §5.3 `StorageManager.isPrivate()`, accepted, not implemented) | the package reads `config/filesystems.ts` `visibility` itself to refuse public disks | `StorageManager.isPrivate(name)` |
| 5 | No tenant directory (RFC-0029 §8 `TenantDirectory`, accepted, not implemented) | `media:clean` needs `--tenant` in a tenancy app | `TenantDirectoryToken` |
| 6 | No shared image-safety helper (header probe, pixel bound, metadata strip) | media-library and files each carry one (time-boxed exception, decision #165) | an `/storage` image probe and strip in the framework, used by both, framework#92 |
| 7 | No row lock (`lockForUpdate`) in the query builder | `maxFiles` and the next `order_column` are soft under concurrent uploads | `Builder.lockForUpdate()` (tags gap 11) |
| 8 | `isInternalTable` and `relationSingular` are not exported; two `TenantRequiredError` classes; tenancy read per add-on (RFC-0029 §2, §3) | copied / matched by name, as tags does | the RFC-0029 items |
| 9 | Range requests are not part of `StorageDisk` (RFC-0029 §5 "ranged reads: not proposed") | no `Range` / resumable downloads of large media | ranged `get(key, { start, end })` |
| 10 | The v2 `Application` doesn't mount the disks' own signed-link routes (`storageFromConfig` returns `signedFiles`, the application ignores them) | `disk.temporaryUrl()` links don't resolve in a v2 app; the package signs and serves its own links (§8.3) | mount `signedFiles` in the application, or drop `temporaryUrl` from disks that aren't served |
| 11 | `detectMime` reports HEIC/AVIF (`ftyp` boxes) as `video/mp4` | `ftyp` files are accepted only when a collection names `video/mp4` exactly (§5.2) | brand-aware `ftyp` detection (`image/heic`, `image/avif`), framework#90 |
| 12 | The installer reads `config/tenancy.ts` as text (RFC-0018 gap 3) | turning tenancy on after install: the boot refuses until a migration adds the tenant column | an `InstallContext.app` view |
| 13 | Catalogue F9 `MediaUrlGenerator` is not a framework capability | `MediaServiceToken` is for app code only (§8.5) | F9 in `/contracts` + `/core` |

## 12. Threat model

| Threat | Mitigation | Tested by |
|---|---|---|
| **Polyglot files** (a JPEG that is also a ZIP, HTML or script) | type from magic bytes; raster images rewritten from their parsed structure, trailing bytes dropped; non-images served as `attachment` with `nosniff` | `test/images.test.ts` (polyglot fixtures), `test/http.test.ts` |
| **SVG with script, HTML disguised as an image** | `image/*` never matches active content; SVG only when named; then never converted and always `attachment` with a sandboxing CSP | `test/service.test.ts`, `test/http.test.ts` |
| **Decompression bombs** (a 50 KB PNG declaring 50,000 × 50,000 px, a JPEG with a huge SOF) | header-only probe before any decode: `maxPixels`, `maxDimension`; sharp's `limitInputPixels`, first frame only, a timeout | `test/images.test.ts` |
| **Zip bombs and archives** | archives are never opened; accepting `application/zip` stores the bytes as they are, bounded by `maxSize` | `test/service.test.ts` |
| **Oversized uploads** | `parseMultipart` limits while streaming (413), the collection's `maxSize` while reading (`file_too_large`), a 50 MB hard cap | `test/http.test.ts` |
| **Path traversal in names** (`../../etc/passwd`, `C:\x`, NUL, bidi) | names never reach a key; keys are derived as `media/<uuid>/<variant>.<ext>` under the tenant prefix (the disk refuses `..`, absolute paths and control characters); display names sanitised | `test/service.test.ts`, `test/http.test.ts` |
| **Cross-tenant read or write** (guessing uuids, replaying a signed link in another tenant) | tenant column + ORM scope + RLS on `media`; files under `tenants/<id>/`; signed links carry the tenant and are served only inside it; a foreign uuid is the same 404 | `test/http.test.ts` (tenancy), `test/rls.test.ts` (PGlite, non-owner role), `test/http.test.ts` |
| **Serving without authorization** | every route checks the owning record's policy (deny by default); the file route is policy-checked; signed links are short-lived, purpose-bound and signed with the app keyring | `test/http.test.ts` |
| **Enumeration** (which tables have media, which uuids exist) | random v4 uuids; one 404 for every "not for you" reason | `test/http.test.ts` |
| **Forged or tampered signed links** (other uuid, other variant, other tenant, longer expiry) | HMAC over the whole path and query (`UrlSigner`), one 403 for every failure | `test/http.test.ts` |
| **EXIF/GPS leaks** | metadata stripped before storage by default; conversions are made from the stripped original | `test/images.test.ts` |
| **Mass assignment / prototype pollution** (`tenant_id`, `storage_key`, `__proto__` in custom properties) | exact key lists; custom-property keys by pattern; the framework's safe JSON parser; outputs built fresh | `test/http.test.ts`, `test/units.test.ts` (fuzzed) |
| **Stored-row tampering** (a hand-edited `conversions` or `storage_key` pointing elsewhere) | every key (original and conversions, for reading, converting and deleting) is derived from the uuid and the stored type, never read from the row; a row whose uuid isn't a UUID has its files left alone | `test/service.test.ts` |
| **Storage exhaustion by orphans** | the pending → ready → deleting lifecycle; `media:clean` | `test/service.test.ts` |
| **Information in errors and logs** | messages from the catalog; failures logged by error name and code only; never file names, bytes or keys at info level | `test/http.test.ts`, `test/units.test.ts` |
| **Policy errors** | a throwing policy denies; only `true` allows | `test/units.test.ts` |

**Residual risks (documented):** metadata of accepted types other than JPEG, PNG, GIF and WebP (PDF, video, office files) is stored as uploaded; a signed link is a bearer token until it expires; ICC profiles and GIF plain-text blocks are kept (dropping them changes the picture) and can carry free-form text; an `ftyp` file accepted through an exact `video/mp4` rule may be a HEIC/AVIF photo with its metadata until framework#90 lands (gap 11); each conversion decodes the original again (a job saves progress after every conversion and stops at a time budget, marking the rest `failed`); the media manager list (`Media viewAny`) reveals that media exists on records the reader may not open, without names or properties (an admin capability); `maxFiles` is soft under concurrency (gap 7); SVGs accepted on purpose are stored unsanitised (served as downloads only).

## 13. Failure scenarios

| Scenario | Behaviour |
|---|---|
| `config/media.ts` invalid, or `disk` not configured / public | boot fails, naming the setting |
| `media` table missing | one warning at boot; routes answer `503 media_unavailable`; the rest of the app runs |
| sharp missing or fails to load | boot warning (when conversions are configured); originals are still probed and stripped; conversions `skipped` |
| a conversion throws (corrupt data deep in the file, timeout) | that conversion `failed`; others run; the original stays served |
| the disk fails during upload | the row stays `pending` (hidden) for `media:clean`; `503 media_unavailable`; the log names the error class and code, never a path |
| the disk fails during delete | the row stays `deleting` (hidden); `media:clean` retries |
| the database fails after the file was written | the row stays `pending`; `media:clean` removes row and file |
| two uploads into a single-file collection at once | the newer row always wins: once `ready`, an item removes older ready items, and removes itself when a newer one is already ready; pending rows are never touched, so exactly one survives and no file is left without a row |
| the job runs twice, or after the media was deleted | idempotent: `done` conversions are skipped; a missing or `deleting` row is a no-op |
| a signed link for deleted media, an expired link | `404 media_not_found` / `403 media_link_invalid` |
| no queue manager bound | conversions in-process after the response, with a boot warning |

## 14. Test plan

- **Unit:** settings (every rejection), name and custom-property checks (fuzzed with fast-check: never throws anything but a `MediaError`, never accepts a key outside the pattern), the query parsers (fuzzed), the image probe and strippers for JPEG/PNG/GIF/WebP (hand-made fixtures, truncated and hostile headers fuzzed: never throws anything but a `MediaError`, never reads past the buffer), the policy checks (throwing policies deny).
- **Real engines:** the service and the HTTP API against SQLite (`node:sqlite`) and PGlite (real PostgreSQL), migrations replayed through the framework's sandbox; row-level security as a non-owner role on PGlite.
- **HTTP (a real booted `Application`):** deny by default, the same 404, uploads through real multipart requests, every 4xx, tenancy, attack-style requests (polyglots, SVG, traversal names, oversized files, mass assignment, cross-tenant uuids, tampered links).
- **Conversions:** with real sharp (dev dependency) and with the pure-JS driver; the job through the framework's queue with the `sync` connection and a memory driver; idempotency and the deleted-row case.
- **Lifecycle:** `media:clean` for pending, deleting and orphaned rows; a disk that fails on `put` and on `delete`.
- **Installer:** through the framework's installer kit (idempotent, tenancy on/off, `.env` keys, uninstall).
- **Type-level:** closed unions for codes and issues; `add()` refuses a non-record; `ConversionSpec` refuses an unknown `fit`.
- **Coverage:** 90/90/85/90.

## 15. Open questions (decided at acceptance, 2026-12-28)

1. **storage overlap:** should storage's attachments and variants be deprecated in favour of media-library? *Recommended:* no change in 0.1; storage's docs point to media-library for galleries and conversions; decide at storage 0.2 once the framework image-safety helper (gap 6) exists.
   - **Decision:** no change to storage in 0.1; storage's docs say "variants for field-bound files; use media-library for galleries and conversions"; revisit at storage 0.2 after framework#92. **Why:** decision #165 splits them the Laravel way (C7), and neither package imports the other.
2. **Polymorphic table vs per-model foreign keys:** *Recommended:* the polymorphic table (§4); revisit when morph relations land (gap 1).
   - **Decision:** the polymorphic table, with canonical `model_id` from the loaded record and a column shape kept compatible with a future morph map. **Why:** each row belongs to one record and its files live outside the database, so a foreign key can't clean them up anyway.
3. **Public disks:** allow them for `responsive` images on a CDN? *Recommended:* refused in 0.1; a per-collection `public: true` with a separate public disk later.
   - **Decision:** refused in 0.1, with RFC-0029 §5.3's exact rules. **Why:** a public disk would publish every file by URL, bypassing the policy check.
4. **Default conversion format:** *Recommended:* WebP (every supported browser shows it; sharp writes it without extra libraries).
   - **Decision:** WebP. **Why:** every supported browser shows it, and sharp writes it without extra libraries.
5. **`maxFiles` when full:** refuse (`too_many_files`) or drop the oldest (spatie's `onlyKeepLatest`)? *Recommended:* refuse: silent deletion of someone's file is a worse surprise.
   - **Decision:** refuse (soft under concurrency until `lockForUpdate`, gap 7). **Why:** silently deleting someone's file is a worse surprise.
6. **Media manager authorization:** `Media viewAny` only, or also per-item record `view`? *Recommended:* `viewAny` only, documented as an admin capability (a per-item check would cost one policy call per row and still leak counts).
   - **Decision:** `Media viewAny` for the list, with names, file names, custom properties and links shown only for items whose record `view` passes (§8.1). **Why:** a file name can be sensitive (an HR or legal document); the listing stays an admin capability without exposing it.
7. **sharp as optional peer vs dependency:** *Recommended:* optional peer (API-only apps without images skip ~10 MB of binaries; catalogue C7).
   - **Decision:** optional peer `^0.35.0`, the default driver when it resolves, with the pure-JS driver as the fallback; stripping is always the package's own pure-TS code. **Why:** sharp 0.35 has no install script, so it installs under `strict-allow-scripts`; API-only apps skip its binaries; and a custom driver can't weaken stripping.

## 16. Later

UI widgets (U4); morph relations and `hasMedia()` behaviour once F5/F6 exist; automatic cleanup on model-deleted events; video/PDF previews; ranged downloads; per-collection public disks for CDNs; watermarks; AVIF output; importing from URLs through `safeFetch` with an allow-list.

## 17. Follow-ups

**Package (strutvane-media-library#1, before 0.1.0 is released).** The acceptance amended this RFC; the implementation adopts each amendment with its tests:

1. Class and policy from `ModelCatalogToken.forTable(table)` only. `undefined` means the table is refused. On framework 0.5.8, an explicit `register()` (deprecated) or a `plainRows: true` opt-in, or the boot fails (§4).
2. `model_id` is the loaded record's canonical primary key, never the URL segment. Test: `/01` and `/1` are one collection (§4).
3. The pending row is written in its own committed transaction (§9). An optional `media:clean --files` prefix walk.
4. `ftyp` files are accepted only through an exact `video/mp4` rule while stripping is on (§5.2).
5. The manager list shows names, file names, custom properties and links only for items whose record `view` passes (§8.1).
6. The public-disk check uses RFC-0029 §5.3's exact rules, and undeclared disks are refused (§7). Serving uses the framework's `servedType()` / `isActiveContent()` (§3).
7. Non-raster uploads are streamed. Workers handle one media job at a time with `sharp.cache(false)` (§5.2, §6.1).
8. sharp as an optional peer `^0.35.0` with `peerDependenciesMeta`, loaded through a dynamic `import()` with a boot warning on a failed load (§6.1).
9. `urlTtlMaxSeconds` (default 24 h); `too_many_frames` in the issue catalog; the manager-list index; key-typed orphan batches (§7, §8, §4, §9).

**Framework:**
- framework#90: brand-aware `ftyp` detection;
- framework#91: a model-deleted seam;
- framework#92: a shared image probe and strip. files and media-library delete their copies in the release that adopts it.
- The other gaps in §11 (morph relations, `isPrivate()`, `TenantDirectory`, `lockForUpdate`, ranged reads, mounting disk signed-link routes, the RFC-0029 helpers) follow RFC-0029 or need their own issue.

**files:** its docs point galleries and conversions to media-library (§15 Q1).

## 18. As built (0.1.0)

Two places where the released 0.1.0 differs from §4 and §9. Both keep the guarantees those sections exist for.

1. **Catalog/config mismatch (§4).** §4 says a `models.<table>.model` that disagrees with `ModelCatalogToken` stops the boot. `ModelCatalogToken.forTable()` throws when called before the kernel boots, so the package can't compare the two during its own `boot()`. As built, the comparison runs at the first request that needs the table: on a mismatch the table is refused (`404 media_not_found` on every route for it, the same answer as an unknown table) and one warning naming the table and both classes is logged. The table is still never served under the wrong class or policy; only the moment of refusal moves from boot to request time.
2. **The pending row inside a caller's transaction (§9).** §9 says `add()` writes the pending row in its own short transaction, never the caller's. As built, when the caller already has a transaction open, the pending row joins that transaction, and the files written for it are removed if that transaction rolls back. The separate short transaction is used only when there is no caller transaction. The ordering guarantee is unchanged: the row exists before any byte is written. On rollback the row goes with the transaction and the package deletes the files it wrote.
