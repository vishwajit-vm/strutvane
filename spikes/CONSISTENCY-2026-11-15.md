# Consistency decisions (coordinator, 2026-11-15)

The docs pass found places where the blueprint and the spikes disagree. When a mismatch like this ships, packages don't connect. This file **decides each one**.
- **Owner** is where the fix goes.
- Fixes are dispatched once the audit agents release those folders.
- Rows marked **(lead)** need the project lead's confirmation. Everything else is a coordinator decision under "whatever is best, you decide" (2026-11-14).

## Installer and Docker

| # | Topic | Decision | Owner |
|---|---|---|---|
| 1 | Setup step order | Follow spike 13: files → secrets → ports → database → install → migrate/seed → git. Update blueprint §2.1 to match. | blueprint |
| 2 | Exit code 1 | "Nothing was created" (spike 13). | blueprint |
| 3 | Unpublished packages in the installer | **A question that brings a package is shown only when that package is published and compatible** (from the catalogue). In 0.2 that hides agent-tools, redis, files, observability, health, sso, oauth-server, ai, mcp-server, realtime, activity-log and charts. Spike 13 keeps the full list behind a `--preview-catalogue` dev flag for testing. | spike 13 |
| 4 | Package phases | Blueprint §10 is the single source. The checklist, catalogue seed and docs data follow it. | checklist, spike 21, docs |
| 5 | Log viewer and backup names | `@strutvane/log-viewer` (ADR-0022) and `backup` (singular). | spike 13 fixture, spike 21 |
| 6 | Docker service commands | Keep all of them: `services:up`, `services:down`, `services:status`, `services:logs`, `db:shell`. `services:down --volumes` deletes data, so it asks for confirmation (and needs `--force` with no terminal). | spike 13 |
| 7 | Production Dockerfile logging | It sets `LOG_CHANNEL=stderr` and `LOG_FORMAT=json` (ADR-0022). | spike 13 |
| 8 | Node on the host in Docker mode | Correct the wording: the `strut.js` forwarder needs Node on the host, but nothing else does. | blueprint, docs |
| 9 | Fresh clone | `npm run setup` works from the **committed** `strutvane.json`. The local progress file is optional. | spike 13 |
| 10 | Is `.strutvane/` committed? | Yes, for generated types, resources and the client. Local state goes in `.strutvane/local/`, which is git-ignored. | spike 13, blueprint §3.1 |
| 11 | Strict profile label | It names HSTS preload. | spike 13 |
| 12 | Question 35 help text | "Docker image (Kubernetes, Fly, Cloud Run, ECS)" maps to the value `docker`. | spike 13 |
| 13 | `help` vs `list` | `node strut list` is the command; `help` is an alias. | spike 13 |
| 14 | `DB_CONNECTION` value | `pgsql`, as in Laravel, with `postgres` accepted as an alias. The values are `mysql`, `pgsql` and `sqlite`. | spikes 12 and 13 |
| 15 | Commands printed before they exist | The installer prints only commands that exist. Unbuilt ones are stubs that exit non-zero with a clear "coming in the framework" message. | spike 13 (audit in progress) |

## Security and CSRF

| # | Topic | Decision | Owner |
|---|---|---|---|
| 16 | Middleware syntax | `static readonly middleware = [...]` on controllers. Groups use the Laravel callback form, `Route.middleware('csrf').group(() => { … })`, and the array form stays as an overload. Helpers are `csrf_field(ctx)` and `csrf_meta(ctx)`. `<CsrfField />` is built in `@strutvane/ui`. | blueprint §5.2, spike 12, ui |
| 17 | Front-end token | The framework sets an `XSRF-TOKEN` cookie (readable by JS, `SameSite=Lax`). The generated client and ui forms send `X-XSRF-TOKEN`. | framework, ui |
| 18 | Exception patterns | Patterns match the full path (`api/webhooks/*`). The docs explain this, and a boot warning fires when a pattern can never match a registered route. | spike 12, docs |
| 19 | `APP_DEBUG=true` in production | The app **refuses to boot** unless `--force-debug` is given (fail closed, §5.2). | spike 12 |
| 20 | Untrusted Host status | 400 (Laravel/Symfony behaviour). | spike 13 README, docs |
| 21 | Named rate limiters | `api`, `login`, `password-reset` and `aggregate`. The store is the cache (the database by default, Redis optionally), not in-memory, so limits hold across processes. | framework |

## Auth

| # | Topic | Decision | Owner |
|---|---|---|---|
| 22 | Default engine | **(lead)** The native engine (spike 20) replaces Better Auth as the default. Proposed ADR-0023 supersedes ADR-0005/0013. | ADR |
| 23 | Keyed token hashes vs `key:rotate` | Verification tries `APP_KEY` and then every `APP_PREVIOUS_KEYS` entry, and rehashes under the current key on success. Rotation signs nobody out. | spike 20 |
| 24 | Session cookie name | `strutvane_session`. | spike 20 |
| 25 | Feature names (one list, used everywhere) | `registration`, `emailVerification`, `passwordReset` (always on), `passwordConfirmation`, `twoFactor`, `passkeys`, `emailLink`, `apiTokens`, `teams`, `impersonation`. | spikes 20 and 13, blueprint §6 |
| 26 | Feature switches location | Features live in `config/auth.ts`, written by the installer, not in `AUTH_*` env keys. `AUTH_SECRET` is removed; `APP_KEY` is the root secret. | spike 13 |
| 27 | Role preset names | `admin-member` and `admin-manager-member-viewer`. | spike 13 |
| 28 | Defaults | The library defaults to everything optional off. The installer writes what the user chose explicitly. Both are documented. | docs |
| 29 | Generated admin password | **Must be changed at first sign-in**, enforced by auth. A typed password isn't forced. | spike 20 |
| 30 | Cross-origin refusal response | 419 with problem code `csrf_token_mismatch`, in the same RFC 9457 shape everywhere. | spike 20 |

## Designs, charts, API

| # | Topic | Decision | Owner |
|---|---|---|---|
| 31 | Theme override tokens | The design contract defines **public override tokens** `--brand-hue`, `--font-sans`, `--radius` and `--density`. Every design maps them onto its internal tokens (Crisp: `--accent*`, `--font-ui`, `--shape-*`). The conformance kit checks that an override changes the rendering. | spikes 19 and 17, ui contract |
| 32 | Where charts live | The `@strutvane/charts` package (catalogue), not `@strutvane/ui`. Blueprint §5.1 is corrected. | blueprint |
| 33 | API prefix | `/api`, as in Laravel. Versioning (`/api/v1`) is opt-in through `Route.prefix`. Spike 16 changes to `/api`. *(The opt-in becomes `apiVersions` with a boot warning for `Route.prefix` versions once RFC-0010 Phase C ships: #161.)* | spike 16 |

## CLI and files

| # | Topic | Decision | Owner |
|---|---|---|---|
| 34 | App file names | Models stay plain: `app/models/post.ts`. Every other kind of file takes a dot suffix: `post.policy.ts`, `post.seeder.ts`, `post.factory.ts`, `database.seeder.ts`, `post.controller.ts`. | spikes 12 and 13, blueprint §3.1 |
| 35 | `--seeder` flag | `make:migration … --seeder` creates the seeder **and** its factory, because the seeder uses it. `--factory` alone creates only the factory. | spike 12 |
| 36 | Migrations table | `migrations`, as in Laravel. | spike 13 |
| 37 | `ui:sync` | A `node strut ui:sync` command, also run by `sync` and by `migrate`. | spike 14 |
| 38 | What `sync` regenerates | Only outputs of installed packages (charts only when `@strutvane/charts` is installed). | blueprint §2.2 |
| 39 | Logging keys and flags | Add `LOG_PATH`, `LOG_SLACK_WEBHOOK_URL` and `LOG_DEPRECATIONS_CHANNEL` to blueprint §5.3. `log:tail` takes `--level=`, `--channel=`, `--grep=`, `--since=` and `--follow` (the default). A `custom` driver is `{ driver: 'custom', via: (config) => Transport }`. | blueprint, logs branch |

## Databases without Docker (project lead, 2026-11-15)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 40 | Any database server, with or without Docker | MySQL (default), MariaDB, PostgreSQL and SQLite all work without Docker, using your own server: XAMPP, WAMP, MAMP, Laragon, Postgres.app, a local install, or remote/cloud. Docker is never required for MySQL or PostgreSQL. | installer, framework |
| 41 | Docker missing | Offer "use my own database server" first, then start Docker, then SQLite. | spike 13 |
| 42 | Connection details | host/port/database/user/password with local-friendly defaults; empty password allowed locally with a warning; `DB_URL`, `DB_SOCKET`, `DB_SSLMODE`/`DB_SSL_CA`; connection tested with plain-language errors; database created if missing (or the exact SQL is printed). | spike 13, framework config |
| 43 | MariaDB | A first-class engine (`DB_CONNECTION=mariadb`), auto-detected from the server version. The ORM grammar handles the MariaDB differences (`RETURNING`, JSON, CHECK). It's tested on MariaDB 11 alongside MySQL 8.4. | ORM (spike 11), framework |
| 44 | PostgreSQL without Docker + RLS | Create the owner and app roles when allowed. Otherwise print the SQL and warn that a superuser connection disables RLS; `security:check` keeps flagging it. | spike 13, framework |

## Second pass (docs writer C findings, 2026-11-15)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 45 | Health route | `/up` always exists and answers `200 {"status":"ok"}` to GET and HEAD. It stays reachable during maintenance. | spike 13 template |
| 46 | `bootstrap/app.ts` | `Application.configure({ basePath }).withRouting({ web, api }).withMiddleware(...).withExceptions(...).create()` (spike 12, Laravel 11 style). Route files export `(router) => {}` callbacks. | spike 13 template |
| 47 | Facades | Typed static accessors (`Log`, `Cache`, `DB`, `Route`, `Mail`, `Storage`, `Http`). They resolve from the **current application's container**, not from module-level global state, so tests can swap them. The menu label becomes "Facades", and "Helpers" is a separate page. | framework, docs nav |
| 48 | Sort parameter | It uses column names: `sort=-created_at,title`. | blueprint §5 |
| 49 | Slug collisions | Sequential `-2`, `-3` suffixes (friendly and predictable), guarded by the unique index plus a retry on conflict. Random suffixes are rejected. | spike 12, docs `orm-slugs` |
| 50 | Sidebar entry shape | `{ name, label, path, icon, group, order, badge?, permission }`. `order`, not `sort`. | spikes 12 and 14 |
| 51 | Parity status accuracy | Maintenance mode: built (spike 12 `b941053`). Invokable controllers: 🟡. `Http` client: 🟡; only `safeFetch` exists. Doc 20 is corrected. | doc 20 |
| 52 | Signed URL names | Laravel's names: `url.signedRoute()` and `url.temporarySignedRoute()`. | doc 20, spike 12 |
| 53 | Search semantics | The blueprint rule: words AND, columns OR, at most 10 searchable fields, an exact match for an id or UUID. | spikes 10 and 12 |
| 54 | Default page size | 25 for both the API and the UI (choices 10/25/50/100). | spikes 10 and 12 |
| 55 | Lookup by slug | Route model binding at `/api/posts/{post:slug}`. There's no separate `/by-slug/` path. | spikes 10 and 14 |
| 56 | Soft-deleted rows | The API supports `filter[trashed]=with\|only` plus `POST /api/posts/{post}/restore`. | spikes 10 and 12 |
| 57 | Spike 14 leftovers | Messages say `node strut migrate`, never `sv`. Icons are **Tabler**, per DESIGN.md. The real build serves API and UI on one port. | spike 14 |
| 58 | Recommended mode | The docs list the questions instead of quoting a number (0.2 asks 6; hidden questions appear when their packages ship). | docs |
| 59 | Model stub | `export class Post extends Model('posts', { fillable: [...] }) {}` (spike 11 ORM). | spike 12 generator |
| 60 | `withoutCsrf()` environment | Works only when `APP_ENV=testing`. The environments are `local`, `testing`, `staging` and `production`. | spike 12, docs |

## Third pass (docs writer D findings, 2026-11-15)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 61 | Password rules | Follow NIST by default: at least 12 characters, at most 128, a breached-password check, **no composition rules**. `Password.min(12).uncompromised()` is the default; `mixedCase()`, `numbers()` and `symbols()` exist for apps that are required to use them. | blueprint §5.2, auth |
| 62 | argon2 | scrypt is the default. argon2 is a later opt-in hasher package; it's not in 0.2. | doc 20 |
| 63 | Where hashing lives | `Hash` in the framework; auth uses it. | framework |
| 64 | Signed links | **One signer** in the framework, used by signed routes, auth verification and reset links, and storage temporary URLs. It's an HMAC over the path, the sorted query, the expiry and a `purpose`. | framework, spikes 12 and 20, v1 storage |
| 65 | Signed URL API | `url.signedRoute(name, params, { expiresIn?, oneTime? })` and `url.temporarySignedRoute(name, expiresAt, params)` (Laravel's names). Catalogue F18 follows them. | doc 20, catalogue |
| 66 | Key derivation | One keyring: `keyring.derive(purpose)` = HKDF-SHA256(APP_KEY, salt `strutvane`, info `strutvane:<purpose>:v1`), with `APP_PREVIOUS_KEYS` support. Every feature derives through it. | framework |
| 67 | Invalid or expired signed links | 403 with code `invalid_signature` or `signature_expired`, for every link (auth links included). | spikes 12 and 20 |
| 68 | Error code casing | lowercase `snake_case` everywhere (`invalid_credentials`, `validation_failed`). | spike 20, all packages |
| 69 | Validation issue shape | RFC-0003 plus a convenience field: `{ path: (string\|number)[], field: 'items.0.title', code, message }`. | spikes 12 and 20, v1 |
| 70 | Impersonation | Needs the `impersonate` ability (only the admin role has it by default). Nobody can impersonate a user who also holds `impersonate` or a higher role. | spike 20, catalogue |
| 71 | TOTP | Built on `node:crypto` with no dependency. The catalogue entry is corrected. | catalogue |
| 72 | Encrypted casts | Status 🟡 (designed). Spike 11 doesn't have it yet. | doc 20 |
| 73 | Policy discovery | Auto-discovered by name: model `Post` → `app/policies/post.policy.ts`. An explicit policy overrides it. | spike 12 |
| 74 | Audit | The framework writes security events to the `audit_events` table. `@strutvane/activity-log` adds per-record history. | framework, docs |
| 75 | Test helper names | `Mail.fake()`, `Queue.fake()`, `Event.fake()`, `Notification.fake()`, `Http.fake()`, `travelTo()`, `freezeTime()`, `assertStatus()`. `actingAs(user)` takes a user model; use `withToken(token)` for API tokens. Doc 13 is updated later. | framework, docs |
| 76 | Generated tests | Vitest, never `node:test`. | spike 13 |
| 77 | Browser testing in the installer | Hidden in 0.2 (#3). Only Vitest is offered. | spike 13 |
| 78 | `migrate` in production | Asks for confirmation unless `--force` (Laravel behaviour). The deploy recipe uses `migrate --force`. | docs, framework |
| 79 | Example keys | Examples and tests use a generated 32-byte `APP_KEY`, never `dev` or `testing-key`. | spike 12 |
| 80 | Facade list | `Log`, `Cache`, `DB`, `Route`, `Mail`, `Storage`, `Http`, `Queue`, `Event`, `Bus`, `Notification`, `Hash`, `Crypt`, `Url`. `research/…beyond-laravel` "no facades" is superseded by #47. | doc 20 |
| 81 | Queue worker commands | `queue:work`, `queue:listen`, `queue:monitor`, `queue:restart`, `queue:retry`, `queue:flush` (0.3). | blueprint §2.2 |
| 82 | Phases | ORM model events P1. Application events, `afterCommit`, pruning and the scheduler P2. | doc 20 |
| 83 | Domain events before the queue | In 0.2 they're dispatched in-process after the transaction commits. The durable outbox ("never lost") arrives with the queue in 0.3. The docs say so plainly. | docs |
| 84 | `/ready` | Comes in 0.3 with the health-check registry (F13). `/up` (liveness) is in 0.2. | blueprint §5 |
| 85 | Phase wording | "Coming in 0.3", never "After 0.2". | docs |
| 86 | `Process.run` on Windows | `npm`/`npx` run as `node <npm-cli.js>`, as the installer already does. Other `.cmd` files are refused with a friendly error unless `{ windowsShell: true }` (safe quoting). | framework |
| 87 | `Concurrency.run` | Worker drivers take module tasks (`task('reports/build', args)`), not closures. Closures work only with the `sync` driver. Tenant and request context are passed explicitly and re-established in the worker. | framework, docs |

## Fourth pass (docs writer B findings, 2026-11-15)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 88 | Seeder shape | `export default defineSeeder({ after?: ['users'], async run({ db, factory, env }) { … } })` in `database/seeders/post.seeder.ts`. `database.seeder.ts` is maintained by auto-registration. | spikes 12 and 13, docs |
| 89 | Factory shape | `export default defineFactory(Post, ({ faker, sequence }) => ({ … }))` with `.state()`, `.for()`, `.has()`, `.recycle()`. | spike 12, docs |
| 90 | Turning tenancy off | `config/tenancy.ts` = `{ enabled, column: 'tenant_id' }`. `enabled` is `false` unless the installer's teams answer was yes. The ORM tenant scope is active only when enabled. | spikes 11 and 13 |
| 91 | Opting a model out of the generated API or UI | `Model('posts', { fillable, api: false, ui: false })`. | blueprint §2.4, spikes 10 and 14 |
| 92 | Slug uniqueness with teams | A composite unique index on `(tenant_id, slug)` when tenancy is on, otherwise `(slug)`. Suffixes stay sequential (#49). | spike 10 |
| 93 | Primary keys | `t.id()` = bigint auto-increment (Laravel's default). `t.uuid('id').primary()` = UUIDv7 primary key. | spike 10 |
| 94 | Public exports | `unsafeRaw` and `TenantScopeMissingError` are exported from the ORM entry. | spike 11 |
| 95 | MySQL timestamps | `DATETIME(3)` storing UTC (no 2038 limit). | spikes 10 and 11 |
| 96 | SQLite default file | `database/database.sqlite` (Laravel). | spikes 12 and 13 |
| 97 | Column modifiers and helpers | `.secret()`, `.hidden()`, `t.tenant()`, `schema.create(name, { global: true })` and `{ internal: true }` are part of the Schema builder. Spike 10 adds them. | spike 10 |
| 98 | Parity accuracy (ORM, migrations) | Upserts, chunking, `cursor()`/`lazy()`, deadlock retries, encrypted and enum casts, `visible`/`appends`, simple pagination, multiple connections, `migrate:fresh`/`refresh`, `--pretend` and `--isolated` are 🟡 (designed), not ✅. Doc 20 is corrected. | doc 20 |
| 99 | Blueprint §4 feature list | Each unbuilt feature is marked "planned for 0.2". | blueprint §4 |
| 100 | `db:seed` options | `--class=PostSeeder`, `--force` (production). | framework, docs |
| 101 | Error texts in spikes | Every message says `node strut …`, never `sv …`. | spikes 10, 11 and 14 |

## Fifth pass (docs writer B, 2026-11-15)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 102 | Observers | Laravel style. `make:observer PostObserver --model=Post` writes `app/observers/post.observer.ts`, a class with one method per event. Register it with `observe(Post, new PostObserver())` in a provider. `restore()` fires `restoring` → `saving` → `updating` → `updated` → `saved` → `restored`. | ORM |
| 103 | Cancelling a write from a "before" hook | Returning `false` from `creating`, `updating`, `saving`, `deleting` or `restoring` cancels the write. `save()` then resolves to `false`, and the generated API answers 422 with code `write_cancelled`. Throwing aborts the write and rolls back the transaction. | ORM, framework |
| 104 | `database.seeder.ts` contents | `export default defineSeeder({ async run({ call }) { await call([UsersSeeder, PostsSeeder]) } })`. The `call([...])` list sits between `// strut:seeders:start` and `// strut:seeders:end` markers and is kept in dependency order by the CLI. Everything outside the markers belongs to you. | spikes 12 and 13, docs |

## Sixth pass (docs writer A findings, 2026-11-15)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 105 | CSRF and the session cookie name (**security**) | The CSRF check keys on the **configured** session cookie name, from the same single source the session layer uses. In production over HTTPS the cookie is `__Host-strutvane_session`; in local HTTP it's `strutvane_session`. Tests prove the check runs under both names, and under any custom name. Supersedes the name-only wording of #24. | spikes 12 and 20, framework |
| 106 | Route groups | `Route.middleware('csrf').group(() => { Route.get(…) })` registers routes inside the callback, Laravel-style. Returning an array is also accepted. | docs `routing`, spike 12 |
| 107 | Password sign-in switch | Add the feature `password` (default on). "Email link only" = `password: false, emailLink: true`. "No sign-in" = auth isn't installed. | #25, spike 20, installer |
| 108 | Test runner question | The choices are `vitest` (default) or `none`. Browser tests are hidden until `@strutvane/browser-testing` ships. | spike 13 |
| 109 | Flags of hidden installer questions | A flag for a package that isn't published yet is refused with "`@strutvane/x` isn't available yet (planned for 0.N)", unless `--preview-catalogue` is set. | spike 13 |
| 110 | Where Docker mode is recorded | The project choice (`docker: true/false`) lives in the committed `strutvane.json`. A per-machine override can go in the git-ignored `.strutvane/local/env.json`. | spike 13 |
| 111 | `.dockerignore` | Excludes `.strutvane/local/` (not all of `.strutvane/`, whose generated files the build needs), along with `.env*`, `.git`, `node_modules`, `storage/` and tests. | spike 13 |
| 112 | `queue:clear` | Included with the other queue commands (#81), coming in 0.3. | blueprint, docs |
| 113 | Maximum password length | 256 characters (spike 20; scrypt cost doesn't grow with length). Amends #61's 128. | docs, auth |

## Seventh pass (UI, design and auth audit, 2026-11-15)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 114 | Account pre-hijacking (**security**) | With email verification on, **password sign-in is refused until the address is verified**. On the first proof of mailbox ownership (the verification link or an email-link sign-in) for an account that was registered but never verified, the pre-verification password and every session and token are cleared, and the owner sets a new password. | spike 20, auth |
| 115 | Audit events while impersonating | Every audit event carries both `actorId` (the impersonator) and `subjectId` (the impersonated user). | spike 20, framework audit |
| 116 | Session list while impersonating | Impersonation sessions are labelled "Signed in by an administrator" and don't show the admin's IP or user agent to the user. | spike 20 |
| 117 | Races in auth | The last-admin check and the passkey counter update are atomic store operations (a conditional update or row lock). The email-link nonce cookie is `__Host-` + `Secure` and needs HTTPS outside `local`. | spike 20, auth |
| 118 | UI error parsing | The 422 parser reads `issues[].path` first and falls back to `field` (#69). | spike 14, ui |
| 119 | Inline theme script and CSP | The static inline theme script is allowed by a CSP **hash**, generated at build time. Components that inject styles take a `nonce` prop. | spikes 14, 17 and 19, ui, designs |

## Eighth pass (installer audit, 2026-11-15)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 120 | Flags that npm swallows without a trace | Rename `--auth` to `--sign-in` and `--ci`/`--no-ci` to `--ci-workflow`/`--no-ci-workflow`. npm consumes the old names silently even after `npm create …`. The old names stay accepted after `--` and print a one-line rename hint. Docs and the question table use the new names. | spike 13, docs |
| 121 | Atomic migrations | A migration's statements and its `migrations` record are written in one transaction where the engine allows it (PostgreSQL, SQLite). On MySQL/MariaDB, each statement is recorded as it completes, so a re-run resumes inside the migration (blueprint §2.4). | spike 10, framework |

## Ninth pass (refines #114, 2026-11-15)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 122 | Pre-hijacking without punishing normal sign-ups | Registration binds the account to the registering browser with a `__Host-` nonce cookie (same pattern as the email-link binding). When the verification link is opened **in that same browser**, the password the user chose is kept: no extra step. When it's opened **in a different browser**, or through an email-link sign-in, the pre-verification password and every session and token are cleared and the owner sets a new password (#114). A completed password reset also marks the address verified. | spike 20, auth |

## Tenth pass (framework fix pass, 2026-11-16)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 123 | Uppercase framework error codes | Move every existing framework code to lowercase `snake_case` within the 0.2 line (a breaking change is allowed before 1.0). The registry accepts both for one minor version, with a deprecation warning; the upgrade guide lists every renamed code. | framework, docs |
| 124 | Bearer + session cookie together | Still CSRF-checked (fails closed). Only a request with **no** session cookie skips the check. Blueprint §5.2 wording follows. | blueprint |
| 125 | Behaviour changes accepted | A failing `after*`/`afterCommit` hook is logged and never turns a committed write into a 500. CSRF covers hook-answered routes. Reaching the dev server by LAN IP or another hostname needs `trustedHosts`. | docs |
| 126 | Include cap signal; idempotency store | Single-record responses use the `Strutvane-Truncated-Includes` header; lists use `meta.truncated`. The in-memory idempotency store is per-process; clusters bind a shared store (`@strutvane/redis` in 0.3). | docs |
| 127 | `sv` in generated text | Every generated file, hint and message says `node strut …`, never `sv`. | framework, installer |

## Eleventh pass (release versions, 2026-11-16)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 128 | Core-train version | The core train releases in lockstep as **`0.2.0-next.N`**: framework, auth, ui, the design packages, create-strutvane and skeleton. v2 is breaking, but pre-1.0 breaking changes ride a minor bump (blueprint §8), so changesets use `minor`, never `major`. Framework `0.1.0-next.1` (already on main) may be staged as an interim pre-release, and its next version is `0.2.0-next.0`. Peers use `^0.2.0-next.0` once the framework is at that version. | all core repos |
| 129 | Design packages | `@strutvane/design-crisp` (the default) and `@strutvane/design-vivid` are separate repos (`strutvane-design-crisp`, `strutvane-design-vivid`). Each implements the ui v2 Design contract, passes `designConformance()`, and has `@strutvane/ui` as a peer. | new repos |

## Twelfth pass (npm default version, 2026-11-19)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 131 | Which version npm installs by default | **Before 1.0, every approved release goes to `latest`**, so `npm install <pkg>`, `npm create strutvane` and each package's npm page show the newest version; an older version stays installable with an explicit version. Decided by the project lead on 2026-11-19. `x.y.z-next.N` → `latest`; other pre-release ids (`canary`, `rc`) keep their own tag. The release script (`publish-if-new.mjs`, strutvane-tooling 14c0922) never moves `latest` to a lower version. This supersedes doc 19's "nothing reaches `latest` until R1–R9 pass" for pre-1.0 versions; R1–R9 remain the bar for **1.0**. (#130 is reserved by the unmerged catalogue branch.) | tooling, every package |

## Thirteenth pass (the app `.env`, 2026-11-20)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 132 | Every key in `.env`, several databases at once | Decided by the project lead on 2026-11-20. (1) A generated app's `.env` and `.env.example` list **every key the framework reads** (app, database, logging, cache, session, queue, mail, filesystems/S3, broadcast) plus the `REDIS_*` keys, grouped with a comment each. A value that works without a server is filled in, the way Laravel does (`REDIS_HOST=127.0.0.1`, `REDIS_PORT=6379`); secrets are empty. `REDIS_*` is always listed, with a comment that `@strutvane/redis` is needed to use it. (2) **Several database connections can be used at the same time.** `DB_*` is the default connection; each extra connection has its own prefix (`DB_MYSQL_*`, `DB_PGSQL_*`, `DB_SQLITE_*`, or a name the app chooses), is declared in `config/database.ts`, and is used with `db.connection('<name>')` or a model's `.connection('<name>')`. (3) **An empty key never breaks boot:** a connection or service is checked when first used and then fails with a clear error naming the missing key. (4) `.env.example` holds the same keys with secrets empty, so it can be committed; the installer writes generated secrets only into `.env`. An add-on's own keys are still added by its `install:<name>`. | framework, skeleton, installer, docs |
| 133 | Changelogs, versioning and release hygiene for every package | Decided by the project lead on 2026-11-20 and built in strutvane-tooling, so every repo gets it through sync. (1) A change to published code must come with a changeset; CI fails without one. (2) `CHANGELOG.md` has a section for every version and ships in the tarball, together with README and LICENSE; a package adopts the new tarball contents at its next version, so an already-published tarball is never changed. (3) Every version that goes live on npm gets a GitHub Release with its notes, created by the release workflow only after the lead's approval made it live. (4) A versioning check: pre-1.0 versions are `0.MINOR.PATCH-next.N`, a breaking change is a minor bump (#128), and framework ranges and `strutvane.compat` agree. (5) A package-metadata check. (6) One combined "what's new" page per release train. The trusted publisher still only stages: it never publishes directly or moves dist-tags (ADR-0018). | tooling, every package, hub |
| 134 | Security review for every package, current and upcoming | Decided by the project lead on 2026-11-20. Every package gets an adversarial security review before a release that adds new surface. The 12 live or near-live packages and the 5 upcoming add-ons (search, log-viewer, files, import-export, charts) were reviewed on 2026-11-20. Unfixed findings live only in the git-excluded `docs/research/2026-11-15-audit-findings.md`. Each fix ships with a regression test for the whole class. The shared tooling adds CodeQL code scanning, dependency review on pull requests, `npm audit signatures`, required `SECURITY.md` and `THREAT-MODEL.md` files, and a release-readiness row for the security review (#133). | every package, tooling |
| 135 | Redis key prefix | Decided by the project lead on 2026-11-21. `@strutvane/redis` keys use a two-part prefix `<app>:<environment>:`. The default is built from `APP_NAME` and `APP_ENV`. A custom `REDIS_PREFIX` must be exactly two validated parts ending in `:` (for example `blog:production:`), so one app's or one environment's prefix can never be the start of another's. Production refuses the `strutvane:` fallback (no `APP_NAME`). The upgrade note is in the redis README. | redis |
| 136 | Copyright holder and trademark notice | Decided by the project lead on 2026-11-25. Every LICENSE file reads **`Copyright (c) 2026 Vishwajit Mall`** (MIT is unchanged). Every package.json `author` is `Vishwajit Mall`. No email appears in public files. A `TRADEMARKS.md`: the code is MIT, but the name "Strutvane" and its logo may not be used for forks or products without permission. Docs write the name Strutvane™ until the trademark is registered (® only after). Published packages pick up the new LICENSE with their next version, because a changed tarball under an existing version would fail the release integrity check. Archived repos stay unchanged. | every repo |

## Fourteenth pass (versions and the API prefix, 2026-12)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 137 | Plain 0.x versions | Decided by the project lead on 2026-12-01. No more `-next.N` pre-releases published as `latest` (unusual and confusing; npm flags them as pre-releases). Every package moves to plain semver at its next release: framework 0.3 ships as **0.3.0**, fixes as 0.3.1, the next feature set 0.4.0, 1.0.0 when production-ready. Each repo leaves Changesets pre mode (`npx changeset pre exit`) at that release; installer/skeleton ranges move to plain carets. Already-published `-next.N` versions stay on npm. Settles the versioning part of proposed ADR-0020 and replaces the `0.MINOR.PATCH-next.N` format in #133 (4). The release script needs no change: it already stages a plain `x.y.z` to `latest` and never moves `latest` backwards. | every published repo |
| 138 | API prefix `/api`, like Laravel, and better where Laravel stops | Decided by the project lead on 2026-12-02: "use /api as laravel do … but better than laravel as well". Generated apps serve their API under **`/api`** (the framework default; the 2026-11-30 demo choice `/api/v1` is reverted in skeleton, auth, ui and the installer). Auth follows the app's prefix (`/api/auth`); a version (`/api/v1`) is only used when an app configures one. "Better than Laravel" (an RFC before building, public API): opt-in API versions side by side, OpenAPI docs per version, `Deprecation`/`Sunset` headers on retired versions. General rule: match Laravel's defaults and naming, then improve. | skeleton, auth, ui, create-strutvane, framework (RFC) |

## Fifteenth pass (the road to 1.0, 2026-12-05)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 139 | Steps to 1.0 | Decided by the project lead on 2026-12-05. The road is **0.4 → 0.5 → 1.0**; 0.5 stays a separate release (not folded into 1.0). Scope of each step: `docs/21-delivery-plan.md` §3 "The road to 1.0". | hub, every core package |
| 140 | `latest` before 1.0, and the 1.0 bar | Decided by the project lead on 2026-12-05; confirms #131 under plain 0.x (#137). Every approved **0.x** release goes to npm `latest`. **R1–R9 (doc 19) are the bar for 1.0**: a 1.0 or later version reaches `latest` only when every gate passes with evidence, and the gates stay binding for that. Every 0.x release still runs the machine-checked parts in CI (lint, types, tests 3x, audit, secrets scan, tarball checks). Doc 19 "The rule" is amended to say so; the hub `CLAUDE.md` line follows. The synced `.claude/ECOSYSTEM.md` §6 still says R1–R9 before `latest`; it changes in strutvane-tooling. | hub, tooling, every package |
| 141 | First add-on releases in 0.4 | Decided by the project lead on 2026-12-05. The add-ons that are already built release as their own 0.x **during 0.4**: files, search, charts, import-export, log-viewer, queue-dashboard. Each needs its npm trusted publisher and `RELEASE_ENABLED` (the lead) and a green gate; plan item 0.4-6. | files, search, charts, import-export, log-viewer, queue-dashboard |
| 142 | Common-password check on by default | Decided by the project lead on 2026-12-05. New apps refuse common passwords by default; an app can turn the check off in its auth config. A 0.4 item in auth and skeleton (plan item 0.4-8). Builds on #61 (NIST rules). | auth, skeleton |

## Sixteenth pass (relations from the model, 2026-12-06)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 143 | RFC-0009 accepted: relations come from the model | Decided by the project lead on 2026-12-06: "Yes, amend and accept". RFC-0009 is accepted with three changes. (1) **No identifier parsing at runtime.** `node strut migrate` decides which model methods are relations from the model file's syntax tree (AST, with the framework's `oxc-parser`; the TypeScript compiler API was not added as a dependency) and writes the allow-list into `.strutvane/resources.json`. The running ORM only checks that an allow-listed method still has the shape `return this.belongsTo/hasMany/belongsToMany(…)` (any identifier names, any quote style), then calls it and compares `relation.describe()` with the allow-list. A model changed without re-running `migrate` can never widen what is includable; the drift answers 422 `include_not_allowed` and is logged once as a warning. (2) **Pivot writes:** a write to a pure pivot's generated API needs the pivot's own policy and `update` on both parent rows the link names (a pure pivot has no owning side). Default deny stays. (3) **Named limits:** a chained relation is not includable (reported by `migrate`, logged once at boot); a `belongsToMany` include shows at most `maxIncludedPerParent` rows per parent (`configureOrm`, default 100), and a cut is reported; `hasOne` and morph relations are out of scope, `hasOne` comes next. Both proposed defaults stay: pure pivots are left out of the manifest now (a manifest hint comes later), and `migrate` writing `hasMany`/`belongsToMany` methods is a follow-up. | framework, hub |

## Seventeenth pass (add-on screens, 2026-12-09)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 144 | Where the inspector and dashboards screens live | Decided by the coordinator on 2026-12-09, at the project lead's request ("go with whatever you think is right"). **Option A:** the add-ons ship no screens of their own. Each one describes its pages through its own JSON API and entries in the app manifest (the "HTTP + manifest" connection of the integration map). `@strutvane/ui` draws them in the admin with generic screen types (a timeline/table screen for the inspector, a widget grid for dashboards), so the look comes from the design packages (Crisp, Vivid). **Why:** add-ons never import each other, and this follows the route the CRUD admin already takes. **Rejected:** B, each add-on bundling its own UI (repeated UI code, no shared look); C, separate `-ui` packages (two more repos to maintain). The manifest entry shape needs an RFC (ui + framework, framework#42) before the screens are built. | ui, inspector, dashboards, framework |

## Eighteenth pass (RFC acceptances, 2026-12-12)

| # | Topic | Decision | Owner |
|---|---|---|---|
| 145 | RFC-0014 accepted: query aggregates | Decided by the project lead on 2026-12-12 ("Accept all three"). RFC-0014 is accepted as revised after the hub#35 review: scalar and grouped aggregates, UTC `bucket()`, `selectRows()`, `withSignal()`/`timeout()`. Its open questions take the RFC's recommended options (UTC only; `having` deferred; Monday week start; exact sums as strings; Eloquent-style `select()` left for a later RFC). The implementation is framework `feat/query-aggregates` (framework#41). | framework |
| 146 | RFC-0011 accepted: many-to-many relations in the manifest (H-02) | Decided by the project lead on 2026-12-12. The manifest describes `belongsToMany` relations, so the admin can edit links. The implementation is framework `feat/manifest-belongs-to-many`, then ui. | framework, ui |
| 147 | RFC-0012 and RFC-0013 accepted: inspector and dashboards 0.1 | Decided by the project lead on 2026-12-12. Both describe what is already released (0.1.0 on npm, 9 Dec). Their screens follow decision #144 (drawn by `@strutvane/ui` from API + manifest entries); the manifest entry shape needs its own RFC. | inspector, dashboards, ui |
| 148 | RFC-0016 accepted: add-on admin screens from the manifest | Decided by the project lead on 2026-12-12 ("Accept, your answers"). The manifest gains `screensVersion` + `screens[]` (types `table-timeline` and `widget-grid`), contributed through a per-package `ScreenRegistry` (container token), deny by default, frozen after boot, sorted output. Answers to the open questions are in RFC-0016 §8: package-scoped ids, ui-drawn SVG charts, ships in framework 0.5.0 with RFC-0014, the navigation registry is served, `visible`-only screens only for platform users, periods derived by ui, labels as catalog keys per request; screen actions and moving the log viewer/queue dashboard come later. Builds on #144. | framework, ui, inspector, dashboards |
| 149 | Add-on installers never edit app-owned authorization files | Decided by the project lead on 2026-12-13 ("No, safer fix") for dashboards 0.1.1: an installer may write its own files and register providers, but never changes `app/policies/*`. A users dashboard needs the developer's own explicit `UserPolicy` rules (which also apply wherever that policy is checked). The dashboards example no longer targets `User`. Applies to every add-on installer. | all add-ons |
| 150 | RFC-0030 accepted: auth kits, optional auth and account recovery | Decided by the project lead on 2026-12-28 ("yes: RFC-0030, yes from my side"). The installer asks for one auth kit (`none`/`api`/`headless`/`basic`/`full`, default `full`), each a preset of auth's feature flags with no code of its own; `node strut auth:kit` switches later; `none` is first-class and `install:auth` adds auth later; `node strut auth:recover` recovers admin access from the terminal. The open questions take their proposed answers (basic sign-up off; no email links for api; no `--force` in production; existing admins notified). Implementation notes in RFC-0030 record where the code differs (flag `--auth-kit`; `none` with the admin UI refused for now). | auth, create-strutvane, skeleton, framework, ui |
| 151 | GitHub CI's 3× runs count as the framework's 3× gate | Decided by the project lead on 2026-12-28 ("its ok, you can go do whatever is good"). For framework merges, GitHub CI's full matrix (Ubuntu, Windows and macOS on Node 24 and 26, plus the `repeat` job that runs the tests 3× in a row) counts as the 3× gate evidence, because a local full framework gate overheats the lead's laptop. Smaller repos keep the local, capped 3× gate. The other merge rules (review, every review thread resolved, green required checks) are unchanged. | framework |
| 152 | RFC-0007 Amendment 1 accepted: MySQL sign-in without TLS | Decided by the project lead on 2026-12-28 ("accept 76, 77, 79, 49 with your answers"; hub#76). Two new keys, off by default: `DB_SERVER_PUBLIC_KEY` (a pinned server RSA public key from a PEM file) and `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` (opt-in for mysql2 to fetch the key over plain text). Fix order: verified TLS first, the pinned key second, retrieval last; new error code `database_public_key_required`; MySQL URL parameters become an allowlist; `security:check` fails on plaintext to another machine with retrieval on. RFC-0007 itself stays Draft. Implementation: framework#69, framework#70; skeleton and installer write both keys into `.env` / `.env.example` (#132). | framework, skeleton, create-strutvane |
| 153 | RFC-0029 accepted: framework extension points for add-ons, all items | Decided by the project lead on 2026-12-28 ("accept 76, 77, 79, 49 with your answers"; hub#77). Every item A–L of §11.1 is accepted, none deferred: one `TenantRequiredError`, `tenantColumn()`/`tenantMode()`, `readAppTenancy()`, the redaction switch and profile (with `disable` / `redact: false` leaving the public types), `packageModel()`, `ModelCatalogToken`, `app.databaseEnv()`, `killProcessTree()`, `StorageDisk.exposure`, `TenantDirectory` + token, the prefix-scoped local walk. The add-ons delete their copies once the framework ships each item. §15 questions 1 and 3–6 were not answered and stay open. | framework, auth, activity-log, agent-tools, backup, comments, privacy, settings, tags, inspector, queue-dashboard, observability |
| 154 | RFC-0031 accepted: `@strutvane/oauth-server` | Decided by the project lead on 2026-12-28 ("accept 76, 77, 79, 49 with your answers"; hub#79). Answers: (1) auth drops its planned token mode in favour of this add-on's authorization code + PKCE; (2) `Actor.ceiling` and the provider wrapper are accepted; (3) platform tables, not a second database role; (4) client roles come from the app's role map for now, auth-owned service accounts later; (5) RS256 2048-bit keys; (6) no consent-skipping exception for first-party native apps without claimed `https` redirects; (7) a server-rendered consent page in 0.1, a ui `consent` screen type later; (8) milestone A as 0.1.0, then milestone B as 0.2.0. Details in RFC-0031 §15. | oauth-server, framework, auth, ui, create-strutvane |
| 155 | Add-on RFCs 0017–0019 and 0021–0024 accepted | Decided by the project lead on 2026-12-28 ("accept 76, 77, 79, 49 with your answers"; hub#49): activity-log, settings, agent-tools, comments, tags, privacy and api-explorer 0.1. RFC-0018's answers: (1) no class-policy check for settings in 0.1, the `PermissionProvider` stays the only check; (2) user groups stay per user, across tenants; (3) "tenants may override" waits for demand; (4) fixed table names `settings` / `tenant_settings`, and the installer refuses (fail closed) when the app already has either table. Details in RFC-0018. RFC-0019's open questions were not answered and stay open. | activity-log, settings, agent-tools, comments, tags, privacy, api-explorer |
| 156 | Strata, the official design | (First recorded as decision #150 in STATE.md and HANDOFF.md on 2026-12-21; renumbered to #156 because `main` used #150 for RFC-0030.) Decided by the project lead on 2026-12-21: a third design, `@strutvane/design-strata`, modelled on the lead's portfolio, becomes the official default (installer and docs site) once ADR-0024 is accepted. Name chosen by the lead ("Strata is good, go with it"). Resting accent `#d8582e`, hover `#ff5b1f` (accepted). Crisp stays in the installer as the "dense data" choice. The docs site offers light and dark equally and follows the system setting; dark outlines use the admin's chalk `#ada596`. First version 0.5.0; the blocks flourish is opt-in. Spec: `docs/designs/strata.md` §15.1. **ADR-0024 and RFC-0028 accepted on 2026-12-28** on the lead's delegation ("wherever you need my permission … I approve"), after an architecture review: the switch waits for plan criteria 1–7 and 10 and npm; the installer may not release it before the e2e from npm passes; the default is an explicit field; Strata releases with ui 0.6; design packages' dependency on `@strutvane/ui/design` is recorded in docs/17 §1; the hard-coded design lists are a known exception, follow-up strutvane-framework#83 (derived from the catalogue, still fail closed). | design-strata, ui, create-strutvane, skeleton, docs |
| 157 | RFC-0027 accepted: the framework 0.5.5–0.5.7 surface, as shipped | Decided by the coordinator on 2026-12-28 on the project lead's delegation ("wherever you need my permission … my decision, please do that, I approve"; hub#64), after an architecture review. RFC-0027 is accepted as the retroactive record of what shipped (migration codes and resume rules, `ResourceCatalog` + `ResourceCatalogToken`, the `generatedResources` opt-in, related checks, teams generators and the `migrate` check, `APP_REQUIRE_HTTPS`, one https rule, browser 404s, `OPTIONS` 204). Answers (§10): (1) `generatedResources` stays opt-in in 0.6; `APP_REQUIRE_HTTPS` refuses by default in 0.6 (framework#61); (2) the framework's read of `config/auth.ts` is a time-boxed exception that **moves** in 0.6 (framework config + an optional `PermissionProvider` member; old key read with a deprecation warning until 0.7; framework#84), so docs/17 §2 keeps six mechanisms; (3) `invalid_model_options` in 0.6; the ambiguous type is a boot error only with `'role-map'` and no policy file; (4) `schema.table(…, { global: true })` allowed, and `permissions`/`doctor` list global tables; (5) CLI messages stay in code with a registered catalog title (RFC-0003 amended); (6) the §6 PR-template rule adopted, backed by a public-export diff in CI (framework#86). The role-map list renderer (`scopeFromFilter`) is a recorded exception to ADR-0008's per-renderer property run: narrow-only, and any default flip is gated on its property suite (framework#85). docs/09 and docs/17 updated. | framework, auth, skeleton, hub |
| 158 | RFC-0025 and RFC-0026 accepted: social accounts binding, developer-tool tokens | Decided by the coordinator on 2026-12-28 on the project lead's delegation ("wherever you need my permission … my decision, please do that, I approve"; hub#60), after an architecture review. **RFC-0025:** `SocialAccounts` contract in `@strutvane/framework/contracts` and `SocialAccountsToken` in `/core` (framework 0.6), bound by `@strutvane/auth` (table `auth_social_identities`, binary-collated `provider`/`subject` on MySQL/MariaDB, sessions `provider` column), used by social-login; no add-on imports another, also not in tests (the conformance suite is in `@strutvane/framework/testing`). Answers: (1) no `features.social` switch, `doctor` reports the binding; (2) unlink emits an event only; (3) conformance suite in framework `/testing`; (4) `listIdentities` shows the provider email to the same signed-in user only. Review fixes: a signed-in "set first password" keeps links (forgot-password still revokes them); auth-side checks without `usableProviders` (`auth:social:unlink`, RFC-0030's `auth:kit:apply` and `auth:recover`) count no linked identity (fail closed); `currentUser` defined positively. **RFC-0026:** `INSPECTOR_TOKEN` and `LOG_VIEWER_TOKEN` share one mechanism (generated 32 bytes, bearer or path-scoped cookie, constant-time compare, session-bound CSRF, rotation commands). Answers: (1) ui learns a tool session through a `session` endpoint (an RFC-0016 amendment); (2) `token.environments` defaults to `['local']`; (3) one key per tool. Review fixes: the environment rule sits inside the token step; every refusal, including over the failure limit, is the app's 404 except the login form; codes named; the shared helpers need a framework RFC first (framework#87). RFC-0004 §7, RFC-0012 §6, docs/07, docs/12 §3.8 and docs/17 updated. | framework, auth, social-login, inspector, log-viewer, observability, create-strutvane |
| 159 | RFC-0020 accepted: relations to users through a user directory (J-06) | Decided by the coordinator on 2026-12-28 on the project lead's delegation ("wherever you need my permission … my decision, please do that, I approve"; hub#50), after an architecture review. A `belongsTo` from an app table to `users` gets an author picker and `?include=` only through a read-only user directory that `@strutvane/auth` serves at `/api/users` with a framework `DirectoryController`: a field allow-list (`id`, `name`; `email` opt-in), auth's tenancy fence (a framework-rendered semi-join; `'all'` only for platform-scope actors, `'none'` for every other actor without a team; "teams on" read through RFC-0029), the app's `UserPolicy` deciding alone, deny by default, and the same 422 `not_found` for missing and fenced users. Without a directory, a teams app accepts a new reference to `users` only for the actor's own id or the stored value (fail closed). `ui.lookupOnly` (new) hides the directory's screens; `navigation: false` keeps its RFC-0009 meaning. `ModelCatalog.forTable()` answers `undefined` for directory and internal tables. `migrate` reads a generic package.json `strutvane.directories` declaration. Answers: (1) `email` opt-in; (2) `/api/users`, `directory.path`, boot error on a clash; (3) 2-character search floor, 60/min per actor, 50 per page, on top of `api`; (4) server-set authorship documented, decided later; (5) generic package.json declaration; (6) 0.6.0 with RFC-0029's minor; (7) the ui adds "Me"; (8) the no-directory rule ships in the same release. | framework, auth, ui, skeleton, create-strutvane |
| 160 | RFC-0015 accepted: `@strutvane/observability` 0.1, as shipped | Decided by the coordinator on 2026-12-28 on the project lead's delegation ("wherever you need my permission … my decision, please do that, I approve"; hub#40), after an architecture review. RFC-0015 records the shipped 0.1.x: OTLP/HTTP JSON export of traces and metrics with zero runtime dependencies, redaction always on, drop-never-block queues, a Prometheus endpoint closed unless a 32+ character token or a gate is set (denied = the app's 404). Answers: (1) an app's `@opentelemetry/api` tracer is accepted in 0.2 as a lazy optional peer through a container token, behind its own RFC; (2) no screens in the package: a later page comes through RFC-0016 `screens[]` (#144, #148); (3) observability's package connections are added to docs/17 (`DatabaseConnectionToken`, `QueueManagerToken`, the `http.onRequest`/`http.onResponse` handlers, the queue events as hooks, installer rows, a scenario row); OTLP and Prometheus are connections to systems outside Strutvane, not a seventh mechanism. The package moves to `@strutvane/framework/log`'s `redactString` after the parity corpus (#153, RFC-0029 item D). The tracing seams stay open as framework#43 (needs an RFC). | observability, framework, hub |
| 161 | RFC-0010 accepted: API versions side by side, OpenAPI per version, `Deprecation`/`Sunset` | Decided by the coordinator on 2026-12-28 on the project lead's delegation ("wherever you need my permission … my decision, please do that, I approve"; hub#18), after an architecture review. Builds on #138 and amends #33's opt-in. Unversioned apps stay at `/api` with nothing new; an app may declare path versions (`/api/v1`, `/api/v2`) in `bootstrap/app.ts`, each with its own OpenAPI document, `Deprecation`/`Sunset`/`Link` headers, and a 410 from the sunset instant (decided before routing; a CORS preflight from an allowed origin still reaches CORS). One API base through `ApiRoutingToken` (root entry; type in `/contracts`), used by auth, api-explorer and oauth-server. Answers: (1) Phase A in 0.6, Phase B (v2 OpenAPI) its own RFC + ADR before 1.0, Phase C in 0.6 if capacity allows, else 1.x; (2) automatic 410 with tombstones; (3) majors only `v1`–`v999`; (4) no header resolver now; (5) auth version-neutral at `/api/auth`; (6) breaking-change check later, with `--freeze`; (7) auth's `prefix`/`version` keys deprecated, removed one minor later; (8) package endpoints in OpenAPI left to the OpenAPI RFC, recommending an `openapi.build` hook; (9) API docs off outside `local` unless `API_DOCS=true`, then `viewApiDocs` only. | framework, auth, ui, skeleton, create-strutvane, api-explorer, oauth-server |
| 162 | RFC-0019's open questions answered (agent-tools) | Decided by the coordinator on 2026-12-28 on the project lead's delegation ("wherever you need my permission … my decision, please do that, I approve"). RFC-0019 was accepted under #155 with its §8 questions open. Answers: (1) MCP `2026-07-28` in a later minor through version negotiation, keeping 0.1's version; (2) no database query tool in 0.x until a framework `db.readOnly` seam has its own RFC, then opt-in and off by default, with a decision on personal data; (3) no automatic copy of `ai/skills/` into agent folders (a later opt-in RFC if wanted); (4) `.mcp.json` stays written and not git-ignored, the developer decides, never a secret or absolute path; (5) Docker mode verified by an end-to-end test first (strutvane-agent-tools#8), documented as non-Docker only until then; (6) command names stay `agents:sync` / `agents:mcp`. §9's `redactString` row corrected (it is exported from `/log`). | agent-tools |
| 163 | RFC-0034 accepted: `@strutvane/feature-flags` 0.1, with review amendments | Decided by the coordinator on 2026-12-28 on the project lead's delegation ("wherever you need my permission … my decision, please do that, I approve"; hub#92), after an architecture review. Typed flags (boolean or 2–20 variants) declared in code; overrides per user, tenant, plan and globally in two tables (the RFC-0018 pattern: a global table and a `t.tenant()` table with forced RLS); deterministic SHA-256 rollouts; per-request scope views; a client API serving only `client: true` flags; an admin API deny by default (`feature_flags.view` / `.update`), the request context deciding the scopes; two RFC-0016 screens; `features:purge`. Amendments at acceptance: a per-flag `tenantOverridable` (default `false`) gates tenant and user overrides, and a platform-only `locked` global override beats every source (the kill switch); a store read error resolves to the declared default only; with auth the installer puts `feature_flags` in `wildcardExclude` and grants nothing; exact `scope_id` comparison on MySQL/MariaDB; a 250 ms budget for per-flag resolvers; `features:purge` requires `--tenant` with tenancy on; UUIDv7 override ids; events renamed `feature_flags.changed` / `.cleared` / `.purged` (payload v1, `eventId`, `tenantId` always) plus a log line per change, since the bus is at-most-once until the outbox. `FeatureFlagsToken` is for app code only until a framework F9 capability exists. Answers: (1) undeclared names throw; (2) user overrides per tenant; (3) `clientGuests: false`; (4) no platform view of tenant overrides in 0.1; (5) no cross-request cache until F16; (6) the `feature_flags.*` names above. The implementation changes are RFC-0034 §16 and land before 0.1.0 is released. docs/17 rows added (§3, §5, §6, §7). | feature-flags, hub |
