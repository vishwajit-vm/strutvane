# RFC-0025: Social accounts binding: `SocialAccounts` in the framework, bound by `@strutvane/auth`

- **Status:** Accepted (2026-12-28, delegated by the project lead; decision #158). Revised 2026-12-15 after a security review and 2026-12-28 after an architecture review (changelog at the end)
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
2. **`@strutvane/auth` binds the token.** It stores linked identities in its own table (`auth_social_identities`, shipped as an auth migration). It finishes every social sign-in through the same `completeFirstFactor` step that password, email-link and passkey sign-ins use. So the second factor, trusted-device rules, session rotation and the `login` audit event apply to social sign-in exactly as to the other first factors, and nothing in it is copied. (Lockouts and the email-verification refusal live in auth's password path, not in `completeFirstFactor`; §3 says how `signIn` applies the verification rule.)
3. **social-login keeps the account rules and asks the questions through the token.** The account rules are: never auto-link, verified email only, recent re-authentication to link, and the identity is keyed by the provider's subject, never by email. It never touches auth's tables, sessions or code.

Once both are installed, `--social github` works out of the box. Nobody writes glue code.

## Motivation

- **D-12:** `npm create strutvane --social github` gives an app where every social sign-in fails closed with `social_accounts_unavailable` (503). It fails closed, which is the safe direction, but the feature is unusable.
- **The workaround is unsafe.** A hand-written adapter over auth's tables would start sessions outside auth. That skips its second factor, its session rotation and its audit events. That is why social-login's README forbids combining the two today.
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

/**
 * The user signed in on this request. Defined positively: non-null ONLY for a request carrying an active
 * browser session cookie of the identity system that is fully signed in (not pending 2FA) and is not an
 * impersonation. Every other actor (guests, pending 2FA, impersonation, personal access tokens, OAuth
 * bearer tokens such as @strutvane/oauth-server's, any future actor source) gets null.
 */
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
 * createUser (user + identity), link and unlink must be atomic (unique constraints and one
 * transaction, not read-then-write).
 */
export interface SocialAccounts {
  /** Contract version. social-login refuses a binding whose version it does not know (fail closed). */
  readonly version: 1
  findByIdentity(identity: SocialIdentity): Promise<SocialUserRef | undefined>
  /** Exact match on the identity system's canonical email form (trim, NFC, lower case). The binding canonicalises
   *  the argument itself, so callers pass the email as the provider reported it and keep no copy of the rule. */
  findByEmail(email: string): Promise<SocialUserRef | undefined>
  currentUser(request: Request): Promise<SocialCurrentUser | null>
  /** Create the user AND link the identity in one transaction: never a user without its identity. */
  createUser(input: { readonly email: string; readonly name: string; readonly emailVerified: true; readonly identity: SocialIdentity }): Promise<SocialCreateResult>
  link(input: SocialIdentity & { readonly userId: string; readonly email: string | null }): Promise<SocialLinkResult>
  /**
   * Remove a link unless it is the user's last working way to sign in. `usableProviders`: the providers
   * the caller still has configured, so an identity at a removed provider is not counted as a way in.
   */
  unlink(input: SocialIdentity & { readonly userId: string; readonly usableProviders: readonly string[] }): Promise<SocialUnlinkResult>
  listIdentities(userId: string): Promise<readonly SocialLinkedIdentity[]>
  /** Start a session: a NEW session id, through the identity system's own first-factor completion. */
  signIn(input: { readonly userId: string; readonly provider: string; readonly request: Request }): Promise<SocialSignInOutcome>
}
```

Changes from social-login's current contract (`src/accounts.ts`):

- The `version` member is new.
- `createUser` returns an explicit result instead of `undefined`, so "registration closed in auth" is no longer confused with "email taken". It also takes the identity and links it in the same transaction. Today social-login calls `createUser` and then `link`; if `link` failed in between, a password-less account without its identity would be left over, and its owner would only ever see `social_account_exists`.
- `unlink` and `listIdentities` are new.
- `currentUser` is defined positively (only a full, non-impersonated browser session of the identity system counts), so actor sources added later, such as OAuth bearer tokens (RFC-0031 `oauth.bearer`), are `null` without a change here. In particular it is `null` while an administrator impersonates someone; otherwise the administrator could link their own Google account to the user they are impersonating.
- The prefixed names are new.

### 2. The token (`@strutvane/framework/core`, `core/tokens.ts`)

```ts
/** Social sign-in's questions to the identity system (RFC-0025). Provided by `@strutvane/auth`; absent otherwise. */
export const SocialAccountsToken: Token<SocialAccounts> = token<SocialAccounts>('strutvane.social-accounts')
```

The framework binds nothing to this token and has no code that calls it. It only defines the meeting point, in the same way as `PermissionProviderToken`.

### 3. Who binds it: `@strutvane/auth`

Auth's provider binds `SocialAccountsToken` in `register()` whenever auth is installed. There is no feature switch, for three reasons:

- The binding adds no route and no network surface. It is a capability for in-process code: whatever resolves the token can call `signIn({ userId })` and start a session for any user. Today the only such code is social-login, and every policy decision stays in auth's and social-login's own config. That is not "inert"; open question 1 weighed a `features.social` switch and decided against it (code running in the process is already trusted), with `doctor` reporting the binding.
- Install order then never matters (ecosystem rule 3). Neither installer needs to know the other by name, so there is no `enhances` row and no edit of the other package's config.
- An app that wants its own adapter binds the token in its own provider, which registers after package providers and replaces auth's binding. The framework container refuses a rebind only after the token has been resolved (checked in framework 0.5 `container.ts`), and auth never resolves `SocialAccountsToken` itself, so an app provider may always rebind it.

Auth's implementation:

| Method | Behaviour |
|---|---|
| `findByIdentity` | `SELECT user_id FROM auth_social_identities WHERE provider = ? AND subject = ?`, an exact, case-sensitive comparison on every engine (§6: binary collation on MySQL/MariaDB, because provider subjects are case-sensitive). Updates `last_used_at` on sign-in only, never on lookup |
| `findByEmail` | Auth canonicalises the argument with its own rule (`src/engine/password/email.ts`) and looks it up. social-login passes the provider's email unchanged and drops its own copy of the rule and its parity test (one rule, in one place) |
| `currentUser` | Auth's session actor with `authenticatedAt` (last sign-in or confirmation). `null` for guests, pending two-factor sessions, impersonation sessions and bearer-token requests (a personal access token is not a browser sign-in) |
| `createUser` | `registration_closed` unless auth's `features.registration` is on. Otherwise, in **one transaction**, inserts a user with `password = NULL` and `email_verified_at = now` (the provider verified the address), applying auth's email rules, and the identity row. A unique-email violation gives `email_taken`; a `(provider, subject)` violation rolls the user back too and gives `email_taken` as well, because a concurrent callback won. Emits `auth.user.registered` with `method: 'social'` |
| `link` | `INSERT … (provider, subject, user_id, email, created_at)`. The unique `(provider, subject)` decides: a violation reads the owner back and gives `already_linked` (same user) or `conflict` (another user). Emits `auth.social.linked`, and auth **mails the owner** ("a sign-in method was added") the same way it mails credential changes today |
| `unlink` | Deletes the row only if the user keeps **another way to sign in that works now**: a password while `features.password` is on, a passkey while passkeys are on, email-link sign-in while it is on, or another linked identity whose provider social-login still has configured (unknown to auth, so another identity counts only when social-login says so in the call; §4). Otherwise `last_sign_in_method`. **Fail closed on the auth side:** any auth check that has no caller-supplied `usableProviders` (the operator command `auth:social:unlink`, RFC-0030's `auth:kit:apply` and `auth:recover` "no way in" rule) counts **no** linked identity as a way in, so it can refuse more often, never less. The check and the delete run in one transaction, with the user's row locked (`SELECT … FOR UPDATE` where the database supports it; SQLite's single writer serialises it). Emits `auth.social.unlinked` |
| `listIdentities` | The user's rows, without subjects for other users and without tokens (none are stored) |
| `signIn` | Loads the user, refuses one that no longer exists (deleted between the lookup and the sign-in: `social_sign_in_refused`), then calls `completeFirstFactor(deps, req, user, 'social', false)`. That function already starts a pending two-factor session (answered with `redirectTo` to the challenge) or a fresh active session (a new id, never one presented on the request), checks trusted devices, and emits `login`. Before that, `signIn` applies the rule password sign-in applies: with `features.emailVerification` on and the user's address unverified (for example after an email change), it answers `redirectTo` the verify-email page and starts nothing. Auth has no "disabled user" state today; if it gains one, this same path refuses it for every first factor at once. `LoginMethod` gains `'social'`, and the `login` event gains an optional `provider`. The pending two-factor session stores the provider too (a nullable column on auth's sessions table), so the `login` event emitted after the challenge still names it |

**Auth stores no provider tokens.** Access and refresh tokens are used once by social-login, inside the callback, to read the profile, and are then dropped. Storing them, for apps that call provider APIs later, is a separate RFC, because it needs encryption at rest and rotation.

### 4. How social-login uses it

- It imports the types from `@strutvane/framework/contracts` and `SocialAccountsToken` from `@strutvane/framework/core`. Its own `SocialAccountsToken` and type exports become **deprecated re-exports** of the framework's, for one minor release, so apps that bound the old token keep working. They point at the same token object, because a second token would silently split the binding.
- It resolves the token **per request**, as it does today (`accounts: () => …`), so provider order does not matter. It refuses a binding whose `version` is not `1`: 503 `social_accounts_unavailable`, plus one boot warning naming the version it found.
- The account rules in `src/accounts/resolve.ts` stay as they are (§5), with one change: a sign-up calls `createUser` with the identity instead of `createUser` and then `link`. New: unlinking (§5.4) and a `GET {path}/identities` JSON endpoint for a "connected accounts" screen. That endpoint is same-origin only, needs a signed-in user, and returns only that user's identities.
- Its boot warning and installer hint change. With a binding there is no warning. Without one: "install `@strutvane/auth` (it binds SocialAccountsToken), or bind your own adapter (README)".
- Its peer and `strutvane.compat` ranges start at the framework minor that ships this RFC (planned: 0.6), because the token lives there.

**No add-on imports another:** social-login knows only the framework contract, and auth knows only the framework contract. Neither package names the other anywhere, not even in an installer.

### 5. Account-linking security

These rules are already implemented in social-login (`resolve.ts`) and are restated here as the contract's guarantees, plus the new ones.

1. **Identity before email.** A `(provider, subject)` that is already linked signs in its user, and nothing else is consulted. If the provider later reports a different email, the identity does not move to another account. The email stored with a link is for display only.
2. **Never auto-link by email (pre-account takeover).** If a verified email belongs to an existing account, the result is `social_account_exists`, never a link. The owner signs in the usual way (password, passkey, email link) and then connects the provider. Auto-linking would give the account to whoever controls that address at *any* provider, including someone who registered it at a provider before the real owner signed up here.
3. **Verified email only for sign-up, checked before any lookup.** An unverified or missing email stops with `social_email_unverified` **before** `findByEmail` runs, so the flow can't be used to probe which emails have accounts. `social_account_exists` tells someone who has just proved they control that address that it has an account, which is no more than a password-reset form tells them. A sign-up needs **both** social-login's `registration` and auth's `features.registration` (both off by default: B2B apps are invite-only). With either off, the result is `social_registration_closed`.
4. **Linking needs a fresh, same-user sign-in.** The link flow must end on a request signed in as the user who started it, within `reauthMinutes` (default 10) of their last authentication. Otherwise the result is `social_reauth_required`. An identity linked to another user gives `social_identity_in_use`. Concurrent callbacks are settled by auth's unique constraint. Impersonation counts as not signed in (§1).
5. **Unlink rules** (`DELETE {path}/identities/{provider}/{subject}`, new in social-login; the subject is in the path because a user can link two accounts at one provider):
   - signed in, with the same re-authentication window as linking;
   - same-origin, with the framework's CSRF check on unsafe requests that carry the session cookie (framework 0.5);
   - never removes the user's last *working* way to sign in (409 `social_last_sign_in_method`, with a message that says to set a password or add a passkey first). social-login tells `unlink` which of the user's other identities belong to providers it still has configured (an extra `usableProviders` member), so removing a provider from config never strands users;
   - `social_not_linked` (404) when there is nothing to remove;
   - existing sessions are not ended, as with Laravel and Fortify; the event lets an app do so;
   - platform operators unlink with `node strut auth:social:unlink <user> <provider>` (auth command, audited).
6. **Sessions come only from auth.** `signIn` goes through `completeFirstFactor`, so:
   - a user with 2FA always gets the challenge (a trusted-device cookie for *that* user is the only exception, as for passwords);
   - the session id is always new (no session fixation);
   - a deleted user gets nothing (and a disabled one too, once auth has that state).
7. **Password-less users.** A social sign-up has no password. Password sign-in for such a user fails like a wrong password, in constant time. To **add** a second method, a signed-in user sets a first password (or adds a passkey) from their account, inside the re-authentication window; this keeps their links, like changing a password while signed in. "Forgot password" also works and sets one, because the reset email proves the address, but it is a recovery path: like every reset it removes the user's links (§5.11), so it swaps the method rather than adding one, and the mail says so.
8. **Deleting a user deletes their links, explicitly.** Auth's tables keep `user_id` as text (`src/user-deletion.ts`: only `user_roles` can carry a foreign key to `users`), so there is **no** `ON DELETE CASCADE`. `auth_social_identities` joins `TEXT_KEYED` in `deleteUserAuthRows` and `system.forgetUser`. Why this matters: SQLite and MySQL can reuse a deleted user's integer id, and a leftover link would sign its old owner into the new account. A regression test deletes a user, creates one with the same id, and proves the old identity signs nobody in.
9. **Tenancy.** Links belong to the user, not to a team: users are platform-level in auth, and a social sign-in picks the current team exactly like a password sign-in. Per-team SAML/OIDC is `@strutvane/sso`, not this contract.
10. **Audit.** Auth emits `auth.social.linked`, `auth.social.unlinked` and `login` with `method: 'social'`. social-login emits nothing of its own, and its logs carry the provider and outcome code only: never the subject, email, code, state or tokens.
11. **Links are credentials.** Every path that revokes passkeys and two-factor today (`core/credentials.ts`: password reset, the operator setting a password, the "verify wipes a never-verified account" path, #114) also removes the user's social identities, and the owner's mail lists them. Otherwise an attacker who linked their own Google account through a stolen session within the re-authentication window keeps full access after the victim resets their password, with no second factor, because the reset also cleared TOTP. Changing your own password while signed in keeps them, as it keeps passkeys. The whole class is tested: one test per revoking path.

### 6. Migrations: who owns what

| Table | Owner | Shipped as |
|---|---|---|
| `users` | the app (skeleton `create_users_table`); `password` is already nullable ("users created by email-link sign-in or an invitation have no password yet") | unchanged |
| `auth_social_identities` (`id`, `user_id` text, like auth's other tables (no foreign key: deletion is explicit, §5.8), `provider` varchar(32), `subject` varchar(255) (both with a **binary collation** on MySQL/MariaDB, `utf8mb4_bin`, so the unique key and lookups are case- and accent-sensitive like the subjects themselves; PostgreSQL and SQLite compare text exactly already), `email` varchar(254) null, `created_at`, `last_used_at` null; **unique** `(provider, subject)`, index `user_id`) | `@strutvane/auth` | a new file in `AUTH_MIGRATIONS` (copied by `node strut auth:migration` / the installer, run by `node strut migrate`, undone by `migrate:rollback`). It is **always** created, whether or not social-login is installed: an empty table costs nothing, and a migration set that depends on another package being present would drift when it is added or removed. The table is internal (`{ internal: true }`), so it never becomes a CRUD resource, manifest entry or screen |
| auth's sessions table: a nullable `provider` varchar(32) column (§3, so the `login` event after a 2FA challenge still names the provider) | `@strutvane/auth` | the same new migration file: `up` adds the column, `down` drops it (SQLite: the framework's table rebuild); existing rows stay `NULL` |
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
| **auth** | Against **real** SQLite, PostgreSQL and MySQL/MariaDB (no SQL mocks): the migration up/down/rollback (both the table and the sessions `provider` column) and the internal flag (no API, manifest or screen); two subjects that differ only by letter case are two identities on every engine; `link` racing `link` for the same `(provider, subject)` from N parallel calls gives exactly one `linked` and the rest `already_linked`/`conflict`; `createUser` racing on one email; `createUser` rolls the user back when its identity insert loses a race; `unlink` racing `unlink` on a user's last two methods leaves one; `last_sign_in_method` for each combination of password, passkey, email-link and identities, with features switched off and providers no longer usable; user deletion removes the links, and a reused integer id inherits nothing; every credential-revoking path removes the links and lists them in the mail; setting a first password while signed in keeps them; `auth:social:unlink`, `auth:kit:apply` and `auth:recover` count no identity as a way in; `signIn` for an unverified address with verification on starts nothing. Sessions: `signIn` for a 2FA user returns `redirectTo` to the challenge and **no** active session; the session id differs from any presented cookie; a user deleted between lookup and sign-in is refused; `currentUser` is `null` for guests, pending 2FA, impersonation, personal access tokens and OAuth bearer actors; `createUser` respects `features.registration`; password sign-in for a password-less user fails in constant time (the existing timing test); events are emitted. A shared conformance suite (below) passes |
| **social-login** | Imports switched; its email canonicalisation and parity test removed (the binding canonicalises); the deprecated re-export is the framework's token (identity test); version ≠ 1 fails closed with one warning; unlink route (signed-in, re-auth window, Origin/CSRF, last method, not linked) and the identities endpoint (same-origin, own identities only); the existing attack suites keep passing against `memorySocialAccounts()`, updated to contract v1 and itself run through the conformance suite |
| **conformance suite** | A reusable `describeSocialAccounts(make)` that any binding (auth's, the memory one, an app's own) can run: atomicity, idempotence, the `null` rules of `currentUser`, last-method protection. It ships in **`@strutvane/framework/testing`** (the subpath exists), so every binding imports it from the framework and no add-on imports another, not even in tests |
| **skeleton / create-strutvane** | End to end with a fake OIDC provider (social-login's `createFakeOidcProvider`): `--social github` plus auth gives a working sign-in; a 2FA user lands on the challenge; link then unlink from a signed-in session; the Ready box no longer says "nothing is bound" |
| **hub** | The integration map rows in this PR |

## Compatibility & migration

- **Additive in the framework** (a new contract and a new token). Ships in the next framework minor.
- **auth:** one new migration and a new `LoginMethod` value. Apps run `node strut auth:migration && node strut migrate` after upgrading, and the installer and `doctor` say so. Nothing changes for apps without social-login.
- **social-login:** a minor release that requires the new framework minor. The old exports stay as deprecated aliases of the framework's for one minor. Apps that bound the old token with their own adapter keep working once the adapter adds `version: 1`, `unlink` and `listIdentities`, and its `createUser` takes the identity and returns the new result. Without those, the type check fails at compile time, which is better than a runtime surprise.
- **The README warning** ("do not combine with auth") is removed in the same social-login release.

## Alternatives

1. **social-login binds a default adapter over auth's tables.** Rejected: it would import or duplicate auth's internals, and it would start sessions outside auth, skipping 2FA and session rotation. That is the bug class this RFC exists to remove.
2. **Auth ships social sign-in itself** (`docs/07-package-auth.md` lists "Social / OIDC" under auth, from v1). Rejected by the v2 package split: social-login is its own add-on, as Socialite is in Laravel, and auth stays the identity core.
3. **An installer `enhances` row that writes glue code into the app.** Rejected: owned glue code over another package's internals rots with every auth release, and the installer would have to name auth, which goes against rule 3.
4. **Auth binds only when a `features.social` switch is on.** This is a reasonable alternative (see the open questions). Not chosen in this draft because the binding adds no route and only in-process code can use it (§3), and a switch would bring back install-order effects and one more thing to forget. The security review leaned the other way (deny by default); decided at acceptance: no switch, `doctor` reports the binding (open question 1).
5. **Link by verified email automatically** (as some SaaS products do). Rejected: this is the pre-account-takeover described in §5.2.

## Open questions (answered 2026-12-28)

Answered on 2026-12-28 by the coordinator on the project lead's delegation ("wherever you need my permission … I approve"), taking the RFC's own proposal where it had one (decision #158).

1. Should auth's binding sit behind `features.social`, off by default?
   - **Decision: no switch** (this RFC's choice in §3 and Alternatives 4); `node strut doctor` reports whether `SocialAccountsToken` is bound and by whom. Why: the binding adds no route or network surface, code running in the process is already trusted with everything the app can do, and a switch only auth's installer could write would bring install order back (ecosystem rule 3).
2. Should unlinking end that user's other sessions by default?
   - **Decision: event only** (`auth.social.unlinked`), as Fortify does; an app can end sessions in a listener. Why: unlinking needs a fresh same-user sign-in, and the credential-revoking paths (§5.11) already handle the takeover case.
3. Where should the conformance suite live?
   - **Decision: `@strutvane/framework/testing`** (§8). Why: the subpath exists, and it keeps add-ons from importing each other even as dev dependencies.
4. Should `listIdentities` show a provider's display email?
   - **Decision: yes, only to the same signed-in user** (the identities endpoint returns only the caller's own rows), never in logs or events. Why: it tells two accounts at one provider apart, and it is the user's own data.

## Changelog

- 2026-12-15: draft, revised after a security review.
- 2026-12-28: **accepted** on the project lead's delegation (decision #158) after an architecture review: binary collation for `provider`/`subject` on MySQL/MariaDB; the sessions `provider` column added to §6 and §8; a signed-in "set first password" path that keeps links (forgot-password still revokes); auth-side checks without `usableProviders` count no identity (fail closed, also for RFC-0030's commands); `currentUser` defined positively; the conformance suite in `@strutvane/framework/testing` and email canonicalisation in the binding only; the rebind note resolved; open questions answered.
