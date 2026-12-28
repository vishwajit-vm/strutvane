# RFC-0030: Auth kits, optional auth and account recovery

- Status: Accepted (by the project lead on 2026-12-28: "yes: RFC-0030, yes from my side"; decision #150). Revised after the architecture and security reviews on 2026-12-28.
- Created: 2026-12-27
- Affects: `@strutvane/auth`, `create-strutvane` + skeleton, `@strutvane/framework` (permission fallback, devkit object-key patcher), `@strutvane/ui` (auth detection); hub docs 05, 07, 12, 17
- Asked for by: the project lead, 27 Dec 2026 ("don't make auth compulsory", "easy to recover admin credentials", "every kind of auth Laravel offers, chosen per need")

## Summary

1. **Auth kits.** The installer asks one question, *which auth kit?*: `none`, `api`, `headless`, `basic` or `full` (default). A kit is only a **preset of auth's existing feature flags** plus a choice of UI starter. There is one auth engine and one set of screens; no kit has code of its own.
2. **Switching kits** later is `node strut auth:kit <kit>`: it edits `config/auth.ts`, and credential changes are **applied per environment** (`node strut auth:kit:apply`, like a migration). Auth refuses to boot while a credential-affecting change has not been applied to that environment's database. Downgrades are fail-closed and never delete user data.
3. **No auth at all** (`none`) is a first-class choice. `node strut install:auth [--kit <kit>]` adds auth later, idempotently.
4. **No admin without sign-in outside local development.** Without auth, the framework allows requests only from the developer's own machine in `APP_ENV=local`, and never serves the admin's data outside it.
5. **Account recovery:** `node strut auth:recover`, a guided and scriptable way for whoever holds the server's terminal to get back in: list admins, reset a password, create an admin, reset second factors, sign a user out everywhere. Every run writes an audit record.
6. Add-ons: `@strutvane/social-login` (exists) and a future `@strutvane/oauth-server` (its own RFC).

## Motivation

- Auth is compulsory in practice today: the installer's sign-in question (`--sign-in email|magic-link|none`) picks a method, then asks feature questions one by one. People building an API, a worker or an internal tool want the framework without accounts. People building a SPA want tokens only. People with their own frontend want routes without screens.
- Laravel covers this with several packages (Breeze, Jetstream, Sanctum, Fortify, Passport, Socialite). Strutvane has one engine whose features already switch off cleanly (a disabled feature has no routes; auth `test/features.test.ts`). **Presets** give the same range with one code path to secure and test.
- Losing the only admin password is the most common way to get locked out of a self-hosted app. `auth:user:password` exists (0.5.x), but you need to know it and the email, and it can't reset a lost authenticator. Laravel's answer is `php artisan tinker`; we want a guided, audited command.

## Design

### 1. Kits

| Kit | Laravel analogue | What you get | UI starter |
|---|---|---|---|
| `none` | — (plain framework) | Framework only: API, queues, database, mail, scheduler. No accounts, no auth routes | `blank`, or `admin` for local development only (§4); `--stack api` |
| `api` | Sanctum | Personal access tokens (`Authorization: Bearer`) and SPA cookie sessions (password sign-in, sign-out, CSRF) for your own frontend or mobile app | none (`--stack api`) or `blank` |
| `headless` | Fortify | `full`'s flags, without `@strutvane/ui`. For custom frontends | none (`--stack api`) |
| `basic` | Breeze | Sign-in, sign-out, password reset, email verification, optional sign-up, profile | `admin` or `blank` |
| `full` (default) | Jetstream | `basic` plus two-factor (TOTP + recovery codes), passkeys, API tokens, browser sessions | `admin` or `blank` |

Rules:

- **One engine, presets only.** A kit resolves to the `features` block of `config/auth.ts` and nothing else on the auth side. Auth never makes a security decision from the kit's name; it reads the flags, as today. The kit is recorded as an inert key, `kit: 'basic'`, in `config/auth.ts` (no other file), so `auth:kit` can say what you started from.
- **Screens stay in ui.** ui shows an auth screen only when auth reports the feature on (§3.3). `headless` differs from `full` only in leaving ui out; adding ui later makes it `full` in effect.
- **The sign-in method stays its own question** (today's `--sign-in email|magic-link`), asked for `headless`, `basic` and `full`. `api` is password only.
- **Teams are not part of a kit.** Teams follow tenancy (`config/tenancy.ts` `enabled`, or `features.teams`; auth `resolveFeatures`) and need team-scoped roles in the role map, so they stay the installer's own teams question, and `auth:kit` never turns teams or tenancy on or off.
- **Registration stays off by default** in every kit (review F-02: B2B apps are invite-only). Kits that include sign-up ask "Allow public sign-up?", default No. *(Open question 1.)*
- **Custom.** "Custom" starts from a kit and opens today's per-feature questions. The result is still just flags.

#### 1.1 Kit → feature flags

Flags are auth's existing `features` keys (auth `src/engine/config.ts` `AuthFeatures`, resolved by `src/identity/engine-config.ts` `resolveFeatures`; everything except `password` and `passwordConfirmation` defaults to off).

| Flag | `api` | `headless` | `basic` | `full` |
|---|---|---|---|---|
| `password` | on | method¹ | method¹ | method¹ |
| `emailLink` | off | method¹ | method¹ | method¹ |
| `passwordReset` | follows `password` (never off on its own, #25) | follows | follows | follows |
| `passwordConfirmation` | follows `password` | follows | follows | follows |
| `registration` | off | asked (default off) | asked (default off) | asked (default off) |
| `emailVerification` | off | on | on | on |
| `twoFactor` | off | on | off | on |
| `passkeys` | off | on² | off | on² |
| `apiTokens` | on | on | off | on |
| `browserSessions` (new, §1.2) | off | on | off | on |
| `impersonation` | off | off | off | off (Custom only) |
| `teams` | not a kit flag (teams question / tenancy) | | | |

`none` installs no auth, so it has no flags. ¹ From the sign-in method: `email` → password; `magic-link` → email link only. ² Needs the `passkeys` block (`rpId`, `rpName`, `origins`); the installer and `auth:kit` derive it from `APP_URL` and refuse if `APP_URL` is not usable for WebAuthn. Email links need https outside `APP_ENV=local` (checked by `defineAuthConfig`).

**One source for the presets.** The table is data, kept once in the skeleton's `skeleton.json` (`authKits`), which the installer vendors. Auth (which the installer may not import) keeps the same table in code, and the skeleton's integration suite, which runs against the auth tarball, fails when the two differ. `install:auth --kit` writes the same `config/auth.ts` the installer writes.

#### 1.2 What can't be switched off cleanly today (checked in auth `main` 077a441)

| Feature | Today | Needed |
|---|---|---|
| Browser sessions (`GET /user/sessions`, `DELETE /user/sessions/:handle`, `DELETE /user/other-sessions`) | No `feature` on these routes; always on wherever cookie sessions exist | New flag `features.browserSessions`, default **on** so existing apps don't change; off removes the three routes (the same 404 as any disabled feature) |
| Cookie sessions | Always on once auth is installed | Nothing: every kit with auth needs them (`api` for the SPA) |
| `passwordReset`, `passwordConfirmation` | Follow `password` | Nothing: deliberate |
| `twoFactor` off with enrolled users | Sign-in skips the second factor for them (`core/sign-in.ts`) | A downgrade rule (§2.3) |
| `apiTokens` off with live tokens | Bearer tokens stop working, rows stay, and turning the flag on again revives them | A downgrade rule (§2.3) |
| `passkeys` off with registered passkeys | Kept, unusable, and the user can't remove them while the flag is off | A re-upgrade rule (§2.3) |
| Deprecated Better Auth adapter | Only `full`/`basic` were ever tested there | `auth:kit` refuses with `identity: 'better-auth'` and points to the native engine (ADR-0023) |

### 2. Switching kits

```text
node strut auth:kit full              # edit config/auth.ts (and apply locally)
node strut auth:kit basic --pretend   # show what would change, change nothing
node strut auth:kit:apply             # on each environment: apply credential changes to its database
```

#### 2.1 `auth:kit <kit>`: edits the config

- Edits only the `features` keys and `kit` in `config/auth.ts` (normalising a v1 top-level `registration` key into `features`), through a new framework devkit object-key editor (`AppPatcher` today only adds and removes providers and config entries; see Rollout). Every other line stays. If the file has no patchable `features` object, it prints the exact block to paste and exits 3, like `install:auth`'s manual provider step.
- The result is checked with `defineAuthConfig` (passkeys block, https for links) **before** writing; a config that would not boot is never written.
- **Idempotent:** the kit the flags already match changes nothing (exit 0). Flags customised away from the kit are listed and kept unless `--reset-custom` is given.
- **Flags that widen the attack surface need a confirmation** even on an "upgrade": `registration`, `emailLink`, `impersonation` going on, and `emailVerification` going off (with the number of unverified accounts it makes usable).
- In `APP_ENV=local` it then runs `auth:kit:apply` against the local database.
- **Removing auth** is `node strut remove auth` (integration map §6), not a kit; it keeps every table and every file you edited.

#### 2.2 `auth:kit:apply`: applies per environment

`config/auth.ts` is source code: it reaches production through a deploy, while `auth:kit` ran against the developer's database. So the rules that protect accounts run **where the data is**:

- Auth keeps the last applied set of credential flags (`password`, `emailLink`, `twoFactor`, `passkeys`, `apiTokens`) in a one-row auth table (new auth migration). An app that has no row yet records its current flags on first boot, so upgrading auth changes nothing.
- **At boot**, if `config/auth.ts` changes any of those flags compared with the applied set, auth refuses to start: `auth_kit_not_applied`, "Run `node strut auth:kit:apply` on this environment (after `node strut migrate`)". Running instances keep the old flags until they restart, as with any config change. Other flags (`registration`, `browserSessions`, …) take effect at boot as today.
- `auth:kit:apply` computes the impact on this database (counts only, never emails or secrets), prints it with the engine and database host and `APP_ENV`, asks for a typed confirmation (or `--confirm` outside a terminal; without it exit 3, nothing changed), applies §2.3, records the applied flags, and writes one audit record (§5.6). It is idempotent: nothing to apply → exit 0. A deploy runs it after `migrate`.

#### 2.3 Downgrade and re-upgrade rules (never delete user data)

| Change | Impact shown | On confirm |
|---|---|---|
| `password`, `emailLink` or `passkeys` off | accounts left with no way in (the engine's rule, `core/sign-in-methods.ts`) | **Refused** while any account would have no way in; the message gives the count and says `node strut auth:recover` can give each a password. Otherwise flag off, rows kept |
| `twoFactor` off | accounts with a confirmed authenticator; platform admins among them | Those accounts sign in with one factor. Refused while platform admins rely on it unless `--allow-admin-single-factor` is given. Secrets kept but inert |
| `apiTokens` off | live tokens | Tokens **revoked** (credentials, not user data: left in place they would revive later); `token.revoked` for each |
| `twoFactor` or `passkeys` back on | accounts with second factors kept from before the downgrade | Those leftover second factors are **cleared** by default (a secret that leaked, or a passkey on a device lost while the flag was off, must not come back); `--restore-second-factors` keeps them. Accounts are told by mail |
| teams data present while teams are off | — | Not a kit change (§1), but auth refuses to boot with `auth_teams_data_present` when teams are off and team rows exist, so a deploy can never widen tenancy |

Never touched: `users` rows, roles, team rows, memberships, the app's own tables.

### 3. Optional auth at install

#### 3.1 The installer

New question **"Auth kit"** before the sign-in questions, default `full`. Non-interactive: `--auth-kit none|api|headless|basic|full|custom`.

**Which questions each kit shows, and what it sets** (question numbers as in the installer's registry):

| Question | `none` | `api` | `headless` | `basic` | `full` |
|---|---|---|---|---|---|
| sign-in method (5, `--sign-in`) | sets `none` | sets `email` | asked | asked | asked |
| security (6, `--security`) | hidden | hidden, `[]` | hidden: `2fa,verification,passkeys` | hidden: `verification`; sign-up asked | hidden: `2fa,verification,passkeys`; sign-up asked |
| social (7), SSO (8) | hidden | hidden | asked | asked | asked |
| API access (9, `--api`) | hidden, `none` | sets `tokens` | sets `tokens` (`oauth` allowed) | asked, default `none` | sets `tokens` (`oauth` allowed) |
| roles (10), teams (11), tenant resolver (12) | hidden | roles asked; teams hidden | asked | asked | asked |
| admin email / password | hidden | asked | asked | asked | asked |
| stack / UI starter | any; `admin` needs the local-only confirmation | `--stack api` or `blank` | `--stack api` | `admin` or `blank` | `admin` or `blank` |

- **Precedence:** `--auth-kit` sets the defaults; an explicit flag for a shown question wins; an explicit flag that contradicts the kit is a usage error naming both (for example `--auth-kit api --ui admin`, `--auth-kit none --teams`). `custom` shows every question with today's defaults.
- **Legacy flags keep today's exact result.** Without `--auth-kit`: `--sign-in none` is kit `none`; `--sign-in email|magic-link` (or no auth flag at all in non-interactive mode) is `custom` with today's defaults (security `2fa,verification`, `--api tokens`, no passkeys). Only the interactive default moves to `full`.
- With `none`, the installer writes no `config/auth.ts`, no auth provider, no auth migrations, no first-admin seeder and no `ADMIN_*` keys, and writes `auth={false}` in the UI entry when a UI is generated.
- At the end, every kit except `none` prints `Locked out later? Run: node strut auth:recover`.

#### 3.2 Adding auth later: `node strut install:auth [--kit <kit>]`

Today's command registers the provider, copies migrations and writes `config/auth.ts` when missing. It gains `--kit` (default `full`), used when it **creates** `config/auth.ts`; with an existing file, `--kit` prints a pointer to `auth:kit` instead of being ignored. Every step stays idempotent:

| Step | Already there | Missing |
|---|---|---|
| `config/auth.ts` | left as is | written from the kit (the same file the installer writes) |
| provider in `bootstrap/providers.ts` | unchanged | added, or the manual lines printed (exit 3) |
| migrations | left as is | copied; `node strut migrate` applies them |
| UI entry with `auth={false}` | — | the one-line change is printed (owned file, never edited silently) |
| first admin | — | **not** created silently: prints `node strut auth:recover --create-admin --email you@example.com` |

No `.env` keys are written: feature switches live in `config/auth.ts`, never in `.env` (decision #26). Install order stays irrelevant (integration map §6).

#### 3.3 How ui learns which auth screens to show

Auth adds one public, read-only endpoint, `GET {auth}/features` (integration map mechanism 6):

```json
{ "kind": "strutvane-auth", "version": 1, "password": true, "emailLink": false,
  "registration": false, "emailVerification": true, "passwordReset": true, "twoFactor": true,
  "passkeys": true, "apiTokens": true, "browserSessions": true, "teams": false,
  "recoveryHint": null }
```

- Booleans only, the same for every caller; `cache-control: public, max-age=60`; no CORS headers (same origin only). It tells a visitor the app runs Strutvane auth and whether open sign-up is on, which the sign-in page shows anyway.
- ui decides "auth present" **only** from a body with `kind: "strutvane-auth"`; anything else (404, an older auth, a misrouted path) falls back to the app's props, never to "no auth". The props stay as overrides; `auth={false}` (written for `none`) is the only way to say "no auth".
- `recoveryHint` is `"node strut auth:recover"` only when `APP_ENV=local`, decided on the server; `null` everywhere else. ui shows it as a small hint under the sign-in form.

### 4. Without auth: local machine only

**Fixed rule:** outside `APP_ENV=local`, nothing is served to someone who hasn't signed in unless the app declared a public API, and the admin's data never is.

**Where it lives: the framework**, in its permission fallback (`resolvePermissionProvider`, `src/http/permissions.ts`), because it serves the API, the manifest and the built UI, and resolves `PermissionProviderToken`. ui runs in the browser, so it can hide things but can't enforce anything (security model §1.4). The rule covers the whole API, not only the admin.

| No `PermissionProviderToken` bound, and… | Framework behaviour |
|---|---|
| `APP_ENV=local` and the request is **local** (below) | Allowed (today's allow-all), with the loud boot warning |
| `APP_ENV=local` and the request is not local | 403 problem `local_only`, "Install sign-in (`node strut install:auth`) to use the app from other machines" |
| any other `APP_ENV` (unset counts as production), `publicApi: true` | The API is public (today's rule), but the manifest (`/.well-known/strutvane.json`) answers 404, so the admin shows no data; boot logs `admin_requires_auth` |
| any other `APP_ENV`, no `publicApi` | Boot refuses (today's rule, integration map §3) |

A request is **local** only when all of these hold:

1. The socket peer is `127.0.0.0/8`, `::1` or `::ffff:127.0.0.0/104` (never an unknown peer).
2. It carries no `Forwarded`, `X-Forwarded-*` or `X-Real-IP` header (a local tunnel or proxy such as ngrok, cloudflared or a local nginx makes remote clients look like loopback), unless `trustProxy` is set, in which case the forwarded client address must itself be loopback.
3. Its `Host` is `localhost`, a loopback address or the `APP_URL` host (DNS-rebinding guard).
4. A state-changing request is same-origin (`Sec-Fetch-Site: same-origin`, or an `Origin` equal to the app's origin), so a website open in the developer's browser can't drive the local app.

The framework uses one `isLocalEnvironment()` (exactly `APP_ENV=local`, as today); this RFC does not widen it. Docker and devcontainer setups, where the browser is not on the container's loopback, opt in with `security.localNetworks` (CIDRs, honoured only with `APP_ENV=local`). The Vite dev server stays bound to the app's port behind the same check; it never listens on `0.0.0.0` by itself.

This replaces the "framework + ui: generated UI with no login (dev only)" wording of integration map §7 with the table above. With auth bound, nothing changes: every API call and the manifest are authorised per actor (deny by default), and ui shows sign-in to anyone without a session.

### 5. Account recovery: `node strut auth:recover`

#### 5.1 Trust boundary

The command runs **only from a terminal on the server**, as a user who can read `.env` (so `APP_KEY` and the database password) and run code next to the database. That person can already do anything to the app, as with Laravel's `php artisan tinker`. The command adds no power; it makes the safe way the easy way, and records it. So: no sign-in, no current password, no rate limit. It is a contributed CLI command only: never a route, never queued or scheduled. (A framework `cliOnly` command flag, refusing to run outside the `strut` entry point, is a follow-up.)

What it protects against is **accidents and leaks**: secrets never in argv, shell history, process listings, terminal output or logs; stored values printed safely; a confirmation that names the database and environment before anything changes; an audit record of every change.

#### 5.2 Interactive flow

```text
$ node strut auth:recover
Database: postgres app-db.internal/acme (APP_ENV=production)
Platform admins (global role "admin"):
  1  ada@acme.test     created 2026-11-02  two-factor on   passkeys 1
  2  ops@acme.test     created 2026-12-01  two-factor off  passkeys 0
What do you want to do?
  › Reset a password
    Create an admin
    Reset two-factor and passkeys (they enroll again)
    Sign a user out everywhere (sessions and API tokens)
```

Each action asks for the account (from the list, or an email), shows exactly what will change, asks to confirm, does it, and prints counts. New passwords are asked twice through the hidden prompt. Every stored value printed (email, name) goes through the same sanitiser `auth:token:list` uses: control characters, C1 codes and bidirectional overrides become `?`, so a crafted name can't rewrite the terminal or disguise the account.

#### 5.3 Non-interactive flags

```text
node strut auth:recover --list [--team acme] [--json]
node strut auth:recover --email ada@acme.test --reset-password
node strut auth:recover --email ada@acme.test --password-stdin --yes < secret.txt
node strut auth:recover --email ada@acme.test --password-env NEW_PASSWORD --yes
node strut auth:recover --email ada@acme.test --reset-2fa --sign-out --yes
node strut auth:recover --create-admin --email new@acme.test --password-env NEW_PASSWORD --yes
```

- The password comes from the hidden prompt (`--reset-password`, in a terminal), `--password-stdin` (one line) or `--password-env <NAME>` (the **name** of a variable, deleted from the process environment once read). Never `--password <value>`: argv is visible in process listings and shell history. Stdin is preferred in scripts.
- `--reset-2fa` removes TOTP, recovery codes **and** passkeys. On an account with no password (and no email link), a new password is required in the same run (otherwise exit 3, nothing changed): recovery never leaves an account with no way in.
- `--sign-out` revokes every session (remembered ones too), personal access token, outstanding reset or email link and remembered device. A password reset already does this.
- `--yes` skips the confirmation; any change needs it when stdin is not a terminal.
- **Outside a terminal without enough flags** it refuses (exit 2) and lists the flags it needs. It never falls back to a visible prompt and never guesses an account.
- `--json` prints the same data as the listing, JSON-escaped, never a secret.

#### 5.4 Who counts as an admin

- **Platform admins:** users holding the global role `admin` (auth's `PLATFORM_ADMIN_ROLE`, the role the first-admin seeder gives). Listed by default.
- **Team owners** (teams on): `--team <slug|id>` lists the holders of the reserved team role `owner` there. A team owner is never a platform admin; recover never turns one into the other.
- `--create-admin` creates an account with the global role `admin` only, email marked verified (the operator vouches for it). Interactively the email is asked twice; a password is required in the same run. An email that already has an account is refused (`email_unavailable`), never promoted. With `teams.personal`, the new admin also gets a personal team as its `owner`, like any new account.

#### 5.5 What it prints, and never prints

- Counts and ids: "ada@acme.test: password set; 3 sessions and 2 API tokens revoked; two-factor and 1 passkey removed".
- Never a password, token, TOTP secret, recovery code or hash, and it never asks for something it doesn't need.
- The sign-in page hint (§3.3) appears only with `APP_ENV=local`; the installer prints the command at the end.

#### 5.6 Audit record

Every change writes one record through the framework's log pipeline (ADR-0022, `@strutvane/framework/log`, redaction always on), to two places: the app's default channel at `warning` level, and a dedicated `storage/logs/auth_audit.log` (channel names allow letters, digits and `_` only) channel built with `Log.build` that keeps every record whatever `LOG_LEVEL` says. Where an `AuditSink` is bound (integration map §3), the record goes there too. The engine's own events are emitted as well (`password.changed` with `via: 'system'`, `session.revoked`, `token.revoked`, `two-factor.disabled`, `passkey.removed`), and the account owner is mailed what was removed when a mailer is configured. For that, a run that may change something boots the app for its mailer and event bus, through the same helper the app's provider uses to build the engine (`identity/app-ports.ts`), so terminal and browser changes mail and publish the same way. Boot is best effort: when the app has no mailer or does not boot, the change still goes ahead and the command says the owner was not mailed, and why.

The command refuses to run as root unless `--allow-root`: files it creates (the audit log, SQLite journal files) would belong to root, and an app running as another user could no longer write them. `--password-stdin` waits at most 30 seconds for its line.

```json
{ "message": "auth.recover", "event": "auth.recover", "action": "reset-password",
  "userId": "42", "changes": { "password": true, "sessions": 3, "tokens": 2, "twoFactor": false, "passkeys": 0 },
  "operator": { "osUser": "deploy", "sudoUser": null, "host": "app-1" }, "via": "cli" }
```

`osUser` comes from `os.userInfo()` (not the environment), plus `SUDO_USER` when set. No email address, secret or password-related value is in it. If the record can't be written, the command says so and exits non-zero after the change (the change is not rolled back: locking someone out because a disk was full is worse), so the operator knows the record is missing.

#### 5.7 No duplicated logic

| Action | Reuses |
|---|---|
| reset a password | `SystemService.setPassword` (password rules, revoke, write, lockout lifted, owner mailed), the path of `auth:user:password` |
| create an admin | `IdentityAdmin.createUser({ roles: ['admin'], verified: true })`, the path of `auth:user:create` |
| reset 2FA and passkeys | new `SystemService.resetSecondFactors(userId)`, built on the shared `removeCredentials(…, { secondFactors: true })` (`core/credentials.ts`, the one helper every recovery path uses) |
| sign out everywhere | new `SystemService.signOutEverywhere(userId)`, built on `removeCredentials(…, { secondFactors: false })` |
| list admins / owners | new store method `listUsersWithRole(role)` (global roles), with store-contract tests on memory, SQLite, PostgreSQL and MySQL/MariaDB; team owners from the existing `listMembers` |
| hidden prompt, `--password-env` | `hidden-prompt.ts` and one password-source helper extracted from the two existing commands |
| printing stored values | the `printable` sanitiser of `auth:token:list` |
| messages | the `command-messages.ts` catalog (RFC-0003) |

#### 5.8 Credentials epoch

Deleting sessions and tokens cannot reach a credential that a request already running writes after the delete (a sign-in that checked the old password, a token minted from a session being revoked). So every revocation (`removeCredentials`: password change and reset, `resetSecondFactors`, `signOutEverywhere`) ends by raising a per-user counter, `users.credentials_epoch`. Each session and personal access token stores the epoch it was issued under and is valid only while it equals the user's current one; sessions are checked on every request, tokens on every authentication.

- The order is: revoke, write the new password state, then bump. A credential issued under the old state carries the old epoch, whenever its row is written.
- A session's epoch is the one of the user row its sign-in decided on (never a fresh read); a token minted from a session takes the session's epoch; the session that made a settings password change is re-stamped and keeps working.
- Store contract (additive): optional `credentialsEpoch` on user, session and token records, optional `AuthStore.bumpCredentialsEpoch(userId)`. A store or database without them skips the check, and revocation works by deleting, as before. Shipped as a new auth migration adding `credentials_epoch` (bigint, default 0) to `users`, `auth_sessions` and `personal_access_tokens`.

Recovery operations on one account run in order password → second factors → sign-out, each under the per-user lock the engine uses for "keep a way to sign in" (auth#35), so concurrent sign-ins and passkey changes can't interleave with them. `auth:user:password` and `auth:user:create` stay, unchanged in behaviour.

### 6. Add-ons

- **`@strutvane/social-login`** (exists, Socialite-like): sign-in with GitHub, Google, Microsoft and others. Works with `headless`, `basic` and `full` (installer question 7). Linked social accounts become a counted way in (RFC-0025), so `auth:kit:apply` and `auth:recover` include them in the "no way in" rule once that RFC lands.
- **`@strutvane/oauth-server`** (future, Passport-like): a full OAuth 2.1 / OpenID Connect provider, so other apps sign in **with** yours (authorization code + PKCE, client credentials, refresh tokens, consent screen, client management, JWKS, introspection, revocation). Scope only here: a separate add-on on top of `api`, `headless` or `full` (installer question 9 `--api oauth`). It needs its own RFC (threat model, grant types, key rotation, the `oauthClient` records already in `wildcardExclude`); nothing in this RFC depends on it.

## Integration map changes (docs/17)

- §2 mechanism 6: add `GET {auth}/features` (auth → ui, public booleans).
- §3 `PermissionProvider` row: "If no package provides it" becomes §4's table (local requests only in `local`; manifest 404 with `publicApi`).
- §6: `install:auth` gains `--kit`; §6.1: `auth:kit`, `auth:kit:apply` and `auth:recover` are contributed `commands`.
- §7: the "framework only" and "framework + ui" rows point to §4.

## Security considerations

- Kits only choose flags; each flag keeps its tests, including "a disabled feature has no routes".
- Credential changes are enforced where the data is (§2.2): boot refuses until applied; no account left with no way in; no tenancy widening; no revivable tokens or second factors; surface-widening flags need confirmation.
- Without auth, only local requests are allowed, with proxy, Host and origin checks; nothing outside `local` serves the admin's data.
- `auth:recover`: terminal-only trust boundary, secrets never in argv or output, stored values sanitised, the database named before confirming, per-user locking, an audit record that `LOG_LEVEL` can't drop, root refused by default, the owner mailed through the app's mailer.
- Revocation is backed by the credentials epoch (§5.8), checked on every request.
- `{auth}/features` is the same for every caller and says nothing the sign-in page doesn't.

## Alternatives considered

- **One package per kit** (Laravel's model): duplicated flows and security fixes. Rejected: presets give the same choice with one engine.
- **`auth:kit` changing credentials only in the database it runs against**: the change reaches production through a deploy without the checks. Rejected for apply-per-environment (§2.2).
- **Recovery over HTTP** (a recovery-code page): a remote surface for the most privileged action. Rejected: the terminal is the boundary.
- **Admin without auth behind an `unsafe_` flag in production**: rejected; an admin without accounts is open to anyone who finds the URL.
- **ui reading `config/auth.ts` at build time**: couples a browser bundle to server config and goes stale on `auth:kit`. Rejected for the HTTP endpoint.

## Rollout

1. auth: `auth:recover`, `SystemService.resetSecondFactors` / `signOutEverywhere`, store `listUsersWithRole`, the shared password-source helper (first PR).
2. framework: the local-request rule (§4), the devkit object-key editor for `auth:kit`.
3. auth: `features.browserSessions`, `GET {auth}/features`, the applied-flags table and boot check, `auth:kit`, `auth:kit:apply`, `install:auth --kit`.
4. skeleton + create-strutvane: `authKits` data, the kit question and `--auth-kit`, the end-of-install hint.
5. ui: auth detection from `{auth}/features`, the local-only recovery hint.
6. Docs: an "Auth kits" page comparing kits with Laravel's packages, a "Locked out?" page; docs/07 §2.4 drops the `AUTH_*` feature keys (decision #26).

## Open questions

**Answered on acceptance (2026-12-28):** the proposed answer to each question below is adopted. (1) `basic` keeps sign-up **off** by default. (2) `api` has no email-link sign-in, only passwords. (3) `auth:recover` does **not** need `--force` in production. (4) `--create-admin` notifies the existing admins by mail when a mailer is configured.


1. Registration: should `basic` default sign-up to **on**, as Breeze does, or keep the B2B default **off** (proposed)?
2. Should `api` offer email-link sign-in for SPAs (proposed: no, password only)?
3. Should `auth:recover` refuse in `APP_ENV=production` unless `--force`, like destructive framework commands (`guardDestructive`)? Proposed: no. Recovery is most needed in production, and the terminal is the boundary; the confirmation that names the database, and the audit record, are the guard.
4. Should `--create-admin` also notify the existing admins by mail (proposed: yes, when a mailer is configured)?

## Implementation notes (2026-12-28)

These are the places where the first implementation differs from the text above. Each has a reason; the code and its docs are the reference.

1. **Installer flag `--auth-kit`, not `--auth`** (create-strutvane#34). `npm create` passes `--auth` to npm itself unless it comes after `--`. `--auth <kit>` still works after `--` or with `npx`, and prints a notice about the new name.
2. **§3.1: `none` together with the admin UI is refused at install,** instead of allowed after a confirmation. The UI can't detect auth yet (rollout step 5), and the framework's local-request rule (framework#73) isn't released yet. This can be relaxed once both ship.
3. **§3.2: `install:auth` doesn't yet register `config/auth.ts` in `config/index.ts`.** A `none` app's README tells the developer to add it. Auth should do this itself; that is a follow-up.
4. **The `full` preset turns on passkeys and browser sessions,** matching auth's own `full` preset. This changes the earlier default, and passkeys need auth 0.5.7 or later.
5. **`auth:recover` isn't printed by the installer** until it's published, because the installer's printed-commands test refuses commands that don't exist yet.
6. **§4: the local-only rule applies to `APP_ENV` `local` and `testing`.** `development` isn't a valid `APP_ENV`. In production, an app that serves the admin UI with no permission provider refuses to start (`admin_requires_auth`), with no override.
7. **Hardening added during review (auth#44):**
   - every auth command that opens the database refuses to run as root, unless explicitly allowed;
   - `--password-env` refuses a variable whose name is also defined in a `.env*` file;
   - a second-factor enrollment that races a recovery is taken back, and only a passkey undo signs the account out again.

