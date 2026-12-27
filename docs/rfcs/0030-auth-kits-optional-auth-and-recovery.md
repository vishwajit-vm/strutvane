# RFC-0030: Auth kits, optional auth and account recovery

- Status: Draft
- Created: 2026-12-27
- Affects: `@strutvane/auth`, `create-strutvane` (+ skeleton), `@strutvane/framework` (admin guard), `@strutvane/ui` (feature discovery); hub docs 05, 07, 12, 17
- Asked for by: the project lead, 27 Dec 2026 ("don't make auth compulsory", "easy to recover admin credentials", "every kind of auth Laravel offers, chosen per need")

## Summary

1. **Auth kits.** The installer asks one question, *which auth kit?*: `none`, `api`, `headless`, `basic` or `full` (default). A kit is only a **preset of auth's existing feature flags** plus a choice of screens in `@strutvane/ui`. There is one auth engine and one set of screens; no kit has its own code.
2. **Switching kits** later is one idempotent command, `node strut auth:kit <kit>`. A downgrade is fail-closed: it shows what changes, refuses anything that would silently weaken security or hide data, and never deletes user data.
3. **No auth at all** (`none`) is a first-class choice. `node strut install:auth [--kit <kit>]` adds it later, idempotently.
4. **Admin screens are never served without sign-in in production.** The framework owns that guard.
5. **Account recovery:** `node strut auth:recover`, an interactive (and scriptable) way for whoever holds the server's terminal to get back into an app: list admins, reset a password, create an admin, reset second factors, sign a user out everywhere. Each run writes an audit record.
6. Add-ons: `@strutvane/social-login` (exists) and a future `@strutvane/oauth-server` (its own RFC).

## Motivation

- Auth is compulsory today in practice: the installer's auth question (`email` / `magic-link` / `none`) only picks the sign-in method, then asks feature questions one by one. People building an API, a worker or an internal tool want the framework without accounts. People building a SPA want tokens only. People with their own frontend want routes without screens.
- Laravel solves this with several packages (Breeze, Jetstream, Sanctum, Fortify, Passport, Socialite). Strutvane has one engine whose features already switch off cleanly (a disabled feature has no routes; `test/features.test.ts`). We can offer the same range with **presets**, not packages, so there is one code path to secure and test.
- Losing the only admin password is the most common way to get locked out of a self-hosted app. `auth:user:password` exists (0.5.x), but you need to know it, know the email, and it can't reset a lost authenticator. Laravel answers this with `php artisan tinker`; we want a guided, audited command instead.

## Design

### 1. Kits

| Kit | Laravel analogue | What you get | Screens (`@strutvane/ui`) |
|---|---|---|---|
| `none` | — (plain framework) | Framework only: API, queues, database, mail, scheduler. No accounts, no auth routes, no admin screens outside local development (§4) | none |
| `api` | Sanctum | Personal access tokens (`Authorization: Bearer`) and SPA cookie sessions (sign-in, sign-out, CSRF) for your own frontend or mobile app | none |
| `headless` | Fortify | Every auth backend route of `full`, no screens. For custom frontends | none |
| `basic` | Breeze | Sign-in, sign-out, password reset, email verification, optional sign-up, profile | sign-in, forgot/reset, verify email, profile |
| `full` (default) | Jetstream | `basic` plus two-factor (TOTP + recovery codes), passkeys, API tokens, browser sessions, password confirmation, teams (when the teams question says yes) | all auth screens |

Rules:

- **One engine, presets only.** A kit resolves to a `features` block in `config/auth.ts` (the file the installer already writes) and nothing else on the auth side. Auth never reads the kit name to make a security decision; it reads the flags, exactly as today. The kit name is written as a comment and in `strutvane.json`'s answers only so `auth:kit` can say what you started from.
- **Screens stay in ui.** ui decides which screens exist from what auth reports (§3.3), so `headless` and `api` simply report "no screens wanted" and switching kits never edits ui files.
- **The sign-in method stays a separate question** (password, email link, or both: today's `email` / `magic-link`), asked for `headless`, `basic` and `full`. `api` is password only (a SPA signs in with a password, Sanctum-style).
- **Custom.** "Custom" in the installer starts from a kit and lets you toggle each flag (today's question flow). The result is still just flags.
- **Registration stays off by default** in every kit (review F-02: B2B apps are invite-only). Kits that include sign-up ask "Allow public sign-up?" defaulting to No. *(Open question 1.)*

#### 1.1 Kit → feature flags

Flags are auth's existing `features` keys (`src/engine/config.ts` `AuthFeatures`, resolved by `src/identity/engine-config.ts` `resolveFeatures`; everything except `password` and `passwordConfirmation` defaults to off).

| Flag | `none` | `api` | `headless` | `basic` | `full` |
|---|---|---|---|---|---|
| auth installed | no | yes | yes | yes | yes |
| `password` | — | on | on¹ | on¹ | on¹ |
| `emailLink` | — | off | method¹ | method¹ | method¹ |
| `passwordReset` | — | follows `password` (cannot be off on its own, #25) | follows | follows | follows |
| `registration` | — | off | asked (default off) | asked (default off) | asked (default off) |
| `emailVerification` | — | off | on | on | on |
| `passwordConfirmation` | — | on | on | on | on |
| `twoFactor` | — | off | on | off | on |
| `passkeys` | — | off | on² | off | on² |
| `apiTokens` | — | on | on | off | on |
| `browserSessions` (new, §1.2) | — | off | on | off | on |
| `teams` | — | off | asked | off | asked (teams question) |
| `impersonation` | — | off | off | off | off (Custom only) |

¹ From the sign-in method question: password, email link or both. ² Needs `passkeys.rpId` / `origins`; the installer derives them from `APP_URL` as today.

#### 1.2 What can't be switched off cleanly today (checked in auth `main` 077a441)

| Feature | Today | Needed |
|---|---|---|
| Browser sessions (`GET /user/sessions`, `DELETE /user/sessions/:handle`, `DELETE /user/other-sessions`) | Routes have no `feature`; always on wherever cookie sessions exist | New flag `features.browserSessions` (default **on**, so existing apps are unchanged); off removes the three routes (404 like any disabled feature). Kits `api` and `basic` set it off. |
| Cookie sessions themselves | Always on once auth is installed | Nothing: every kit except `none` needs them (`api` for the SPA). A tokens-only API simply never calls sign-in. |
| `passwordReset` | Follows `password` (#25) | Nothing: deliberate. |
| `twoFactor` off with enrolled users | Sign-in skips the second factor for users who enrolled (`core/sign-in.ts`) | `auth:kit` treats this as a security downgrade (§2.2). The engine is not changed. |
| `apiTokens` off with live tokens | Bearer tokens stop authenticating, rows stay, and turning the flag back on revives them | `auth:kit` revokes them on a confirmed downgrade (§2.2). |
| `teams` off with teams in the database | Tenancy off means team rows lose tenant scoping | `auth:kit` refuses (§2.2). |
| Deprecated Better Auth adapter | Kits other than `full`/`basic` are untested there | `auth:kit` refuses with `identity: 'better-auth'` and points to the native engine (ADR-0023). |

### 2. Switching kits: `node strut auth:kit <kit>`

```text
node strut auth:kit full              # upgrade
node strut auth:kit basic --pretend   # show what would change, change nothing
node strut auth:kit basic --confirm   # non-interactive downgrade, after reading --pretend
```

- **What it edits:** only the keys of the `features` object in `config/auth.ts`, through the framework's source patcher (the one `install:auth` uses for `bootstrap/providers.ts`). Every other line of the file, and every other file, stays. If the file no longer has a patchable `features` object, it prints the exact block to paste and exits 3, like `install:auth`'s manual provider step.
- **Idempotent:** asking for the kit the flags already match changes nothing and exits 0. Flags a developer customised away from the kit are listed and left as they are unless `--reset-custom` is given.
- **Upgrade** (a flag goes on): writes the flag, copies any missing migrations (`copyAuthMigrations`, idempotent), and prints the follow-up (`node strut migrate`; for passkeys, check `passkeys.rpId`).
- **`none`** is not a kit you switch to with `auth:kit`: removing auth is `node strut remove auth` (integration map §6), which keeps every table and file you edited.

#### 2.1 Order of work, and why

1. Load the project and the database; compute the **impact** of every flag that goes off (counts only, never emails or secrets).
2. Print the plan. Stop here with `--pretend`.
3. A downgrade needs a typed confirmation in a terminal, or `--confirm` outside one. Without either it exits 3 and changes nothing.
4. Revoke what §2.2 says, **then** write the flags (fail closed: a failure part-way leaves fewer live credentials, never a flag off with live credentials still usable on re-upgrade).
5. Write one audit record (§5.6).

#### 2.2 Downgrade rules (never delete user data silently)

| Flag goes off | Impact shown | What happens on confirm |
|---|---|---|
| `teams` | number of teams and members | **Refused, always** (exit 3, no `--confirm` override). Turning tenancy off would widen what every role sees. Move or delete the team data yourself first; the message says how. |
| `twoFactor` | users with a confirmed authenticator | They will sign in with a password only. Secrets and recovery codes are **kept** (so a later upgrade restores the second factor); the plan says so in plain words. |
| `passkeys` | users with passkeys; users whose **only** way in is a passkey | Refused while any user would be left with no way in (the engine's own sign-in-method rule, `core/sign-in-methods.ts`); the message lists the count and says `node strut auth:recover` can give each a password. Otherwise passkeys are kept, unused. |
| `emailLink` (password stays) | users with no password | Same "no way in" refusal as passkeys. |
| `password` | users with no other way in | Same refusal. |
| `apiTokens` | live tokens | Tokens are **revoked** (credentials, not user data: left in place they would come back to life on re-upgrade). `token.revoked` is emitted for each. |
| `browserSessions`, `registration`, `emailVerification`, `impersonation`, `passwordConfirmation` | — | Flag off; nothing stored changes. Running impersonations end at their time box. |

Never touched by any downgrade: `users` rows, roles, team rows, memberships, the app's own tables.

### 3. Optional auth at install

#### 3.1 The installer

- New question **"Auth kit"** (`none` / `api` / `headless` / `basic` / `full`, default `full`), replacing today's first auth question. The sign-in method, sign-up and teams questions follow only where the table in §1.1 says "asked". "Custom" opens today's per-feature questions.
- Non-interactive: `--auth-kit <kit>`. Today's `--auth none|email|magic-link` keeps working: `none` → kit `none`; `email` / `magic-link` → kit `full` with that sign-in method. The skeleton's `auth` answer gains a `kit` sibling; `@strut:if auth not none` blocks stay valid.
- With `none`, the installer writes no `config/auth.ts`, no auth provider, no auth migrations, no first-admin seeder, and no `ADMIN_*` keys. If the UI starter is `admin`, it asks to confirm "admin screens without sign-in work only on your own machine in development (§4)", default yes; `blank` and `none` need no confirmation.
- At the end, every kit except `none` prints: `Locked out later? Run: node strut auth:recover` (§5.5).

#### 3.2 Adding auth later: `node strut install:auth [--kit <kit>]`

Today's command (registers the provider, copies migrations, writes `config/auth.ts` when missing) gains `--kit` (default `full`), used only when it **creates** `config/auth.ts`. Every step stays idempotent:

| Step | Already there | Missing |
|---|---|---|
| `config/auth.ts` | left as is (use `auth:kit` to change the kit) | written from the kit |
| provider in `bootstrap/providers.ts` | unchanged | added, or the manual lines printed (exit 3) |
| migrations | left as is | copied; `node strut migrate` applies them |
| `.env` / `.env.example` auth keys | left as is | appended (never a secret value in `.env.example`) |
| first admin | — | **not** created silently: it prints `node strut auth:recover --create-admin --email you@example.com` |

Install order stays irrelevant (integration map §6): ui installed before or after auth discovers auth at runtime (§3.3).

#### 3.3 How ui learns the kit (no file edits on switch)

Auth adds one public, read-only endpoint, `GET {auth}/features` (integration map mechanism 6, HTTP):

```json
{ "screens": true, "password": true, "emailLink": false, "registration": false,
  "emailVerification": true, "passwordReset": true, "twoFactor": true, "passkeys": true,
  "apiTokens": true, "browserSessions": true, "teams": false, "recoveryHint": null }
```

- Booleans only, the same for every caller, cacheable; nothing an unauthenticated visitor couldn't learn by probing the routes (each disabled route already answers 404).
- `screens` is `false` for `api` and `headless` (a `features.screens: false` flag the kit writes; auth serves no HTML either way, the flag only tells ui).
- `@strutvane/ui` reads it once at start. Its existing props (`auth`, `passwordReset`, `tenancy`, `impersonation`) become overrides; `auth` defaults to "detect": a 404 from `{auth}/features` means no auth, so no sign-in screen. Older auth versions without the endpoint: ui keeps today's prop defaults.
- `recoveryHint` is `"node strut auth:recover"` only when `APP_ENV` is `local` or `development`; `null` in every other environment, decided on the server. ui shows it as a small hint under the sign-in form.

### 4. The admin guard (no sign-in, no admin outside development)

**Fixed rule:** with `APP_ENV=production` the admin screens are never served to someone who has not signed in. Without auth, the admin exists only in local development on the loopback interface, or not at all.

**Where it lives: the framework.** The framework is the only party that serves the built UI (`dist/web`, `node strut start`), mounts Vite (`node strut dev`), answers the manifest and resolves `PermissionProviderToken`. ui runs in the browser, so it can hide things but can't enforce anything (security model §1.4, "the server is the authority").

| No `PermissionProviderToken` bound, and… | Framework behaviour |
|---|---|
| `APP_ENV=local` / `development`, client on loopback | Admin UI and manifest served, every request allowed (today's allow-all), with the loud boot warning |
| `APP_ENV=local` / `development`, client not on loopback (`clientAddress` from the socket; `X-Forwarded-For` only behind `trustProxy`) | Admin UI and manifest answer 404 (fail closed; also when the address is unknown) |
| any other `APP_ENV` (staging, production, unset = production) and a UI build is configured to be served | **Boot refuses**: `admin_requires_auth`, "Install sign-in (`node strut install:auth`) or stop serving the admin (remove `dist/web` / set `ui.serve: false`)". There is **no** `unsafe_` override for the admin. |
| any other `APP_ENV`, API only | Today's rule: boot refuses unless `publicApi: true` (integration map §3) |

With auth bound, nothing changes: the SPA shell is static, every API call and the manifest are authorised per actor (deny by default), and ui shows sign-in to anyone without a session.

### 5. Account recovery: `node strut auth:recover`

#### 5.1 Trust boundary

The command runs **only from a terminal on the server**, as a user who can read `.env` (and therefore `APP_KEY` and the database password) and run code next to the database. That person can already do anything to the app, as with Laravel's `php artisan tinker`. The command adds no new power; it makes the safe way the easy way, and records it. So: no sign-in, no current password, no rate limit (no remote client is involved). It is never exposed over HTTP, never runs from a queue or the scheduler, and it is not a route.

What it protects against is **accidents and leaks**, not the operator: secrets never in argv, shell history, process listings, terminal scroll-back or logs; a confirmation before anything destructive; an audit record of every change.

#### 5.2 Interactive flow

```text
$ node strut auth:recover
Admins (global role "admin"):
  1  ada@acme.test     last sign-in 2026-12-20  2FA on   passkeys 1
  2  ops@acme.test     never signed in          2FA off  passkeys 0
What do you want to do?
  › Reset a password
    Create an admin
    Reset two-factor and passkeys (they enroll again)
    Sign a user out everywhere (sessions and API tokens)
```

Each action asks for the account (from the list, or another email), shows exactly what will change, asks to confirm, does it, and prints a summary of counts. The new password is asked twice through the hidden prompt (`hidden-prompt.ts`).

#### 5.3 Non-interactive flags

```text
node strut auth:recover --list [--team acme] [--json]
node strut auth:recover --email ada@acme.test --password-stdin < secret.txt
node strut auth:recover --email ada@acme.test --password-env NEW_PASSWORD
node strut auth:recover --email ada@acme.test --reset-2fa --sign-out
node strut auth:recover --create-admin --email new@acme.test --password-env NEW_PASSWORD
```

- `--password-stdin` (one line read from stdin) or `--password-env <NAME>` (the **name** of a variable). Never `--password <value>`: argv is visible in process listings and shell history.
- `--reset-2fa` removes TOTP, recovery codes **and** passkeys. On an account whose only way in was a passkey, a new password is then required in the same run (otherwise exit 3, nothing changed): recovery never leaves an account with no way in.
- `--sign-out` revokes every session (remembered ones too), personal access token, outstanding reset/email link and remembered device. A password reset already does this.
- `--yes` skips the confirmation; required together with any change when stdin is not a terminal.
- **Outside a TTY without enough flags** it refuses (exit 2) and prints the flags it needs. It never falls back to a visible prompt, never guesses an account.

#### 5.4 Who counts as an admin

- **Platform admins:** users holding the global role `admin` (`PLATFORM_ADMIN_ROLE`, the role the first-admin seeder gives). Listed by default.
- **Team owners** (teams on): `--team <slug|id>` lists the holders of the reserved tenant role `owner` in that team. A team owner is never a platform admin; recover never turns one into the other.
- `--create-admin` creates an account with the global role `admin` only (never a tenant role), email marked verified (the operator vouches for it).

#### 5.5 What it prints, and never prints

- It prints counts and ids: "ada@acme.test: password set; 3 sessions and 2 API tokens revoked; two-factor and 1 passkey removed".
- It never prints a password, a token, a TOTP secret, a recovery code or a hash, and it never asks for something it doesn't need.
- The sign-in page hint (§3.3) appears only when `APP_ENV` is `local` or `development`. The installer prints the command at the end of `npm create strutvane` (all kits except `none`).

#### 5.6 Audit record

Every change writes one record through the framework's log pipeline (ADR-0022; `@strutvane/framework/log`, the app's `config/logging.ts` channels, redaction always on), at `notice` level, plus the engine's own events where they exist (`password.changed` with `via: 'system'`, `session.revoked`, `token.revoked`, `two-factor.disabled`, `passkey.removed`):

```json
{ "message": "auth.recover", "event": "auth.recover", "action": "reset-password",
  "userId": "42", "changes": { "password": true, "sessions": 3, "tokens": 2, "twoFactor": false, "passkeys": 0 },
  "operator": { "osUser": "deploy", "host": "app-1" }, "via": "cli" }
```

No email address, secret or password-related value is in it. If writing the record fails, the command says so and exits non-zero after the change (the change is not rolled back: locking someone out because a log file was full is worse), so the operator knows the record is missing.

#### 5.7 No duplicated logic

`auth:recover` composes existing pieces; it adds no second implementation of any of them:

| Action | Reuses |
|---|---|
| reset a password | `IdentityAdmin.setPassword` → `SystemService.setPassword` (password rules, revoke-then-write, lockout lifted, owner mailed) — the same path as `auth:user:password` |
| create an admin | `IdentityAdmin.createUser({ roles: ['admin'], verified: true })` — the same path as `auth:user:create` |
| reset 2FA and passkeys | new `SystemService.resetSecondFactors(userId)` → the shared `removeCredentials(…, { secondFactors: true })` (`core/credentials.ts`, the one helper every recovery path already uses) |
| sign out everywhere | new `SystemService.signOutEverywhere(userId)` → `removeCredentials(…, { secondFactors: false })` |
| hidden prompt, `--password-env` | `hidden-prompt.ts`, the shared password-source helper extracted from the two existing commands |
| messages | `command-messages.ts` catalog (RFC-0003) |

`auth:user:password` and `auth:user:create` stay, unchanged in behaviour.

### 6. Add-ons

- **`@strutvane/social-login`** (exists; Socialite-like): sign-in with GitHub, Google, Microsoft and others. Works with every kit except `none` and `api`. Linking a social account becomes a counted way in (RFC-0025), so `auth:kit` and `auth:recover` include it in the "no way in" rule once that RFC lands.
- **`@strutvane/oauth-server`** (future; Passport-like): a full OAuth 2.1 / OpenID Connect provider, so other apps sign in **with** yours (authorization code + PKCE, client credentials, refresh tokens, consent screen, client management, JWKS, introspection, revocation). Scope only here: it is a separate add-on on top of any kit except `none`, it needs its own RFC (threat model, grant types, key rotation, the `oauthClient` records already in `wildcardExclude`), and nothing in this RFC depends on it.

## Integration map changes (docs/17)

- §2 mechanism 6: add `GET {auth}/features` (auth → ui, public booleans).
- §6: `install:auth` gains `--kit`; auth + ui needs no generated screens anymore (ui discovers them).
- §7 scenarios: "framework only" and "framework + ui" rows reference §4's admin guard (`admin_requires_auth`).
- §6.1: `auth:kit` and `auth:recover` are contributed `commands`.

## Security considerations

- Kits only choose flags; every flag keeps its existing tests, including "a disabled feature has no routes".
- Downgrades are fail-closed (§2.2): no silent second-factor loss without a typed confirmation, no account left with no way in, no tenancy widening, no revivable tokens.
- The admin guard fails closed on an unknown client address and has no override in production.
- `auth:recover`: terminal-only trust boundary (§5.1), secrets never in argv or output, confirmation before change, audit record after.
- `{auth}/features` exposes nothing a probe of the routes wouldn't, and never depends on the caller.

## Alternatives considered

- **One package per kit** (Laravel's model): duplicated flows, duplicated security fixes. Rejected; presets give the same choice with one engine.
- **Recovery over HTTP** (a "recovery code" page): another remote attack surface for the most privileged action. Rejected; the terminal is the boundary.
- **Admin served without auth behind an `unsafe_` flag in production**: rejected; an admin without accounts is always reachable by anyone who finds the URL.
- **ui reading `config/auth.ts` at build time**: couples a browser bundle to server config and breaks on `auth:kit` until rebuilt. Rejected for the HTTP endpoint.

## Rollout

1. auth (this RFC's PR): `auth:recover`, `SystemService.resetSecondFactors` / `signOutEverywhere`, the shared password-source helper.
2. auth: `features.browserSessions`, `features.screens`, `GET {auth}/features`, `auth:kit`, `install:auth --kit`.
3. create-strutvane + skeleton: the kit question, `--auth-kit`, the end-of-install hint.
4. framework: `admin_requires_auth` and the loopback rule.
5. ui: feature discovery, the dev-only recovery hint.
6. Docs site: an "Auth kits" page comparing kits with Laravel's packages, and a "Locked out?" page.

## Open questions

1. Registration: should `basic` default sign-up to **on**, as Breeze does, or keep the B2B default **off** (proposed)?
2. Should `api` offer an email-link sign-in for SPAs (proposed: no, password only)?
3. Should `auth:recover` refuse to run when `APP_ENV=production` unless `--force` is given, like destructive framework commands (`guardDestructive`)? Proposed: no — recovery is most needed in production, and the terminal is the boundary; the confirmation and the audit record are the guard.
