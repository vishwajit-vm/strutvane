# @strutvane/social-login: High-Level Design

> - **npm:** `@strutvane/social-login`
> - **Version read:** 0.3.2
> - **Code read from:** the repo's `main` (snapshot of 2026-12-22)
> - **Laravel equivalent:** Laravel Socialite
> - **Status:** released (the hub records 0.3.2 as `latest` on npm)
> - **See also:** [LLD](LLD.md) and the [architecture index](../README.md)

## 1. At a glance

The package adds "Sign in with **Google, Microsoft, GitHub and Apple**" to a Strutvane app. It runs the whole OAuth 2 / OpenID Connect (OIDC) exchange:

- it sends the browser to the provider with a fresh `state`, `nonce` and PKCE challenge;
- it handles the callback, exchanges the code, and verifies the ID token;
- it decides whether that means *sign in*, *create an account* or *connect this provider to my account*.

**What it does not do:** it does not know your users and it does not start sessions. It asks an adapter, `SocialAccounts`, which the **app** must provide through a container token. No package binds that token today.

> **Important.** Do not enable this package together with [auth](../auth/HLD.md) yet. There is no supported connection between the two. A hand-written adapter over auth's tables would start sessions outside auth and could skip its second factor. The planned design (auth binds the adapter and finishes through its own first-factor step) is *(planned)*.

## 2. Where it sits

```mermaid
flowchart LR
  %% Where social-login sits. Labels name the allowed connection mechanism.
  user(["End user in a browser"]):::actor
  app["The app:<br/>config/social-login.ts,<br/>SocialAccounts adapter"]:::app
  fw["@strutvane/framework<br/>HTTP, cache, keyring, error registry"]:::pkg
  sl["@strutvane/social-login"]:::pkg
  auth["@strutvane/auth"]:::pkg
  idp[("Google, Microsoft,<br/>GitHub, Apple")]:::ext
  cache[("Cache store")]:::ext
  user -- "HTTP: /auth/provider/redirect and callback" --> fw
  fw -- "hook: http.onRequest, after auth.identity" --> sl
  sl -- "container tokens: Encrypter, CacheManager, ErrorRegistry, Logger, Hooks" --> fw
  app -- "container token: SocialAccountsToken" --> sl
  app -- "installer and package.json strutvane block" --> sl
  sl -- "HTTPS: authorize, token, keys, user API" --> idp
  sl -- "single-use state and rate limits" --> cache
  auth -. "not connected yet" .-> sl
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The framework receives the request and runs its hooks.
2. This package registers its hook **after** `auth.identity`, so the handler sees the request after auth (if installed) has run. It answers only its own routes.
3. It gets the framework services it needs through container tokens.
4. The app gives it the user adapter.
5. It talks to the providers over HTTPS.
6. It depends only on `@strutvane/framework` (peer `^0.3.0 || ^0.4.0 || ^0.5.0`). It imports no other add-on.

## 3. Responsibilities and non-goals

### Responsibilities

- Start and finish OAuth 2 / OIDC sign-in for the four providers.
- Protect the flow: `state`, `nonce`, PKCE (S256), single use, short lifetimes, issuer check.
- Verify ID tokens (signature, issuer, audience, times, nonce) using the provider's published keys.
- Apply safe account-linking rules.
- Throttle the routes.
- Install itself (`config`, `.env` keys, provider registration).

### Non-goals

- Storing users, linked identities or sessions (the adapter does that).
- Other providers or a generic OIDC provider *(planned in the hub spec, not in the code)*.
- Calling provider APIs after sign-in: access tokens are used once and thrown away; there are no refresh tokens.
- SAML.

## 4. Building blocks

```mermaid
flowchart TB
  %% Components inside the package.
  prov["provider.ts<br/>boot and hook"]:::pkg
  cfg["config.ts<br/>resolve and validate"]:::pkg
  hnd["handler.ts<br/>redirect and callback"]:::pkg
  flow["flow/<br/>state cookie, replay guard,<br/>rate limit, store choice"]:::pkg
  drv["providers/<br/>google, microsoft, github, apple"]:::pkg
  oidc["oidc/<br/>id token and key cache"]:::pkg
  cry["crypto/<br/>sealer, jwt, pkce"]:::pkg
  http["http/<br/>safe fetch and cookies"]:::pkg
  acc["accounts/resolve.ts<br/>linking rules"]:::pkg
  adapter["SocialAccounts adapter<br/>(app)"]:::app
  inst["installer.ts, install/patch.ts"]:::pkg
  prov --> cfg
  prov --> hnd
  hnd --> flow
  hnd --> drv
  drv --> oidc
  drv --> http
  oidc --> cry
  flow --> cry
  hnd --> acc
  acc --> adapter
  inst --> cfg
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

| Block | Why it is separate |
|---|---|
| Handler | All the HTTP and ordering rules in one place |
| Drivers | Each provider differs; each is small |
| Flow | Protects the round trip with no server-side session |
| Accounts | The security rules for linking are pure logic, testable without a provider |

## 5. Key flows

### 5.1 Sign in with a provider (query response: Google, Microsoft, GitHub)

```mermaid
sequenceDiagram
  %% The happy path for a new or linked account.
  autonumber
  participant B as Browser
  participant H as Handler
  participant P as Provider
  participant D as Driver
  participant A as SocialAccounts
  B->>H: GET /auth/google/redirect?return_to=/dashboard
  H->>H: rate limit, safe return path, create state, nonce, PKCE
  H-->>B: 302 to provider with sealed flow cookie
  B->>P: sign in and consent
  P-->>B: redirect to /auth/google/callback with code and state
  B->>H: GET callback
  H->>H: open cookie, compare state, check issuer, claim state once
  H->>D: complete
  D->>P: POST token with code and PKCE verifier
  D->>P: fetch signing keys and verify the ID token
  D-->>H: profile with subject, email, verified flag
  H->>A: findByIdentity, then decide
  A-->>H: session headers
  H-->>B: 303 to the return path
```

1. A button links to the redirect route.
2. The return path must be on this app.
3. Everything the callback needs is encrypted into a cookie. No server session exists.
4. The user authenticates at the provider.
5. The provider sends them back.
6. The browser calls the callback.
7. The cookie must match the `state`, and each `state` can be used only once.
8. The driver finishes the exchange.
9. The code is exchanged with the client secret and verifier.
10. OIDC providers return an ID token that is verified. GitHub has none; its user API is called.
11. A small profile comes back.
12. The account rules apply.
13. The adapter creates the session.
14. The browser goes to the return path.

### 5.2 Apple: form post, then a same-site hand-over

```mermaid
sequenceDiagram
  %% Apple posts cross-site, so the cookie has SameSite None and the result is passed on by a second request.
  autonumber
  participant B as Browser
  participant H as Handler
  participant P as Apple
  participant A as SocialAccounts
  B->>H: GET /auth/apple/redirect
  H-->>B: 302, flow cookie SameSite None
  B->>P: sign in
  P-->>B: auto-submitted form POST to callback
  B->>H: POST callback with code and state
  H->>H: verify the flow and exchange the code
  H-->>B: 303 to callback with a sealed hand-over cookie
  B->>H: GET callback
  H->>H: open and claim the hand-over once
  H->>A: decide account
  H-->>B: 303 to the return path
```

1. Apple uses `response_mode=form_post`.
2. A `Lax` cookie would not be sent with Apple's cross-site POST.
3. The user signs in.
4. Apple posts back from its own origin.
5. The POST does not carry the app's session cookie.
6. The code is verified right there.
7. The result is sealed for two minutes and the browser is redirected.
8. This second request is same-site, so it carries the app's own cookies (needed to link).
9. The hand-over works once and only with no query parameters.
10. The same account rules apply.
11. The browser is sent on.

### 5.3 The account decision

```mermaid
flowchart TD
  %% accounts/resolve.ts: the rules that protect existing accounts.
  s["profile from provider"]:::pkg --> i["intent"]:::pkg
  i -- "link" --> l1["signed in as the starter,<br/>recently authenticated?"]:::pkg
  l1 -- "no" --> r["social_reauth_required"]:::pkg
  l1 -- "yes" --> l2["identity owned by someone else?"]:::pkg
  l2 -- "yes" --> used["social_identity_in_use"]:::pkg
  l2 -- "no" --> linked["link and return"]:::app
  i -- "login" --> f["identity already linked?"]:::pkg
  f -- "yes" --> sign["sign that user in"]:::app
  f -- "no" --> ev["email present and verified?"]:::pkg
  ev -- "no" --> u["social_email_unverified"]:::pkg
  ev -- "yes" --> ex["email belongs to an account?"]:::pkg
  ex -- "yes" --> ae["social_account_exists"]:::pkg
  ex -- "no" --> reg["registration on?"]:::pkg
  reg -- "no" --> rc["social_registration_closed"]:::pkg
  reg -- "yes" --> create["create user, link, sign in"]:::app
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. **An email match never signs anyone in.** If an account with that email exists, the user must sign in to it first and then connect the provider. This stops takeover through a provider with a weak or reassigned email.
2. Linking needs a sign-in no older than `reauthMinutes`, checked at the start and again at the callback.

### 5.4 Lifecycle of one sign-in attempt

```mermaid
stateDiagram-v2
  %% The attempt lives in the flow cookie and the replay guard.
  [*] --> Started : redirect sets the flow cookie
  Started --> Expired : 10 minutes
  Started --> Claimed : callback claims the state once
  Claimed --> HandOff : Apple only, 2 minutes
  Claimed --> Finished : account decided
  HandOff --> Finished : second callback request
  Claimed --> Failed : token or account rules refused
  Started --> Failed : state, issuer or provider error
  Finished --> [*]
  Failed --> [*]
  Expired --> [*]
```

1. Failure redirects to `redirects.failure` with `?error=<code>&provider=<name>`.
2. A second use of the same `state` fails.

## 6. Data it owns

**No database tables.** The package owns:

| Data | Where | Lifetime |
|---|---|---|
| Flow (state, nonce, verifier, return path, intent) | encrypted cookie `sv_social_flow_<provider>` | 10 minutes |
| Apple hand-over | encrypted cookie `sv_social_handoff_<provider>` | 2 minutes |
| Used `state` and hand-over ids | cache (`social_login:once:` + hash) | 15 minutes |
| Attempt counters | cache (`social_login:throttle:` + hash) | the decay window |
| Provider signing keys | memory per process | from `Cache-Control`, 5 minutes to 24 hours |

On https the cookie names start with `__Host-`. Linked identities live in the app's tables behind the adapter.

## 7. Configuration

`config/social-login.ts` (written by the installer):

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch |
| `path` | `/auth` | Route prefix |
| `registration` | `false` | May a first sign-in create an account |
| `reauthMinutes` | 10 (1 to 60) | How recent a sign-in must be to link |
| `redirects.home` / `failure` | `/` / `/login` | Paths on the app |
| `throttle.maxAttempts` / `decaySeconds` | 30 / 60 | Per client address and action |
| `cacheStore` | default store | Cache store for state and limits |
| `providers.google` / `microsoft` / `github` / `apple` | none | Credentials and options |

`.env` keys: `SOCIAL_LOGIN_REGISTRATION`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`. Also read: `APP_URL`, `APP_ENV`, `APP_KEY`.

A provider with **all** its credentials empty is skipped with a warning. Partly filled credentials stop the boot.

## 8. Security

| Threat | Protection |
|---|---|
| Login CSRF | `state` sealed in a cookie and compared in constant time |
| Code interception | PKCE S256 (Google, Microsoft, GitHub) |
| ID token replay | `nonce` must match this flow |
| Replayed callback | `state` is claimed once; shared cache required outside local and testing |
| Provider mix-up | `iss` check (callback parameter and token) |
| Forged token | Signature with the provider's keys; algorithm allow-list; dangerous JWT headers refused |
| Account takeover by email | Existing accounts are never signed in by email alone; only provider-verified emails create accounts |
| Open redirect | `return_to`, `home` and `failure` must be on this app |
| Server-side request abuse | Provider URLs come from config, `https` only (loopback excepted), no redirects, 10 s timeout, 256 KiB limit |
| Brute force | Rate limit per client address (IPv6 per /64) |
| Leaks in logs | Codes and reasons only, never tokens; `Referrer-Policy: no-referrer`, `no-store` |

## 9. Failure handling

| Problem | Result |
|---|---|
| Provider slow, down or 5xx | `social_provider_unavailable` (503 class), redirect to the failure page |
| User cancels at the provider | `social_provider_error` |
| No adapter bound | every sign-in ends with `social_accounts_unavailable` (and a boot warning) |
| Key fetch fails but an old set is under 24 hours old | the old keys are used |
| Unknown `kid` | one refetch, at most once a minute |
| Cache error during rate limiting | the request fails closed with `internal_error` |
| No shared cache outside local or testing | boot fails (`social_login_shared_cache_required`) |
| Bad config or missing `APP_KEY` | boot fails with the setting named |

## 10. Install and enable

```bash
node strut add social-login --providers google,github
# framework 0.5+ also: npm install @strutvane/social-login && node strut install:social-login --providers google,github
```

The installer writes `config/social-login.ts`, adds it to `config/index.ts`, adds the `.env` keys (empty), and registers `@strutvane/social-login/provider` in `bootstrap/providers.ts`. Then register `${APP_URL}/auth/<provider>/callback` at each provider and bind `SocialAccountsToken` in your app provider. `node strut remove social-login` reverses the edits and keeps your config file.

## 11. Decisions and references

- [Integration map](../../17-integration-map.md): the six mechanisms. It has no `SocialAccountsToken` row yet.
- [07 Auth spec](../../07-package-auth.md): lists social and OIDC sign-in as an auth feature; in the code it is this separate package.
- [12 Security model](../../12-security-model.md): PKCE, `state`, `nonce`, verified email for linking.
- [ADR-0023](../../adr/0023-native-identity-engine-default.md): the identity engine this package will later plug into.
- RFC 6749, RFC 7636 (PKCE), RFC 9207 (`iss`), OpenID Connect Core are the standards followed.
