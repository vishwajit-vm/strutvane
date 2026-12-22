# @strutvane/social-login: Low-Level Design

> - **npm:** `@strutvane/social-login`
> - **Version read:** 0.3.2
> - **Code read from:** the repo's `main` (snapshot of 2026-12-22)
> - **Laravel equivalent:** Laravel Socialite
> - **Status:** released (the hub records 0.3.2 as `latest` on npm)
> - **See also:** [HLD](HLD.md) and the [architecture index](../README.md)

## 1. Source layout

```text
src/
  index.ts                    # the "." export: config, handler, drivers, flow, errors, tokens
  provider.ts                 # the Strutvane provider and its http.onRequest hook (./provider)
  config.ts                   # config types, validation, default endpoints
  handler.ts                  # routes, redirect, callback, form post, finish
  errors.ts                   # error codes, statuses, titles, SocialLoginError
  accounts.ts                 # SocialAccounts interface and SocialAccountsToken
  url.ts                      # socialLoginUrl for buttons
  installer.ts                # install and uninstall (./installer)
  accounts/
    resolve.ts                # the login or link decision
  install/
    patch.ts                  # careful text edits of providers.ts and config/index.ts
  flow/
    state.ts                  # flow and hand-over cookies, sealing and checking
    replay.ts                 # single-use guard (cache or memory)
    rate-limit.ts             # limiter (cache or memory) and IP bucket
    store.ts                  # choose the cache store, refuse memory in production
  providers/
    types.ts                  # ProviderDriver, SocialProfile, names
    registry.ts               # create drivers from config
    oauth.ts                  # authorization URL and code exchange
    profile.ts                # clean email, name and boolean claims
    google.ts                 # Google OIDC
    microsoft.ts              # Microsoft Entra OIDC, tenant rules
    github.ts                 # GitHub OAuth 2 and user API
    apple.ts                  # Sign in with Apple, ES256 client secret
  oidc/
    id-token.ts               # verify an ID token
    jwks.ts                   # cached provider keys
  crypto/
    sealer.ts                 # AES-256-GCM sealing (framework encrypter or APP_KEY)
    jwt.ts                    # decode, verify (RS256, ES256) and sign
    pkce.ts                   # verifier and S256 challenge
    encoding.ts               # base64url, random tokens, SHA-256, safeEqual
  http/
    client.ts                 # JSON fetch with timeout, size cap, no redirects
    cookies.ts                # read and serialize cookies
  testing/
    index.ts                  # the "./testing" export
    fake-provider.ts          # a fake OIDC provider for tests
    memory-accounts.ts        # an in-memory SocialAccounts
```

## 2. Public API

| Subpath | Exports |
|---|---|
| `.` | `createSocialLoginHandler`, `resolveConfig`, `defaultEndpoints`, `SocialLoginConfigError`, `resolveAccount`, `SocialAccountsToken`, `SocialAccounts` and related types, `createPkce`, `keySealer`, `encrypterSealer`, `parseAppKey`, `verifyIdToken`, `createJwksCache`, `createDriver`, `createDrivers`, `PROVIDER_NAMES`, `createHttpClient`, rate limiters, replay guards, `selectFlowStore`, `socialLoginUrl`, `SOCIAL_LOGIN_ERRORS`, `SocialLoginError`, `FLOW_TTL_MS`, `MICROSOFT_CONSUMERS_TENANT` |
| `./provider` | default provider, `createSocialLoginProvider({ fetch?, env?, now? })`, `CONFIG_KEY` (`socialLogin`), `HOOK_NAME` (`socialLogin.routes`) |
| `./installer` | default `installer`, `configTemplate`, `chosenProviders`, `INSTALL_PATHS`, `PROVIDER_ENV`, `ENV_KEYS` |
| `./testing` | `createFakeOidcProvider`, `memorySocialAccounts`, `MEMORY_SESSION_COOKIE` |

The adapter the app implements (`src/accounts.ts`):

```ts
export interface SocialAccounts {
  findByIdentity(identity: SocialIdentity): Promise<SocialUserRef | undefined>
  findByEmail(email: string): Promise<SocialUserRef | undefined>
  currentUser(request: Request): Promise<CurrentUser | null>
  createUser(input: { email: string; name: string; emailVerified: true }): Promise<SocialUserRef | undefined>
  link(input: SocialIdentity & { userId: string; email: string | null }): Promise<LinkResult>
  signIn(input: { userId: string; provider: string; request: Request }): Promise<SignInOutcome>
}
```

| Method | Contract |
|---|---|
| `findByIdentity` | Who owns `(provider, subject)` |
| `findByEmail` | Used to refuse, never to sign in |
| `currentUser` | The signed-in user and when they last authenticated |
| `createUser` | `undefined` if the email is taken (race) |
| `link` | `linked`, `already_linked` or `conflict` |
| `signIn` | Returns `headers` (cookies) and optionally `redirectTo` (for example a 2FA page) |

## 3. Module by module

```mermaid
classDiagram
  %% The main types and who holds whom.
  class SocialLoginHandler {
    <<interface>>
    +matches(request Request) boolean
    +fetch(request Request, info SocialRequestInfo) Promise~Response~
  }
  class ProviderDriver {
    <<interface>>
    +name ProviderName
    +responseMode ResponseMode
    +matchesIssuer(iss string) boolean
    +authorizationUrl(params AuthorizationParams) string
    +complete(input CompletionInput) Promise~SocialProfile~
  }
  class SocialProfile {
    +provider ProviderName
    +subject string
    +email string
    +emailVerified boolean
    +name string
  }
  class Sealer {
    <<interface>>
    +seal(purpose string, plaintext string) string
    +open(purpose string, sealed string) string
  }
  class ReplayGuard {
    <<interface>>
    +claim(value string, ttlSeconds number) Promise~boolean~
  }
  class RateLimiter {
    <<interface>>
    +hit(bucket string) Promise~RateLimitResult~
  }
  class SocialAccounts {
    <<interface>>
  }
  SocialLoginHandler --> ProviderDriver : calls
  SocialLoginHandler --> Sealer : uses
  SocialLoginHandler --> ReplayGuard : uses
  SocialLoginHandler --> RateLimiter : uses
  SocialLoginHandler --> SocialAccounts : asks
  ProviderDriver ..> SocialProfile : returns
```

`responseMode` is `query` or `form_post` (Apple). `email` and `name` can be null.

### 3.1 `config.ts`

`resolveConfig(raw, appUrl)` returns a frozen `ResolvedConfig` or throws `SocialLoginConfigError` naming the setting.

| Check | Rule |
|---|---|
| `APP_URL` | http(s); https required except loopback |
| `path` | like `/auth` |
| `reauthMinutes` | integer 1 to 60 |
| `throttle` | `maxAttempts` 1 to 10000, `decaySeconds` 1 to 3600 |
| `redirects` | must resolve to a path on this app |
| `providers.*` | only the four names; all-empty skips; partial fails |
| `scopes` | defaults plus extras, each a valid scope token |
| `endpoints` | overrides must be https (loopback excepted), no credentials |
| Apple | needs https `APP_URL` and a P-256 private key; `\n` text is turned into new lines |
| Microsoft `tenant` | `common`, `organizations` (default), `consumers` or a GUID; `allowedTenants` GUIDs that agree with a single tenant |
| Google `allowedDomains` | lower-case domains |

Default scopes: Google and Microsoft `openid email profile`; GitHub `read:user user:email`; Apple `name email`.

### 3.2 Drivers

| | Google | Microsoft | GitHub | Apple |
|---|---|---|---|---|
| Protocol | OIDC | OIDC | OAuth 2 | OIDC-like |
| PKCE sent | yes | yes | yes | no |
| `nonce` | yes | yes | no | yes |
| Response | query | query | query | form_post |
| Subject | `sub` | `tid/oid` | numeric user id | `sub` |
| Email verified from | `email_verified === true` | `xms_edov` claim | primary email `verified` | `email_verified` |
| Extra rule | `hd` must be in `allowedDomains` (and `hd` is sent when exactly one) | tenant of `tid` accepted, `allowedTenants` | reads `/user` and `/user/emails` | name only from the first-time `user` form field |

- **`oauth.ts` `exchangeCode`** posts `grant_type=authorization_code` form data with client id and secret (and `code_verifier`). Any non-200, `error` field or missing `access_token` gives `social_token_invalid`; the error name is logged only if it matches `[a-z_]`.
- **Apple** builds its client secret as an ES256 JWT that lives 300 seconds (`appleClientSecret`).
- **Microsoft** emails are only marked verified with the `xms_edov` claim; without it, first-time sign-up is refused.

### 3.3 `oidc/`

`verifyIdToken(token, jwks, expectations)` checks in order: present and well formed (at most 16 KiB), `kid`, signature with an allowed algorithm, `iss`, `aud` contains the client id, `azp`, `exp`, `iat` (not future, not older than 600 s), `nbf`, `nonce` (constant time), `sub` (1 to 255 characters). Clock skew 60 s. Every failure is `social_token_invalid` with a reason for the log.

`verifyJwt` refuses headers `jwk`, `jku`, `x5u`, `x5c` and `crit`, wrong key types and keys containing `d`.

`createJwksCache`: TTL from `max-age` clamped 5 minutes to 24 hours (default 1 hour); concurrent refreshes share one request; a failed refresh keeps a set younger than 24 hours; an unknown `kid` refetches at most once a minute; at most 100 keys.

### 3.4 `flow/`

| Function | Behaviour |
|---|---|
| `sealFlow` / `openFlow` | JSON sealed with purpose `flow:<provider>`; validated field by field; refused when older than 10 minutes or more than 60 s in the future |
| `sealHandOff` / `openHandOff` | Same for `handoff:<provider>`, 2 minutes, and the profile is re-validated |
| `cacheReplayGuard` | `store.add(key, 1, ttl)`; only the first add wins |
| `memoryReplayGuard` | local and testing only; refuses when full |
| `cacheRateLimiter` | `increment` with TTL; `retryAfter` from the key TTL |
| `memoryRateLimiter` | fixed window, at most 10000 buckets |
| `selectFlowStore` | uses `CacheManager`; outside `local` and `testing` a memory store is a boot error |

### 3.5 `crypto/sealer.ts`

The provider uses the framework's `EncrypterToken` when bound (`encrypterSealer`), else `keySealer` with `APP_KEY` (`base64:` of exactly 32 bytes), HKDF info `strutvane/social-login/seal/v1`, AES-256-GCM, format `s1.<base64url iv+tag+body>`. The purpose string is authenticated, so one cookie cannot be used as another.

## 4. Flows in detail

### 4.1 Boot (`provider.ts`)

```mermaid
sequenceDiagram
  %% What boot does, in order.
  autonumber
  participant B as boot
  participant R as registry
  participant C as config
  participant S as flowStore
  participant H as hooks
  B->>R: register social_ error codes
  B->>C: resolveConfig with APP_URL
  B->>B: stop here if disabled
  B->>B: warn about skipped providers and missing adapter
  B->>B: pick the sealer
  B->>S: selectFlowStore
  B->>B: createDrivers and createSocialLoginHandler
  B->>H: http.onRequest as socialLogin.routes, after auth.identity
```

1. Codes are registered once.
2. Settings come from `app.settings.socialLogin`.
3. `enabled: false` installs nothing.
4. The boot goes on even without an adapter.
5. A missing key stops the boot.
6. Replay guard and limiter use the chosen store, or memory for local and testing.
7. The HTTP client is given the global `fetch`.
8. The hook returns `undefined` for other paths, so the request continues.

### 4.2 Routing and `fetch` (`handler.ts`)

Routes: `GET|HEAD {path}/{provider}/redirect` and `GET {path}/{provider}/callback` (Apple also `POST`).

```mermaid
flowchart TD
  %% Order of checks in handler.fetch.
  a["path and action match?"]:::pkg -- "no" --> n404["404"]:::pkg
  a -- "yes" --> b["provider configured?"]:::pkg
  b -- "no" --> p["404 social_provider_unknown"]:::pkg
  b -- "yes" --> c["method allowed?"]:::pkg
  c -- "no" --> m["405 with Allow"]:::pkg
  c -- "yes" --> d["rate limit per action and address"]:::pkg
  d -- "over" --> rl["303 to failure, social_rate_limited"]:::pkg
  d -- "ok" --> e["redirect: start<br/>GET: callback<br/>POST: formPost"]:::pkg
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Only an unknown or unconfigured provider answers with JSON (`application/problem+json`). Everything else fails by redirect, because a browser is looking.
2. A rate-limited callback also clears the flow cookie.

### 4.3 `start`

```mermaid
sequenceDiagram
  %% handler.ts start.
  autonumber
  participant B as Browser
  participant S as start
  participant A as SocialAccounts
  participant D as Driver
  B->>S: redirect request
  S->>S: safeRedirectTarget of return_to, default home
  opt intent is link
    S->>A: currentUser
    S->>S: refuse when none or older than reauth
  end
  S->>S: createPkce, state, nonce
  S->>D: authorizationUrl
  S-->>B: 302 with flow cookie
```

1. An unsafe `return_to` falls back to `home`.
2. `intent=link` is the only other intent.
3. Linking needs a signed-in user first.
4. An old sign-in gets `social_reauth_required`.
5. The cookie holds state, nonce, verifier, return path, intent and user id.
6. The redirect URI is built from `APP_URL`, never from the request host.
7. Cookie `SameSite` is `None` for Apple, `Lax` otherwise, always `HttpOnly`.

### 4.4 `callback` and `verifyCallback`

```mermaid
sequenceDiagram
  %% handler.ts verifyCallback, then finish.
  autonumber
  participant B as Browser
  participant V as verifyCallback
  participant R as ReplayGuard
  participant D as Driver
  participant F as finish
  B->>V: code, state and iss
  V->>V: provider error parameter, single values only
  V->>V: openFlow from the cookie
  V->>V: compare state, check iss
  V->>R: claim state
  V->>D: complete
  D-->>V: profile
  V->>F: profile and flow
  F-->>B: 303
```

1. Repeated or oversized (over 2048 characters) parameters are refused.
2. A provider `error` becomes `social_provider_error`.
3. No cookie means `social_state_invalid`.
4. A wrong `iss` gives `social_issuer_mismatch`.
5. A reused `state` is refused.
6. The driver exchanges the code.
7. `callback` always clears the flow cookie first, so every outcome removes it.
8. `finish` calls `resolveAccount`.
9. The response is `303`, with `cache-control: no-store`.

`finish` logs `social account linked` or `social sign-in` with the provider and user id. It copies the adapter's non-cookie headers and appends its cookies; `session.redirectTo` is used only if it is a safe path.

`formPost` (Apple) reads at most 64 KiB of `application/x-www-form-urlencoded`, runs the same checks, then sets the hand-over cookie and redirects to the same callback URL.

### 4.5 `resolveAccount` (`accounts/resolve.ts`)

```mermaid
sequenceDiagram
  %% First sign-in that creates an account.
  autonumber
  participant R as resolveAccount
  participant A as SocialAccounts
  R->>A: findByIdentity
  R->>R: require a verified email
  R->>A: findByEmail must be empty
  R->>R: registration must be on
  R->>A: createUser
  R->>A: link
  R->>A: signIn
```

1. A linked identity skips straight to step 7.
2. No verified email means `social_email_unverified`.
3. A matching account means `social_account_exists`.
4. Off means `social_registration_closed`.
5. A race returns `undefined` and is treated as `social_account_exists`.
6. A `conflict` becomes `social_identity_in_use`.
7. The adapter starts the session.

### 4.6 Errors to the browser

`failure` logs `social login failed` (known codes, with the internal reason) or `social login failed unexpectedly` (only the error class name), then redirects to `redirects.failure?error=<code>&provider=<name>`.

### 4.7 Install (`installer.ts`, `install/patch.ts`)

```mermaid
sequenceDiagram
  %% install for social-login, inside the CLI's installer transaction.
  autonumber
  participant C as cli
  participant I as installer
  participant F as files
  C->>I: install with answers providers
  I->>F: write or extend config/social-login.ts
  I->>F: add to config/index.ts
  I->>F: add env keys
  I->>F: register provider in bootstrap/providers.ts
  I-->>C: callback URLs and next step
```

1. `--providers` is comma separated; unknown names are an error; empty means `google`.
2. A config file you have not edited gets new provider blocks; an edited one is kept and each missing block is printed.
3. Text edits apply only when the file has the expected shape; otherwise a manual instruction is printed.
4. `SOCIAL_LOGIN_REGISTRATION=false`; secrets are written empty.
5. With only the old `strutvane.config.ts`, the provider is registered there.
6. The message tells you to bind `SocialAccountsToken`.

`uninstall` removes the config key, env keys and provider, and keeps the config file.

## 5. Types and schemas

- `SocialProfile`: `provider`, `subject` (the stable id; never the email), `email` (normalised, or null), `emailVerified`, `name` (control characters removed, at most 200).
- `FlowState`: `provider`, `state`, `nonce`, `verifier`, `returnTo`, `intent`, `userId`, `issuedAt`, sealed with `v: 1`.
- `HandOff`: `id`, `profile`, `returnTo`, `intent`, `userId`, `issuedAt`.
- No database tables: None. The app's adapter stores links; `(provider, subject)` should be unique there.

## 6. State machines

```mermaid
stateDiagram-v2
  %% The JWKS cache in oidc/jwks.ts.
  [*] --> Empty
  Empty --> Fresh : first fetch
  Fresh --> Stale : TTL passes
  Stale --> Fresh : refresh ok
  Stale --> Stale : refresh fails, set under 24 h is still used
  Fresh --> Fresh : unknown kid triggers one refetch per minute
```

1. Before any fetch a failure is `social_provider_unavailable`.
2. Concurrent requests share one refresh.

The sign-in attempt states are in [HLD 5.4](HLD.md#54-lifecycle-of-one-sign-in-attempt).

## 7. Errors

All are `SocialLoginError` (a `StrutvaneError`), registered with owner `@strutvane/social-login`.

| Code | Status | Meaning |
|---|---|---|
| `social_provider_unknown` | 404 | Provider not available |
| `social_state_invalid` | 400 | Expired, reused or not started here |
| `social_issuer_mismatch` | 400 | Wrong provider answered |
| `social_provider_error` | 400 | The provider did not complete |
| `social_provider_unavailable` | 503 | Unreachable, too large or 5xx |
| `social_token_invalid` | 401 | Code or token not verifiable |
| `social_email_unverified` | 403 | No verified email |
| `social_domain_not_allowed` | 403 | Google domain refused |
| `social_tenant_not_allowed` | 403 | Microsoft tenant refused |
| `social_account_exists` | 409 | Sign in first, then connect |
| `social_identity_in_use` | 409 | Already linked to another user |
| `social_reauth_required` | 401 | Sign in again before linking |
| `social_registration_closed` | 403 | Sign-up is off |
| `social_accounts_unavailable` | 503 | No adapter bound |
| `social_rate_limited` | 429 | Too many attempts |

Boot errors: `social_login_shared_cache_required`, `social_login_cache_store_unknown`, `SocialLoginConfigError`. An unexpected failure is reported to the browser as `internal_error`.

The statuses above are the registry statuses. In the browser flow most are delivered as a `303` redirect with the code in the query.

## 8. Configuration resolution

```mermaid
flowchart LR
  %% Where each value comes from.
  c["config/social-login.ts<br/>(settings.socialLogin)"]:::app --> r["resolveConfig"]:::pkg
  u["app.url, else APP_URL,<br/>else localhost:3000"]:::app --> r
  r --> h["handler and drivers"]:::pkg
  e["app.env, else APP_ENV,<br/>else production"]:::app --> s["selectFlowStore"]:::pkg
  k["EncrypterToken, else APP_KEY"]:::app --> sl["sealer"]:::pkg
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The environment defaults to `production`, so an unset value is treated strictly.

## 9. Extension points

| Point | How |
|---|---|
| Users and sessions | Bind `SocialAccountsToken` |
| Provider endpoints | `providers.<name>.endpoints` (tests, proxies) |
| Extra scopes | `providers.<name>.scopes` |
| Own HTTP, clock, env | `createSocialLoginProvider({ fetch, now, env })` |
| Outside Strutvane | `createSocialLoginHandler` with your own `Sealer`, `ReplayGuard`, `RateLimiter` |
| Tests | `createFakeOidcProvider`, `memorySocialAccounts` |

Connections used: container tokens, the `http.onRequest` hook, and package.json `strutvane` contributions (`installer`, `compat`, `id`, `category`).

## 10. Tests

Vitest, in `test/`: `handler`, `flow`, `providers`, `oidc`, `accounts`, `config`, `crypto`, `http`, `rate-limit`, `installer`, `provider`, `email-parity`, `attacks`, `fuzz` (`*.test.ts`), plus `types.test-d.ts`, with fixtures in `test/fixtures`. Run `npm run ci`. No real provider is contacted: the fake provider signs real tokens.

## 11. Limits and open items

- No package binds `SocialAccountsToken`; combining with [auth](../auth/HLD.md) is not supported yet *(planned)*.
- The [integration map](../../17-integration-map.md) has no `SocialAccountsToken` row yet.
- Four providers only; no generic OIDC.
- Microsoft accounts without the `xms_edov` claim cannot create a new account, only use an existing link.
- The installer's `add` command needs `--providers` to set up anything but Google.
