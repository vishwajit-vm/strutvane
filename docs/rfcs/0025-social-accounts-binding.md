# RFC-0025: Social accounts binding: `SocialAccounts` in the framework, bound by `@strutvane/auth`

- **Status:** Draft
- **Created:** 2026-12-15
- **Affects:** `@strutvane/framework` (a new contract in `/contracts` and a new token in `/core`), `@strutvane/auth` (binds the token, owns a new table, and accepts a `social` first factor), `@strutvane/social-login` (imports the contract instead of defining it, and gains unlinking), the skeleton and create-strutvane (end-to-end tests only)
- **Amends:** [RFC-0001](0001-contracts-v0.md) (one more contract, additive) and the [integration map](../17-integration-map.md) §3 (a token row) and §5 (event rows)
- **Source:** acceptance run 2026-12-13 (Docker), defect **D-12** (`packages/_work/_acceptance/ACCEPTANCE-2026-12-13-docker.md`, local). The boot log said "nothing is bound to SocialAccountsToken, so every sign-in will fail". The design outline is in social-login `NEXT.md` ("Design outline: `SocialAccounts` in the framework, bound by auth"), branch `fix/acceptance-1214`.

## Summary

`@strutvane/social-login` proves who someone is at Google, Microsoft, GitHub or Apple. Two questions belong to the app's identity system:

- which user of this app that person is;
- how a session is started for them.

Today social-login asks these through its own `SocialAccounts` contract and `SocialAccountsToken`, both defined inside social-login. `@strutvane/auth` cannot provide them, because add-ons never import each other (integration map §1). As a result, an app with both packages has no supported way to connect them. The README tells people not to combine the two.

This RFC changes that in three ways:

1. **The contract moves into `@strutvane/framework/contracts`** and the token into `@strutvane/framework/core`. It grows the parts that are still missing: unlinking, listing a user's identities, a contract version, and explicit outcomes for account creation.
2. **`@strutvane/auth` binds the token.** It stores linked identities in its own table (`auth_social_identities`, shipped as an auth migration). It finishes every social sign-in through the same `completeFirstFactor` step that password, email-link and passkey sign-ins use. So a second factor, lockouts, disabled users, session rotation and audit events all apply to social sign-in, and nothing in it is copied.
3. **social-login keeps the account rules and asks the questions through the token.** The account rules are: never auto-link, verified email only, recent re-authentication to link, and the identity is keyed by the provider's subject, never by email. It never touches auth's tables, sessions or code.

Once both are installed, `--social github` works out of the box. Nobody writes glue code.

## Motivation

- **D-12:** `npm create strutvane --social github` gives an app where every social sign-in fails closed with `social_accounts_unavailable` (503). It fails closed, which is the safe direction, but the feature is unusable.
- **The workaround is unsafe.** A hand-written adapter over auth's tables would start sessions outside auth. That skips its second factor, its lockouts, its session rotation and its audit events. That is why social-login's README forbids combining the two today.
- **Laravel parity.** Socialite plus Fortify/Breeze is the common Laravel setup. Our equivalent should be two installs and zero glue code.

## Design

### 1. The contract (`@strutvane/framework/contracts`, new file `social-accounts.ts`)

Types only, with zero runtime code (contracts rule). Names carry a `Social` prefix, because `CurrentUser` or `LinkResult` on their own would be ambiguous in a shared namespace.

```ts
/** A provider identity: the provider's name and its stable id for the person. Never an email. */
export interface SocialIdentity {
  /** The provider name as social-login configures it: `google`, `microsoft`, `github`, `apple`, … (≤ 32 chars). */
  readonly provider: string
  /** The provider's stable subject (`sub`, GitHub's numeric id, Microsoft's `tid`+`oid` pair as the driver defines it). ≤ 255 chars. */
  readonly subject: string
}

export interface SocialUserRef { readonly id: string }

/** The user signed in on this request. `null` for guests, pending 2FA sign-ins AND impersonation. */
export interface SocialCurrentUser {
  readonly id: string
  /** When this user last proved who they are (sign-in, password or passkey confirmation), epoch ms. */
  readonly authenticatedAt: number
}

export interface SocialSignInOutcome {
  /** Headers for the redirect (normally the new session's `Set-Cookie`). */
  readonly headers?: Headers
  /** A path on this app to go to instead of the return URL (the 2FA challenge, "verify your email"). */
  readonly redirectTo?: string
}

export type SocialCreateResult =
  | { readonly status: 'created'; readonly user: SocialUserRef }
  | { readonly status: 'email_taken' }          // a concurrent sign-up won: refuse, never link
  | { readonly status: 'registration_closed' }  // the identity system does not allow sign-ups

export type SocialLinkResult = 'linked' | 'already_linked' | 'conflict'
export type SocialUnlinkResult = 'unlinked' | 'not_linked' | 'last_sign_in_method'

export interface SocialLinkedIdentity extends SocialIdentity {
  /** The email the provider reported when the link was made: display only, never used for lookups. */
  readonly email: string | null
  readonly linkedAt: number
  readonly lastUsedAt: number | null
}

/**
 * What social sign-in asks the identity system. Every method must be safe to call concurrently;
 * createUser, link and unlink must be atomic (unique constraints, not read-then-write).
 */
export interface SocialAccounts {
  /** Contract version. social-login refuses a binding whose version it does not know (fail closed). */
  readonly version: 1
  findByIdentity(identity: SocialIdentity): Promise<SocialUserRef | undefined>
  /** Exact match on the identity system's canonical email form (trim, NFC, lower case). */
  findByEmail(email: string): Promise<SocialUserRef | undefined>
  currentUser(request: Request): Promise<SocialCurrentUser | null>
  createUser(input: { readonly email: string; readonly name: string; readonly emailVerified: true }): Promise<SocialCreateResult>
  link(input: SocialIdentity & { readonly userId: string; readonly email: string | null }): Promise<SocialLinkResult>
  unlink(input: SocialIdentity & { readonly userId: string }): Promise<SocialUnlinkResult>
  listIdentities(userId: string): Promise<readonly SocialLinkedIdentity[]>
  /** Start a session: a NEW session id, through the identity system's own first-factor completion. */
  signIn(input: { readonly userId: string; readonly provider: string; readonly request: Request }): Promise<SocialSignInOutcome>
}
```

Changes from social-login's current contract (`src/accounts.ts`):

- The `version` member is new.
- `createUser` returns an explicit result instead of `undefined`, so "registration closed in auth" is no longer confused with "email taken".
- `unlink` and `listIdentities` are new.
- `currentUser` must return `null` while an administrator impersonates someone. Otherwise the administrator could link their own Google account to the user they are impersonating.
- The prefixed names are new.

### 2. The token (`@strutvane/framework/core`, `core/tokens.ts`)

```ts
/** Social sign-in's questions to the identity system (RFC-0025). Provided by `@strutvane/auth`; absent otherwise. */
export const SocialAccountsToken: Token<SocialAccounts> = token<SocialAccounts>('strutvane.social-accounts')
```

The framework binds nothing to this token and has no code that calls it. It only defines the meeting point, in the same way as `PermissionProviderToken`.

### 3. Who binds it: `@strutvane/auth`

Auth's provider binds `SocialAccountsToken` in `register()` whenever auth is installed. There is no feature switch, for three reasons:

- The binding is inert on its own. Only code that resolves the token can call it, and the only such code is social-login. Every policy decision stays in auth's and social-login's own config.
- Install order then never matters (ecosystem rule 3). Neither installer needs to know the other by name, so there is no `enhances` row and no edit of the other package's config.
- An app that wants its own adapter binds the token in its own provider, which registers after package providers and replaces auth's binding *(unverified: confirm the container's rebind behaviour in framework 0.5; if rebinding throws, auth binds only when the token is unbound at the end of `register()`)*.

Auth's implementation:

| Method | Behaviour |
|---|---|
| `findByIdentity` | `SELECT user_id FROM auth_social_identities WHERE provider = ? AND subject = ?`. Updates `last_used_at` on sign-in only, never on lookup |
| `findByEmail` | Auth's own canonical-email lookup (`src/engine/password/email.ts`). social-login's parity test (`test/email-parity.test.ts`) keeps the two rules identical |
| `currentUser` | Auth's session actor with `authenticatedAt` (last sign-in or confirmation). `null` for guests, pending two-factor sessions, impersonation sessions and bearer-token requests (a personal access token is not a browser sign-in) |
| `createUser` | `registration_closed` unless auth's `features.registration` is on. Otherwise inserts a user with `password = NULL` and `email_verified_at = now` (the provider verified the address), applying auth's email rules, and returns `email_taken` on the unique-email violation. Emits `auth.user.registered` with `method: 'social'` |
| `link` | `INSERT … (provider, subject, user_id, email, created_at)`. The unique `(provider, subject)` decides: a violation reads the owner back and gives `already_linked` (same user) or `conflict` (another user). Emits `auth.social.linked` |
| `unlink` | Deletes the row only if the user keeps **another way to sign in**: a password, a passkey (when passkeys are on), email-link sign-in (when it is on), or another linked identity. Otherwise `last_sign_in_method`. The check and the delete run in one transaction, with the user's row locked (`SELECT … FOR UPDATE` where the database supports it; SQLite's single writer serialises it). Emits `auth.social.unlinked` |
| `listIdentities` | The user's rows, without subjects for other users and without tokens (none are stored) |
| `signIn` | Loads the user, refuses one that no longer exists (deleted between the lookup and the sign-in: `social_sign_in_refused`), then calls `completeFirstFactor(deps, req, user, 'social', false)`. That function already starts a pending two-factor session (answered with `redirectTo` to the challenge) or a fresh active session (a new id, never one presented on the request), checks trusted devices, and emits `login`. Auth has no "disabled user" state today; if it gains one, this same path refuses it for every first factor at once. `LoginMethod` gains `'social'`, and the `login` event gains an optional `provider` |

**Auth stores no provider tokens.** Access and refresh tokens are used once by social-login, inside the callback, to read the profile, and are then dropped. Storing them, for apps that call provider APIs later, is a separate RFC, because it needs encryption at rest and rotation.

### 4. How social-login uses it

- It imports the types from `@strutvane/framework/contracts` and `SocialAccountsToken` from `@strutvane/framework/core`. Its own `SocialAccountsToken` and type exports become **deprecated re-exports** of the framework's, for one minor release, so apps that bound the old token keep working. They point at the same token object, because a second token would silently split the binding.
- It resolves the token **per request**, as it does today (`accounts: () => …`), so provider order does not matter. It refuses a binding whose `version` is not `1`: 503 `social_accounts_unavailable`, plus one boot warning naming the version it found.
- The account rules in `src/accounts/resolve.ts` stay exactly as they are (§5). New: unlinking (§5.4) and a `GET {path}/identities` JSON endpoint for a "connected accounts" screen. That endpoint is same-origin only, needs a signed-in user, and returns only that user's identities.
- Its boot warning and installer hint change. With a binding there is no warning. Without one: "install `@strutvane/auth` (it binds SocialAccountsToken), or bind your own adapter (README)".
- Its peer and `strutvane.compat` ranges start at the framework minor that ships this RFC (expected 0.6 *(unverified)*), because the token lives there.

**No add-on imports another:** social-login knows only the framework contract, and auth knows only the framework contract. Neither package names the other anywhere, not even in an installer.

### 5. Account-linking security

These rules are already implemented in social-login (`resolve.ts`) and are restated here as the contract's guarantees, plus the new ones.

1. **Identity before email.** A `(provider, subject)` that is already linked signs in its user, and nothing else is consulted. If the provider later reports a different email, the identity does not move to another account. The email stored with a link is for display only.
2. **Never auto-link by email (pre-account takeover).** If a verified email belongs to an existing account, the result is `social_account_exists`, never a link. The owner signs in the usual way (password, passkey, email link) and then connects the provider. Auto-linking would give the account to whoever controls that address at *any* provider, including someone who registered it at a provider before the real owner signed up here.
3. **Verified email only for sign-up, checked before any lookup.** An unverified or missing email stops with `social_email_unverified` **before** `findByEmail` runs, so the flow can't be used to probe which emails have accounts. `social_account_exists` tells someone who has just proved they control that address that it has an account, which is no more than a password-reset form tells them. A sign-up needs **both** social-login's `registration` and auth's `features.registration` (both off by default: B2B apps are invite-only). With either off, the result is `social_registration_closed`.
4. **Linking needs a fresh, same-user sign-in.** The link flow must end on a request signed in as the user who started it, within `reauthMinutes` (default 10) of their last authentication. Otherwise the result is `social_reauth_required`. An identity linked to another user gives `social_identity_in_use`. Concurrent callbacks are settled by auth's unique constraint. Impersonation counts as not signed in (§1).
5. **Unlink rules** (`DELETE {path}/{provider}`, new in social-login):
   - signed in, with the same re-authentication window as linking;
   - same-origin, with the framework's CSRF check on unsafe requests that carry the session cookie (framework 0.5);
   - never removes the user's last way to sign in (409 `social_last_sign_in_method`, with a message that says to set a password or add a passkey first);
   - `social_not_linked` (404) when there is nothing to remove;
   - existing sessions are not ended, as with Laravel and Fortify; the event lets an app do so;
   - platform operators unlink with `node strut auth:social:unlink <user> <provider>` (auth command, audited).
6. **Sessions come only from auth.** `signIn` goes through `completeFirstFactor`, so:
   - a user with 2FA always gets the challenge (a trusted-device cookie for *that* user is the only exception, as for passwords);
   - the session id is always new (no session fixation);
   - a deleted user gets nothing (and a disabled one too, once auth has that state).
7. **Password-less users.** A social sign-up has no password. Password sign-in for such a user fails like a wrong password, in constant time. "Forgot password" works and sets one, because the reset email proves the address, which is how such a user adds a second method.
8. **Deleting a user deletes their links** (`ON DELETE CASCADE`, plus auth's `user-deletion.ts`).
9. **Tenancy.** Links belong to the user, not to a team: users are platform-level in auth, and a social sign-in picks the current team exactly like a password sign-in. Per-team SAML/OIDC is `@strutvane/sso`, not this contract.
10. **Audit.** Auth emits `auth.social.linked`, `auth.social.unlinked` and `login` with `method: 'social'`. social-login emits nothing of its own, and its logs carry the provider and outcome code only: never the subject, email, code, state or tokens.

### 6. Migrations: who owns what

| Table | Owner | Shipped as |
|---|---|---|
| `users` | the app (skeleton `create_users_table`); `password` is already nullable ("users created by email-link sign-in or an invitation have no password yet") | unchanged |
| `auth_social_identities` (`id`, `user_id` → `users.id` `ON DELETE CASCADE`, `provider` varchar(32), `subject` varchar(255), `email` varchar(254) null, `created_at`, `last_used_at` null; **unique** `(provider, subject)`, index `user_id`) | `@strutvane/auth` | a new file in `AUTH_MIGRATIONS` (copied by `node strut auth:migration` / the installer, run by `node strut migrate`, undone by `migrate:rollback`). It is **always** created, whether or not social-login is installed: an empty table costs nothing, and a migration set that depends on another package being present would drift when it is added or removed. The table is internal (`{ internal: true }`), so it never becomes a CRUD resource, manifest entry or screen |
| flow state (state, nonce, PKCE verifier) | `@strutvane/social-login` | the framework cache, as today; no table |

social-login ships **no migration**.

### 7. Error codes (RFC-0003 catalogs)

- **social-login, new:** `social_last_sign_in_method` (409), `social_not_linked` (404), `social_sign_in_refused` (403: the user no longer exists, or a future "disabled" state).
- **social-login, existing and unchanged:** `social_accounts_unavailable` (503, now also for an unknown contract version), `social_account_exists`, `social_email_unverified`, `social_registration_closed`, `social_reauth_required`, `social_identity_in_use`.
- **auth:** no new HTTP codes. The command `auth:social:unlink` uses the existing command error style.

### 8. Tests each repo needs

| Repo | Tests |
|---|---|
| **framework** | Type-level tests: `version` must be the literal `1`; `emailVerified` only accepts `true`; the result unions are exhaustive (`switch` with `never`). The token is the same object through `/core` and the root export. `/contracts` stays free of runtime code (existing check). The integration-map row exists (hub check) |
| **auth** | Against **real** SQLite, PostgreSQL and MySQL/MariaDB (no SQL mocks): the migration up/down/rollback and the internal flag (no API, manifest or screen); `link` racing `link` for the same `(provider, subject)` from N parallel calls gives exactly one `linked` and the rest `already_linked`/`conflict`; `createUser` racing on one email; `unlink` racing `unlink` on a user's last two methods leaves one; `last_sign_in_method` for each combination of password, passkey, email-link and identities; user deletion cascades. Sessions: `signIn` for a 2FA user returns `redirectTo` to the challenge and **no** active session; the session id differs from any presented cookie; a user deleted between lookup and sign-in is refused; `currentUser` is `null` for guests, pending 2FA, impersonation and bearer requests; `createUser` respects `features.registration`; password sign-in for a password-less user fails in constant time (the existing timing test); events are emitted. A shared conformance suite (below) passes |
| **social-login** | Imports switched; the deprecated re-export is the framework's token (identity test); version ≠ 1 fails closed with one warning; unlink route (signed-in, re-auth window, Origin/CSRF, last method, not linked) and the identities endpoint (same-origin, own identities only); the existing attack suites keep passing against `memorySocialAccounts()`, updated to contract v1 and itself run through the conformance suite |
| **conformance suite** | A reusable `describeSocialAccounts(make)` that any binding (auth's, the memory one, an app's own) can run: atomicity, idempotence, the `null` rules of `currentUser`, last-method protection. It is proposed for the framework's testing helpers *(unverified: no `/testing` subpath is assumed; if there is none, it ships in social-login's `./testing`, which auth may then use only as a **dev** dependency, never at runtime)* |
| **skeleton / create-strutvane** | End to end with a fake OIDC provider (social-login's `createFakeOidcProvider`): `--social github` plus auth gives a working sign-in; a 2FA user lands on the challenge; link then unlink from a signed-in session; the Ready box no longer says "nothing is bound" |
| **hub** | The integration map rows in this PR |

## Compatibility & migration

- **Additive in the framework** (a new contract and a new token). Ships in the next framework minor.
- **auth:** one new migration and a new `LoginMethod` value. Apps run `node strut auth:migration && node strut migrate` after upgrading, and the installer and `doctor` say so. Nothing changes for apps without social-login.
- **social-login:** a minor release that requires the new framework minor. The old exports stay as deprecated aliases of the framework's for one minor. Apps that bound the old token with their own adapter keep working once the adapter adds `version: 1`, `unlink` and `listIdentities`, and its `createUser` returns the new result. Without those, the type check fails at compile time, which is better than a runtime surprise.
- **The README warning** ("do not combine with auth") is removed in the same social-login release.

## Alternatives

1. **social-login binds a default adapter over auth's tables.** Rejected: it would import or duplicate auth's internals, and it would start sessions outside auth, skipping 2FA and lockouts. That is the bug class this RFC exists to remove.
2. **Auth ships social sign-in itself** (`docs/07-package-auth.md` lists "Social / OIDC" under auth, from v1). Rejected by the v2 package split: social-login is its own add-on, as Socialite is in Laravel, and auth stays the identity core.
3. **An installer `enhances` row that writes glue code into the app.** Rejected: owned glue code over another package's internals rots with every auth release, and the installer would have to name auth, which goes against rule 3.
4. **Auth binds only when a `features.social` switch is on.** This is a reasonable alternative (see the open questions). It was not chosen because the binding grants nothing by itself, and a switch would bring back install-order effects and one more thing to forget.
5. **Link by verified email automatically** (as some SaaS products do). Rejected: this is the pre-account-takeover described in §5.2.

## Open questions

1. Should auth's binding sit behind `features.social` after all, for symmetry with "a feature that is off has no routes"? Auth adds no routes for it, so the switch would only hide a container binding.
2. Should unlinking end that user's other sessions by default, or only emit the event (proposed: event only, as Fortify does)?
3. Where should the conformance suite live (framework testing helpers or social-login `./testing`)? See §8.
4. Should `listIdentities` show a provider's display email (`email`) to the user? It is useful for telling two Google accounts apart, and the value is only shown back to the same signed-in user.
