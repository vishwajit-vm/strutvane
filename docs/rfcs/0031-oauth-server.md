# RFC-0031: OAuth server: OAuth 2.1 / OpenID Connect provider (`@strutvane/oauth-server`)

- **Status:** Draft (design only; nothing here is implemented)
- **Created:** 2026-12-28
- **Affects:**
  - new add-on `@strutvane/oauth-server` (repo `vishwajit-vm/strutvane-oauth-server`, catalogue #29);
  - `@strutvane/framework`: two contract additions in `/contracts` (§4.2, §4.3) and one check in its authorization gate (§4.3);
  - `@strutvane/auth`: provides one new container token (§4.2) and emits two new domain events (§4.5);
  - `@strutvane/ui`: none in 0.1 (client management uses existing generic screens; the consent page is served by the add-on itself, §11.5);
  - create-strutvane: a catalogue entry (#29).
- **Amends (once accepted):**
  - [RFC-0001](0001-contracts-v0.md): `Actor.ceiling` and the `IdentityDirectory` contract (§4.2, §4.3);
  - [docs/17](../17-integration-map.md) §3, §4, §5, §6, §7 (rows listed in §13);
  - [docs/07](../07-package-auth.md) §1 and §3.1: "OAuth 2.1 client credentials" and the `oauth_clients` table move out of auth into this add-on (§4.6);
  - [docs/12](../12-security-model.md) §3.3: the "OAuth/OIDC attacks" and "Token theft" rows gain a pointer to §8 here.
- **Related:** ADR-0007 (tenancy, RLS), ADR-0008/0017 (policy semantics), ADR-0022 (logging and redaction), ADR-0023 (native identity engine default), RFC-0003 (problems and catalogs), RFC-0016 (screens), RFC-0026 (developer-tool tokens, same no-script form pattern), RFC-0030 (auth kits; names this add-on in its §6).
- **Read against (the published code is the truth):** framework v0.5.8 (`origin/main`), auth v0.5.6 (`origin/main` `077a441`).

## 1. Summary

Laravel Passport for Strutvane. With `@strutvane/oauth-server` installed, an app becomes an **OAuth 2.1 authorization server and OpenID Connect provider**: other apps "sign in with" it, third parties call its API on a user's behalf after the user agrees, its own mobile and single-page apps get tokens the standard way, and machine clients get tokens with the client credentials grant.

```text
node strut add oauth-server                     # installs, migrates, generates the first signing key
node strut oauth:client:create "Mobile app" --public --redirect com.example.app:/callback
node strut oauth:client:create "Billing sync" --confidential --grant client_credentials --scope invoices:read
```

```text
GET  /.well-known/openid-configuration            discovery (RFC 8414 + OIDC Discovery)
GET  /oauth/jwks                                  public signing keys
GET  /oauth/authorize                             authorization code + PKCE, consent
POST /oauth/token                                 code, refresh_token, client_credentials
POST /oauth/revoke                                RFC 7009
POST /oauth/introspect                            RFC 7662
GET  /oauth/userinfo                              OIDC UserInfo
```

**Who stays responsible for what:** `@strutvane/auth` is still the identity provider (users, passwords, sessions, 2FA, passkeys, teams). The OAuth server never signs anyone in. It asks auth, through a container token, "who is signed in on this request, and how recently?", and "is this user still allowed to act, as which actor?" (§4.2). It never imports auth.

**Defaults:** PKCE (S256) always, exact redirect URIs, single-use 60-second codes, 10-minute access tokens, rotating refresh tokens with reuse detection, every secret hashed at rest, signing keys encrypted at rest, deny by default.

## 2. Motivation

- **The lead's direction (27 Dec):** every kind of auth should be available and chosen per need, the way Laravel offers Breeze, Jetstream, Sanctum, Fortify, Passport and Socialite. RFC-0030 covers the first four as auth kits and names this add-on as the Passport equivalent.
- **Real B2B needs auth can't meet:**
  - an integration partner's app acting for a customer's user, with the user's consent and a revocable grant;
  - "Sign in with <YourApp>" for a company's other internal apps (one identity, many apps);
  - native mobile apps, where OAuth 2.1 with PKCE in the system browser is the current best practice (RFC 8252) and personal access tokens are the wrong tool;
  - machine-to-machine clients that should not hold a user's token.
- **Doing it by hand is where security goes wrong.** Redirect matching, code replay, refresh-token theft, mix-up attacks and open redirects are the classic OAuth bugs (RFC 9700). One reviewed implementation, tested once, beats every app writing its own.

### 2.1 Which one do I need?

| Need | Use | Why |
|---|---|---|
| Your own web app (same origin) | **auth** cookie sessions | Simplest and safest: httpOnly cookies, CSRF protection, nothing to store in JavaScript |
| A script, CLI or CI job acting as **you** | **auth** personal access tokens (Sanctum-like, `svp_…`) | One user makes one token for themselves; no client registration, no consent screen |
| Your own SPA on another origin, or your own mobile app | **oauth-server**: authorization code + PKCE, public client | The standard flow for apps that can't keep a secret; refresh rotation and revocation built in |
| A third-party app acting for your users | **oauth-server**: authorization code + PKCE, confidential client, consent screen | The user sees who asks for what, agrees, and can revoke later; the third party never sees a password |
| "Sign in with <YourApp>" for other apps | **oauth-server**: OpenID Connect (ID token, UserInfo, discovery) | Standard OIDC, so any OIDC client library works |
| A backend service with no user | **oauth-server**: client credentials | The token is the client's own, limited by scopes |
| Your users signing in **with** Google, GitHub, Microsoft | **social-login** | That is the opposite direction (your app is the client) |

**Personal access tokens vs OAuth access tokens:**

| | auth PAT | oauth-server access token |
|---|---|---|
| Made by | the user, for themselves | a client, through a flow the user agrees to (or the client alone, for client credentials) |
| Lifetime | long (1 year by default) | short (10 minutes), renewed with a rotating refresh token |
| Format | opaque `svp_…`, looked up by digest | signed JWT (RFC 9068), checked by signature plus a revocation lookup (§5.4) |
| Limits | abilities chosen by the user | scopes the client asked for and the user granted |
| Revoked by | the user, a password reset | the user (connected apps), an admin, the client, password reset, sign-out everywhere |
| Standards | none needed | OAuth 2.1, OIDC, RFC 7009, RFC 7662 |

## 3. Scope

### 3.1 In 0.1

| Feature | Spec | Notes |
|---|---|---|
| Authorization code with PKCE, **PKCE mandatory** for every client, `S256` only | OAuth 2.1 draft §4.1, RFC 7636 | `plain` refused; a request without `code_challenge` refused (`invalid_request`) |
| Client credentials | OAuth 2.1 §4.2 | confidential clients only |
| Refresh tokens, **rotated on every use, with reuse detection** | OAuth 2.1 §4.3, RFC 9700 §4.14 | reuse of a spent refresh token revokes the whole grant (family) |
| Token revocation | RFC 7009 | access and refresh tokens |
| Token introspection | RFC 7662 | for resource servers outside the app; client authentication required |
| OIDC discovery and JWKS | OIDC Discovery 1.0, RFC 8414 | `/.well-known/openid-configuration`, `/.well-known/oauth-authorization-server` |
| ID tokens and UserInfo | OIDC Core 1.0 | `nonce`, `auth_time`, `amr`, `at_hash`; standard claims from auth (§4.2) |
| Consent screen and remembered consent | OIDC Core §3.1.2.4 | `prompt=none|login|consent`, `max_age` |
| Authorization response `iss` parameter | RFC 9207 | mix-up defence for clients talking to several servers (cheap, so in 0.1) |
| Client management | — | commands (§11.3) and admin screens over the package's own endpoints (§11.5) |
| Connected apps for users | — | a user lists and revokes the grants they gave (§11.5) |

### 3.2 Later (each in its own minor, each with an RFC amendment)

| Feature | Spec | Why later |
|---|---|---|
| Device authorization grant | RFC 8628 | TVs and CLIs; needs a user-code page and polling limits |
| Pushed authorization requests | RFC 9126 | stronger request integrity; useful once FAPI-style clients appear |
| DPoP sender-constrained tokens | RFC 9449 | binds tokens to a client key; needs nonce handling and a replay cache |
| Dynamic client registration | RFC 7591/7592 | an open registration endpoint is a large abuse surface; needs a policy design first |
| `private_key_jwt` client authentication | RFC 7523, OIDC Core §9 | removes shared secrets for confidential clients; first candidate for 0.2 |
| RP-initiated and back-channel logout | OIDC RP-Initiated Logout, Back-Channel Logout | needs auth's session ids in events |
| Resource indicators | RFC 8707 | several audiences per server |

### 3.3 Excluded, on purpose

- **Implicit grant** (`response_type=token`): removed by OAuth 2.1 and RFC 9700 §2.1.2. Tokens in the URL fragment leak through history, referrers and injected scripts, and can't be sender-constrained. Authorization code + PKCE covers every case it served.
- **Resource owner password credentials grant** (`grant_type=password`): removed by OAuth 2.1 and RFC 9700 §2.4. It hands the user's password to the client, can't do 2FA or passkeys, and trains users to type passwords into other apps. First-party apps use authorization code + PKCE in the system browser (RFC 8252).
- **Hybrid flows and `response_type` other than `code`**: same reasons as the implicit grant.
- **`code_challenge_method=plain`**: gives no protection against an intercepted authorization request.
- **HS256-signed tokens**: a shared secret would have to be given to every resource server.

## 4. Relationship to other packages

### 4.1 Connections used (integration map)

Only the six mechanisms, all from the published `@strutvane/framework` (peer + dev dependency). It imports no other add-on.

| # | Mechanism | What oauth-server uses |
|---|---|---|
| 1 | Contracts | `Actor` (with the new `ceiling`, §4.3), `IdentityDirectory` (new, §4.2), `HttpRequestHookPayload`, `Problem`, `ScreenRegistration`, `AuditSink` types |
| 2 | Container tokens | uses `IdentityDirectoryToken` (new; auth provides), `PermissionProviderToken`, `TenantResolverToken`, `DatabaseConnectionToken`, `HooksToken`, `LoggerToken`, `ClockToken`, `CacheManager`/rate-limit store, `ScreenRegistryToken`, `AuditSink`; provides its own `OAuthServerToken` (issue/verify helpers for app code) |
| 3 | Hooks | `http.onRequest`: `oauth.endpoints` (answers `/oauth/*` and `/.well-known/*`) and `oauth.bearer` (`after: 'auth.identity'`, resolves an OAuth access token into an actor, §4.4); `errors.register` |
| 4 | Domain events | reacts to auth's `auth.password.changed`, `auth.session.revoked`, `auth.two_factor.disabled`, `team.member.changed`, and the new `auth.user.deleted`, `auth.user.disabled` (§4.5); emits `oauth.*` events (§10.2) |
| 5 | Installer | `node strut install:oauth-server`, migrations, commands, config, `.env` keys (package.json `strutvane` block) |
| 6 | HTTP + manifest | the protocol endpoints, the management JSON API, screen registrations |

### 4.2 The contract it needs from the identity provider: `IdentityDirectory`

The OAuth server needs four answers it can't compute itself. They belong in **framework `/contracts`** (RFC-0001), not in auth, because the consumer (oauth-server) and the provider (auth, or another identity package one day) must compile against one definition without importing each other, which is exactly what contracts are for (integration map §2, row 1). The token lives in `/core` next to `PermissionProviderToken`.

```ts
// @strutvane/framework/contracts (proposed)

/** How the current browser session was established, for OIDC `auth_time`, `amr`, `max_age`. */
export interface SessionAssurance {
  /** The signed-in actor (the same object `http.onRequest` resolved). */
  readonly actor: Actor
  /** Opaque, stable for the life of the session; never the session cookie value. */
  readonly sessionHandle: string
  /** Epoch seconds of the last primary authentication (password, passkey, magic link). */
  readonly authenticatedAt: number
  /** RFC 8176 method references, e.g. `['pwd', 'otp']`, `['hwk', 'user']`. */
  readonly methods: readonly string[]
  /** True while an administrator impersonates this user. */
  readonly impersonated: boolean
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

/** The identity provider's answers, for packages that issue credentials on its behalf. */
export interface IdentityDirectory {
  /** The current request's browser session, or `null` (none, a bearer request, or expired). */
  session(request: Request): Promise<SessionAssurance | null>
  /**
   * The actor a delegated credential acts as, rebuilt now from the current state of the user:
   * `null` when the user is gone, disabled, locked, or no longer a member of `tenantId`.
   */
  actorFor(subjectId: string, options: { readonly tenantId?: string }): Promise<Actor | null>
  /** Standard claims for `subjectId`, or `null` when the user is gone or disabled. */
  claims(subjectId: string): Promise<SubjectClaims | null>
  /**
   * Where to send a browser to sign in (or sign in again) and come back. `returnTo` is a
   * same-origin path; the provider keeps its own return-URL allow-list.
   */
  signInUrl(returnTo: string, options: { readonly reauthenticate: boolean }): string
}
```

- **Why a contract and not reading auth's tables:** auth's schema is its own (it differs between the native engine and the deprecated Better Auth adapter), "disabled" and "locked" are auth decisions, and `actorFor` must apply auth's current roles and team membership. Reading tables would couple two add-ons through a database schema, which the integration map does not allow.
- **Why `actorFor` on every use** (not only at token issue): a fired employee's tokens must stop working at the next request, not at expiry. The answer is cached for at most 30 seconds per (subject, tenant) (§5.4).
- **If no package provides it:** only client credentials work. `/oauth/authorize` answers `oauth_identity_unavailable` (503), discovery leaves out `authorization_code`, `refresh_token` and the OIDC fields, and the boot logs one `warn`. With RFC-0030's kit `none` this is the expected state.
- **auth's side:** auth already has every answer internally (`engine.authenticate`, session records, `amr`-like method data, team membership). Providing the token is a thin adapter in auth's provider.

### 4.3 Scopes are a ceiling, not a grant: `Actor.ceiling`

An OAuth access token for a user must never do more than **both** the user may do **and** the scopes allow (Passport's `tokenCan` and policy together). auth already needs the same rule for personal access tokens, and solves it privately: abilities ride in `actor.attrs.tokenAbilities`, and because the framework's gate knows nothing of them, auth refuses limited tokens on the app's own routes altogether (`insufficient_token_ability`, auth `src/provider.ts`). Copying that private key into oauth-server would couple two add-ons through an undocumented attribute.

**Proposal:** promote it to the contract and enforce it in the framework, once, for every package:

```ts
export interface Actor {
  // … existing fields …
  /**
   * The most this actor may do, whatever its roles and grants: a list of permission patterns
   * (`invoice.view`, `invoice.*`, `*`). Absent means "no ceiling". An empty list means "nothing".
   * Set only by the package that authenticated the request (a token's abilities or scopes).
   */
  readonly ceiling?: readonly Permission[]
}
```

- **Enforced by the framework's gate before the `PermissionProvider` is asked:** an action outside the ceiling is denied, so a provider bug can't widen it. `filterFor()` is unchanged (a ceiling is per action, not per row). The manifest leaves out what the ceiling denies.
- **Fail closed:** a malformed ceiling (not an array of permission strings) is treated as `[]`.
- **auth** moves PATs to `ceiling` in a minor and can then stop refusing limited tokens on app routes. That is auth's change, listed here only because it removes a duplicate.
- **oauth-server** sets `ceiling` to the union of the permissions its granted scopes map to (§11.2). OIDC-only scopes (`openid`, `profile`, `email`, `offline_access`) map to no permission, so a token with only those can call `/oauth/userinfo` and nothing else.

### 4.4 Resolving an OAuth access token on API requests

1. auth's `auth.identity` handler runs first. A bearer that is not a PAT resolves to no actor and never falls back to the cookie (auth `src/identity/native.ts`, "a bearer request is a token request ONLY").
2. oauth-server's `oauth.bearer` handler (`after: 'auth.identity'`) runs only when the payload has no actor and the bearer looks like a JWT with `typ: at+jwt`. It verifies the token (§5.4), then:
   - **user token:** `IdentityDirectory.actorFor(sub, { tenantId })`, then sets `ceiling`; `null` → 401 `invalid_token` (RFC 6750 `WWW-Authenticate`);
   - **client credentials token:** a `service` actor, id `oauth-client:<client id>`, `roles: []`, `permissions` and `ceiling` both = the granted scopes' permissions, `tenantId` = the client's tenant (§9). Whether auth's `PermissionProvider` honours `permissions` on a `service` actor with no roles is *(unverified)*; open question 5.
3. A token that fails verification gets 401 `invalid_token` with no detail on why (expired and forged look the same from outside; the reason goes to the audit sink).

A bearer is never accepted on `/oauth/authorize` (that endpoint uses the browser session only), and a session cookie is never accepted on `/oauth/token`, `/oauth/revoke` or `/oauth/introspect` (client authentication only).

### 4.5 Events it reacts to

| Event (emitted by auth) | oauth-server's reaction |
|---|---|
| `auth.password.changed` | revoke every refresh token and grant of the user (configurable: `revokeOn.passwordChange`, default on) |
| `auth.session.revoked` (all sessions) | revoke the user's refresh tokens issued from those sessions |
| `auth.two_factor.disabled` | none by default; `revokeOn.twoFactorDisabled` option |
| `team.member.changed` (removed) | revoke grants bound to that tenant for that user |
| `auth.user.deleted`, `auth.user.disabled` (**new**, auth must add them) | revoke everything of the user; delete consents on deletion |

Events are at-least-once; every reaction is an idempotent "revoke where not yet revoked". They are the fast path only: `actorFor` on every request (§4.2) is what makes a stale token useless even if an event is lost.

### 4.6 Overlap with auth's own plans (a conflict to resolve)

- docs/07 §1 lists "OAuth 2.1 client credentials" under auth's machine auth, and §2.3 an `oauth_clients` table. **This RFC moves both into oauth-server.** auth keeps personal access tokens and (planned) service accounts. RFC-0030 already lists `oauthClient` in `wildcardExclude`, which stays valid.
- docs/07 §3 also plans an auth "token mode" for SPAs and mobile (JWT + rotating refresh + JWKS + `auth:keys:rotate`). It is not implemented in auth 0.5.6. With this add-on, that mode would be a second, non-standard way to do what authorization code + PKCE does. Open question 1 asks the lead to drop it from auth in favour of this add-on.

## 5. Protocol design

### 5.1 Endpoints

| Method | Path (default; `config/oauth-server.ts` `basePath`) | Auth | Notes |
|---|---|---|---|
| GET | `/.well-known/openid-configuration` | none | discovery; `issuer` = `APP_URL` (+ `basePath` if set) |
| GET | `/.well-known/oauth-authorization-server` | none | RFC 8414, same document |
| GET | `/oauth/jwks` | none | public keys only (`kid`, `alg`, `use: sig`); `Cache-Control: max-age=300` |
| GET | `/oauth/authorize` | browser session | `response_type=code` only; `POST` also accepted (form) per OIDC |
| POST | `/oauth/authorize/decision` | browser session + CSRF | the consent form's answer (§5.3) |
| POST | `/oauth/token` | client authentication (public clients: `client_id` only) | `application/x-www-form-urlencoded` only, 16 KiB cap |
| POST | `/oauth/revoke` | client authentication | always 200 for a well-formed request (RFC 7009 §2.2) |
| POST | `/oauth/introspect` | client authentication, client must hold `introspect: true` | inactive → `{"active":false}`, nothing else |
| GET/POST | `/oauth/userinfo` | OAuth access token with `openid` | claims filtered by granted scopes |
| — | `/api/oauth/*` | browser session + permission | management JSON API (§11.5) |

All protocol responses carry `Cache-Control: no-store` and `Pragma: no-cache` (RFC 6749 §5.1). Protocol errors use the OAuth error format the specs require (`{"error":"invalid_grant","error_description":"…"}`); the management API uses RFC 9457 problems (§10.3).

### 5.2 Clients

- **Types:** `public` (SPA, mobile, CLI: no secret, PKCE is the proof) and `confidential` (server-side apps, services).
- **Client id:** `svc_` + 22 base62 characters (public, not a secret). **Client secret:** `svcs_` + 43 base62 characters + a 6-character checksum (the PAT pattern, so secret scanners can match it), shown **once**, stored as HMAC-SHA256 under a key derived from `APP_KEY` (HKDF, label `oauth-server:client-secret`). A second secret can be added for rotation; each has an expiry.
- **Client authentication in 0.1:** `client_secret_basic` (preferred) and `client_secret_post`; `none` for public clients. `private_key_jwt` is 0.2 (§3.2).
- **Redirect URIs** (§8, T-01): registered as full strings and matched **exactly** (byte for byte, after no normalisation at all). Rules at registration:
  - `https` only, except loopback IP literals `http://127.0.0.1` / `http://[::1]` for native apps, where **any port** matches at request time (RFC 8252 §7.3, OAuth 2.1 §8.4.2); `localhost` (the name) is refused, as RFC 8252 §8.3 advises;
  - private-use schemes for native apps must contain a dot (reverse domain, `com.example.app:/cb`, RFC 8252 §7.1);
  - no fragment, no wildcards, no userinfo, at most 2,048 characters, at most 10 per client;
  - `javascript:`, `data:`, `file:` and `vbscript:` refused.
- **Grant types and scopes** are allow-listed per client; a request outside them fails.
- **First-party flag:** a client marked `firstParty` (only by an operator, never by a tenant admin) may skip the consent screen. Third-party clients always show it the first time.

### 5.3 Authorization code flow

1. `GET /oauth/authorize` validates `client_id` and `redirect_uri` **first**. If either is wrong, the error is shown on the server's own page and the browser is **never** redirected (an attacker must not be able to bounce users to an unregistered URI, RFC 9700 §4.11).
2. Then `response_type=code`, `code_challenge` (S256, 43–128 characters), `scope` (subset of the client's), `state` (passed through unchanged; optional because PKCE is mandatory, but recommended), `nonce` (required when `openid` is asked and an ID token will be issued), `prompt`, `max_age`, `login_hint`. Errors from here on are redirected to the client with `error`, `state` and `iss`.
3. **Sign-in:** `IdentityDirectory.session(request)`. No session, or `prompt=login`, or `max_age` exceeded → redirect to `signInUrl(returnTo, { reauthenticate })`. `returnTo` is an opaque, server-stored authorization request id (`/oauth/authorize?request=<id>`), never the raw query string, so nothing the client sent is replayed into the sign-in page. With `prompt=none` and no session → `login_required` to the client.
4. **Refusals:** an impersonated session (`impersonated: true`) can't approve a grant for a third-party client (`access_denied`); approving would let an administrator give the user's data away in the user's name. First-party clients follow `impersonation.allowFirstParty` (default `false`).
5. **Tenant choice** (tenancy on): the grant is bound to one tenant. The consent page offers the tenants the user belongs to (from auth's actor); the choice becomes the token's `tenant` claim (§9).
6. **Consent:** shown unless a stored consent covers every requested scope for (user, client, tenant) and `prompt` is not `consent`. The page names the client, its verified-or-not status, the scopes in plain language (catalog messages), and the redirect host. `prompt=none` with consent needed → `consent_required`.
7. **Decision:** `POST /oauth/authorize/decision` (CSRF-checked by the framework, same-origin `Origin`/`Sec-Fetch-Site` required, `frame-ancestors 'none'` on the page against clickjacking). Approve → store consent, issue a code, `303` to `redirect_uri?code=…&state=…&iss=…`. Deny → `access_denied`.
8. **Code:** 32 random bytes, base64url, **single use**, lifetime **60 seconds** (configurable, max 600), stored as SHA-256. It records client, redirect URI, PKCE challenge, scopes, nonce, tenant, subject, session handle and `auth_time`.
9. **Token request:** `grant_type=authorization_code` with `code`, `redirect_uri` (must equal the one in the request), `code_verifier`, and client authentication. The code row is consumed with one atomic `UPDATE … SET consumed_at = now WHERE id = ? AND consumed_at IS NULL` (§8, T-03). **A second use of a code revokes every token issued from it** (RFC 9700 §4.5) and is audited.

### 5.4 Tokens

| Token | Format | Lifetime (default) | Stored |
|---|---|---|---|
| Authorization code | opaque, 256-bit | 60 s, single use | SHA-256 |
| Access token | JWT, header `typ: at+jwt` (RFC 9068), signed `ES256` (default) or `EdDSA` | 10 min (max 1 h) | `jti` + expiry only, for revocation |
| Refresh token | opaque `svr_` + 256-bit + checksum | 30 days absolute per grant, 14 days idle, rotated on each use | SHA-256, with its family (grant) id |
| ID token | JWT, `ES256`/`EdDSA` | 10 min | not stored |

- **Access token claims:** `iss`, `sub` (user id, or the client id for client credentials), `aud` (the app's resource identifier, default `APP_URL`), `client_id`, `scope`, `iat`, `exp`, `nbf`, `jti`, `auth_time` (user tokens), `tenant` (when bound). No personal data (no email, no name): JWTs are readable by anyone who holds them.
- **Verification (own resource server, `oauth.bearer`):** `alg` allow-list (`ES256`, `EdDSA`; `none` and every `HS*` refused), `typ` must be `at+jwt` (an ID token can't be used as an access token), `kid` must be a known, non-retired key, `iss` and `aud` exact, `exp`/`nbf` with 30 s leeway, then a revocation lookup by `jti` (cached for 30 seconds; a revoked token can live at most that long after revocation, documented), then `actorFor` (§4.2).
- **Why JWT access tokens and not opaque ones:** external resource servers (a company's other services) can verify them offline with the JWKS. The app itself still checks revocation, so revocation is immediate (within the cache window) where it matters most. Opaque access tokens are an option (`accessTokenFormat: 'opaque'`) for apps that want introspection-only, at the cost of a database lookup per request.
- **Refresh rotation and reuse detection** (RFC 9700 §4.14.2): each refresh returns a new refresh token and marks the old one `rotated_at`. Presenting a rotated (spent) token revokes the **whole family** (every refresh token and every unexpired access token `jti` of the grant), emits `oauth.refresh_token.reused`, and answers `invalid_grant`. A **grace window of 0 seconds** by default; `refreshReuseGraceSeconds` (max 10) exists for mobile clients that retry on a lost response, and within it the same new token is returned, never a second one.
- **Refresh tokens are only issued** with `offline_access` (OIDC) or a scope configured to imply it, and never to client credentials.
- **Revocation (RFC 7009):** a client may revoke only its own tokens; a token of another client answers 200 and changes nothing. Revoking a refresh token revokes its family.
- **Introspection (RFC 7662):** only clients flagged `introspect: true`; the response for a token issued to another client is still answered (that is the endpoint's purpose) but never includes personal claims beyond `sub`. Rate-limited per client.

### 5.5 ID tokens and UserInfo

- ID token: `iss`, `sub`, `aud` (= client id), `exp`, `iat`, `auth_time`, `nonce` (echoed exactly), `amr`, `at_hash`, `sid` (a per-client pairwise value derived from the session handle, never the handle itself), plus claims by scope: `profile` → name fields, `locale`, `picture`, `updated_at`; `email` → `email`, `email_verified`. `IdentityDirectory.claims()` is the only source.
- **Subject identifiers:** `public` (the user id) by default. `pairwise` subjects (OIDC Core §8.1, per sector) are an option for apps whose third-party clients must not be able to correlate users; open question 4.
- UserInfo returns the same claims, read fresh, for a valid access token with `openid`.

## 6. Data model

Migrations ship with the package (`strutvane.migrations`, integration map §6.1) and run with `node strut migrate`. Table prefix `oauth_`, configurable.

| Table | Key columns | Notes |
|---|---|---|
| `oauth_clients` | `id` (UUIDv7), `client_id` (unique), `name`, `type` (`public`/`confidential`), `owner_tenant_id` (nullable: platform client), `first_party`, `introspect`, `grant_types` (JSON), `scopes` (JSON), `redirect_uris` (JSON), `logo_uri`, `created_by`, `created_at`, `revoked_at` | no secrets on this row |
| `oauth_client_secrets` | `id`, `client_id` (FK), `secret_digest` (HMAC), `hint` (last 4), `expires_at`, `created_at`, `revoked_at` | up to 2 active per client, for rotation |
| `oauth_authorization_requests` | `id` (256-bit random), `client_id`, `params` (JSON, validated), `expires_at` (10 min) | the server-side parked request of §5.3 step 3 |
| `oauth_authorization_codes` | `id`, `code_digest` (unique), `client_id`, `subject_id`, `bound_tenant_id`, `redirect_uri`, `code_challenge`, `scopes`, `nonce`, `session_handle_digest`, `auth_time`, `expires_at`, `consumed_at` | deleted by `oauth:purge` after expiry |
| `oauth_grants` | `id` (the refresh family), `client_id`, `subject_id` (null for client credentials), `bound_tenant_id`, `scopes`, `session_handle_digest`, `created_at`, `last_used_at`, `expires_at`, `revoked_at`, `revoked_reason` | one row per authorization; what "connected apps" lists |
| `oauth_refresh_tokens` | `id`, `grant_id` (FK), `token_digest` (unique), `created_at`, `rotated_at`, `expires_at` | spent tokens kept until the grant expires, for reuse detection |
| `oauth_access_tokens` | `jti` (PK), `grant_id` (nullable), `client_id`, `expires_at`, `revoked_at` | no token value at all; for revocation and audit only |
| `oauth_consents` | `subject_id`, `client_id`, `bound_tenant_id`, `scopes`, `granted_at`, `updated_at`; unique (`subject_id`, `client_id`, `bound_tenant_id`) | removed when a user revokes the app |
| `oauth_signing_keys` | `kid` (PK), `alg`, `public_jwk` (JSON), `private_jwk_sealed` (AES-256-GCM), `state` (`next`/`current`/`retired`), `created_at`, `activated_at`, `retired_at`, `expires_at` | §7 |

- **Every secret is hashed at rest:** codes, refresh tokens and authorization-request ids with SHA-256 (they are 256-bit random, so a fast hash is right); client secrets with HMAC under an `APP_KEY` subkey (so a database dump alone can't be used to test guesses offline). Access tokens are never stored, only their `jti`.
- **Session handles** are stored only as a digest, so a database leak can't be joined to auth's session store.
- **Indexes** on every digest column (unique), `expires_at` (purge), `grant_id`, (`subject_id`, `client_id`).
- **SQLite and MySQL** are supported for development and small apps; the single-use and rotation guarantees rely on the atomic conditional `UPDATE` (§5.3 step 9), which all three engines provide. Tests run on real PostgreSQL, MySQL and SQLite (no SQL mocks).

## 7. Signing keys

- **Generated** by `node strut install:oauth-server` (one `current` key) using WebCrypto (`crypto.subtle.generateKey`, P-256 for ES256 or Ed25519 for EdDSA), exported as JWK through `jose`.
- **Stored in the database, encrypted:** the private JWK is sealed with AES-256-GCM under a key derived from `APP_KEY` (HKDF-SHA256, label `oauth-server:signing-key:v1`, a fresh 96-bit nonce per seal, `kid` as additional authenticated data so a sealed key can't be moved to another row). `APP_PREVIOUS_KEYS` lets `node strut key:rotate` re-seal them.
  - **Why the database and not `.env`:** rotation needs several keys at once (`next`, `current`, recently `retired`), every app instance must see the same set, and a PEM in an environment variable ends up in process listings, crash dumps and CI logs.
  - **Option for stricter deployments:** `OAUTH_SERVER_SIGNING_KEY_SOURCE=external` with a `SigningKeyProvider` the app binds (KMS, Vault); 0.1 defines the interface and ships only the database source.
- **Key material never appears** in `.env.example`, logs, problem details, `node strut doctor` output (it reports `kid`, `alg`, `state` and age only), the inspector, or the manifest. The private JWK fields (`d`, `p`, `q`, `dp`, `dq`, `qi`, `k`) are added to the framework's sensitive-key matcher with `registerSensitiveKeys`.
- **Rotation** (`node strut oauth:keys:rotate`, and on a schedule, default every 90 days):
  1. a `next` key is created and published in the JWKS **before** it signs anything (default 24 h ahead, longer than any verifier's JWKS cache);
  2. it becomes `current`; the old one becomes `retired`: still published and still accepted for verification until every token it signed has expired (max access/ID token lifetime + leeway), then removed from the JWKS;
  3. `--emergency` skips the pre-publication and immediately revokes every token signed by the old key (for a suspected leak).
- **Algorithm:** `ES256` by default (widest client support); `EdDSA` optional. RSA is not offered in 0.1 *(open question 6: some enterprise clients only accept RS256)*.

## 8. Threat model (OAuth 2.0 Security BCP, RFC 9700)

| # | Threat (RFC 9700 section) | Mitigation | Tested by (planned) |
|---|---|---|---|
| T-01 | Redirect URI manipulation, open redirect (§4.1, §4.11) | exact string match; loopback port only for IP literals; validation errors never redirect; parked request id instead of raw parameters on the sign-in round trip | attack tests with prefix, suffix, case, encoding, path-traversal, userinfo and IDN variants; fuzzed |
| T-02 | Code interception / injection (§4.5) | PKCE S256 mandatory for every client; code bound to client, redirect URI and challenge | tests: missing/plain/wrong verifier, code for client A redeemed by B |
| T-03 | Code replay | single use by atomic conditional update; second use revokes everything issued from it | concurrent redemption test on each engine |
| T-04 | CSRF on the redirect, login CSRF (§4.7) | PKCE; `state` passed through; consent POST under framework CSRF + same-origin checks | tests |
| T-05 | Mix-up attacks (§4.4) | `iss` in every authorization response (RFC 9207); `issuer` in discovery | test |
| T-06 | Refresh token theft (§4.14) | rotation with reuse detection revoking the family; idle and absolute expiry; bound to client; revoked on password change and sign-out everywhere | reuse, race and grace-window tests |
| T-07 | Access token leakage / replay (§4.9, §4.10) | 10-min lifetime; `aud` restricted; revocation by `jti`; DPoP later (§3.2); bearer never accepted on browser endpoints | tests |
| T-08 | Token type confusion | `typ: at+jwt` required; ID tokens (`typ: JWT`) refused as access tokens; `alg` allow-list, `none`/`HS*` refused; unknown `kid` refused (no JWKS fetch from token headers) | JWT attack corpus (alg confusion, `kid` injection, `jku`/`x5u` headers ignored) |
| T-09 | Clickjacking the consent page (§4.16) | `frame-ancestors 'none'`, `X-Frame-Options: DENY` | header test |
| T-10 | Client impersonation (§4.8) | secrets hashed (HMAC), constant-time compare, 256-bit; native apps are public clients and never get a secret; consent page shows "unverified" for clients without a verified domain | tests |
| T-11 | Consent phishing (a lookalike third-party client) | third-party consent always shown once; client name, logo and redirect host shown; tenant admins can restrict which clients their users may approve (`tenantPolicy`) | ui and API tests |
| T-12 | Privilege escalation through scopes | scopes are a ceiling (§4.3) enforced by the framework gate; client allow-lists; scope-to-permission map validated at boot (unknown permission fails the boot) | gate tests: a token never exceeds user ∩ scopes |
| T-13 | Stale authorization (user fired, removed from tenant) | `actorFor` on every request (30 s cache); revocation on auth events | tests |
| T-14 | Impersonation abuse | impersonated sessions can't approve third-party grants | test |
| T-15 | Cross-tenant token use | token bound to one tenant; `actorFor` refuses a tenant the user left; `X-Tenant-Id` ignored for OAuth tokens | cross-tenant attack suite |
| T-16 | Signing key theft | private keys sealed with an `APP_KEY` subkey; never logged; emergency rotation | redaction test scanning every log and inspector record |
| T-17 | Brute force on client secrets, codes, tokens | 256-bit values; rate limits per client and per IP (§10.1); failed client authentication audited | rate-limit tests |
| T-18 | Enumeration | unknown client, wrong secret and revoked client answer `invalid_client` identically; revocation always 200; introspection `{"active":false}` without reasons | tests |
| T-19 | Denial of service via storage growth | parked requests 10 min, codes 60 s, purge job; per-client caps on active grants; body caps | tests |
| T-20 | 307 redirect re-posting credentials (§4.12) | only `303` after the consent POST | test |
| T-21 | Secrets in logs | the framework logger's redaction (`client_secret`, `code`, `code_verifier`, `refresh_token`, `assertion` added to sensitive keys); request logs record route templates only; form bodies never logged | log scan test |
| T-22 | Reverse proxy confusion about the issuer URL | `issuer` from `APP_URL`, never from `Host` or `X-Forwarded-Host` | test |

The add-on's repo carries the full STRIDE table and the attack tests before code (engineering standard "threat model before code"), and the OpenID Foundation conformance suite (`oidcc-basic-certification-test-plan` and the OAuth 2.1/FAPI-adjacent plans that apply) runs in CI against a generated app *(the exact plan names to be checked against the suite when the CI job is written)*.

## 9. Tenancy

- **Clients** are either **platform clients** (`owner_tenant_id` null, created by an operator, usable by users of any tenant) or **tenant clients** (created by a tenant admin, usable only by members of that tenant).
- **Grants, codes and tokens are bound to exactly one tenant** (`bound_tenant_id`) when tenancy is on. The access token's `tenant` claim is what `oauth.bearer` passes to `actorFor`; a request header can't change it.
- **Client credentials** tokens of a tenant client act in that tenant; of a platform client, outside any tenant (a platform `service` actor). Tenant data is then reachable only through permissions that are allowed outside a tenant, which deny-by-default policies don't grant unless written to.
- **Where RLS applies, and where it can't (needs a decision, open question 3):**
  - The **management surface** (a tenant admin listing their clients, users listing their connected apps) runs inside the request's tenant transaction; queries always add the tenant predicate, and on PostgreSQL `oauth_clients`, `oauth_grants` and `oauth_consents` carry a RESTRICTIVE RLS policy following ADR-0007's five rules for tenant-owned rows.
  - The **protocol endpoints** (`/oauth/token`, `/oauth/revoke`, `/oauth/introspect`, `oauth.bearer`) find a client by `client_id` and a token by its digest **before** any tenant is known: the caller is a client, not a user in a tenant. Under a tenant RLS policy keyed on `app.tenant_id`, those lookups would see nothing.
  - **Proposed:** the protocol tables (`oauth_authorization_codes`, `oauth_refresh_tokens`, `oauth_access_tokens`, `oauth_authorization_requests`, `oauth_signing_keys`, `oauth_client_secrets`) are **platform tables**, like auth's identity tables today (auth's `personal_access_tokens.team_id` is a binding column, not an RLS scope). Their tenant column is named `bound_tenant_id` because it is a binding, not a scope. They are never exposed through the CRUD API, are `wildcardExclude` resources, and are read only by the package's repository with exact-key lookups. For `oauth_clients`, `oauth_grants` and `oauth_consents`, the RLS policy admits rows where `owner_tenant_id`/`bound_tenant_id` equals `app.tenant_id`, **and** the protocol path reads them through a narrow SQL function or a second database role (the framework's migration role is not acceptable at runtime, ADR-0007 rule 4). Which of the two is the lead's call (open question 3); until it is decided, 0.1 ships with the protocol path reading these three tables by exact key only, and `node strut doctor` reports the deviation instead of hiding it.

## 10. Limits, audit, errors

### 10.1 Rate limits (framework `throttle` store, Redis in production via `@strutvane/redis`)

| Endpoint | Default |
|---|---|
| `/oauth/token` | 60/min per client; 20/min per IP for failed client authentication |
| `/oauth/authorize` | 30/min per session; 60/min per IP |
| `/oauth/introspect` | 600/min per client |
| `/oauth/revoke` | 60/min per client |
| `/oauth/userinfo` | the app's `api` limiter |

Per-IP limits key on `clientAddress` (the socket peer unless `trustProxy`), one shared bucket when it is unknown (fail closed), IPv6 per `/64`, the same rules as auth (docs/07 §3.2). Over the limit: 429 with `Retry-After`. OAuth defines no rate-limit error code for these endpoints, so the body is a plain RFC 9457 problem (`oauth_rate_limited`).

### 10.2 Audit and domain events

Every event goes to the bound `AuditSink` (or a structured log line when none is bound, docs/17 §3) and, where others may react, to the event bus (outbox, at-least-once, idempotency keys):

`oauth.client.created`, `oauth.client.updated`, `oauth.client.secret_rotated`, `oauth.client.revoked`, `oauth.consent.granted`, `oauth.consent.revoked`, `oauth.grant.revoked` (with reason), `oauth.code.replayed`, `oauth.refresh_token.reused`, `oauth.client_auth.failed`, `oauth.key.rotated`, `oauth.key.emergency_rotated`.

Successful token issuance is counted (metrics) and logged at `debug`, not audited one by one (volume). No event carries a token, a secret, a code or a session handle.

### 10.3 Errors

- **Protocol endpoints** answer the OAuth error format with the registered codes only (`invalid_request`, `invalid_client`, `invalid_grant`, `unauthorized_client`, `unsupported_grant_type`, `invalid_scope`, `access_denied`, `login_required`, `consent_required`, `interaction_required`, `invalid_token`, `insufficient_scope`, `temporarily_unavailable`, `server_error`). `error_description` comes from the message catalog, in English (clients log it), and never echoes input.
- **Management API and boot** use RFC 9457 problems with catalog messages (RFC-0003), lowercase codes: `oauth_invalid_config`, `oauth_identity_unavailable`, `oauth_client_not_found`, `oauth_invalid_redirect_uri`, `oauth_scope_not_allowed`, `oauth_unknown_permission`, `oauth_signing_key_missing`, `oauth_signing_key_unreadable`, `oauth_rate_limited`, `oauth_forbidden`.
- **Fail closed at boot:** no `current` signing key, an unreadable sealed key (wrong `APP_KEY`), a scope mapped to an unknown permission, or `APP_URL` not `https` outside `APP_ENV=local` stops the boot with a message that says which command fixes it.

## 11. Developer experience

### 11.1 Install

`node strut add oauth-server` (or `node strut install:oauth-server` to re-run, idempotent):

1. registers the provider in `bootstrap/providers.ts`;
2. writes `config/oauth-server.ts` (when missing);
3. adds the `.env` keys (§11.2) to `.env` and, with empty values and comments, to `.env.example`;
4. copies nothing into `database/migrations/` (package migrations), then runs `node strut migrate` if the user agrees;
5. generates the first signing key (§7) (`oauth:keys:rotate --initial`);
6. with auth present: adds the permissions `oauth.client.viewAny`, `oauth.client.create`, `oauth.client.update`, `oauth.client.revoke` (granted to no role by default) and `oauth.connectedApps.manage` (every signed-in user, own grants only);
7. prints the discovery URL and the next command (`oauth:client:create`), never a secret.

Install order doesn't matter (docs/17 §6). Without auth, it prints that only client credentials are available until auth is installed (§4.2).

### 11.2 Config and `.env`

```dotenv
# ─── OAuth server (@strutvane/oauth-server) ─────────────────────
OAUTH_SERVER_ENABLED=true
OAUTH_SERVER_ACCESS_TOKEN_TTL=600        # seconds, max 3600
OAUTH_SERVER_REFRESH_TOKEN_TTL=2592000   # absolute seconds per grant
OAUTH_SERVER_REFRESH_IDLE_TTL=1209600    # seconds without use
OAUTH_SERVER_CODE_TTL=60                 # seconds, max 600
OAUTH_SERVER_SIGNING_ALG=ES256           # ES256 | EdDSA
OAUTH_SERVER_KEY_ROTATION_DAYS=90
```

No secret lives in `.env` for this package: client secrets are hashed in the database, signing keys are sealed in the database under `APP_KEY`, which already exists.

```ts
// config/oauth-server.ts
export default defineOAuthServerConfig({
  basePath: '',                          // '' → /oauth/*; e.g. '/auth' → /auth/oauth/*
  audience: env('APP_URL'),
  scopes: {
    'invoices:read': { permissions: ['invoice.viewAny', 'invoice.view'], description: { key: 'oauth.scope.invoices_read' } },
    'invoices:write': { permissions: ['invoice.create', 'invoice.update'], description: { key: 'oauth.scope.invoices_write' } },
  },
  subjectType: 'public',                 // 'public' | 'pairwise'
  revokeOn: { passwordChange: true, twoFactorDisabled: false },
  impersonation: { allowFirstParty: false },
  accessTokenFormat: 'jwt',              // 'jwt' | 'opaque'
  refreshReuseGraceSeconds: 0,
})
```

Every permission named in `scopes` is checked against the permission catalog at boot (`oauth_unknown_permission`).

### 11.3 Commands

| Command | What it does |
|---|---|
| `oauth:client:create <name>` | `--public` \| `--confidential`, `--redirect <uri>` (repeatable), `--grant <type>` (repeatable), `--scope <scope>` (repeatable), `--first-party`, `--tenant <id>`. Prints the client id; for confidential clients prints the secret **once** to an interactive terminal (refused when stdout is not a TTY or `CI` is set, unless `--secret-file <path>` writes it to a new file with mode 0600) |
| `oauth:client:list` | id, name, type, tenant, grants, redirect hosts, created, last used; never secrets (`--json`) |
| `oauth:client:secret` | rotate a client's secret (`--keep-old <hours>` keeps the previous one valid for a while) |
| `oauth:client:revoke <client id>` | revokes the client and every grant and token of it (asks for confirmation outside local) |
| `oauth:keys:rotate` | §7; `--emergency` revokes tokens signed by the old key |
| `oauth:keys:list` | `kid`, `alg`, state, age; never key material |
| `oauth:purge` | deletes expired codes, parked requests, expired and long-revoked tokens and grants; idempotent; also scheduled hourly through the framework scheduler |

Destructive commands follow the framework's guard (exact name, `--force --i-understand` outside local environments; docs/12 §3.1).

### 11.4 App code

```ts
// a route that requires a scope, on top of the permission check the framework already does
router.get('/api/reports', reportsController.index).middleware(oauthScope('reports:read'))

// app code that mints a token for itself (client credentials) is just the token endpoint;
// there is no in-process "issue a token for user X" helper in 0.1, on purpose (it would bypass consent).
```

`OAuthServerToken` exposes `verifyAccessToken(jwt)` for app code that receives tokens outside HTTP (a websocket handshake), returning the same actor `oauth.bearer` would.

### 11.5 Screens (ui) and the consent page

- **Consent and errors pages:** served by oauth-server itself as minimal server-rendered HTML (no scripts, strict CSP with `form-action 'self'` and `frame-ancestors 'none'`, the RFC-0026 login-form pattern), localised through the catalog. That makes the add-on work with auth kits that have no ui (`api`, `headless`, RFC-0030). A ui-drawn consent page with the app's design is a follow-up: it needs a new generic screen type (`consent`) in RFC-0016, open question 7.
- **Admin screens:** registered through `ScreenRegistryToken` (RFC-0016) as generic screens over the management JSON API, with `permission` set:
  - **OAuth clients** (`audience: 'any'`, `oauth.client.viewAny`): list, create (shows the secret once), rotate secret, revoke. Platform operators see platform clients; tenant admins see their tenant's.
  - **Connected apps** (`audience: 'any'`, `oauth.connectedApps.manage`): the signed-in user's grants (client, scopes, tenant, last used) with a revoke button.
- No UI code in the add-on; no import of ui.

## 12. Library choice

Facts checked on **2026-12-28** with `npm view <pkg>` and `gh api repos/<repo>` unless marked otherwise.

| Library | Role | Version | Licence | Maintenance | Size / deps | Fit |
|---|---|---|---|---|---|---|
| [`jose`](https://github.com/panva/jose) (panva) | JWS/JWT/JWK/JWKS primitives | 6.3.1 | MIT | pushed 2026-12-12; ~7.9k stars | 226 KB unpacked, **0 dependencies**; Web Crypto, runs on Node, Bun, Deno, Workers | **Use.** Already the primitive docs/12 §1 names ("jose") |
| [`oauth4webapi`](https://github.com/panva/oauth4webapi) (panva) | OAuth/OIDC **client** ("Low-Level OAuth 2 / OpenID Connect Client API") | 3.8.9 | MIT | pushed 2026-12-10 | 327 KB, 0 deps | **Not a server building block.** Use as a dev-only, independent test client (with `openid-client` 6.9.1) to prove interop |
| [`oidc-provider`](https://github.com/panva/node-oidc-provider) (panva) | complete OAuth 2.0 / OIDC server | 9.16.4 | MIT | pushed 2026-12-26; ~3.9k stars; one maintainer (README: "sole maintainer"); OpenID Certified for Basic, Config, Form Post, Back-Channel and RP-Initiated Logout, FAPI 1.0, FAPI CIBA and FAPI 2.0 profiles (README, read 2026-12-28) | 567 KB; deps `koa` ^3.3.1 (18 direct deps of its own), `jose`, `debug` | **Strong, but a poor fit** (below) |
| [`@node-oauth/oauth2-server`](https://github.com/node-oauth/node-oauth2-server) | OAuth 2.0 server core | 5.3.1 | MIT | pushed 2026-12-17; 30 open issues | 151 KB; 3 deps | No OIDC, no revocation/introspection/discovery (README, read 2026-12-28); still ships the password grant. **Not recommended** |
| `oauth2-server` (the old name) | — | 3.1.1 | MIT | last publish 2022-06 | bluebird, lodash 4.17.19 | **Abandoned**; superseded by the one above |
| [`@better-auth/oauth-provider`](https://github.com/better-auth/better-auth) | Better Auth plugin | 1.7.32 | MIT | active (pushed 2026-12-27) | 679 KB; zod, jose; needs `better-auth` (16 direct deps) | Tied to Better Auth's engine, which ADR-0023 replaced with auth's native engine as the default; an add-on can't sit on another add-on's engine. **Not usable** |
| [`@openauthjs/openauth`](https://github.com/anomalyco/openauth) | standalone auth server (OAuth) | 0.4.3 | MIT (repo) | last npm publish 2025-03-22; 153 open issues | pins `jose` 5.9.6 | Pre-1.0, stale releases, its own storage and UI model. **Not recommended** |

**Recommendation: build the protocol on `jose` + `node:crypto` / Web Crypto, inside the add-on, and test it with `oauth4webapi`/`openid-client` and the OpenID conformance suite.**

Why not wrap `oidc-provider`, even though it is the most complete and certified server in the Node ecosystem:

- **Request model.** It is a Koa application mounted on Node `req`/`res` (README: "connect, express, fastify, hapi, or koa"). Strutvane's HTTP layer is Hono with Fetch `Request`/`Response`, and add-ons answer through `http.onRequest`, which hands them a `Request`. Wrapping it needs a fake Node request/response bridge on every OAuth call, outside the framework's body limits, CSRF and security headers.
- **Storage model.** It persists through its own adapter interface with its own model shapes. Mapping that onto framework migrations, the ORM, three database engines, tenancy columns and RLS is a second data layer, and its upgrades can change what it stores.
- **Interaction model.** Login and consent are "interactions" it redirects to; joining that to auth's session (through `IdentityDirectory`) is possible but means two session concepts in one request.
- **Surface and dependencies.** It brings Koa plus Koa's 18 direct dependencies into every app that installs the add-on, against the dependency budget (auth today has one runtime dependency).
- **Upgrades.** Experimental features may break in minors (its README says so for the experimental ones); a wrapper's security depends on tracking a large configuration surface.

What we give up by building: certification and FAPI breadth on day one, and someone else's years of edge-case fixes. Mitigations: a deliberately small 0.1 (§3.1, no hybrid flows, no dynamic registration, no JAR/JARM), conformance tests in CI from the first release, an external review of the protocol code before 1.0 (docs/12 §12 already plans one for auth), and `oidc-provider` stays the documented **exit**: if a later need (FAPI 2.0, CIBA) outgrows the in-house core, a 1.x can switch the engine behind the same endpoints, tables-to-adapter mapping and contracts.

## 13. Compatibility and migration

- New package: nothing to migrate.
- **Contracts (framework 0.6.x minor):** `Actor.ceiling` is optional and new; `IdentityDirectory`/`SessionAssurance`/`SubjectClaims` and `IdentityDirectoryToken` are new. Nothing existing changes. The gate's ceiling check is a no-op for actors without a ceiling.
- **auth (a minor after the framework):** provide `IdentityDirectoryToken`; emit `auth.user.deleted` and `auth.user.disabled`; optionally move PAT abilities to `ceiling`.
- **docs/17 rows to add on acceptance:** §3 `IdentityDirectory` (provided by auth; used by oauth-server; if missing: client credentials only) and the ceiling sentence; §4 `http.onRequest` `oauth.endpoints` and `oauth.bearer` (after `auth.identity`); §5 the `oauth.*` events and the two new auth events; §6 oauth-server × framework / auth / ui enhances; §7 scenario rows "framework + oauth-server" (client credentials only) and "framework + auth + oauth-server" (everything).
- **Peer range:** `@strutvane/framework` from the first version that ships the contracts above.

## 14. Alternatives considered

- **Inside `@strutvane/auth`** (docs/07's original plan for client credentials). Rejected: most apps never need an authorization server, and it is a large, security-critical surface (keys, consent, third-party clients). As an add-on it can be absent, reviewed separately, and released on its own cadence. Laravel keeps Passport separate from Fortify and Sanctum for the same reason.
- **Wrap `oidc-provider`.** See §12.
- **Point apps at an external IdP** (Keycloak, Ory Hydra, Auth0, Entra ID). Always possible, and auth's SSO covers consuming one. It does not serve the many B2B apps that must *be* the provider for their own partners without running another server.
- **Opaque access tokens only.** Simpler revocation, but every external resource server would need introspection calls. Kept as an option (§5.4).

### 14.1 Why not a plugin?

It is one: an optional add-on in its own repo, installed with `node strut add oauth-server`, depending only on the published framework. It is first-party because it sits on the most sensitive boundary of an app: it mints credentials for the app's users and must track auth's session semantics, the framework's authorization gate and its redaction release by release, and it is in the Laravel-parity set (docs/20, Passport).

## 15. Open questions for the lead

1. **auth's planned "token mode"** (JWT + refresh for SPA/mobile, docs/07 §3): drop it from auth in favour of this add-on's authorization code + PKCE? (Recommended: yes; one standard way.)
2. **`Actor.ceiling` in contracts and the framework gate:** accept the contract change (§4.3), which also lets auth stop refusing limited personal access tokens on app routes?
3. **RLS for the protocol path** (§9): a narrow `SECURITY DEFINER` function per lookup (the tenancy audit flags definer objects today), a second runtime database role for the OAuth protocol path, or platform tables like auth's identity tables?
4. **Pairwise subject identifiers** by default for third-party clients, or `public` (simpler, the user id) with pairwise as an option?
5. **Client credentials actors:** pre-resolved `permissions` from scopes (§4.4), or roles assigned to the client in auth (like auth's planned service accounts)? The first works without auth; the second keeps one place for roles.
6. **RS256:** offer it in 0.1 for enterprise clients that accept nothing else, or keep ES256/EdDSA only?
7. **Consent page look:** server-rendered by the add-on in 0.1 (works without ui), with a ui `consent` screen type later (RFC-0016 amendment)?
8. **Release target:** 0.1 after framework 0.6 (contracts) and the matching auth minor; or a 0.1 limited to client credentials first, which needs neither?

## 16. Review log

- 2026-12-28: first draft.
