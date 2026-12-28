# RFC-0031: OAuth server: OAuth 2.1 / OpenID Connect provider (`@strutvane/oauth-server`)

- **Status:** Accepted (by the project lead on 2026-12-28; decision #154), with the answers in §15. Nothing here is implemented yet. Revised 2026-12-28 after a security review and an architecture review (§17).
- **Created:** 2026-12-28
- **Affects:**
  - new add-on `@strutvane/oauth-server` (repo `vishwajit-vm/strutvane-oauth-server`, catalogue #29);
  - `@strutvane/framework`: two contract additions in `/contracts` (§4.2, §4.3), the ceiling wrapper around `PermissionProviderToken` (§4.3), a `tenancyAudit` allow-list option (§9);
  - `@strutvane/auth`: provides one new container token (§4.2), emits two new domain events, adds `oauthGrant` and `oauthConsent` to `wildcardExclude`, stops trusting a service actor's shape for `X-Tenant-Id`, and leaves non-PAT bearer requests alone (§4.4, §13);
  - `@strutvane/ui`: none in 0.1 (read-only list screens use RFC-0016's `table-timeline`; writes go through commands and the JSON API; the consent and connected-apps pages are served by the add-on itself, §11.5);
  - create-strutvane: a catalogue entry (#29).
- **Amends (once accepted):**
  - [RFC-0001](0001-contracts-v0.md): `Actor.ceiling` and the `IdentityDirectory` contract (§4.2, §4.3);
  - [RFC-0003](0003-errors-and-messages.md): the OAuth wire-format exception on protocol endpoints (§10.3);
  - [docs/17](../17-integration-map.md) §3, §4, §5, §6, §6.1, §7 (rows listed in §13);
  - [docs/07](../07-package-auth.md) §1, §1.1, §2.1, §2.3, §2.4, §2.5, §3, §3.1 and the CLI list: client credentials, `oauth_clients`, the planned JWT "token mode", `AUTH_JWT_TTL` / `AUTH_REFRESH_TTL`, `/auth/refresh`, `/.well-known/jwks.json` and `auth:keys:rotate` move out of auth or are dropped (§4.6);
  - [docs/12](../12-security-model.md) §2 (JWKS keys and OAuth client secrets are not kept in `.env`, §7 here), §3.3 rows "Token theft" and "OAuth/OIDC attacks", §3.5 (the token-mode SPA line) and §6 (signing algorithms, §7 here).
  - On acceptance, a short ADR records the ownership move (client credentials and token issuance leave auth).
- **Related:** ADR-0007 (tenancy, RLS), ADR-0008/0017 (policy semantics), ADR-0022 (logging and redaction), ADR-0023 (native identity engine default), RFC-0003 (problems and catalogs), RFC-0016 (screens), RFC-0026 (developer-tool tokens; same no-script form pattern), RFC-0030 (auth kits; names this add-on in its §6).
- **Read against (the published code is the truth):** framework v0.5.8 (`origin/main`), auth v0.5.6 (`origin/main` `077a441`).
- **Specs cited:** OAuth 2.1 is still an IETF draft (`draft-ietf-oauth-v2-1`); it is cited by section *title*, and the revision is pinned when the conformance job is written *(revision unverified)*. RFC numbers are final.

## 1. Summary

Laravel Passport for Strutvane. With `@strutvane/oauth-server` installed, an app becomes an **OAuth 2.1 authorization server and OpenID Connect provider**:

- other apps "sign in with" it;
- third parties call its API on a user's behalf after the user agrees;
- its own mobile and single-page apps get tokens the standard way;
- machine clients get tokens with the client credentials grant.

```text
node strut add oauth-server                     # installs, migrates, generates the signing keys
node strut oauth:client:create "Mobile app" --public --redirect com.example.app:/callback
node strut oauth:client:create "Billing sync" --confidential --grant client_credentials --scope invoices:read --role integration
```

```text
GET  /.well-known/openid-configuration            discovery (OIDC; RFC 8414 document at /.well-known/oauth-authorization-server)
GET  /oauth/jwks                                  public signing keys
GET  /oauth/authorize                             authorization code + PKCE, consent
POST /oauth/token                                 authorization_code, refresh_token, client_credentials
POST /oauth/revoke                                RFC 7009
POST /oauth/introspect                            RFC 7662
GET  /oauth/userinfo                              OIDC UserInfo
```

**Who stays responsible for what:** `@strutvane/auth` is still the identity provider (users, passwords, sessions, 2FA, passkeys, teams, roles). The OAuth server never signs anyone in and never decides what a role may do. It never imports auth. Through a container token (§4.2), it asks auth:

- who is signed in on this browser, and how;
- which tenants the user may act in;
- whether the user may still act, and as which actor in which tenant.

**Defaults:**

- PKCE (S256) always;
- exact redirect URIs;
- single-use 60-second codes;
- 10-minute access tokens;
- rotating refresh tokens with reuse detection;
- every secret stored as a keyed digest;
- signing keys sealed under `APP_KEY`;
- scopes as a ceiling the framework enforces;
- deny by default.

## 2. Motivation

- **The lead's direction (27 Dec):** every kind of auth should be available, and each app picks what it needs, the way Laravel offers Breeze, Jetstream, Sanctum, Fortify, Passport and Socialite. RFC-0030 covers the first four as auth kits and names this add-on as the Passport equivalent.
- **Real B2B needs auth can't meet:**
  - an integration partner's app acting for a customer's user, with the user's consent and a revocable grant;
  - "Sign in with <YourApp>" for a company's other internal apps (one identity, many apps);
  - native mobile apps, where authorization code + PKCE in the system browser is the best current practice (RFC 8252) and personal access tokens are the wrong tool;
  - machine-to-machine clients that should not hold a user's token.
- **Doing it by hand is where security goes wrong.** Redirect matching, code replay, refresh-token theft, mix-up attacks and open redirects are the classic OAuth bugs (RFC 9700). One reviewed implementation, tested once, beats every app writing its own.

### 2.1 Which one do I need?

| Need | Use | Why |
|---|---|---|
| Your own web app (same origin) | **auth** cookie sessions | Simplest and safest: httpOnly cookies, CSRF protection, nothing stored in JavaScript |
| A script, CLI or CI job acting as **you** | **auth** personal access tokens (Sanctum-like, `svp_…`) | One user makes one token for themselves; no client registration, no consent screen |
| Your own SPA on another origin, or your own mobile app | **oauth-server**: authorization code + PKCE, public client | The standard flow for apps that can't keep a secret; refresh rotation and revocation built in |
| A third-party app acting for your users | **oauth-server**: authorization code + PKCE, confidential client, consent screen | The user sees who asks for what, agrees, and can revoke later; the third party never sees a password |
| "Sign in with <YourApp>" for other apps | **oauth-server**: OpenID Connect (ID token, UserInfo, discovery) | Standard OIDC, so standard OIDC client libraries work. PKCE is mandatory here, which a few older libraries can't do *(unverified per library)* |
| A backend service with no user | **oauth-server**: client credentials | The token is the client's own, limited by its roles and scopes |
| Your users signing in **with** Google, GitHub, Microsoft | **social-login** | The opposite direction: there your app is the client |

**Personal access tokens vs OAuth access tokens:**

| | auth PAT | oauth-server access token |
|---|---|---|
| Made by | the user, for themselves | a client, through a flow the user agrees to (or the client alone, for client credentials) |
| Lifetime | long (1 year by default) | short (10 minutes), renewed with a rotating refresh token |
| Format | opaque `svp_…`, looked up by digest | signed JWT (RFC 9068), checked by its signature, then its grant (§5.4) |
| Limits | abilities chosen by the user | scopes the client asked for and the user granted, as a ceiling (§4.3) |
| Revoked by | the user, a password reset | the user (connected apps), an admin, the client, password reset, sign-out everywhere, removal from the tenant |
| Standards | none needed | OAuth 2.1, OIDC, RFC 7009, RFC 7662 |

## 3. Scope

### 3.1 In 0.1

| Feature | Spec | Notes |
|---|---|---|
| Authorization code with PKCE, **PKCE mandatory** for every client, `S256` only | OAuth 2.1 "Authorization Code Grant", RFC 7636 | `plain` refused; a request without `code_challenge` refused (`invalid_request`) |
| Client credentials | OAuth 2.1 "Client Credentials Grant" | confidential clients only |
| Refresh tokens, **rotated on every use, with reuse detection** | OAuth 2.1 "Refresh Token Grant", RFC 9700 §4.14.2 | reuse of a spent refresh token revokes the whole grant |
| Token revocation | RFC 7009 | access and refresh tokens |
| Token introspection | RFC 7662 | for resource servers outside the app; client authentication required |
| OIDC discovery and JWKS | OIDC Discovery 1.0, RFC 8414 | |
| ID tokens and UserInfo | OIDC Core 1.0 | `nonce` (optional, echoed), `auth_time`, `amr`, `at_hash`; RS256 for ID tokens (§7) |
| Consent screen and remembered consent | OIDC Core §3.1.2.4 | `prompt=none|login|consent`, `max_age`; consent is remembered only where that is safe (§5.2) |
| Authorization response `iss` parameter | RFC 9207 | mix-up defence (cheap, so in 0.1) |
| Client management | — | commands (§11.3), JSON API, read-only list screens (§11.5) |
| Connected apps for users | — | a user lists and revokes the grants they gave (§11.5) |

**Delivery order inside 0.1 (recommended; open question 8).** Each milestone is releasable on its own.

- **Milestone A:** client credentials, discovery, JWKS, revocation and introspection. It needs only three changes elsewhere: `Actor.ceiling`, the ceiling wrapper, and auth's header-trust fix.
- **Milestone B:** the authorization code flow, refresh tokens, OIDC, consent and connected apps. It needs `IdentityDirectory` and the auth events.

### 3.2 Later (each in its own minor, each with an RFC amendment)

| Feature | Spec | Why later |
|---|---|---|
| Device authorization grant | RFC 8628 | TVs and CLIs; needs a user-code page and polling limits |
| Pushed authorization requests | RFC 9126 | stronger request integrity; useful once FAPI-style clients appear |
| DPoP sender-constrained tokens | RFC 9449 | binds tokens to a client key; needs nonce handling and a replay cache |
| Dynamic client registration | RFC 7591/7592 | an open registration endpoint is a large abuse surface; needs a policy design first |
| `private_key_jwt` client authentication | RFC 7523, OIDC Core §9 | removes shared secrets for confidential clients; first candidate for 0.2 |
| RP-initiated and back-channel logout | OIDC RP-Initiated Logout, Back-Channel Logout | needs auth's session handles in its events |
| Resource indicators | RFC 8707 | several audiences per server |
| Pairwise subject identifiers | OIDC Core §8.1 | stops third parties correlating users; needs sector handling |
| Client logos | — | a remote `logo_uri` leaks the user's IP to the client; needs local storage of uploaded logos |
| An issuer with a path (`basePath`) | RFC 8414 §3.1 | RFC 8414 and OIDC put the metadata in different places for such an issuer; in 0.1 the issuer is the `APP_URL` origin |

### 3.3 Excluded, on purpose

- **Implicit grant** (`response_type=token`): removed by OAuth 2.1 and RFC 9700 §2.1.2. Tokens in the URL fragment leak through history, referrers and injected scripts, and can't be sender-constrained. Authorization code + PKCE covers every case it served.
- **Resource owner password credentials grant** (`grant_type=password`): removed by OAuth 2.1 and RFC 9700 §2.4. It hands the user's password to the client, can't do 2FA or passkeys, and trains users to type passwords into other apps. First-party apps use authorization code + PKCE in the system browser (RFC 8252).
- **Hybrid flows and every `response_type` other than `code`**: the same reasons as the implicit grant.
- **`code_challenge_method=plain`**: no protection against an intercepted authorization request.
- **HS256-signed tokens**: a shared secret would have to be given to every resource server.

## 4. Relationship to other packages

### 4.1 Connections used (integration map)

Only the six mechanisms, all from the published `@strutvane/framework` (peer + dev dependency). It imports no other add-on.

| # | Mechanism | What oauth-server uses |
|---|---|---|
| 1 | Contracts | `Actor` (with the new `ceiling`, §4.3), `IdentityDirectory` (new, §4.2), `TenantContext`, `HttpRequestHookPayload`, `Problem`, `ScreenRegistration` |
| 2 | Container tokens | Uses `IdentityDirectoryToken` (new; auth provides it), `PermissionProviderToken`, `ResourceCatalogToken`, `DatabaseConnectionToken`, `HooksToken`, `EventBusToken`, `LoggerToken`, `ClockToken`, `KeyringToken`, `CacheManagerToken`, `RateLimitStoreToken`, `ScheduleLockStoreToken` and `ScreenRegistryToken`. Provides its own `OAuthServerToken` (§11.4). The framework has no tenant-resolver or audit-sink token today: tenants come through `IdentityDirectory`, and audit records go out as domain events and structured log lines (§10.2) |
| 3 | Hooks | `http.onRequest`: `oauth.endpoints` (`before: 'auth.identity'`; answers `/oauth/*` and `/.well-known/*`) and `oauth.bearer` (`after: 'auth.identity'`; resolves an OAuth access token into an actor and a tenant, §4.4); `errors.register` |
| 4 | Domain events | reacts to auth's `auth.password.changed`, `auth.session.revoked`, `tenant.member.changed`, `tenant.suspended`, and the new `auth.user.deleted` / `auth.user.disabled` (§4.5); emits `oauth.*` events (§10.2) |
| 5 | Installer | `node strut install:oauth-server`, migrations, commands, config, `.env` keys, CSRF exemptions (package.json `strutvane` block, §11.1) |
| 6 | HTTP + manifest | the protocol endpoints, the management JSON API (framework routes), screen registrations |

### 4.2 The contract it needs from the identity provider: `IdentityDirectory`

The OAuth server needs answers it can't compute itself. They belong in **framework `/contracts`** (RFC-0001), not in auth. The consumer (oauth-server) and the provider (auth, or another identity package one day) must compile against one definition without importing each other, which is what contracts are for (integration map §2, row 1). The token lives in `/core` next to `PermissionProviderToken`.

```ts
// @strutvane/framework/contracts (proposed)

/** How the current browser session was established, for OIDC `auth_time`, `amr`, `max_age`. */
export interface SessionAssurance {
  /**
   * The session's actor. Kept here, although `http.onRequest` resolves an actor too, because
   * oauth-server's endpoints answer BEFORE `auth.identity` runs (§4.4) and because this one is
   * the cookie session's actor even when the request also carries `Authorization`.
   */
  readonly actor: Actor
  /**
   * Opaque id of the session FAMILY: stable for the whole sign-in, also across the provider's
   * own session-id rotations (login, privilege change). Never the cookie value.
   */
  readonly sessionHandle: string
  /** Epoch seconds of the last primary authentication (password, passkey, magic link). */
  readonly authenticatedAt: number
  /** RFC 8176 method references, e.g. `['pwd', 'otp']`, `['hwk', 'user']`. */
  readonly methods: readonly string[]
  /** The administrator's id while an administrator impersonates this user, else absent. */
  readonly impersonatorId?: string
}

/** OIDC standard claims a provider is willing to release about a subject. */
export interface SubjectClaims {
  readonly email?: string
  readonly emailVerified?: boolean
  readonly name?: string
  readonly givenName?: string
  readonly familyName?: string
  readonly picture?: string
  readonly locale?: string
  /** Epoch seconds. */
  readonly updatedAt?: number
}

/** A rebuilt actor and the tenant it acts in, as the request context needs them. */
export interface DelegatedIdentity {
  readonly actor: Actor
  /** Present exactly when `actor.tenantId` is; built with the provider's tenancy strategy. */
  readonly tenant?: TenantContext
}

/** The identity provider's answers, for packages that issue credentials on its behalf. */
export interface IdentityDirectory {
  /**
   * The browser session on this request, ignoring `Authorization`. `null` when there is none,
   * it expired, or it is only half established (second factor pending, required email
   * verification not done, a forced password change pending).
   */
  session(request: Request): Promise<SessionAssurance | null>
  /** The tenants `subjectId` may act in now (ids only). Empty when tenancy is off. */
  tenantsOf(subjectId: string): Promise<readonly string[]>
  /**
   * The actor and tenant a delegated credential acts as, rebuilt now from the user's current
   * state: `null` when the user is gone, disabled, locked, or not a member of `tenantId`.
   * The returned actor never carries `permissions` or `ceiling` (oauth-server strips them anyway).
   */
  actorFor(subjectId: string, options: { readonly tenantId?: string }): Promise<DelegatedIdentity | null>
  /** Standard claims for `subjectId`, or `null` when the user is gone or disabled. */
  claims(subjectId: string): Promise<SubjectClaims | null>
  /**
   * Where to send a browser to sign in (or sign in again) and come back, or `null` when the
   * provider serves no sign-in page (RFC-0030 kits `api` and `headless`). `returnTo` is a
   * same-origin path; the provider applies its own return-URL allow-list.
   */
  signInUrl(returnTo: string, options: { readonly reauthenticate: boolean }): string | null
}
```

- **Why a contract and not reading auth's tables:**
  - auth's schema is its own;
  - whether a user is disabled, locked or only half signed in is auth's decision;
  - `actorFor` must apply auth's current roles, team membership and tenancy strategy.

  Reading tables would couple two add-ons through a database schema, which the integration map does not allow.
- **Why `actorFor` on every use** (not only at issue): a removed employee's tokens must stop working at the next request, not at expiry. The answer is cached for at most 30 seconds per (subject, tenant) (§5.4).
- **Binding:** exactly one package may bind `IdentityDirectoryToken`; a second binding fails the boot. A third-party binder needs the `auth:providers` capability (docs/12 §3.6).
- **If no package provides it:**
  - only client credentials work (milestone A);
  - `/oauth/authorize` shows the server's own error page (`service_unavailable`);
  - discovery leaves out `authorization_code`, `refresh_token` and the OIDC fields;
  - the boot logs one `warn`.

  The same happens when `signInUrl()` returns `null`, unless the app names its own sign-in page in `config/oauth-server.ts` (`signInPath`).
- **auth's side:** auth already has every answer internally: `engine.authenticate`, session records, sign-in method data, team membership, and the `TenantContext` built in `middleware/core.ts`. Providing the token is a thin adapter in auth's provider.

### 4.3 Scopes are a ceiling, not a grant: `Actor.ceiling`

An OAuth access token for a user must never do more than **both** what the user may do **and** what the scopes allow (Passport's policy plus `tokenCan`).

auth needs the same rule for personal access tokens, and solves it privately:
- abilities ride in `actor.attrs.tokenAbilities`;
- the framework knows nothing of them, so auth refuses limited tokens on the app's own routes altogether (`insufficient_token_ability`, auth `src/provider.ts`).

Copying that private key into oauth-server would couple two add-ons through an undocumented attribute.

**Proposal:** a contract field, enforced by the framework wherever permissions are asked, for every package:

```ts
export interface Actor {
  // … existing fields …
  /**
   * The most this actor may do, whatever its roles and grants: permission patterns
   * (`invoice.view`, `invoice.*`, `*`). Absent means "no ceiling"; `[]` means "nothing".
   * Set only by the package that authenticated the request (a token's abilities or scopes).
   */
  readonly ceiling?: readonly Permission[]
}
```

**Enforcement (framework):**

1. **The framework wraps whatever is bound to `PermissionProviderToken`** when it is resolved, so no caller can reach an unwrapped provider. That covers:
   - the framework gate and `PolicyRegistry` class policies;
   - included-relation and `belongsTo` checks;
   - manifest pruning and RFC-0016 screen `permission`;
   - add-ons such as files, inspector, dashboards and log-viewer;
   - app code calling `app.make(PermissionProviderToken)`.

   For an actor with a ceiling:
   - `can(actor, action)` outside the ceiling → deny, without asking the provider;
   - `filterFor(actor, action)` outside the ceiling → `{ op: 'false' }` (no rows);
   - `filterableFields` is unchanged (row and field rules stay the provider's).
2. **One matcher**, defined once in `/core`, with the wildcard semantics of auth's `abilityGranted` (exact, `resource.*`, `*`). The wrapper and anything else that needs it use it. Type-level tests prove a ceiling can't be widened by type.
3. **Fail closed:** a malformed ceiling (not an array of permission strings) counts as `[]`.
4. **Several ceilings intersect, never overwrite.** A later `http.onRequest` handler that replaces the actor must carry the ceiling over. The framework intersects the ceiling of the actor before and after each handler, so a handler can't drop it. Tests prove `oauth.bearer` is the last handler that sets an OAuth actor.
5. **The ceiling travels with the actor** wherever the framework copies it: queued job context, domain-event metadata, `OAuthServerToken.verifyAccessToken`.
6. **A contract test** in the framework's provider test kit checks every path in item 1: a ceiling-`[]` actor always gets deny and `false`.

**auth** then moves PATs to `ceiling` in a minor, and can stop refusing limited tokens on app routes. That is auth's change; it is listed here because it removes a duplicate.

**oauth-server** sets `ceiling` to the union of the permissions the granted scopes map to (§11.2). OIDC scopes (`openid`, `profile`, `email`, `offline_access`) map to no permission, so a token with only those can call `/oauth/userinfo` and nothing else.

**The scope map is validated at boot** (§11.2). It refuses `*`, and it refuses permissions on `wildcardExclude` resources (identity, authorization, tenancy, audit) unless the scope is flagged `operatorOnly`. Only platform clients created by an operator may hold an `operatorOnly` scope.

### 4.4 Request flow and hook ordering

```text
http.onRequest:  oauth.endpoints  →  auth.identity  →  oauth.bearer  →  (routing, the gate)
                 (before auth)                         (after auth)
```

- **`oauth.endpoints`** (`before: 'auth.identity'`) answers the protocol paths. It reads the browser session only through `IdentityDirectory.session()`. Running first means:
  - auth's `tenancy.required` answer (`tenant_required`) can't block `/oauth/token`;
  - a bearer on the token endpoint is never mistaken for a PAT.
- **`auth.identity`** resolves cookie sessions and PATs. Today it already resolves a bearer that is not a PAT to no actor, without falling back to the cookie (auth `src/identity/native.ts`). **auth change:** for such a bearer, it also leaves `actor` and `tenant` unset and doesn't answer `tenant_required`.
- **`oauth.bearer`** (`after: 'auth.identity'`) runs only when the payload has no actor and the bearer is a JWT whose header `typ` is `at+jwt` or `application/at+jwt` (case-insensitive). It verifies the token (§5.4), then:
  - **user token:**
    1. calls `IdentityDirectory.actorFor(sub, { tenantId: claims.tenant })`; `null` → 401 `invalid_token`;
    2. refuses unless the returned `actor.tenantId` equals the token's `tenant` claim (both absent counts as equal);
    3. strips any `permissions` and `ceiling` from the actor, then sets `ceiling` from the token's scopes;
    4. sets **both** `actor` and `tenant` on the payload. The framework takes the request's tenant context and RLS setting from the payload's `tenant`, never from `actor.tenantId`.
  - **client credentials token:** a `service` actor:
    - id `oauth-client:<client id>`;
    - `roles` = the roles an operator assigned to the client (§5.2);
    - `ceiling` = the permissions of the granted scopes;
    - **never `permissions`**: in auth, `Actor.permissions` becomes an unconditional allow that ignores policies (auth `src/policy/policy.ts`, rule `actor-permission`);
    - a tenant client's actor gets `tenantId` and a `TenantContext` for its owner tenant.
  - **a token that fails verification** → 401 `invalid_token` with `WWW-Authenticate: Bearer error="invalid_token"` and no reason. Expired and forged look the same from outside; the reason goes to the audit event.
- **`X-Tenant-Id` is never honoured for OAuth actors.**
  - Today auth trusts that header for a `service` actor without a tenant (`trustedService` in auth `middleware/core.ts`), and a platform client's actor has exactly that shape.
  - **auth change, required before milestone A ships:** header trust depends on an auth-private marker that only auth sets on its own internal service actors, never on the actor's shape.
  - A regression test sends `X-Tenant-Id` with a platform client-credentials token.
- **Where tokens are accepted:**
  - bearer tokens only in the `Authorization` header, plus the form body for `/oauth/userinfo` (RFC 6750 §2.2); never in the query string;
  - no bearer on `/oauth/authorize`;
  - no session cookie on `/oauth/token`, `/oauth/revoke` or `/oauth/introspect`.

### 4.5 Events it reacts to

| Event (emitted by auth) | oauth-server's reaction |
|---|---|
| `auth.password.changed` | Revoke every grant of the user, and so its access and refresh tokens (`revokeOn.passwordChange`, default on) |
| `auth.session.revoked` | Revoke every grant of the user that was issued from a browser session. The payload carries only `userId` and `count`, no session handles, so revoking per session isn't possible until auth adds them (a later auth change, also needed for back-channel logout) |
| `tenant.member.changed` | When the affected member (`memberId`) was removed from the team, revoke that user's grants bound to that tenant. Removal is `role === null` (to be confirmed with auth) |
| `tenant.suspended` (docs/17 §5, planned in auth) | Revoke the tokens of the tenant's clients and every grant bound to the tenant |
| `auth.user.deleted`, `auth.user.disabled` (**new**; auth must add them) | Revoke everything of the user; on deletion, also delete its consents |

Events are at-least-once, and each reaction is an idempotent "revoke where not yet revoked". They are only the fast path: what makes a stale token useless, even when an event is lost, is `actorFor` on every request (§4.2).

### 4.6 Overlap with auth's own plans (a conflict this RFC resolves)

- **Client credentials.** docs/07 places them in auth three times: in §1 under machine auth, as an `oauth_clients` table in §2.3, and as a token kind in §3.1. **This RFC moves all three into oauth-server.**
  - auth keeps personal access tokens and its planned service accounts.
  - RFC-0030 already lists `oauthClient` in `wildcardExclude`, which stays valid; this RFC adds `oauthGrant` and `oauthConsent`.
- **Token mode.** docs/07 §3 also plans an auth "token mode" for SPAs and mobile: JWT + rotating refresh + JWKS, `auth:keys:rotate`, `AUTH_JWT_TTL`, `AUTH_REFRESH_TTL`, `/auth/refresh`, `/.well-known/jwks.json`.
  - None of it is implemented in auth 0.5.6.
  - With this add-on, it would be a second, non-standard way to do what authorization code + PKCE does.
  - Open question 1 asks the lead to drop it from auth.

## 5. Protocol design

### 5.1 Endpoints and request hygiene

| Method | Path | Authenticated by | Notes |
|---|---|---|---|
| GET | `/.well-known/openid-configuration` | none | `issuer` = the `APP_URL` origin (never `Host` or `X-Forwarded-Host`); CORS `*` without credentials |
| GET | `/.well-known/oauth-authorization-server` | none | RFC 8414, the same document |
| GET | `/oauth/jwks` | none | public keys only (`kid`, `alg`, `use: sig`); `Cache-Control: max-age=300`; CORS `*` without credentials |
| GET, POST | `/oauth/authorize` | browser session | `POST` (required by OIDC) is handled exactly like `GET`: it only validates and parks the request |
| GET | `/oauth/authorize/resume/<id>` | browser session | the parked request after sign-in (§5.3) |
| POST | `/oauth/authorize/decision` | browser session + the add-on's own CSRF token | the consent form's answer |
| POST | `/oauth/token` | client authentication (public clients: `client_id` only) | |
| POST | `/oauth/revoke` | client authentication | |
| POST | `/oauth/introspect` | client authentication; client must hold `introspect` | |
| GET, POST | `/oauth/userinfo` | OAuth access token with `openid` | claims filtered by granted scopes |
| GET | `/oauth/connected-apps` (+ `POST …/<grant>/revoke`) | browser session + CSRF | the user's own grants (§11.5) |
| — | `/api/oauth/*` | session or bearer + permission | management JSON API, served as **framework routes** (not through the hook), so the framework's CSRF, throttling and body limits apply |

**What the add-on enforces itself on every hook-answered response.** An `http.onRequest` answer skips routing and the framework body limit (docs/17 §4), so the add-on must do these itself, and a test proves each one:

- **Bodies:** `POST` protocol endpoints accept only `application/x-www-form-urlencoded`, read as a stream, capped at 16 KiB everywhere (not only on `/oauth/token`).
- **Parameters:**
  - duplicates are refused (RFC 6749 §3.1);
  - length caps: `state` 512, `nonce` 512, `scope` 1,024, `login_hint` 256, bearer tokens 4 KiB.
- **Caching:** `Cache-Control: no-store` and `Pragma: no-cache` on every protocol response (RFC 6749 §5.1).
- **HTML pages** (consent, errors, connected apps):
  - a strict CSP with a nonce and no scripts;
  - `form-action 'self'`, `frame-ancestors 'none'`, `X-Frame-Options: DENY`;
  - `Referrer-Policy: no-referrer` (RFC 9700 §4.2, §4.3);
  - every client-controlled string HTML-escaped, and host names shown in punycode.
- **State-changing browser posts** (`/oauth/authorize/decision`, connected-apps revoke) need both:
  - a same-origin `Origin` or `Sec-Fetch-Site: same-origin`;
  - a CSRF token bound to the parked request (or the page) and to the session handle.

**Framework CSRF exemptions.** The framework's CSRF middleware runs before hooks.
- These endpoints ignore cookies: `/oauth/token`, `/oauth/revoke`, `/oauth/introspect` and `/oauth/userinfo`. `POST /oauth/authorize` only parks a request.
- So a same-site public client whose `fetch` also carries a Lax session cookie must not get 419. The installer adds these paths to `config/session.ts` `csrf.except`, the framework's documented mechanism for "callback paths a third party posts to".
- The decision and connected-apps posts are **not** exempt: the add-on's own check above applies to them.

**CORS** on `/oauth/token`, `/oauth/revoke` and `/oauth/userinfo`:
- allowed origins come from the `https` redirect URIs of the registered public clients (scheme, host, port);
- credentials are never allowed, and `*` is never used;
- no CORS on `/oauth/authorize` or the HTML pages.

Protocol errors use the OAuth error format the specs require; the management API uses RFC 9457 problems (§10.3).

### 5.2 Clients

- **Types:** `public` (SPA, mobile, CLI: no secret, PKCE is the proof) and `confidential` (server-side apps, services).
- **Client id:** `svc_` + 22 base62 characters (public, not a secret). It can never equal a user's `sub` (RFC 9700 §4.15): user subjects are auth's user ids, and client-credentials tokens use `sub` = `oauth-client:<client id>`.
- **Client secret:** `svcs_` + 43 base62 characters + a 6-character checksum. It follows the PAT pattern, so secret scanners can match it.
  - It is shown **once**, and stored as a keyed digest (§6).
  - A second secret can be added for rotation; each secret has an expiry.
- **Client authentication in 0.1:** `client_secret_basic` (preferred) and `client_secret_post`; `none` for public clients. `private_key_jwt` is 0.2 (§3.2).
- **Redirect URIs** (T-01): registered as full strings and matched **exactly** (byte for byte, no normalisation). Rules at registration:
  - `https` only, except loopback IP literals `http://127.0.0.1` and `http://[::1]` for native apps, where **any port** matches at request time (RFC 8252 §7.3);
  - `localhost` (the name) is refused (RFC 8252 §8.3);
  - private-use schemes for native apps must contain a dot (reverse domain, `com.example.app:/cb`, RFC 8252 §7.1);
  - no fragment, no wildcards, no userinfo;
  - at most 2,048 characters, at most 10 per client;
  - `javascript:`, `data:`, `file:` and `vbscript:` are refused.
- **Grant types, scopes and roles** are allow-listed per client; a request outside them fails. **Roles** apply to client credentials only: they are names from the app's role map, assigned by an operator. A tenant client may hold only tenant roles.
- **Who may set what (T-23):**
  - only a platform operator sets `first_party`, `introspect`, `operatorOnly` scopes and platform ownership (`owner_tenant_id = null`). That takes the exact permission `oauthClient.manage-platform`, which no role has by default;
  - a tenant admin may create clients only for their own tenant, and only with scopes and roles within their own effective permissions at that moment;
  - a tenant client's grants are always bound to its owner tenant, and users who aren't members of it are refused.
- **Skipping consent** (first-party or remembered, T-24) is allowed only for confidential clients, or for public clients whose redirect URI is a claimed `https` URI (app links / universal links).
  - **Why:** with a private-use scheme or a loopback redirect, another app on the same device can register the same scheme and start its own flow with its own PKCE verifier (RFC 8252 §8.6).
  - **So for those clients:** the consent screen is **always** shown, and `prompt=none` answers `consent_required`.

### 5.3 Authorization code flow

1. **Client first.** `GET|POST /oauth/authorize` validates `client_id` and `redirect_uri` before anything else. If either is wrong, the error is shown on the server's own page and the browser is **never** redirected (RFC 9700 §4.11).
2. **The other parameters:**
   - `response_type=code`;
   - `code_challenge`: exactly 43 base64url characters, S256;
   - `scope`: a subset of the client's;
   - `state`: passed through unchanged; optional because PKCE is mandatory, but recommended;
   - `nonce`: optional, echoed exactly (OIDC Core §3.1.2.1);
   - `prompt`, `max_age`, `login_hint`.

   Errors from here on are redirected to the client with `error`, `state` and `iss`. For a client that isn't verified (no operator-verified domain), an interstitial naming the destination host comes first (RFC 9700 §4.18).
3. **Parking:** the validated request is stored in `oauth_authorization_requests` (10 minutes, single use), and the browser continues at `/oauth/authorize/resume/<id>`.
   - It is a path, not a `request` parameter, because OIDC already uses `request` for request objects.
   - Anonymous parking is capped per IP and per client (§10.1).
4. **Sign-in:** `IdentityDirectory.session(request)`.
   - No session, `prompt=login`, or `max_age` exceeded → redirect to `signInUrl('/oauth/authorize/resume/<id>', { reauthenticate })`.
   - `prompt=none` and no session → `login_required`.
5. **Impersonation:** an impersonated session (`impersonatorId` set) gets no code for a third-party client at all, including through remembered consent and `prompt=none` (→ `access_denied`), and never a refresh token.
   - First-party clients follow `impersonation.allowFirstParty` (default `false`).
   - Approving would otherwise let an administrator give the user's data away in the user's name.
6. **Tenant choice** (tenancy on): the grant is bound to one tenant.
   - The consent page offers `IdentityDirectory.tenantsOf(sub)`; for a tenant client, only its owner tenant.
   - A grant without a tenant (a platform actor) is possible only when every requested scope is flagged `platform`. Otherwise a platform administrator who approves an app would hand it platform roles ∩ scopes.
7. **Consent:** shown unless all three hold:
   - a stored consent covers every requested scope for (user, client, tenant);
   - skipping is allowed for this client (§5.2);
   - `prompt` isn't `consent`.

   `offline_access` always needs explicit consent (OIDC Core §11). The page names the client, its verified status, the scopes in plain language (catalog messages) and the redirect host. `prompt=none` with consent needed → `consent_required`.
8. **Decision:** `POST /oauth/authorize/decision`, bound to the parked request id and to the session handle that saw the page (§5.1).
   - The chosen tenant is checked again with `actorFor(sub, { tenantId })`.
   - Approve → store the consent, issue a code, `303` (never `307`, RFC 9700 §4.12) to `redirect_uri?code=…&state=…&iss=…`.
   - Deny → `access_denied`.
9. **Code:** 32 random bytes, base64url, **single use**, lifetime **60 seconds** (configurable, max 600), stored as a keyed digest. It records the client, redirect URI, PKCE challenge, scopes, nonce, tenant, subject, session handle and `auth_time`.
10. **Token request** (`grant_type=authorization_code`). The checks run **in this order**:
    1. authenticate the client;
    2. the code exists, hasn't expired and belongs to this client;
    3. `redirect_uri` equals the parked one;
    4. the PKCE verifier matches.

    Only then, in **one transaction**:
    - consume the code (`UPDATE … SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL`);
    - insert the grant;
    - set `code.grant_id`.

    A failed client authentication or PKCE check never consumes the code. If the code is already consumed (read after the row lock), the grant recorded in `grant_id` is revoked (RFC 9700 §4.5) and the attempt is audited.

### 5.4 Tokens

| Token | Format | Lifetime (default) | Stored |
|---|---|---|---|
| Authorization code | opaque, 256-bit | 60 s, single use | keyed digest |
| Access token | JWT, `typ: at+jwt` (RFC 9068), **ES256** | 10 min (max 1 h) | nothing per token; its grant is checked |
| Refresh token | opaque `svr_` + 256-bit + checksum | 30 days absolute per grant, 14 days idle, rotated on each use | keyed digest, with its grant id |
| ID token | JWT, **RS256** by default, ES256 per client (`id_token_signed_response_alg`) | 10 min | not stored |

- **Access token claims:**
  - `iss`, `sub`, `aud` (the app's resource identifier, default the `APP_URL` origin), `client_id`, `scope`;
  - `iat`, `exp`, `nbf`, `jti`;
  - `gid` (the grant id; opaque);
  - `auth_time` (user tokens only) and `tenant` (when bound).

  No personal data: anyone who holds a JWT can read it.
- **Verification** (the app's own resource server: `oauth.bearer`, `verifyAccessToken` and introspection):
  1. `typ` is `at+jwt`, so an ID token can't be used as an access token;
  2. `kid` names a key in the current verify set (`current` or `retired`). An unknown `kid` is refused. `jku`, `x5u`, `jwk` and `x5c` headers are ignored, never fetched;
  3. **the key decides the algorithm**, never the token header: `alg` must equal the key's `alg`, and `none` and `HS*` are refused;
  4. `iss` and `aud` match exactly; `exp` and `nbf` allow 30 s leeway;
  5. the grant `gid` exists and isn't revoked or expired, and its client isn't revoked (cached for 30 seconds). An unknown grant makes the token invalid, so a token the server never issued fails even with a valid signature from a leaked key;
  6. `jti` isn't on the denylist (individually revoked tokens, kept until they expire);
  7. `actorFor` (§4.4).

  So on the app's own resource server, a revoked token lives at most 30 seconds (documented).

  **Offline verifiers** (other services checking only the JWKS) can't see revocation. They must use introspection or accept the 10-minute window; the docs say so.
- **Client credentials grants:** one grant row per client, reused while active, so revoking the client revokes all its tokens at once.
- **Refresh rotation and reuse detection** (RFC 9700 §4.14.2):
  - **in one transaction:** `UPDATE oauth_refresh_tokens SET rotated_at = ? WHERE token_digest = ? AND rotated_at IS NULL AND revoked_at IS NULL`, plus inserting its successor;
  - **before issuing, check again:** the client isn't revoked, its scopes are still allowed, the consent is still there, and `actorFor` isn't `null`. On failure, revoke the grant;
  - **reuse:** presenting a token that was already rotated revokes the **whole grant**, which means its refresh tokens and, through `gid`, its access tokens. It emits `oauth.refresh_token.reused` and answers `invalid_grant`;
  - a token of an already revoked grant answers plain `invalid_grant` and triggers nothing new;
  - no grace window in 0.1: a client that loses the response signs in again.
- **Refresh tokens are issued** only with `offline_access` (with explicit consent), never to client credentials or impersonated sessions.
- **Revocation (RFC 7009):**
  - a client may revoke only its own tokens;
  - a token of another client gets 200 and changes nothing. This deviates from RFC 7009 §2.1 on purpose, so the endpoint can't reveal whether a token exists;
  - revoking a refresh token revokes its grant; revoking an access token adds its `jti` to the denylist.
- **Introspection (RFC 7662):**
  - only clients that hold `introspect` may call it;
  - it applies every verification step above, so a revoked grant, a revoked client or a removed user answers `{"active":false}`;
  - the answer never includes personal claims beyond `sub`.

### 5.5 ID tokens and UserInfo

- **ID token claims:**
  - `iss`, `sub`, `aud` (= client id), `exp`, `iat`, `auth_time`, `amr`, `at_hash`;
  - `nonce` (when sent);
  - `sid`: a per-client value derived from the session handle with HMAC, never the handle itself;
  - claims by scope: `profile` → name fields, `locale`, `picture`, `updated_at`; `email` → `email`, `email_verified`.

  `IdentityDirectory.claims()` is the only source.
- **Signing:** RS256 by default, because OIDC Core §15.1 makes RS256 mandatory for every OP, and it is the default `id_token_signed_response_alg` for clients that registered no metadata. ES256 can be chosen per client.
- **Subject identifiers:** `public` (the user id). Pairwise comes later (§3.2).
- **UserInfo** returns the same claims, read fresh, for a valid access token with `openid`.

## 6. Data model

Migrations follow the v2 add-on convention, as auth and inspector do:
- Schema-builder migrations that the installer copies into `database/migrations/` as internal tables (`{ internal: true }`);
- declared in the package.json `strutvane.installs` block (§11.1);
- run with `node strut migrate`.

Every table is a **platform table** (§9).

| Table | Key columns | Notes |
|---|---|---|
| `oauth_clients` | `id` (UUIDv7), `client_id` (unique), `name`, `type`, `owner_tenant_id` (nullable: platform client), `first_party`, `introspect`, `verified_domain`, `grant_types`, `scopes`, `roles`, `redirect_uris` (JSON), `created_by`, `created_at`, `revoked_at` | no secrets on this row |
| `oauth_client_secrets` | `id`, `client_id` (FK), `secret_digest`, `digest_key_version`, `hint` (last 4), `expires_at`, `created_at`, `revoked_at` | up to 2 active per client |
| `oauth_authorization_requests` | `id_digest` (unique), `client_id`, `params` (JSON, validated), `created_ip_prefix`, `expires_at`, `used_at` | parked requests, §5.3 step 3 |
| `oauth_authorization_codes` | `id`, `code_digest` (unique), `digest_key_version`, `client_id`, `subject_id`, `bound_tenant_id`, `redirect_uri`, `code_challenge`, `scopes`, `nonce`, `session_handle_digest`, `auth_time`, `expires_at`, `consumed_at`, `grant_id` | purged after expiry |
| `oauth_grants` | `id` (the `gid`), `client_id`, `subject_id` (null for client credentials), `bound_tenant_id`, `scopes`, `session_handle_digest`, `created_at`, `last_used_at`, `expires_at`, `revoked_at`, `revoked_reason` | one row per authorization; what "connected apps" lists |
| `oauth_refresh_tokens` | `id`, `grant_id` (FK), `token_digest` (unique), `digest_key_version`, `created_at`, `rotated_at`, `revoked_at`, `expires_at` | spent tokens kept until the grant expires, for reuse detection |
| `oauth_revoked_tokens` | `jti` (PK), `expires_at` | the denylist of individually revoked access tokens |
| `oauth_consents` | `subject_id`, `client_id`, `bound_tenant_id`, `scopes`, `granted_at`, `updated_at`; unique (`subject_id`, `client_id`, `bound_tenant_id`) | removed when a user revokes the app |
| `oauth_signing_keys` | `kid` (PK), `alg`, `public_jwk` (JSON), `private_jwk_sealed`, `state` (`next`/`current`/`retired`), `created_at`, `activated_at`, `retired_at`, `expires_at` | §7 |

- **Tenant columns** are `string(36)`, the type auth uses for team ids (`team_id`). They are named `owner_tenant_id` / `bound_tenant_id` because they are bindings, not RLS scopes (§9).
- **Every secret is stored as a keyed digest:** HMAC-SHA256 under `KeyringToken.derive('oauth-server.digest')`, the framework's own HKDF derivation from `APP_KEY`.
  - **Why keyed:** a database writer can't plant a refresh token or code of their choice, and a dump alone can't be used to test guesses.
  - **Key rotation:** `digest_key_version` records which `APP_KEY` made the digest. Verification tries the current key, then `APP_PREVIOUS_KEYS` (`deriveAll`), and re-digests on the next successful use.
  - Dropping an old key from `APP_PREVIOUS_KEYS` invalidates whatever hasn't been re-digested yet; the docs say so.
- **Session handles** are stored only as digests, so a database leak can't be joined to auth's sessions.
- **Indexes** on every digest column (unique), `expires_at` (purge), `grant_id`, (`subject_id`, `client_id`), `owner_tenant_id`, `bound_tenant_id`.
- **Engines:** PostgreSQL, MySQL and SQLite.
  - Single use and rotation rely on atomic conditional `UPDATE`s inside transactions, which all three provide.
  - Tests run on real engines (no SQL mocks), including concurrent redemption and rotation races.

## 7. Signing keys

- **The installer generates two keys** with WebCrypto, exported as JWK through `jose`:
  - an **ES256** key (P-256) for access tokens;
  - an **RS256** key (RSA 2048) for ID tokens (OIDC Core §15.1).

  EdDSA isn't offered in 0.1. This changes docs/12 §6 ("EdDSA default, ES256 option") for this package.
- **Stored in the database, sealed.** The private JWK is sealed with AES-256-GCM under `KeyringToken.derive('oauth-server.signing-key')`.
  - **Helper:** the framework's AEAD helper (`seal` / `openSealed`, `src/security/aead.ts`). Whether it is exported publicly today is *(unverified)*; if not, exporting it is a small framework change.
  - **Additional authenticated data:** `kid ‖ alg ‖ RFC 7638 thumbprint of the public key`.
  - **Check on load:** the public key is derived again from the unsealed private key and compared with `public_jwk`. A row that fails, or that has a public key but no valid sealed private key, is refused and stops the boot. So a database writer can't swap a public key, or insert a "retired" key of their own, to forge tokens.
  - `node strut key:rotate` re-seals the keys with the new `APP_KEY`.
  - **Why the database and not `.env`:**
    - rotation needs several keys at once (`next`, `current`, recently `retired`);
    - every instance must see the same set;
    - a PEM in an environment variable ends up in process listings, crash dumps and CI logs.

    This amends docs/12 §2, which lists JWKS keys under `.env` or a secret manager.
  - An external key source (KMS, Vault) comes later; 0.1 has no interface for it.
- **Key material never appears** in:
  - `.env.example`, logs or problem details;
  - `node strut doctor` output, which reports only `kid`, `alg`, state and age;
  - the inspector or the manifest.

  The add-on's own code never passes a JWK, code, token or secret to the logger (T-21).
- **Rotation** (`node strut oauth:keys:rotate`, and on a schedule, by default every 90 days), per algorithm:
  1. a `next` key is created and published in the JWKS **before** it signs anything, by default 24 h ahead (longer than any verifier's JWKS cache);
  2. it becomes `current`, and the old one becomes `retired`. A retired key stays published and accepted until every token it signed has expired (max token lifetime + leeway), then it is removed;
  3. scheduled rotation takes the scheduler's one-server lock (`ScheduleLockStoreToken`) and uses a conditional state transition, so two instances can't both create a `next` key;
  4. `--emergency` skips pre-publication and **removes the old key from the verify set immediately**, which invalidates every token it signed.

## 8. Threat model (OAuth 2.0 Security BCP, RFC 9700)

| # | Threat (RFC 9700 section) | Mitigation | Tested by (planned) |
|---|---|---|---|
| T-01 | Redirect URI manipulation, open redirect (§4.1, §4.11) | Exact string match. Loopback ports are free only for IP literals. Validation errors never redirect. The sign-in round trip carries a parked request id instead of the raw parameters | Attack tests with prefix, suffix, case, encoding, path-traversal, userinfo and IDN variants; fuzzed |
| T-02 | Code interception / injection (§4.5) | PKCE S256 mandatory; code bound to client, redirect URI and challenge | missing / plain / wrong verifier; code for client A redeemed by B |
| T-03 | Code replay | check order of §5.3 step 10; atomic consume + grant in one transaction; replay revokes the grant | concurrent redemption on each engine; a failed PKCE check doesn't burn the code |
| T-04 | CSRF on the redirect, login CSRF (§4.7) | PKCE; `state` passed through; the add-on's own CSRF + same-origin checks on its posts | tests |
| T-05 | Mix-up (§4.4) | `iss` in every authorization response (RFC 9207); `authorization_response_iss_parameter_supported: true` in discovery | test |
| T-06 | Refresh token theft (§4.14) | Rotation with reuse detection, which revokes the grant. Idle and absolute expiry. Bound to the client. Revoked on password change, sign-out everywhere and removal from the tenant | reuse and race tests |
| T-07 | Access token leakage and misuse (§4.9, §4.10) | 10-min lifetime; `aud` restricted; grant check and `jti` denylist; bearer only in the header; DPoP later (§3.2) | tests |
| T-08 | Token type and algorithm confusion | `typ` checked; the key decides `alg`; `none` / `HS*` refused; unknown `kid` refused; no remote key fetching | a JWT attack corpus (alg confusion, `kid` injection, `jku`/`x5u`/`jwk` headers) |
| T-09 | Clickjacking the consent page (§4.16) | `frame-ancestors 'none'`, `X-Frame-Options: DENY` | header test |
| T-10 | Client impersonating a resource owner (§4.15) | client-credentials `sub` is `oauth-client:<id>`, which can never equal a user id | test |
| T-11 | Client impersonation, secret guessing | 256-bit secrets as keyed digests, constant-time comparison; native apps are public clients and never get a secret | tests |
| T-12 | Consent phishing (a lookalike third-party client) | third-party consent always shown once; client name and redirect host (punycode) shown; "unverified" badge without an operator-verified domain | ui and page tests |
| T-13 | Privilege escalation through scopes | The framework's provider wrapper enforces the ceiling on every path (§4.3). The scope map refuses `*` and `wildcardExclude` resources unless `operatorOnly`. Per-client allow-lists | contract test: a ceiling-`[]` actor gets deny / `false` on every path |
| T-14 | Client credentials with unconditional grants | client actors carry roles and a ceiling, never `Actor.permissions` | policy test: a tenant client is still limited by policy conditions |
| T-15 | Cross-tenant use | Grants are bound to one tenant. `actorFor` returns the tenant context, and the token's tenant claim must match the actor's tenant. `X-Tenant-Id` is never honoured for OAuth actors (auth change, §4.4) | Cross-tenant attack suite on all three engines, including `X-Tenant-Id` sent with a platform client's token |
| T-16 | Stale authorization (user removed, disabled, tenant suspended) | `actorFor` on every request (30 s cache); refresh re-checks; event reactions | tests |
| T-17 | Impersonation abuse | no code and no refresh token for third-party clients from an impersonated session | test |
| T-18 | Malicious app on the same device claiming a native redirect (RFC 8252 §8.6) | no consent skipping for private-use-scheme and loopback redirects; `prompt=none` → `consent_required` | test |
| T-19 | Signing key theft or substitution | Private keys sealed under an `APP_KEY` subkey, with AAD bound to `kid`, `alg` and the thumbprint. The public key is derived again on load. Emergency rotation | tampered-row tests; redaction scan of every log and inspector record |
| T-20 | Brute force and enumeration | 256-bit values. Rate limits (§10.1). `invalid_client` answers the same for an unknown client, a wrong secret and a revoked client. Revocation always answers 200. Introspection answers `{"active":false}` without reasons | tests |
| T-21 | Secrets in logs | The add-on never logs codes, tokens, secrets, JWKs or form bodies. It registers only exact compound sensitive keys (`client_secret`, `code_verifier`, `refresh_token`, `authorization_code`, `client_assertion`), never bare `code`, `d`, `p`, `q` or `k`, which would hide unrelated fields such as `Problem.code` or a `q` search parameter. Request logs record route templates only | log scan test |
| T-22 | Denial of service | Body and parameter caps on every endpoint. Parked requests capped per IP and per client. Per-user caps on active grants. Limits on a public `client_id` also key on the IP (§10.1) | tests |
| T-23 | Privilege escalation through client management | scopes and roles within the creator's own permissions; protected fields operator-only; tenant clients bound to their tenant | API tests |
| T-24 | Credential leakage via Referer / history (§4.2, §4.3) | `Referrer-Policy: no-referrer` on every HTML page; codes are single use and short-lived | header test |
| T-25 | AS used as a phishing redirector (§4.18) | interstitial before error redirects to unverified clients | test |
| T-26 | 307 redirect re-posting credentials (§4.12) | only `303` after the decision POST | test |
| T-27 | Reverse proxy confusion about the issuer (§4.13) | `issuer` from `APP_URL`, never from `Host` or `X-Forwarded-Host` | test |

The add-on's repo carries the full STRIDE table and the attack tests before any code ("threat model before code"). The OpenID Foundation conformance suite runs in CI against a generated app. Its exact test plans are chosen when that job is written *(plan names unverified)*.

## 9. Tenancy

- **Clients** are of two kinds:
  - **platform clients:** `owner_tenant_id` is null; an operator creates them, and users of any tenant may use them;
  - **tenant clients:** a tenant admin creates them; only members of that tenant may use them, and their grants are always bound to it.
- **Grants, codes and tokens are bound to at most one tenant** (`bound_tenant_id`). `oauth.bearer` passes the access token's `tenant` claim to `actorFor`; no header can change it.
- **Client credentials** tokens of a tenant client act in that tenant. Those of a platform client act outside any tenant: a platform `service` actor with operator-assigned roles, which deny-by-default policies grant nothing tenant-wide unless a policy says so.
- **Storage decision: every `oauth_*` table is a platform table**, like auth's identity tables today (auth's `personal_access_tokens.team_id` is a binding column, not an RLS scope).
  - **Why not RLS:**
    - the protocol endpoints find a client by `client_id`, and a token by its digest, **before** any tenant is known: the caller is a client, not a user in a tenant;
    - under a RESTRICTIVE policy keyed on `app.tenant_id` (ADR-0007 rule 2), those lookups would see no rows;
    - the ways around that are a `SECURITY DEFINER` function or a `BYPASSRLS` role, and ADR-0007 rule 4 forbids both.
  - **What replaces RLS:**
    1. the tables are internal (`wildcardExclude`: `oauthClient`, `oauthGrant`, `oauthConsent`) and never served by the CRUD API;
    2. the protocol path reads them only by exact unique keys (`client_id`, digests, `gid`);
    3. the management surface (a tenant admin's clients, a user's connected apps) goes through one repository that always adds `owner_tenant_id = <actor tenant>` or `subject_id = <actor id>`, with generated cross-tenant tests on all three engines;
    4. the tenancy audit gets an **explicit, documented allow-list** of these tables (a framework `tenancyAudit` option). `node strut doctor` then reports them as "platform tables with tenant bindings", instead of the column names hiding them from the audit.
  - **The alternative:** a second runtime role with role-targeted policies (`TO oauth_protocol`, never `BYPASSRLS`). It adds a database role to every deployment, so it isn't proposed for 0.1 (open question 3).

## 10. Limits, audit, errors

### 10.1 Rate limits (framework `RateLimitStoreToken`; Redis in production via `@strutvane/redis`)

| Endpoint | Default |
|---|---|
| `/oauth/token` | **Confidential clients:** 60/min per client, counted **after** successful client authentication. **Public clients:** 30/min per (`client_id`, IP /64) and per refresh grant. **Failed client authentication:** 20/min per IP |
| `/oauth/authorize` (parking) | 30/min per IP /64; 300/min per client |
| `/oauth/authorize/decision` | 30/min per session |
| `/oauth/introspect` | 600/min per authenticated client |
| `/oauth/revoke` | confidential: 60/min per authenticated client; public: 30/min per (`client_id`, IP /64) |
| `/oauth/userinfo` | the app's `api` limiter |

- **Public clients:** a public `client_id` isn't a secret. A per-client bucket alone would let anyone block every user of a mobile app, hence the IP-keyed buckets.
- **Per-IP keys** follow auth's rules (docs/07 §3.2):
  - they use `clientAddress` (the socket peer, unless `trustProxy`);
  - an unknown address shares one bucket (fail closed);
  - IPv6 is counted per `/64`.
- **Over the limit:** 429 with `Retry-After`.
  - Protocol endpoints add the OAuth body `{"error":"temporarily_unavailable"}`, borrowed from the authorization-endpoint registry so OAuth clients can parse it.
  - The management API answers the generic `rate_limited` problem.

### 10.2 Audit and domain events

Every event goes out two ways:
- on the event bus (outbox, at-least-once, idempotency keys), where auth's audit, or a future audit package, records it;
- as a structured log line (docs/17 §3: nothing is silently dropped).

The events: `oauth.client.created`, `oauth.client.updated`, `oauth.client.secret_rotated`, `oauth.client.revoked`, `oauth.consent.granted`, `oauth.consent.revoked`, `oauth.grant.revoked` (with reason), `oauth.code.replayed`, `oauth.refresh_token.reused`, `oauth.client_auth.failed`, `oauth.token.rejected` (reason, never the token), `oauth.key.rotated`, `oauth.key.emergency_rotated`.

- Approvals record `impersonatorId` when present (first-party clients only).
- Successful token issuance is counted (metrics) and logged at `debug`, not audited one by one.
- No event carries a token, a secret, a code or a session handle.

### 10.3 Errors

- **Protocol endpoints answer in the OAuth wire format, not RFC 9457.**
  - This is a deliberate exception to "one error model" (ECOSYSTEM rule 5). RFC 6749, RFC 7009, RFC 7662 and OIDC require it, and it is recorded in RFC-0003.
  - Only registered codes are used: `invalid_request`, `invalid_client`, `invalid_grant`, `unauthorized_client`, `unsupported_grant_type`, `invalid_scope`, `access_denied`, `login_required`, `consent_required`, `interaction_required`, `invalid_token`, `insufficient_scope`, `temporarily_unavailable`, `server_error`.
  - `error_description` comes from the message catalog, in English (clients log it), and never echoes input.
- **On `/oauth/authorize`:** until the client and redirect URI are validated, every failure (including a missing `IdentityDirectory`) is the server's own HTML error page. After that, failures are redirected to the client; a missing provider becomes `temporarily_unavailable`.
- **Management API and boot** use RFC 9457 problems with catalog messages (RFC-0003).
  - Generic codes are reused where they fit, so ui's existing handling applies: `rate_limited`, `forbidden`, `not_found`, `service_unavailable`.
  - Package codes, only where nothing generic fits: `oauth_invalid_config`, `oauth_invalid_redirect_uri`, `oauth_scope_not_allowed`, `oauth_invalid_scope_map`, `oauth_signing_key_missing`, `oauth_signing_key_invalid`.
- **Fail closed at boot.** Each of these stops the boot, with a message naming the command that fixes it:
  - either algorithm has no `current` key;
  - a key row fails its integrity check;
  - the scope map is refused (§11.2);
  - `APP_URL` isn't `https` outside `APP_ENV=local`.

## 11. Developer experience

### 11.1 Install

`node strut add oauth-server` installs it; `node strut install:oauth-server` re-runs the install, idempotently. The naming follows auth (`install:auth`, `auth:*`), and social-login has no `oauth:` command today. The install:

1. registers the provider in `bootstrap/providers.ts`;
2. writes `config/oauth-server.ts` (when missing);
3. adds the `.env` keys (§11.2) to `.env`, and to `.env.example` with comments;
4. copies its migrations into `database/migrations/` and offers to run `node strut migrate`;
5. generates the two signing keys (§7);
6. adds the protocol paths to `config/session.ts` `csrf.except` (§5.1);
7. with auth present, registers these permission names, which no role has by default: `oauthClient.viewAny`, `oauthClient.create`, `oauthClient.update`, `oauthClient.revoke` and `oauthClient.manage-platform`. `oauthClient` is a `wildcardExclude` resource, so `admin`'s `'*'` doesn't reach them;
8. prints the discovery URL and the next command (`oauth:client:create`), never a secret.

**The package.json `strutvane` block** declares the installer, commands, migrations, config, env keys and routes (`strutvane.installs`), as auth and inspector do.

**Install order doesn't matter** (docs/17 §6):
- installing auth **after** oauth-server registers the permission names through the same `enhances` step;
- from then on `IdentityDirectory` is bound, and the milestone B features switch on at the next boot;
- without auth, the installer says that only client credentials are available until auth is installed.

### 11.2 Config and `.env`

```dotenv
# ─── OAuth server (@strutvane/oauth-server) ─────────────────────
OAUTH_SERVER_ENABLED=true                # false: no routes, no hooks, nothing served
OAUTH_SERVER_ACCESS_TOKEN_TTL=600        # seconds, max 3600
OAUTH_SERVER_REFRESH_TOKEN_TTL=2592000   # absolute seconds per grant
OAUTH_SERVER_REFRESH_IDLE_TTL=1209600    # seconds without use
OAUTH_SERVER_CODE_TTL=60                 # seconds, max 600
OAUTH_SERVER_KEY_ROTATION_DAYS=90
```

No secret lives in `.env` for this package:
- client secrets are keyed digests in the database;
- signing keys are sealed in the database under `APP_KEY`, which already exists.

```ts
// config/oauth-server.ts (written in the framework's config-file form)
export default defineConfig((env) => ({
  enabled: env.boolean('OAUTH_SERVER_ENABLED', true),
  audience: env.string('APP_URL'),
  scopes: {
    'invoices:read': { permissions: ['invoice.viewAny', 'invoice.view'], description: { key: 'oauth.scope.invoices_read' } },
    'invoices:write': { permissions: ['invoice.create', 'invoice.update'], description: { key: 'oauth.scope.invoices_write' } },
    // platform: true  → may be granted without a tenant (§5.3 step 6)
    // operatorOnly: true → may name wildcardExclude resources; only operator-made platform clients
  },
  revokeOn: { passwordChange: true },
  impersonation: { allowFirstParty: false },
  signInPath: null,                      // a custom sign-in page when the identity provider has none
}))
```

**Scope map validation at boot** fails closed only where there is a source of truth to check against:
- a malformed permission pattern, `*`, or a `wildcardExclude` resource without `operatorOnly` stops the boot (`oauth_invalid_scope_map`);
- the resource part of each permission is checked against `ResourceCatalogToken`;
- a permission that no resource declares (for example a custom route's `reports.read`) logs one `warn` instead of failing. No permission catalog contract exists that could prove it wrong.

### 11.3 Commands

| Command | What it does |
|---|---|
| `oauth:client:create <name>` | **Options:** `--public` \| `--confidential`, `--redirect <uri>` (repeatable), `--grant <type>` (repeatable), `--scope <scope>` (repeatable), `--role <role>` (repeatable, client credentials), `--first-party`, `--introspect`, `--tenant <id>`. **Output:** prints the client id. For a confidential client it prints the secret **once** to an interactive terminal; that is refused when stdout isn't a TTY or `CI` is set. **`--secret-file <path>`** writes the secret instead: the file is created exclusively (`wx`), symlinks are refused, a path inside the git working tree is refused unless git-ignored, and the mode is 0600 (with a warning that Windows doesn't enforce it) |
| `oauth:client:list` | id, name, type, tenant, grants, redirect hosts, created, last used; never secrets (`--json`) |
| `oauth:client:secret <client id>` | rotate a client's secret (`--keep-old <hours>` keeps the previous one valid for a while) |
| `oauth:client:revoke <client id>` | revokes the client and every grant and token of it |
| `oauth:keys:rotate` | §7; `--emergency` drops the old key from the verify set at once |
| `oauth:keys:list` | `kid`, `alg`, state, age; never key material |
| `oauth:purge` | Deletes expired codes, parked requests, denylist entries, and expired or long-revoked grants with their refresh tokens. Idempotent; also scheduled hourly through the framework scheduler |

Destructive commands follow the framework's guard: exact name, and `--force --i-understand` outside local environments (docs/12 §3.1). Commands act as the platform operator; tenant admins manage their clients through the JSON API.

### 11.4 App code

```ts
// require a scope on a hand-written route, on top of the permission check the framework already does
router.get('/api/reports', reportsController.index).middleware(oauthScope('reports:read'))
```

- `oauthScope(scope)` refuses (403 `insufficient_scope`) an OAuth actor whose token lacks the scope. Other actors (sessions, PATs) are judged by their permissions alone.
- `OAuthServerToken.verifyAccessToken(jwt)` returns the same `DelegatedIdentity` that `oauth.bearer` would, for tokens received outside HTTP (a websocket handshake). It never trusts `X-Tenant-Id`, or any other input, for the tenant.
- There is no in-process "issue a token for user X" helper, on purpose: it would bypass consent.

### 11.5 Screens and pages

- **Consent, error, interstitial and connected-apps pages** are served by oauth-server itself:
  - minimal server-rendered HTML, with no scripts and the headers of §5.1 (the RFC-0026 form pattern);
  - localised through the catalog;
  - this keeps the add-on working with auth kits that have no ui (`api`, `headless`, RFC-0030);
  - a ui-drawn consent page in the app's design needs a new generic screen type in RFC-0016 (open question 7).
- **Connected apps** (`/oauth/connected-apps`):
  - only for `actor.type === 'user'`;
  - lists and revokes the grants where `subject_id = actor.id`, the way auth gates `/account/tokens`;
  - needs no permission, so nothing is added to the owned role map.
- **Admin screens:** read-only `table-timeline` screens (RFC-0016), registered through `ScreenRegistryToken` over the management JSON API, with `permission: 'oauthClient.viewAny'`:
  - "OAuth clients" (`audience: 'any'`): operators see platform clients, tenant admins see their tenant's;
  - "OAuth grants".

  Creating, rotating and revoking go through the JSON API and the `oauth:*` commands in 0.1, because RFC-0016's screen types have no forms or row actions. An actions screen type is an RFC-0016 follow-up.
- No UI code in the add-on, and no import of ui.

## 12. Library choice

Facts checked on **2026-12-28** with `npm view <pkg>` and `gh api repos/<repo>` unless marked otherwise.

| Library | Role | Version | Licence | Maintenance | Size / deps | Fit |
|---|---|---|---|---|---|---|
| [`jose`](https://github.com/panva/jose) (panva) | JWS/JWT/JWK/JWKS primitives | 6.3.1 | MIT | pushed 2026-12-12; ~7.9k stars | 226 KB unpacked, **0 dependencies**; Web Crypto, runs on Node, Bun, Deno, Workers | **Use.** Already the primitive docs/12 §1 names |
| [`oauth4webapi`](https://github.com/panva/oauth4webapi) (panva) | OAuth/OIDC **client** ("Low-Level OAuth 2 / OpenID Connect Client API") | 3.8.9 | MIT | pushed 2026-12-10 | 327 KB, 0 deps | **Not a server building block.** Use it as a dev-only, independent test client, with `openid-client` 6.9.1 (which builds on it), to prove interoperability |
| [`oidc-provider`](https://github.com/panva/node-oidc-provider) (panva) | complete OAuth 2.0 / OIDC server | 9.16.4 | MIT | Pushed 2026-12-26; ~3.9k stars. One maintainer (its README says "sole maintainer"). OpenID Certified for the Basic, Config, Form Post, Back-Channel Logout, RP-Initiated Logout, FAPI 1.0, FAPI CIBA and FAPI 2.0 profiles (README, read 2026-12-28) | 567 KB; deps `koa` ^3.3.1 (18 direct dependencies of its own), `jose`, `debug` | **Strong, but a poor fit** (below) |
| [`@node-oauth/oauth2-server`](https://github.com/node-oauth/node-oauth2-server) | OAuth 2.0 server core | 5.3.1 | MIT | pushed 2026-12-17; 30 open issues | 151 KB; 3 deps | No OIDC. Its README (read 2026-12-28) doesn't mention revocation, introspection or discovery, and it still ships the password grant. **Not recommended** |
| `oauth2-server` (the old name) | — | 3.1.1 | MIT | last publish 2022-06 | bluebird, lodash 4.17.19 | **Abandoned**; superseded by the one above |
| [`@better-auth/oauth-provider`](https://github.com/better-auth/better-auth) | Better Auth plugin | 1.7.32 | MIT | pushed 2026-12-27 | 679 KB; zod, jose; needs `better-auth` (16 direct deps) | Tied to Better Auth's engine, which ADR-0023 replaced with auth's native engine as the default. An add-on can't sit on another add-on's engine. **Not usable** |
| [`@openauthjs/openauth`](https://github.com/anomalyco/openauth) | standalone auth server | 0.4.3 | MIT (repo; npm metadata has no licence field) | Last npm publish 2025-03-22; 153 open issues. GitHub redirects `toolbeam/openauth` to `anomalyco/openauth` | pins `jose` 5.9.6 | Pre-1.0, stale releases, its own storage and UI model. **Not recommended** |

**Recommendation:** build the protocol inside the add-on on `jose` plus the framework's crypto (`KeyringToken`, AEAD). Test it with `oauth4webapi`/`openid-client` and the OpenID conformance suite.

`oidc-provider` is the most complete and certified server in the Node ecosystem. Here is why we don't wrap it anyway:

- **Request model.** It is a Koa application mounted on Node `req`/`res` (README: "connect, express, fastify, hapi, or koa"). Strutvane's HTTP layer is Hono with Fetch `Request`/`Response`, and add-ons answer through `http.onRequest`, which hands them a `Request`. Wrapping it needs a fake Node request/response bridge on every OAuth call.
- **Storage model.** It persists through its own adapter interface and model shapes. Mapping those onto framework migrations, three database engines, tenant bindings and the keyed digests above would be a second data layer, whose shapes can change with its upgrades.
- **Interaction model.** Login and consent are its "interactions". Joining them to auth's session through `IdentityDirectory` is possible, but means two session concepts in one request.
- **Dependencies.** Koa and its 18 direct dependencies would come into every app that installs the add-on, against the dependency budget (auth today has one runtime dependency).
- **Upgrades.** Its experimental features may break in minor releases (its README says so for them), and a wrapper's security depends on tracking a large configuration surface.

**What we give up:** certification and FAPI breadth on day one, and years of someone else's edge-case fixes.

**How we make up for it:**
- a deliberately small 0.1 (§3.1: no hybrid flows, no dynamic registration, no JAR/JARM);
- conformance tests in CI from the first release;
- an external review of the protocol code before 1.0 (docs/12 §12 already plans one for auth);
- `oidc-provider` stays the documented **exit**. If a later need (FAPI 2.0, CIBA) outgrows the in-house core, a 1.x can switch the engine behind the same endpoints and contracts.

## 13. Compatibility and migration

- New package: nothing to migrate.
- **Framework (a 0.6.x minor):**
  - `Actor.ceiling` (optional, new);
  - the ceiling wrapper around `PermissionProviderToken`, with its matcher and contract test;
  - `IdentityDirectory`, `SessionAssurance`, `SubjectClaims`, `DelegatedIdentity`, and `IdentityDirectoryToken` (single binding);
  - a `tenancyAudit` allow-list option;
  - the AEAD `seal`/`openSealed` export, if it isn't public yet.

  Nothing existing changes, and the wrapper is a no-op for actors without a ceiling.
- **auth (a minor after the framework):**
  - required for milestone A: header tenant trust by an auth-private marker, not by actor shape (§4.4);
  - required for milestone B:
    - provide `IdentityDirectoryToken`;
    - leave non-PAT bearer requests alone, with no `tenant_required` answer (§4.4);
    - emit `auth.user.deleted` and `auth.user.disabled`;
    - add `oauthGrant` and `oauthConsent` to the generated `wildcardExclude`;
  - optional:
    - move PAT abilities to `ceiling`, and fix the stale comment in `src/engine/services/tokens.ts` that says abilities ride in `Actor.permissions`;
    - add session handles to `auth.session.revoked`.
- **docs/17 rows to add on acceptance:**
  - **§3:**
    - `IdentityDirectory` (provided by auth; used by oauth-server; if missing: client credentials only);
    - `OAuthServerToken` (provided by oauth-server; used by app code);
    - oauth-server in the "used by" columns of `ScreenRegistry` and `PermissionProvider`;
    - the ceiling sentence: the framework wraps every resolved `PermissionProvider`.
  - **§4:** `http.onRequest` `oauth.endpoints` (before `auth.identity`) and `oauth.bearer` (after it).
  - **§5:**
    - the `oauth.*` events;
    - the auth events it consumes, none of which are on the map today: `auth.password.changed`, `auth.session.revoked`, `tenant.member.changed`, `tenant.suspended`;
    - the two new auth events.
  - **§6:** oauth-server × framework, × auth (both directions), × ui.
  - **§6.1:** its migrations, commands and installer contributions.
  - **§7:**
    - "framework + oauth-server": client credentials only, if a `PermissionProvider` is bound;
    - "framework + auth + oauth-server": everything;
    - "framework + auth (kit `api` / `headless`) + oauth-server": client credentials, or authorization code with `signInPath`;
    - a `tenancy.required` scenario.
- **Peer range:** `@strutvane/framework` from the first version that ships the framework items above.

## 14. Alternatives considered

- **Inside `@strutvane/auth`** (docs/07's original plan for client credentials). Rejected:
  - most apps never need an authorization server;
  - it is a large, security-critical surface (keys, consent, third-party clients);
  - as an add-on it can be absent, reviewed separately, and released on its own cadence.

  Laravel keeps Passport separate from Fortify and Sanctum for the same reason.
- **Wrap `oidc-provider`.** See §12.
- **Point apps at an external IdP** (Keycloak, Ory Hydra, Auth0, Entra ID). That is always possible, and auth's SSO covers consuming one. It doesn't serve the many B2B apps that must *be* the provider for their own partners, without running another server.
- **Opaque access tokens.** Revocation is simpler, but every external resource server would need introspection. Not offered in 0.1; the JWT shape is also how `oauth.bearer` recognises its tokens.
- **Row-level security on the protocol tables** with a definer function or a privileged role. Rejected by ADR-0007 rule 4 (§9).

### 14.1 Why not a plugin?

It is one: an optional add-on in its own repo, installed with `node strut add oauth-server`, depending only on the published framework.

It is first-party because it sits on the most sensitive boundary of an app. It mints credentials for the app's users, so it must track auth's session semantics, the framework's authorization and its redaction, release by release. It is also in the Laravel-parity set (docs/20, Passport).

## 15. Open questions for the lead

1. **auth's planned "token mode"** (JWT + refresh for SPA and mobile, docs/07 §3): drop it from auth in favour of this add-on's authorization code + PKCE? Recommended: yes, so there is one standard way.
2. **`Actor.ceiling` and the provider wrapper** (§4.3): accept the contract change? It also lets auth stop refusing limited personal access tokens on app routes.
3. **Platform tables vs a second database role** for the OAuth tables (§9). Either:
   - platform tables with the repository rule, cross-tenant tests and a doctor allow-list (recommended); or
   - an `oauth_protocol` role with role-targeted policies.
4. **Client roles:** client-credentials clients carry operator-assigned role names from the app's role map (§5.2). Should auth own them instead, as service-account records (docs/07 §3.1), with each client pointing at one? The first works today; the second keeps every role assignment in auth.
5. **RS256 key size:** 2048 (proposed) or 3072?
6. **Consent skipping for first-party public clients** is refused unless they use claimed `https` redirects (§5.2). Is that acceptable for the lead's own mobile apps? Or should first-party native apps get an exception, with the risk documented?
7. **Consent page look:** server-rendered by the add-on in 0.1 (works without ui), with a ui `consent` screen type later (an RFC-0016 amendment)?
8. **Delivery order:** milestone A (client credentials, discovery, JWKS, revocation, introspection) first as 0.1.0, then milestone B (authorization code, OIDC, consent) as 0.2.0? Or both together in 0.1?

### Answered on acceptance (2026-12-28)

The project lead accepted this RFC with these answers (decision #154):

1. **auth's token mode:** yes. auth drops its planned token mode; SPAs and mobile apps use this add-on's authorization code + PKCE.
2. **`Actor.ceiling` and the provider wrapper** (§4.3): yes, both are accepted.
3. **OAuth tables:** platform tables, with the repository rule, cross-tenant tests and a doctor allow-list (§9). No second database role.
4. **Client roles:** for now, client-credentials clients carry role names from the app's role map (§5.2). auth-owned service accounts come later.
5. **RS256 key size:** 2048-bit keys.
6. **Consent skipping:** no exception for first-party native apps without claimed `https` redirects. The rule in §5.2 stands.
7. **Consent page:** yes. The add-on serves a server-rendered page in 0.1; a ui `consent` screen type follows later (an RFC-0016 amendment).
8. **Delivery order:** yes. Milestone A ships as 0.1.0, then milestone B as 0.2.0.

## 16. Testing plan (summary)

- **Before code:** unit and attack tests for every row of §8. The JWT and parameter parsers are fuzzed (fast-check).
- **Real engines** (PostgreSQL, MySQL, SQLite): single use, rotation races, purge and cross-tenant isolation.
- **Interoperability:** `oauth4webapi` and `openid-client` as independent clients, covering:
  - authorization code + PKCE, with and without `nonce`;
  - refresh rotation and client credentials;
  - revocation and introspection;
  - discovery and JWKS rotation.
- **The framework contract test** for the ceiling wrapper (§4.3).
- **The OpenID conformance suite** in CI against a generated app (plans chosen when the job is written).
- **Gates:** coverage thresholds 90/90/85/90, and the security-reviewer runs on the package before its first PR (decision #134).

## 17. Review log

- **2026-12-28: first draft.**
- **2026-12-28: security review** (security-reviewer agent, which read auth and framework `origin/main`). Applied:
  - the ceiling is enforced by wrapping every resolved `PermissionProvider`, with `filterFor` → `false`, intersection and propagation (C1);
  - client-credentials actors carry roles, never `Actor.permissions`, which auth treats as an unconditional allow (H1);
  - `actorFor` returns the tenant context, and `oauth.bearer` sets both, with a claim check (H2);
  - no consent skipping for private-use-scheme and loopback redirects (H3);
  - auth must stop trusting a service actor's shape for `X-Tenant-Id` (H4);
  - all eleven medium findings:
    - hook ordering;
    - atomic rotation without a grace window;
    - the code-redemption order, with `grant_id`;
    - the grant check replacing per-token rows;
    - key-row integrity;
    - RS256 for ID tokens, and `nonce` optional;
    - keyed digests with key versions;
    - client-management escalation rules;
    - impersonation;
    - `IdentityDirectory` fail-closed wording and `tenantsOf`;
    - the tenancy decision;
    - public-client rate limits;
  - every low finding:
    - CSRF exemptions and CORS;
    - an issuer with a path moved to later;
    - the `resume` path;
    - spec citations;
    - the RFC 7009 deviation stated;
    - PKCE challenge length;
    - explicit consent for `offline_access`;
    - request caps and parked-request caps;
    - logos moved to later;
    - introspection checks;
    - narrow redaction keys;
    - `--secret-file` safety;
    - the rotation lock;
    - single binding of `IdentityDirectoryToken`.
- **2026-12-28: architecture review** (architecture-reviewer agent). It read local worktrees, not `origin/main`, so its code-dependent findings were checked against `origin/main` before they were applied. Applied:
  - **must-fix:**
    - event names and payloads: `tenant.member.changed` with `memberId`, and `auth.session.revoked` carries no session handles (M1);
    - the definer option dropped and the tenancy design decided (M2);
    - permission names on the `oauthClient` resource type, and no `connectedApps` permission (M3);
    - read-only screens and add-on-served pages instead of RFC-0016 forms (M4);
    - the add-on's own CSRF, body caps and headers on hook-answered responses, and the management API as framework routes (M5);
    - the scope map validated against `ResourceCatalog`, with a warning for undeclared permissions (M6);
  - **should-fix:**
    - the scope of ceiling enforcement (S1);
    - `sessionHandle` as a session family, and a nullable `signInUrl` (S2);
    - the framework keyring and AEAD (S3);
    - exact token names (S4);
    - the v2 migration and `installs` convention, and the reverse install order (S5);
    - the docs/07 and docs/12 amendments, and an ADR (S6);
    - the docs/17 rows (S7);
    - generic error codes and the wire-format exception (S8);
    - narrow redaction keys (S9);
    - cuts from 0.1: opaque format, pairwise subjects, external key source, `tenantPolicy`, EdDSA, grace window, table prefix; and grant-based revocation (S10);
    - CORS (S11);
    - the delivery order (S12);
    - OAuth 2.1 draft cited by section title (S13).
  - **Not applied:** dropping `SessionAssurance.actor` (S2). It is kept because the endpoints answer before `auth.identity`, and the contract says so.
