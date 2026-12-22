# @strutvane/auth: High-Level Design

> - **npm:** `@strutvane/auth`
> - **Version read:** 0.5.6
> - **Code read from:** the repo's `main` (snapshot of 2026-12-22)
> - **Laravel equivalent:** Fortify (sign-in features), Sanctum (API tokens), Gates and Policies, Jetstream teams
> - **Status:** released (the hub records 0.5.6 as `latest` on npm)
> - **See also:** [LLD](LLD.md) and the [architecture index](../README.md)

## 1. At a glance

`@strutvane/auth` answers three questions for every request of a Strutvane app:

| Question | Answer comes from |
|---|---|
| **Who is calling?** | The native identity engine: passwords, email links, 2FA, passkeys, sessions, API tokens |
| **Which team (tenant) are they in?** | Team membership, resolved on every request |
| **What may they do, and on which rows and fields?** | The role map in `config/auth.ts` plus policies, compiled to one filter that works both in memory and as SQL |

**Why it is its own package.** Authentication and authorization are security-critical. Keeping them apart lets them be audited, tested and released on their own. The framework never imports auth. It talks to auth only through a small contract, `PermissionProvider`, and through hooks.

**Two ways to use it.**

1. **Inside a Strutvane app** (the normal way). You register one provider, `@strutvane/auth/provider`. It serves every sign-in route under `{api}/auth`, puts the actor and tenant on each request, and enforces policies on the generated CRUD API.
2. **Standalone** in any Node app. You build the engine yourself (`createNativeEngine` or `createAuth`) and use the Node or Hono middleware.

**The engine.** Since [ADR-0023](../../adr/0023-native-identity-engine-default.md) the default identity engine is Strutvane's own (the *native engine*). The old Better Auth adapter is still shipped on the subpath `@strutvane/auth/better-auth`, but it is deprecated and PostgreSQL-only. The hub spec [07 Auth](../../07-package-auth.md) still describes Better Auth as the default in places. The code and ADR-0023 are what this document follows.

**Runtime dependency.** Only `@simplewebauthn/server` (for passkeys). Everything else uses Node's own `crypto`. `pg`, `hono`, `better-auth` and `vitest` are optional peers.

## 2. Where it sits

```mermaid
flowchart LR
  %% Where auth sits. Every arrow to another package is labelled with one of the six allowed mechanisms.
  user(["End user or API client"]):::actor
  dev(["Developer / operator"]):::actor
  app["The app: config/auth.ts, config/tenancy.ts,<br/>app/policies, app/providers"]:::app
  fw["@strutvane/framework<br/>kernel, HTTP, ORM, CRUD API, CLI"]:::pkg
  auth["@strutvane/auth<br/>identity, policies, tenancy, audit helpers"]:::pkg
  ui["@strutvane/ui<br/>React screens"]:::pkg
  db[("Database: MySQL, MariaDB,<br/>PostgreSQL or SQLite")]:::ext
  mail[("Mail transport")]:::ext
  authn[("Authenticator app<br/>or passkey device")]:::ext

  user -- "HTTP + cookie or bearer token" --> fw
  fw -- "hooks: http.onRequest, resource.*, manifest.build" --> auth
  auth -- "container token: PermissionProvider, SessionCookie" --> fw
  auth -- "contracts: Actor, QueryFilter, PermissionProvider" --> fw
  auth -- "domain events: auth.*, tenant.*" --> fw
  auth -- "container token: AuthMailerToken (bound by the app)" --> app
  app -- "installer and package.json strutvane block:<br/>commands, migrations" --> auth
  dev -- "node strut auth:* and tenant:*" --> auth
  ui -- "HTTP + manifest" --> fw
  auth -- "SQL" --> db
  app -- "send mail" --> mail
  user -- "TOTP code / WebAuthn" --> authn
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A browser or API client talks only to the framework's HTTP layer.
2. The framework runs hooks. Auth answers its own routes from `http.onRequest`, and attaches the actor and tenant to every other request.
3. The framework asks auth for permission decisions through the `PermissionProvider` token. It never reads role names.
4. Auth publishes what happened as domain events (`auth.login.succeeded`, `tenant.created`, …).
5. Mail is not sent by auth itself. The app binds `AuthMailerToken`; without it, mails are dropped with a warning that names only the mail kind.
6. `@strutvane/auth` never imports `@strutvane/ui` or any other add-on.

**Peer rule.** `@strutvane/framework` is a peer dependency (`^0.5.6`), so an app has exactly one copy and container tokens match. See the [integration map](../../17-integration-map.md).

## 3. Responsibilities and non-goals

### Responsibilities

| Area | What the package does |
|---|---|
| Accounts | Sign-up, sign-in, sign-out, password change and reset, email verification, email-link sign-in |
| Second factor | TOTP with recovery codes, passkeys, trusted devices, password confirmation |
| Sessions | Server-side sessions, `__Host-` cookies, idle and absolute timeouts, rotation, device list |
| Machine access | Personal access tokens with abilities, expiry and optional team binding |
| Authorization | Role map, policies, deny wins, default deny, SQL filters, field-level read and write rules |
| Tenancy | Teams, invitations, team roles, tenant resolution, PostgreSQL row-level security helpers |
| Impersonation | Time-boxed, admin-only, audited by events |
| Abuse control | Sliding-window rate limits, progressive lockout |
| Operations | `node strut` commands, first-admin creation, migrations |
| Audit | `recordAudit`, `diffChanges` and `AuditSink` as a library; identity actions are published as domain events |

### Non-goals

- **OAuth / social sign-in.** That is [social-login](../social-login/HLD.md). The two packages are not wired together yet.
- **SAML, SCIM, JWT access tokens, JWKS.** *(planned)* in the hub spec; not in the code.
- **Sending mail.** Auth produces mail *messages*; the app delivers them.
- **Writing an audit table.** The package gives `recordAudit` and a memory sink. The provider does not persist audit events on its own. The integration map lists a database `AuditSink` for auth; it is not built.
- **UI screens.** The admin and account screens belong to `@strutvane/ui`.
- **Custom roles edited at run time.** Roles come from `config/auth.ts`.

## 4. Building blocks

```mermaid
flowchart TB
  %% The inside of the package. Top layer talks to the framework, bottom layer talks to storage.
  subgraph edge_layer ["Framework-facing layer"]
    prov["provider.ts<br/>boot and http.onRequest"]:::pkg
    cmd["commands.ts and admin.ts<br/>node strut commands"]:::pkg
    mw["middleware/<br/>core, Hono, Node"]:::pkg
  end
  subgraph idl ["Identity layer"]
    appid["identity/app-identity.ts<br/>picks engine and database"]:::pkg
    nat["identity/native.ts<br/>IdentityEngine adapter"]:::pkg
    routes["engine/http/routes.ts<br/>auth HTTP routes"]:::pkg
    svc["engine/services/<br/>passwords, 2FA, passkeys, tokens,<br/>teams, impersonation, system"]:::pkg
    core2["engine/core/<br/>sessions, sign-in, credentials"]:::pkg
  end
  subgraph azl ["Authorization layer"]
    pp["policy/provider.ts<br/>PermissionProvider"]:::pkg
    pol["policy/policy.ts, roles.ts<br/>rules to filters"]:::pkg
    sqlc["sql/compile.ts<br/>filter to SQL"]:::pkg
    fr["field-rules.ts<br/>resource hooks"]:::pkg
    ten["tenancy/resolver.ts"]:::pkg
  end
  subgraph stl ["Storage layer"]
    ports["engine/ports/<br/>AuthStore, CounterStore, Mailer, Events"]:::pkg
    stores["engine/store/<br/>memory, postgres, mysql, sqlite"]:::pkg
    rls["postgres/<br/>RLS and audit helpers"]:::pkg
  end
  db[("Database")]:::ext
  prov --> appid
  prov --> pp
  prov --> fr
  prov --> ten
  prov --> routes
  cmd --> appid
  mw --> ten
  appid --> nat
  nat --> svc
  routes --> svc
  svc --> core2
  svc --> ports
  core2 --> ports
  pp --> pol
  pol --> sqlc
  fr --> pp
  stores -- "implements" --> ports
  stores --> db
  rls --> db
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

| Block | What it is for | Why it is separate |
|---|---|---|
| Provider | Glue to the framework | All framework knowledge stays in one place |
| Identity engine | The `IdentityEngine` contract and its native implementation | A different engine can be plugged in without changing the provider |
| Services | One service per feature, with no HTTP in them | Testable without a server |
| Ports | Interfaces for storage, counters, mail, events, clock | The engine runs on memory in tests and on four databases in production |
| Policy layer | Pure functions from actor and rules to a decision or a filter | Same answer for one record and for a list query ([ADR-0008](../../adr/0008-policy-predicates-two-valued-semantics.md)) |

## 5. Key flows

### 5.1 Boot: what the provider builds

```mermaid
sequenceDiagram
  %% Boot of the auth provider inside a Strutvane app.
  autonumber
  participant K as Kernel
  participant P as AuthProvider
  participant C as Container
  participant I as AppIdentity
  participant H as Hooks
  K->>P: register
  P->>C: bind SessionCookie token if absent, bind PermissionProvider
  K->>P: boot
  P->>P: register error codes and check config/auth.ts was loaded
  P->>P: compile the role map and load app/policies
  P->>H: register auth.fieldRead, auth.fieldWrite, auth.fieldManifest
  P->>I: createAppIdentity with database, APP_KEY, mailer, events
  I-->>P: engine on postgres, mysql, sqlite or memory
  P->>I: create the seed admin when configured
  P->>H: register user deletion hooks
  P->>H: register http.onRequest handler named auth.identity
```

1. The kernel calls `register` on every provider first.
2. Auth binds the session cookie name (from `config/session.ts`) and a lazy `PermissionProvider` factory.
3. The kernel then calls `boot`.
4. Auth registers its error codes and refuses to start if `config/auth.ts` exists but was not loaded (otherwise the app would silently run with defaults).
5. The role map is compiled and every `app/policies/*.policy.ts` file is loaded. A bad role map or policy stops the boot.
6. The three field rules are hooked into the CRUD pipeline.
7. The identity is built from the app's own database settings.
8. It returns an engine. Without a database it is in memory, which is refused in production.
9. If `seedAdmin` is set with a password, the account and role are created.
10. Deleting a user will also delete their sessions, tokens and other sign-in rows.
11. Finally the request hook is registered.

### 5.2 Every request: actor and tenant

```mermaid
sequenceDiagram
  %% A normal (non auth) request through the http.onRequest hook.
  autonumber
  participant B as Client
  participant F as FrameworkHttp
  participant A as AuthHook
  participant E as Engine
  participant T as TenantResolvers
  participant R as Route
  B->>F: request with session cookie or bearer token
  F->>F: security headers, trusted host, CSRF check
  F->>A: http.onRequest payload
  A->>E: authenticate the request
  E-->>A: actor or null, plus cookie headers
  A->>T: session, then token team, then trusted header
  T-->>A: tenant or none
  A->>A: actor must be a member of the tenant
  alt token limited to some abilities
    A-->>F: 403 insufficient_token_ability
  else allowed
    A-->>F: actor, tenant and headers
    F->>R: run the route inside the request context
    R-->>B: response
  end
```

1. A request arrives with a cookie or an `Authorization: Bearer` header.
2. The framework runs its own guards first, including CSRF for unsafe methods that carry the session cookie.
3. It then calls the hook.
4. The engine reads the session or token.
5. A broken or unknown credential gives a `null` actor, never an error page. Authorization then denies.
6. The tenant resolvers run in a fixed order.
7. The first resolver that yields a UUID wins.
8. A user may only be in a tenant they belong to. The one exception is a service actor with no tenant of its own, using the header.
9. A narrowed API token is refused on the app's own routes. The framework's route gate does not yet understand token abilities, so refusing is the safe answer.
10. Otherwise (a cookie session, or a token with `*`) the actor and tenant go back to the framework.
11. The route runs, and every data query can use them.
12. The response goes out with any refreshed cookies.

### 5.3 Password sign-in with a second factor

```mermaid
sequenceDiagram
  %% POST login, then the two factor challenge. Route names are relative to the auth mount path.
  autonumber
  participant B as Browser
  participant R as AuthRoutes
  participant P as PasswordService
  participant L as LimiterAndLockout
  participant S as Store
  participant T as TwoFactorService
  B->>R: POST /login with email and password
  R->>R: same-origin check and JSON body check
  R->>P: login
  P->>L: per IP and per account limits, then lockout
  P->>S: find the user by email
  P->>P: verify scrypt hash, dummy hash when unknown
  alt wrong credentials
    P->>L: record the failure
    P-->>B: 422 invalid_credentials
  else correct and 2FA on
    P->>S: create a pending session in state two-factor
    P-->>B: two-factor-required with methods
    B->>R: POST /two-factor-challenge with code
    R->>T: challenge
    T->>L: lockout and limit for this account
    T->>S: accept the TOTP step once
    T->>S: create the active session, delete the pending one
    T-->>B: signed-in and a new cookie
  else correct, no 2FA
    P->>S: create the active session
    P-->>B: signed-in and a session cookie
  end
```

1. The browser posts the credentials.
2. Unsafe requests must come from the app's own origin and send JSON.
3. The route calls the service.
4. Limits are checked before any password work.
5. The account is looked up.
6. An unknown email still costs one scrypt run, so timing does not reveal which accounts exist.
7. A wrong password counts towards the lockout.
8. The answer is the same for unknown user and wrong password.
9. With 2FA, the session exists but is not signed in. It lives 10 minutes by default.
10. The client is told which second factors it can use.
11. The user sends a code.
12. The service handles it.
13. Second-factor guessing has its own limit and lockout.
14. A TOTP code works only once (replay protection).
15. The pending session is replaced by a fresh one, so its id changes.
16. The user is signed in. With `rememberDevice`, a trusted-device cookie is also set.
17. Without 2FA (the other branch) the session is active at once.
18. The browser gets the session cookie.

### 5.4 Authorization of a list request

```mermaid
sequenceDiagram
  %% How a list of records is narrowed to what the actor may see.
  autonumber
  participant F as CrudApi
  participant PP as PermissionProvider
  participant RL as RoleMap
  participant PO as Policy
  participant DB as Database
  F->>PP: filterFor actor, invoice.view, invoice
  PP->>PP: token abilities cover the action
  PP->>RL: grantsFor actor and resource
  RL-->>PP: extra allow grants
  PP->>PO: filterFor with grants
  PO->>PO: allows OR, minus denies, bind actor values
  PO-->>PP: QueryFilter
  PP-->>F: QueryFilter
  F->>PP: filterableFields
  PP-->>F: readable fields only
  F->>DB: SELECT with the filter as WHERE
  DB-->>F: rows the actor may see
```

1. The framework asks for a filter, not a yes or no.
2. A bearer token narrower than the action gets the always-false filter.
3. The role map adds allow grants from `config/auth.ts`.
4. Grants never remove a `deny`.
5. The policy combines its rules with the grants.
6. Actor values replace `actor.id` and `actor.tenantId`. A null value never matches.
7. The result is a portable tree, not SQL text.
8. It goes back to the framework.
9. The framework asks which fields the client may filter and sort on.
10. Hidden-from-you fields are refused, so values cannot be guessed through filters.
11. The framework compiles the filter into the query.
12. Only permitted rows come back.

### 5.5 Password reset

```mermaid
sequenceDiagram
  %% Forgot password and reset. The mail work runs in the background.
  autonumber
  participant B as Browser
  participant R as ResetService
  participant S as Store
  participant M as Mailer
  B->>R: POST /forgot-password
  R->>R: rate limit per IP and per account
  R-->>B: status sent
  R->>S: in the background, store a token digest
  R->>M: mail a link with the token
  B->>R: POST /reset-password with token and new password
  R->>S: find and check the token
  R->>R: password rules and breach check
  R->>S: consume the token once
  R->>S: remove sessions, tokens, passkeys, 2FA
  R->>S: save the new hash
  R->>M: password-changed notice listing what was removed
```

1. The user asks for a link.
2. Both limits are checked first.
3. The answer is always the same, whether the account exists or not.
4. The rest runs after the response, so timing does not reveal it either.
5. The mail carries the only copy of the token; the database holds a keyed digest.
6. The user posts the token and a new password.
7. The token is looked up without spending it.
8. A weak password is refused and the link stays usable.
9. Only now is the token consumed, atomically.
10. A reset is account recovery, so every other way in is removed.
11. The new password is stored.
12. The owner is told.

### 5.6 API token on a request

```mermaid
sequenceDiagram
  %% Bearer authentication and team binding.
  autonumber
  participant C as ApiClient
  participant E as NativeEngine
  participant K as TokenService
  participant S as Store
  C->>E: Authorization Bearer svp_ token
  E->>K: authenticate
  K->>K: check prefix, length and checksum
  K->>S: find by keyed digest and check expiry
  K-->>E: user, token and effective abilities
  E->>S: if bound to the requested team, check the same membership
  E-->>C: actor with abilities, and tenant only when bound
```

1. A script sends a token.
2. The token service handles it.
3. A mistyped token is rejected by its checksum before any database work.
4. Only a keyed digest is stored.
5. The abilities are the overlap of the token's and the app's allowed abilities.
6. A token reaches a team only if it was created for that team and the same membership row still exists.
7. A token without a team reaches no team data.

### 5.7 Team invitation

```mermaid
sequenceDiagram
  %% Invite, open the link, accept.
  autonumber
  participant O as TeamOwner
  participant A as TeamService
  participant S as Store
  participant M as Mailer
  participant I as Invitee
  O->>A: POST /teams/:team/invitations
  A->>A: caller must be owner and not impersonating
  A->>S: store invitation with token digest
  A->>M: mail the link
  I->>A: GET /team-invitations/:token
  A-->>I: a page with one button, nothing is changed
  I->>A: POST /team-invitations/:token while signed in
  A->>S: email must match, consume once, add member
  A-->>I: joined, session rotated
```

1. An owner invites an email address with a team role.
2. Only owners may grant roles.
3. The token is stored as a digest; the answer is the same if the person is already a member.
4. The link goes by mail.
5. Opening the link only shows a page, because mail scanners open links.
6. The page needs a button press.
7. Accepting is a `POST`.
8. The signed-in account's email must equal the invited one.
9. The user's current team becomes the new one.

### 5.8 Lifecycles

```mermaid
stateDiagram-v2
  %% Life of one row in auth_sessions.
  [*] --> TwoFactor : password or passkey ok, second factor needed
  [*] --> Active : sign-in ok
  TwoFactor --> Active : challenge passed, new session replaces it
  TwoFactor --> Gone : 10 minutes passed
  Active --> Active : used, last activity refreshed once a minute
  Active --> Active : rotated on privilege change, new id
  Active --> Gone : sign-out or revoke
  Active --> Gone : idle or absolute timeout
  Active --> Gone : password reset
  Gone --> [*]
```

1. A session starts as `two-factor` or `active`. Those are the only two states.
2. A pending session cannot do anything except answer the challenge.
3. Rotation creates a new row and deletes the old one.

```mermaid
stateDiagram-v2
  %% Life of a single-use token in auth_one_time_tokens (reset, email link and others).
  [*] --> Issued : stored as a digest
  Issued --> Consumed : used once, atomically
  Issued --> Expired : time limit reached
  Issued --> Removed : credentials of the user removed
  Consumed --> [*]
  Expired --> [*]
  Removed --> [*]
```

1. Purposes are `password-reset`, `email-link`, `trusted-device`, `webauthn-registration`, `webauthn-authentication` and `registration`.
2. A trusted-device record is read without being consumed; the others are consumed.

## 6. Data it owns

The `users` table belongs to the app (the skeleton's migration creates it). Auth only **adds columns** to it. All of auth's own tables are marked `internal`, so the generic CRUD API and sidebar never show them.

```mermaid
erDiagram
  %% Tables from the four migrations. Times in auth tables are epoch milliseconds.
  USERS ||--o{ USER_ROLES : "has platform roles"
  USERS ||--o{ AUTH_SESSIONS : "signs in"
  USERS ||--o{ AUTH_ONE_TIME_TOKENS : "owns secrets"
  USERS ||--o{ TWO_FACTOR_RECOVERY_CODES : "has"
  USERS ||--o{ PASSKEYS : "registers"
  USERS ||--o{ PERSONAL_ACCESS_TOKENS : "creates"
  USERS ||--o{ TEAM_MEMBERS : "belongs"
  TEAMS ||--o{ TEAM_MEMBERS : "has"
  TEAMS ||--o{ TEAM_INVITATIONS : "invites"
  TEAMS ||--o{ PERSONAL_ACCESS_TOKENS : "may bind"

  USERS {
    text two_factor_secret "encrypted"
    timestamptz two_factor_confirmed_at
    int two_factor_last_step
    varchar current_team_id
  }
  USER_ROLES {
    int seq PK
    int user_id FK
    varchar role
  }
  AUTH_SESSIONS {
    int seq PK
    varchar id UK "cookie digest"
    varchar user_id
    varchar state
  }
  AUTH_ONE_TIME_TOKENS {
    int seq PK
    varchar digest
    varchar purpose
    jsonb payload
  }
  TWO_FACTOR_RECOVERY_CODES {
    int seq PK
    varchar user_id
    varchar digest
  }
  PASSKEYS {
    int seq PK
    varchar id UK
    varchar credential_key UK
    int counter
  }
  PERSONAL_ACCESS_TOKENS {
    int seq PK
    varchar token UK "digest"
    jsonb abilities
    varchar team_id
  }
  TEAMS {
    int seq PK
    varchar id UK
    varchar slug UK
  }
  TEAM_MEMBERS {
    int seq PK
    varchar team_id
    varchar user_id
    varchar role
  }
  TEAM_INVITATIONS {
    int seq PK
    varchar code UK "digest"
    varchar email
    varchar role
  }
```

Two more tables have no relations:

```mermaid
erDiagram
  %% Shared counters and a named lock row.
  AUTH_COUNTERS {
    int seq PK
    varchar key UK
    int value
    int expires_at
  }
  AUTH_LOCKS {
    int seq PK
    varchar name UK
  }
```

1. `auth_counters` holds rate-limit and lockout counters that all app instances share.
2. `auth_locks` holds one row used to make "create the first admin" run one at a time on MySQL and MariaDB.

Every column is listed in the [LLD](LLD.md#5-types-and-schemas).

**Separate legacy tables.** The deprecated Better Auth adapter uses Better Auth's own tables (`user`, `session`, `organization`, `member`, …) plus `strutvane_rate_limits`.

## 7. Configuration

`config/auth.ts` is typed with `defineAuthConfig`, so an unknown top-level key does not compile. The most used keys:

| Key | Default | Meaning |
|---|---|---|
| `identity` | native | `'better-auth'` selects the deprecated adapter |
| `features.password` | `true` | Password sign-in (password reset is always on with it) |
| `features.passwordConfirmation` | `true` | Re-enter the password before sensitive actions |
| `features.registration` or `registration` | `false` | Public sign-up |
| `features.emailVerification`, `twoFactor`, `passkeys`, `emailLink`, `apiTokens`, `impersonation` | `false` | Opt-in features |
| `features.teams` | `false`, forced on when tenancy is on | Teams |
| `passwords.min` / `max` / `rejectCommon` | 12 / 256 / `true` | Password rules |
| `sessions.idleMinutes` / `absoluteHours` / `rememberDays` | 120 / 12 / 30 | Session lifetimes |
| `sessions.confirmPasswordMinutes` / `twoFactorPendingMinutes` | 180 / 10 | |
| `links.passwordResetMinutes` / `emailLinkMinutes` / `verificationMinutes` / `invitationDays` | 60 / 15 / 60 / 7 | |
| `tokens.abilities` / `defaultExpiryDays` / `maxExpiryDays` / `prefix` | `['*']` / 365 / 365 / `svp_` | API tokens |
| `roles`, `wildcardExclude`, `newModelDefaults`, `generatedResources` | none | Role map |
| `passkeys` | none | `{ rpId, rpName, origins }`, required when passkeys are on |
| `seedAdmin` | none | Development admin account |
| `defaultRoles`, `trustedOrigins`, `trustedProxies`, `session.driver` | empty / database | |
| `limits`, `lockout` | see [LLD](LLD.md#8-configuration-resolution) | Abuse limits |

**`config/tenancy.ts`:** `enabled`, `strategy` (`shared` by default), `header` (default `X-Tenant-Id`).

**Environment:** `APP_KEY` (at least 32 bytes; every digest and signature derives from it), `APP_URL` (cookie security and link base), `APP_ENV`, and the `DB_*` keys.

Note: `install:auth` writes a default `config/auth.ts` that turns some features on (email verification, two-factor, API tokens). Those are the installer's choices, not the engine's defaults.

## 8. Security

| Protection | How |
|---|---|
| Secrets at rest | Session ids, tokens, links and codes are stored as HMAC-SHA-256 digests under purpose-specific keys derived from `APP_KEY` |
| Passwords | scrypt (N=2^17, r=8, p=1), self-describing format, rehash on sign-in, bounded verification cost |
| TOTP secrets | AES-256-GCM, bound to the user id |
| Cookies | `HttpOnly`, `SameSite=Lax`, `Secure` and `__Host-` on https; cookie features refuse plain http outside localhost |
| CSRF | The framework's XSRF token check, plus auth's own same-origin check and JSON-only bodies |
| Fixation | A new session id at sign-in, on 2FA, password change, team switch and other privilege changes |
| Enumeration | Same answers and matched work for known and unknown emails |
| Brute force | Per-IP and per-account sliding windows (IPv6 per /64), progressive lockout |
| Authorization | Default deny, `deny` beats `allow`, null actor values never match, strict role map validation |
| Fields | Unreadable fields are stripped, forbidden writes get 403, hidden fields cannot be filtered on |
| Tenancy | Membership checked on every request; PostgreSQL RLS helpers follow [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md) |
| Internal data | Auth tables are `internal`, and the role map can never reach identity tables through generated resources |
| Errors | RFC 9457 problems; invitation tokens never appear in the `instance` field |
| Logging | Mail links, passwords and tokens are never logged; all logging goes through the injected logger |

**What the database does not do for you.** On MySQL, MariaDB and SQLite, tenant isolation is by application filters only. The RLS layer exists only on PostgreSQL.

**The auth package does not itself set the PostgreSQL tenant setting per request.** `withTenant` and `tenantRlsSql` are exported helpers for the app to use.

See also the [security model](../../12-security-model.md). Note that it mentions JWT access tokens, rotating refresh tokens and SAML, which are not in this code.

## 9. Failure handling

| What goes wrong | What happens |
|---|---|
| Database unreachable during authentication | Actor is `null`; the request is treated as anonymous and authorization denies |
| Auth tables missing | Boot fails with a message naming `auth:migration` and `migrate` |
| No database configured | In memory with a warning; refused in production |
| `APP_KEY` missing or short | Boot fails |
| `config/auth.ts` not registered | Boot fails (`auth_config_not_loaded`) |
| Bad policy file or role map | Boot fails |
| Mail transport fails | Background task logs a warning; the request already succeeded |
| Event sink or bus fails | A warning; the identity action stands |
| Two writers race on the last owner or last passkey | Row locks plus retry on deadlock; never zero owners |
| MySQL deadlock in a guarded transaction | Retried up to 4 times, then an error; inside an app transaction it is run once and the app must retry the whole transaction |
| Unknown `method` in a stored session (newer version wrote it) | Read as `unknown`; it grants nothing |

## 10. Install and enable

```bash
npm install @strutvane/auth
node strut install:auth     # provider, config/auth.ts, migrations
node strut migrate
```

`install:auth` (a command this package declares in its `strutvane.commands`):

1. Writes `config/auth.ts` if the app has none.
2. Adds `@strutvane/auth/provider` to `bootstrap/providers.ts` (or prints the lines to add).
3. Copies the four migrations into `database/migrations`. It changes nothing that already exists.

The package also declares `strutvane.migrations` and `strutvane.compat: ^0.5.6` in `package.json`.

For tenancy, set `enabled: true` in `config/tenancy.ts`; teams are then on.

## 11. Decisions and references

| Decision | What it fixed |
|---|---|
| [ADR-0023](../../adr/0023-native-identity-engine-default.md) | Native engine is the default |
| [ADR-0005](../../adr/0005-identity-adapter-better-auth-default.md), [ADR-0013](../../adr/0013-better-auth-hardened-adapter.md) | The adapter contract and the earlier Better Auth default (superseded as default) |
| [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md) | Five RLS rules |
| [ADR-0008](../../adr/0008-policy-predicates-two-valued-semantics.md) | Two-valued, NULL-safe policy semantics |
| [ADR-0017](../../adr/0017-allow-rules-bind-fail-closed-on-null-actor-values.md) | Allow rules fail closed on null actor values |
| [07 Auth spec](../../07-package-auth.md) | The design target (route names there differ from the code) |
| [12 Security model](../../12-security-model.md) | Threats and controls |
| [Integration map](../../17-integration-map.md) | The six mechanisms |

**Where the code differs from the docs** (details in the [LLD](LLD.md#11-limits-and-open-items)):

- Routes are `{api}/auth/...` with names such as `/login` and `/two-factor-challenge`, not the `/api/v1/auth/...` table in spec 07.
- The map's database `AuditSink` for auth is not built.
- Spec 07 still says Better Auth is the default engine.
