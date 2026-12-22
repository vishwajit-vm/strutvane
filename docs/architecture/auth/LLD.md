# @strutvane/auth: Low-Level Design

> - **npm:** `@strutvane/auth`
> - **Version read:** 0.5.6
> - **Code read from:** the repo's `main` (snapshot of 2026-12-22)
> - **Laravel equivalent:** Fortify, Sanctum, Gates and Policies, Jetstream teams
> - **Status:** released (the hub records 0.5.6 as `latest` on npm)
> - **See also:** [HLD](HLD.md) and the [architecture index](../README.md)

All paths are relative to the package root unless they start with `snap/`.

## 1. Source layout

```text
src/
  index.ts                     # the "." export: engine, policies, tenancy, audit, middleware, helpers
  provider.ts                  # the Strutvane provider: boot, hooks, /auth routes (./provider)
  config.ts                    # AuthConfig type and defineAuthConfig for config/auth.ts
  app-config.ts                # refuses to boot when config/auth.ts exists but was not loaded
  tenancy-settings.ts          # reads config/tenancy.ts, safe static "enabled: true" reader
  commands.ts                  # node strut commands (./commands)
  command-messages.ts          # English message catalog for command and admin errors
  admin.ts                     # programmatic admin API used by commands and installers (./admin)
  install.ts                   # install:auth helpers: provider registration and default config
  first-admin.ts               # createFirstAdmin, one-at-a-time, used by installers
  hidden-prompt.ts             # read a password from a terminal without echo
  migrations.ts                # the shipped migration list and copy function
  errors.ts                    # error definitions registered with the framework, policy error classes
  events.ts                    # auth events mapped to domain events
  field-rules.ts               # resource.serialize, resource.beforeWrite, manifest.build hooks
  token-abilities.ts           # the two actor attributes that carry token limits
  tokens.ts                    # AuthMailerToken (container token the app binds)
  resource-catalog.ts          # optional read of the framework's ResourceCatalog
  resource-fields.ts           # reads .strutvane/resources.json for filterable field names
  user-deletion.ts             # removes a deleted user's sign-in rows
  sqlite.ts                    # the "./sqlite" export
  audit/
    audit.ts                   # AuditSink, memory sink, diffChanges, recordAudit
  engine/
    auth.ts                    # createAuth: wires ports into the services
    config.ts                  # engine config input, defaults and validation
    errors.ts                  # AuthError codes, statuses and messages
    core/
      deps.ts                  # AuthDeps, emit, sendMail, background tasks, cookie names
      sessions.ts              # create, read, rotate, end sessions, step-up checks
      sign-in.ts               # first and second factor completion, trusted device
      credentials.ts           # remove all of a user's credentials (reset, takeover of mailbox)
      sign-in-methods.ts       # "keep one way to sign in" passkey removal
      lazy.ts                  # load a heavy module once, retry after a failure
    services/
      passwords.ts             # register, login, logout, change, confirm
      password-reset.ts        # forgot and reset
      verification.ts          # signed email verification links, mailbox proof
      email-link.ts            # passwordless email link
      two-factor.ts            # TOTP enable, confirm, disable, recovery codes, challenge
      passkeys.ts              # WebAuthn registration and authentication
      sessions.ts              # device list, revoke
      tokens.ts                # personal access tokens and abilities
      teams.ts                 # teams, invitations, members, personal team
      impersonation.ts         # start and stop
      system.ts                # operator and seed operations (no HTTP, no session)
    http/
      routes.ts                # route table, JSON and origin checks, createAuthHandler
      cookies.ts               # fetch cookie jar
      node.ts                  # standalone Node server over the routes
    crypto/
      keys.ts                  # HKDF subkeys and HMAC digests from APP_KEY
      random.ts                # secrets, ids, base32, recovery code alphabet
      aead.ts                  # AES-256-GCM seal and open
      constant-time.ts         # safeEqual
    password/
      hasher.ts                # scrypt hasher with legacy verifiers
      rules.ts                 # length, common and breached password checks
      email.ts                 # normalise and parse email addresses
    totp/
      totp.ts                  # RFC 4226 and 6238
    tokens/
      formats.ts               # parsing of secrets, PATs, codes, verification links
    limits/
      limiter.ts               # sliding-window rate limiter
      lockout.ts               # progressive lockout
      ip.ts                    # IP normalisation and the rate-limit subject
    ports/
      store.ts                 # AuthStore interface and record types
      counter-store.ts         # CounterStore interface
      events.ts                # AuthEvent union and AuthEventSink
      mailer.ts                # AuthMail union and AuthMailer
      cookies.ts               # CookieJar and AuthRequest
      clock.ts                 # Clock, systemClock, manualClock
    store/
      memory.ts                # in-memory AuthStore and CounterStore
      postgres.ts              # PostgreSQL store, pg and PGlite clients
      mysql.ts                 # MySQL and MariaDB store
      sqlite.ts                # SQLite store on node:sqlite
      retry.ts                 # deadlock and serialization retry
      session-method.ts        # safe read of the stored sign-in method
      users-table.ts           # id and timestamp mapping for the app's users table
      columns.ts               # optional token team columns (upgrade safety)
      credential-key.ts        # SHA-256 of a passkey credential id
  identity/
    engine.ts                  # IdentityEngine contract, codes, result helpers
    native.ts                  # createNativeEngine: the contract on top of createAuth
    app-identity.ts            # picks engine, database and store for an app
    app-database.ts            # DB_* settings and pg pool options
    engine-config.ts           # config/auth.ts to engine config
    identity-setup-error.ts    # IdentitySetupError
    better-auth.ts             # deprecated Better Auth adapter
    limiter.ts                 # limiter used by the Better Auth adapter
    rate-limit.ts              # RateLimitStore and memory implementation
  policy/
    policy.ts                  # definePolicy, decide, explain, filterFor, field rules
    builder.ts                 # typed row and actor proxies for rules
    filter.ts                  # and, or, not, fold, TRUE, FALSE
    bind.ts                    # replace actor references with values
    validate.ts                # validate a filter against a schema and limits
    evaluate.ts                # evaluate a filter against one record
    schema.ts                  # ModelSchema, identifiers, types
    roles.ts                   # role map compiler
    provider.ts                # createPermissionProvider
    discover.ts                # load app/policies/*.policy.ts
    catalog.ts                 # schema from the framework resource catalog
    internal-resources.ts      # tables and types the role map never opens
    bounded.ts                 # bounded cache helper
  sql/
    compile.ts                 # QueryFilter to PostgreSQL tokens and SQL
    index.ts                   # the "./sql" export
  postgres/
    index.ts                   # the "./postgres" export
    with-tenant.ts             # transaction with app.tenant_id set
    rls.ts                     # SQL to enable tenant RLS and create roles
    lint.ts                    # find session-level SET of the tenant
    audit-query.ts             # tenancyAudit over pg catalogs
    relation-keys.ts           # relation targets must be unique
    rate-limit-store.ts        # PostgreSQL RateLimitStore
  tenancy/
    resolver.ts                # tenant resolvers
  middleware/
    core.ts                    # authenticateRequest and runWithAuth
    hono.ts                    # Hono middleware (./hono)
    node.ts                    # Node http middleware (./node)
  http/
    client-ip.ts               # client address behind trusted proxies
    request-meta.ts            # attach the socket address to a Request
    bearer.ts                  # is this a bearer request
    problem.ts                 # RFC 9457 renderer
  testing/
    index.ts                   # the "./testing" export
    contract.ts                # runIdentityContract: one test suite for any engine
    helpers.ts                 # cookie jar, requests, actingAs, Mailbox
migrations/                    # four framework migrations, copied into the app
migrations-better-auth/        # SQL for the deprecated adapter
```

## 2. Public API

The build (`tsdown.config.ts`) produces one file per subpath.

| Subpath | Main exports |
|---|---|
| `.` | `createAuth`, `createNativeEngine`, `createAuthHandler`, `definePolicy`, `createPermissionProvider`, `compileRoleMap`, filter helpers, resolvers, `authenticateRequest`, `runWithAuth`, audit helpers, `createFirstAdmin`, hashers, stores, errors, `engineConfigFrom` |
| `./provider` | `default` provider, `createAuthProvider()`, `loadPolicies`, `apiBase`, types `AppAuthConfig`, `AppTenancyConfig` |
| `./admin` | `loadAuthProject(root)`, `openIdentityAdmin(options)`, `IdentityAdminError`, `IdentitySetupError` |
| `./commands` | default export: the frozen list of nine commands |
| `./sql` | `compileToSql`, `compileToTokens`, `renderPostgres` |
| `./postgres` | `postgresAuthStore`, `postgresCounterStore`, `pgPoolClient`, `pgliteClient`, `frameworkDatabaseClient`, `withTenant`, `tenantRlsSql`, `tenancyRolesSql`, `tenantExpression`, `tenancyAudit`, `relationKeyAudit`, `findSessionSet`, `postgresRateLimitStore`, `rateLimitTableSql`, `TENANT_SETTING`, `InvalidTenantIdError`, `TransactionAbortedError` |
| `./sqlite` | `sqliteAuthStore`, `sqliteCounterStore` |
| `./hono` | `authMiddleware(options)`, types `AuthVariables`, `HonoAuthOptions` |
| `./node` | `authMiddleware`, `withAuth`, `getAuth`, `toWebRequest` |
| `./testing` | `runIdentityContract`, `actingAs`, `browserRequest`, `Mailbox`, `newJar`, `store`, `runAs`, `testEmail`, `freshIp`, constants |
| `./better-auth` | `createBetterAuthEngine` (deprecated) |

Key signatures:

```ts
createAuth(ports: AuthPorts): Auth
createNativeEngine(options: NativeEngineOptions): NativeIdentityEngine
createAuthHandler(auth: Auth, options?: AuthHandlerOptions):
  (request: Request, info: { ip: string | undefined }) => Promise<Response>
listAuthRoutes(auth: Auth): readonly AuthRouteInfo[]           // in engine/http/routes.ts
definePolicy(resource, { schema, attrs?, limits? }, (api) => { api.allow(...); api.deny(...); api.field(...) }): Policy
createPermissionProvider(policies, { roles?, schemas?, resourceFields?, catalog? }): StrutvanePermissionProvider
authenticateRequest(request: Request, options: AuthMiddlewareOptions): Promise<AuthOutcome>
resolveTenant(resolvers, { request, actor }, { strategy? }): Promise<TenantResolution>
withTenant(pool, tenantId, work, options?): Promise<T>
recordAudit(sink: AuditSink, input: AuditInput, options?): Promise<AuditEvent>
createFirstAdmin(db, input, options?): Promise<FirstAdminResult>
```

The `./provider` export is what an app registers:

```ts
// bootstrap/providers.ts
import auth from '@strutvane/auth/provider'
const providers: readonly AnyProvider[] = [AppServiceProvider, auth]
```

## 3. Module by module

### 3.1 The engine: `src/engine/auth.ts`

```mermaid
classDiagram
  %% createAuth builds one frozen object of services over a shared AuthDeps.
  class Auth {
    +config AuthConfig
    +cookieNames Record
    +state(req AuthRequest) Promise~AuthState~
    +pendingChallenge(req AuthRequest) Promise~Challenge~
    +idle() Promise~void~
  }
  class AuthDeps {
    +config AuthConfig
    +store AuthStore
    +counters CounterStore
    +keys KeyRing
    +clock Clock
    +mailer AuthMailer
    +events AuthEventSink
    +hasher PasswordHasher
    +limiter Limiter
    +lockout Lockout
    +background Background
  }
  class PasswordService
  class PasswordResetService
  class VerificationService
  class EmailLinkService
  class TwoFactorService
  class PasskeyService
  class SessionService
  class TokenService
  class TeamService
  class ImpersonationService
  class SystemService
  Auth *-- PasswordService
  Auth *-- PasswordResetService
  Auth *-- VerificationService
  Auth *-- EmailLinkService
  Auth *-- TwoFactorService
  Auth *-- PasskeyService
  Auth *-- SessionService
  Auth *-- TokenService
  Auth *-- TeamService
  Auth *-- ImpersonationService
  Auth *-- SystemService
  PasswordService --> AuthDeps : uses
  TokenService --> AuthDeps : uses
```

1. `createAuth(ports)` fills in defaults: scrypt hasher, the common-password check when `rejectCommon` is on, a limiter and lockout over the counter store, and a background task runner.
2. Every service is a function of `AuthDeps` and returns an object of methods.
3. `idle()` waits for the background tasks (mail, registration), mainly for tests and shutdown.
4. `state(req)` returns the signed-in user, session info, impersonator, current team and global roles, or `null`.

**`core/deps.ts`**

| Function | Behaviour |
|---|---|
| `emit(deps, req, event)` | Adds `at`, `ip`, `actorId`, `subjectId`. The actor is the impersonator when there is one. A failing sink only logs a warning |
| `sendMail(deps, mail)` | Runs `mailer.send` in the background |
| `requireFeature(deps, name)` | Throws `not_found` when the feature is off |
| `accountKey(deps, email)` | First 32 hex characters of the keyed email digest, used in limiter keys and events instead of the address |
| `cookieName(deps, kind)` | `strutvane_session`, `strutvane_link`, `strutvane_device`, `strutvane_webauthn`, `strutvane_register`, each with `__Host-` when cookies are secure |
| `createBackground(logger)` | Runs a task after `setImmediate`, never lets it reject |

**`core/sessions.ts`**

| Function | Behaviour |
|---|---|
| `startSession(deps, req, input)` | Deletes the presented session, creates a new random secret, stores only its digest, writes the cookie |
| `rotateSession(deps, req, current)` | Copies the record under a new id, deletes the old one |
| `readSession(deps, req)` | Parses the cookie (43 base64url characters), finds by digest, deletes it when expired or idle |
| `activeSession(deps, req)` | Only state `active`; re-checks impersonation rights; updates `lastSeenAt` at most once a minute |
| `requireActive(deps, req)` | `activeSession` or `unauthenticated` |
| `assertNotImpersonating(active)` | `forbidden` for impersonated sessions |
| `requireRecentConfirmation(deps, active, opts)` | `password_confirmation_required` when the last confirmation is older than `confirmPasswordMs` (skipped when the feature is off, unless `always`) |

**`core/sign-in.ts`**: `completeFirstFactor` decides whether a second factor is needed (`hasTwoFactor` and no valid trusted-device cookie). If so it creates a `two-factor` session that lives `twoFactorPendingMs`. `completeSecondFactor` replaces it with an `active` one and emits `login`.

**`core/credentials.ts`**: `removeCredentials(deps, req, user, { keepSession?, secondFactors })` deletes password-reset, email-link and trusted-device tokens, other sessions, all API tokens and, when `secondFactors`, passkeys, TOTP and recovery codes (passkeys are listed and deleted twice to catch a concurrent add). It returns what was removed, for the notice mail.

**`core/sign-in-methods.ts`**: `removePasskey` asks `store.deletePasskeyKeepingSignIn` to decide and delete under a lock. A custom store without that method fails closed with `last_sign_in_method`.

### 3.2 Sessions and passwords

```mermaid
classDiagram
  %% The record types behind sessions and one-time secrets (engine/ports/store.ts).
  class SessionRecord {
    +digest string
    +userId string
    +state SessionState
    +createdAt number
    +lastSeenAt number
    +expiresAt number
    +idleMs number
    +remember boolean
    +method SessionMethod
    +passwordConfirmedAt number
    +impersonatorId string
    +ip string
    +userAgent string
  }
  class OneTimeRecord {
    +digest string
    +purpose OneTimePurpose
    +userId string
    +payload Record
    +createdAt number
    +expiresAt number
  }
  class UserRecord {
    +id string
    +email string
    +name string
    +passwordHash string
    +emailVerifiedAt number
    +twoFactorSecret string
    +twoFactorConfirmedAt number
    +twoFactorLastStep number
    +currentTeamId string
  }
  UserRecord "1" --> "many" SessionRecord : has
  UserRecord "1" --> "many" OneTimeRecord : owns
```

`SessionState` is `active` or `two-factor`. `SessionMethod` is `password`, `email-link`, `passkey` or `unknown`. Several fields are nullable.

**Password hasher** (`engine/password/hasher.ts`):

- Format `$scrypt$ln=17,r=8,p=1$<salt b64>$<hash b64>`, 16-byte salt, 64-byte key, password normalised with NFKC.
- Parameters from a stored hash are only used when within budget (`N*r*p <= 2^23`, `128*N*r <= 1 GiB`, `logN` 10 to 20).
- `legacy` verifiers can check imported bcrypt or argon2 hashes; `needsRehash` then upgrades them on the next sign-in.
- `verifyDummy` runs a real scrypt against a random hash, so unknown accounts cost the same.

**Password rules** (`engine/password/rules.ts`): length counted in code points after NFKC, between `min` and `max`; a small built-in common list plus "one repeated character"; `rangeBreachCheck(fetchRange)` implements a k-anonymity check (only the first 5 hex characters of SHA-1 leave the app) that the app may plug in. `passwordCheckOnUnknown` is `open` by default.

### 3.3 Keys and crypto

| Purpose | Function | Notes |
|---|---|---|
| Master key | `APP_KEY`, `base64:` or raw, at least 32 bytes | |
| Subkeys | HKDF-SHA-256, info `strutvane/auth/<purpose>` | Purposes: `session`, `password-reset`, `email-link`, `email-link-nonce`, `email-verification`, `email-digest`, `email-verification-hash`, `recovery-code`, `trusted-device`, `two-factor-secret`, `personal-access-token`, `team-invitation`, `webauthn-nonce`, `webauthn-user-handle`, `registration-nonce` |
| Digests | HMAC-SHA-256 hex under the purpose key | What the database holds |
| TOTP secrets | `seal` / `open`: AES-256-GCM, `v1.nonce.body.tag`, user id as additional data | A row copied to another user does not open |
| Secrets | `randomSecret()`: 32 random bytes, base64url | 43 characters |
| Comparisons | `safeEqual` hashes both sides then `timingSafeEqual` | |

### 3.4 Personal access tokens

- Format: `svp_` + 40 base62 characters + 6-character CRC32 checksum. The prefix is `tokens.prefix`.
- `parsePersonalAccessToken` rejects bad length, prefix, alphabet or checksum before any lookup.
- Abilities: `*`, `resource.action`, or `resource.*`. `abilityGranted` and `intersectAbilities` compare them.
- `create` needs a session, not impersonating, with a recent confirmation. Names refuse control and bidi characters.
- `authenticate` returns the user, the token view, `teamMemberSeq`, `can(ability)` and `effective` (token abilities crossed with the app's allowed abilities). `lastUsedAt` is updated at most once a minute.

### 3.5 Teams and impersonation

**Teams** (`services/teams.ts`): the creator is `owner`; only owners invite, revoke invitations and change roles; a member may remove themself; the last owner can never be removed or demoted (`last_admin`). Team switch, create and accept rotate the session. A removed member's bound tokens are deleted by `removeMemberWithTokens`. With `teams.personal`, sign-up creates a personal team (the provider sets this to off unless configured).

**Impersonation** (`services/impersonation.ts`): only a global `admin`, with a confirmation that is required even if the feature `passwordConfirmation` were off (`always: true`), never another admin or themself. The impersonated session lasts at most 60 minutes, or `absoluteMs` if shorter. `impersonationStillAllowed` re-checks on every request that the admin is still an admin. Impersonated sessions cannot change passwords, 2FA, tokens or invitations.

### 3.6 The IdentityEngine adapter (`src/identity/`)

```mermaid
classDiagram
  %% The contract and its two implementations.
  class IdentityEngine {
    <<interface>>
    +name string
    +authenticate(request Request) Promise~Authentication~
    +getActor(request Request) Promise~Actor~
    +signUp(input SignUpInput, request Request) Promise~IdentityResult~
    +signIn(input SignInInput, request Request) Promise~IdentityResult~
    +signOut(request Request) Promise~IdentityResult~
    +startPasswordReset(input Email, request Request) Promise~IdentityResult~
    +completePasswordReset(input ResetInput, request Request) Promise~IdentityResult~
    +createTenant(input CreateTenantInput, request Request) Promise~IdentityResult~
    +listTenants(request Request) Promise~IdentityResult~
    +switchTenant(input TenantRef, request Request) Promise~IdentityResult~
    +addMemberAsSystem(input MemberInput) Promise~IdentityResult~
    +createUserAsSystem(input SignUpInput) Promise~IdentityResult~
  }
  class NativeIdentityEngine {
    +auth Auth
    +ownerRole string
    +inviteMember(input InviteInput, request Request) Promise~IdentityResult~
  }
  class BetterAuthEngine {
    +schema() Record
    +migrate() Promise~void~
    +compileMigrations() Promise~string~
  }
  IdentityEngine <|-- NativeIdentityEngine
  IdentityEngine <|-- BetterAuthEngine
```

The interface also has `removeMemberAsSystem`, `findUserAsSystem`, `createTenantAsSystem`, `findTenantAsSystem` and `listMembersAsSystem`. An `IdentityResult` is `ok` with a value, or a failure with a code, status and optional `retryAfterSeconds`; both carry response headers.

`createNativeEngine` in `identity/native.ts`:

- A persistent store requires `appKey`; otherwise a random key would sign everyone out on restart.
- `teams.personal` defaults to `false` here.
- `actorFor(req)`: builds `{ id, type: 'user', roles, attrs, tenantId? }`. In a team, roles are the member's team role if it is a configured tenant role; outside, the global roles (`user_roles`) or `defaultRoles`.
- `tokenActor`: bearer path (see 4.8). A bearer token never uses the cookie.
- Errors are translated with `CODE_MAP` to the smaller contract code set (`weak_password` and `last_admin` become `validation_failed`, `not_found` becomes `forbidden`, `password_confirmation_required` becomes `forbidden`). Unexpected errors are reported and answered `internal_error`.

`createAppIdentity` in `identity/app-identity.ts` chooses:

```mermaid
flowchart TD
  %% How an app's identity is chosen.
  a["auth.identity is 'better-auth'?"]:::pkg
  a -- "yes" --> ba["betterAuthIdentity<br/>PostgreSQL only"]:::pkg
  a -- "no" --> b["session.driver"]:::pkg
  b -- "'memory' (not production)" --> mem["memory engine"]:::pkg
  b -- "other than database" --> err["IdentitySetupError"]:::pkg
  b -- "unset or 'database'" --> c["database configured?"]:::pkg
  c -- "no, not production" --> mem
  c -- "no, production" --> err
  c -- "yes" --> d["engine name"]:::pkg
  d -- "postgres" --> pg["postgresIdentity"]:::pkg
  d -- "mysql or mariadb" --> my["mysqlIdentity"]:::pkg
  d -- "sqlite" --> sq["sqliteIdentity"]:::pkg
  d -- "anything else" --> err
  pg --> db[("Database")]:::ext
  my --> db
  sq --> db
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Each persistent branch requires `APP_KEY` (32 characters or more).
2. It reuses the framework's connection when it matches (PostgreSQL or MySQL); otherwise it opens its own pool (`pg`, max 5) or database.
3. It probes all auth tables and the four new `users` columns. Missing schema stops the boot with the fix.
4. `upgradeTeamRoles` renames old team role `admin` to `owner` once.
5. SQLite uses `node:sqlite` and needs a file path, not `:memory:`.

### 3.7 The policy layer (`src/policy/`)

```mermaid
classDiagram
  %% Policy objects and the provider that serves the framework.
  class Policy {
    +resource string
    +schema ModelSchema
    +actions List~string~
    +rules List~RuleInfo~
    +restrictedFields List~string~
    +decide(actor Actor, action string) Decision
    +can(actor Actor, action string) boolean
    +filterFor(actor Actor, action string) QueryFilter
    +explain(actor Actor, action string) Explanation
    +readableFields(actor Actor) List~string~
    +writableFields(actor Actor) List~string~
    +filterableFields(actor Actor) List~string~
    +maskRecord(actor Actor, record Record) Record
    +unwritableFields(actor Actor, input Record) List~string~
  }
  class RoleLayer {
    +grants List~RoleGrantInfo~
    +wildcardExclude List~string~
    +grantsFor(actor Actor, resource string, action string, schema ModelSchema) List~ExtraGrant~
  }
  class StrutvanePermissionProvider {
    +can(actor Actor, action Permission, resource ResourceRef) Promise~Decision~
    +filterFor(actor Actor, action Permission, type string) Promise~QueryFilter~
    +filterableFields(actor Actor, type string) Promise~Set~
    +explain(actor Actor, action Permission) Explanation
    +policy(type string) Policy
  }
  StrutvanePermissionProvider o-- Policy
  StrutvanePermissionProvider *-- RoleLayer
```

**`definePolicy(resource, options, build)`** (`policy/policy.ts`)

- `allow(actions, options)` and `deny(actions, options)` with `role`, `scope` (`any`, `global`, `tenant`), `anonymous`, `when` (a filter, compilable to SQL), `check` (a script, only for single records), `name`.
- `field(name).readable(options)` and `.writable(options)` restrict a field.
- `when` is validated against the schema at definition time: unknown fields, wrong actor reference types and oversize filters throw `PolicyDefinitionError`. `role: []` is refused.
- Actor `permissions` entries (`*`, `invoice.*`, `invoice.view`) add an unconditional allow.
- `explain` result order: a covering deny wins (`deny:<rule>`); no allow gives `default-deny` or `record-required:<rule>`; a deny that depends on the record blocks a yes without a record.
- `filterFor` throws `NotListFilterableError` if any applicable rule uses `check()`; otherwise it returns `fold(and(allows, not(denies)))`.

**Binding** (`policy/bind.ts`): replaces `{ $actor: 'id' | 'tenantId' | 'attrs.x' }` with values. A null value in an allow rule narrows to `false` (`failClosed`, [ADR-0017](../../adr/0017-allow-rules-bind-fail-closed-on-null-actor-values.md)). A missing attribute throws `ActorAttributeError`. A string actor id is converted to `int4` only when it is a canonical integer in range.

**Validation** (`policy/validate.ts`): default limits `maxNodes` 2000, `maxDepth` 32, `maxStringLength` 10000; lone surrogates are refused.

**Role map** (`policy/roles.ts`, `compileRoleMap`)

| Rule | Detail |
|---|---|
| Pattern | `resource.action`, `*`, `*.action`, `resource.*` |
| Object form | `{ action, own?, scope? }` |
| Default scope | `owner` is `tenant`, everything else `global` |
| `own: true` | Adds `ownerId = actor.id`; without an `ownerId` of type text, uuid or int4 the grant matches nothing |
| `wildcardExclude` | Wildcards never reach these; `<excluded>.*` is a boot error |
| Inside a tenant | An `any` grant and every wildcard reach only resources with a `tenantId` column |
| `newModelDefaults: 'admin-only'` | `*.<action>` is a boot error |

**`createPermissionProvider`** resolution (`policy/provider.ts`):

```mermaid
flowchart TD
  %% How one permission question is resolved. "default-deny" is always the fallback.
  q["action 'type.name' and actor"]:::pkg
  q --> v["valid pattern and matching resource type?"]:::pkg
  v -- "no" --> dn["deny"]:::pkg
  v -- "yes" --> t["token abilities cover it?"]:::pkg
  t -- "no" --> dn
  t -- "yes" --> p["is there a policy for the type?"]:::pkg
  p -- "yes" --> g["role grants for policy schema"]:::pkg --> ev["policy.explain or filterFor"]:::pkg
  p -- "no" --> s["schema from options, else catalog"]:::pkg
  s --> gr["role grants"]:::pkg
  gr -- "none" --> dn
  gr -- "some" --> ro["role-only policy"]:::pkg --> ev
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A denied question for `filterFor` is the filter `false`.
2. The catalog is read only when `config/auth.ts` sets `generatedResources: 'role-map'`.
3. `catalog.ts` rejects a description of another type, and any identity, tenancy, audit or framework table (`internal-resources.ts`). A tenant column must be text or uuid; an owner column text, uuid or integer.
4. `filterableFields` returns the policy's readable fields; for a resource without a policy it needs `viewAny` or `view` to resolve, then returns explicit schema fields or the non-hidden names from `.strutvane/resources.json`.

### 3.8 SQL compiler (`src/sql/compile.ts`)

- Output is a list of tokens (`sql` text or `param` with a type); `renderPostgres` numbers the parameters and casts them (`$1::uuid`). It is a PostgreSQL dialect. Inside a Strutvane app the framework turns the same `QueryFilter` into its own query conditions (framework `src/http/policy-filter.ts`), so the CRUD API does not use this compiler.
- Identifiers are validated (`^[a-z_][a-z0-9_]{0,62}$`) and quoted.
- Two-valued logic: `eq` uses `IS NOT DISTINCT FROM`, `ne` uses `IS DISTINCT FROM`, other comparisons are wrapped in `COALESCE(..., FALSE)`, `in` uses `= ANY($n::type[])`.
- Text columns compare under `COLLATE "C"` unless `textCollation: 'database'`. Case-insensitive text operators fold ASCII with `translate`; matching is literal (`strpos`, `starts_with`, `right`).
- A to-one relation compiles to a correlated subquery, so a missing row reads as NULL.
- `policy/evaluate.ts` implements the same semantics in memory and throws `FieldNotLoadedError` when a needed field is absent or mistyped.

### 3.9 Tenancy (`src/tenancy/resolver.ts`)

| Resolver | Source | Used by the provider |
|---|---|---|
| `sessionResolver` | `actor.tenantId` from team membership | yes |
| `tokenTeamResolver` | the team a token is bound to | yes |
| `headerResolver` | header (default `x-tenant-id`), trusted only for a service actor without a tenant | yes |
| `subdomainResolver` | `<slug>.baseDomain` with a `lookup` | for apps |
| `pathResolver` | `/t/<slug>/…` with a `lookup` | for apps |

`resolveTenant` tries them in order and takes the first UUID. `authenticateRequest` then enforces membership; an anonymous request gets a tenant only when `allowAnonymousTenant` allows `subdomain` or `path`; `required` gives `tenant_required`. Header names that carry credentials, routing or framing are refused.

**PostgreSQL helpers**

| Function | Does |
|---|---|
| `tenantRlsSql({ table, column?, setting?, runtimeRole? })` | `ENABLE` and `FORCE` RLS, a RESTRICTIVE tenant policy with `USING` and `WITH CHECK`, optional permissive access policy; returns up and down statements |
| `tenancyRolesSql()` | Creates `app_owner` and `app_user` without superuser or `BYPASSRLS` |
| `withTenant(pool, tenantId, work)` | `BEGIN`, `set_config('app.tenant_id', $2, true)`, work, `COMMIT`; detects an aborted transaction; destroys broken connections |
| `findSessionSet(sql)` | Lints for `session_set`, `session_set_config`, `set_local`, `persistent_set`, `session_reset` |
| `tenancyAudit(db)` | Findings: `rls_disabled`, `rls_not_forced`, `no_restrictive_policy`, `runtime_role_bypasses_rls`, `runtime_role_owns_table`, `definer_view`, `security_definer_function`, `tenant_setting_default` |
| `relationKeyAudit(db, schemas)` | `relation_table_missing`, `relation_key_not_unique` |

### 3.10 HTTP helpers

| Function | Behaviour |
|---|---|
| `resolveClientIp(request, proxies)` | Uses the attached socket address; reads `X-Forwarded-For` from the right only when the peer is trusted |
| `attachRequestMeta(request, { remoteAddress })` | Stores the address in a `WeakMap` |
| `createProblemRenderer({ registry, messages })` | RFC 9457 body, translated titles and issues, `fieldErrors`, `traceId`, `instance` with invitation tokens masked, `Retry-After` |
| `isBearerRequest` | `Authorization` starts with `Bearer` |

### 3.11 Audit (`src/audit/audit.ts`)

`recordAudit(sink, input)` validates `resource.verb`, fills actor, tenant, request and trace ids from the request context, computes `changes` with `diffChanges` (sensitive names and masked fields are redacted) and calls `sink.write`. Only `memoryAuditSink` ships. Nothing in the provider calls it.

### 3.12 Commands (`src/commands.ts`)

| Command | Arguments | What it does |
|---|---|---|
| `install:auth` | | Config, provider, migrations (exit 3 if the provider must be added by hand) |
| `auth:migration` | | Copy the migrations (for Better Auth: write `*_auth_identity.sql`) |
| `auth:user:create` | `--email`, `--name`, `--role` (repeat), `--verified`, `--password-env` | Create an account; password from a hidden double prompt or the named env variable |
| `auth:user:password` | email or `--email`, `--password-env` | Set a password; removes sessions and API tokens, keeps passkeys and TOTP |
| `auth:token:create` | email, `--name`, `--ability` (repeat), `--expires-in-days`, `--team` | Print a token once |
| `auth:token:list` | email | Ids, names, abilities, last use, expiry |
| `auth:token:revoke` | email, id | Revoke one token |
| `tenant:create` | `--name`, `--slug`, `--owner` | Create a team (listed only when tenancy is enabled) |
| `tenant:member:add` | `--tenant`, `--email`, `--role` | Add or re-role a member |

Exit codes: 0 ok, 2 usage, 3 refused or invalid, 4 email already taken, 5 database unreachable, 130 cancelled.

The commands go through `openIdentityAdmin` (`admin.ts`), which refuses an in-memory identity because the change would be lost.

### 3.13 Deprecated Better Auth adapter

`identity/better-auth.ts` implements the same contract on `better-auth` (1.7.23, optional peer) with a PostgreSQL pool, its own tables and a `strutvane_rate_limits` store. It logs a deprecation line. It does not get the native-only features (email link, passkeys, TOTP routes, API tokens, `inviteMember`). New apps never use it.

## 4. Flows in detail

### 4.1 Provider boot (`src/provider.ts` → `createAuthProvider().boot`)

```mermaid
sequenceDiagram
  %% Function-level boot order.
  autonumber
  participant B as boot
  participant AC as appConfig
  participant PL as policyLayer
  participant ID as appIdentity
  participant HK as hooks
  B->>B: register AUTH_ERRORS
  B->>AC: assertAuthConfigLoaded and tenancySettings
  B->>PL: compileRoleMap
  B->>PL: loadPolicies and readResourceFields
  B->>PL: createPermissionProvider
  B->>HK: registerFieldRules
  B->>ID: createAppIdentity with engineConfigFrom
  B->>B: check the session cookie name matches
  B->>ID: seed admin with findUserAsSystem and createUserAsSystem
  B->>HK: registerUserDeletion
  B->>HK: hooks.on http.onRequest as auth.identity
```

1. Each error definition is registered once.
2. `config/tenancy.ts` is read even if the app did not list it.
3. A bad role map throws here.
4. Policy files are imported in file-name order; a file that exports neither `definePolicy` nor a framework policy class fails with `invalid_policy_file`.
5. The provider is now able to answer questions.
6. Field rules are attached.
7. The engine is built with the invitation path `{api}/auth/team-invitations` unless configured.
8. If the engine's cookie name differs from `config/session.ts`, boot fails.
9. The seed account is created with role `admin` (or `seedAdmin.role`) when missing.
10. User deletion hooks are attached.
11. The request handler is registered.

### 4.2 The request hook

```mermaid
sequenceDiagram
  %% provider.ts, the http.onRequest handler.
  autonumber
  participant H as hook
  participant EN as authHandler
  participant EG as engine
  participant MW as authenticateRequest
  H->>H: attachRequestMeta with clientAddress
  alt path starts with apiBase/auth/
    H->>H: assertSameSite for unsafe methods
    H->>H: members route, contract route or tenancy off
    alt contract route
      H->>EG: signUp, signIn, signOut, tenants, switch or me
    else other route
      H->>EN: engineRoutes with the path cut at the mount
    end
    H->>H: control.stop and answer
  else other path
    H->>MW: authenticate and resolve tenant
    MW-->>H: actor, tenant, headers
    H->>H: refuse a narrowed token
  end
```

1. In the `testing` environment a request without a socket is treated as `127.0.0.1`.
2. `assertSameSite` refuses `Sec-Fetch-Site: cross-site` and an `Origin` that is neither the request's own, `APP_URL` nor in `trustedOrigins`.
3. `POST /sign-up` is refused unless registration is on. Tenant routes answer 404 when tenancy is off.
4. Contract routes use the `IdentityEngine` methods, so they work with either engine.
5. Every other path goes to the native route table.
6. The result stops the hook chain.
7. Otherwise the request is authenticated.
8. The outcome may already be a problem response (401, 403, 400).
9. A token actor without `*` gets 403 `insufficient_token_ability`.

### 4.3 The route table

All paths are under `{api}/auth` (default `/api/auth`). "Contract" routes are answered by the provider using `IdentityEngine`. "Engine" routes come from `engine/http/routes.ts`. Feature off means 404.

**Contract routes (provider)**

| Method | Path | Success | Notes |
|---|---|---|---|
| POST | `/sign-up` | 201 `{ actor }` | needs registration |
| POST | `/sign-in` | 200 `{ actor }` | 2FA accounts get `two_factor_required` |
| POST | `/sign-out` | 204 | |
| GET | `/me` | 200 `{ actor }` | |
| POST | `/tenants` | 201 | `name`, `slug`; tenancy on |
| GET | `/tenants` | 200 `{ data }` | tenancy on |
| POST | `/switch-tenant` | 200 `{ actor }` | `tenantId`; tenancy on |
| GET | `/tenants/:id/members` | 200 `{ data }` | owner of the active team; bearer refused |
| POST | `/tenants/:id/members` | 202 | invites; native engine only |
| DELETE | `/tenants/:id/members/:userId` | 204 | never the last owner |

**Engine routes (native)**

| Method | Path | Feature | Service call |
|---|---|---|---|
| GET | `/user` | | `auth.state` |
| POST | `/login` | password | `passwords.login` |
| POST | `/logout` | | `passwords.logout` |
| POST | `/register` | registration | `passwords.register` |
| PUT | `/user/password` | password | `passwords.change` |
| POST | `/user/confirm-password` | passwordConfirmation | `passwords.confirm` |
| POST | `/forgot-password` | passwordReset | `passwordReset.request` |
| POST | `/reset-password` | passwordReset | `passwordReset.reset` |
| POST | `/email/verification-notification` | emailVerification | `verification.resend` |
| GET | `/email/verify/:id/:hash` | emailVerification | confirmation page only |
| POST | `/email/verify/:id/:hash` | emailVerification | `verification.verify` |
| POST | `/email-link` | emailLink | `emailLink.request` |
| POST | `/email-link/:token` | emailLink | `emailLink.consume` |
| POST | `/two-factor-challenge` | twoFactor | `twoFactor.challenge` |
| POST | `/user/two-factor-authentication` | twoFactor | `twoFactor.enable` |
| DELETE | `/user/two-factor-authentication` | twoFactor | `twoFactor.disable` |
| POST | `/user/confirmed-two-factor-authentication` | twoFactor | `twoFactor.confirm` |
| POST | `/user/two-factor-recovery-codes` | twoFactor | `twoFactor.regenerateRecoveryCodes` |
| GET | `/user/sessions` | | `sessions.list` |
| DELETE | `/user/sessions/:handle` | | `sessions.revoke` |
| DELETE | `/user/other-sessions` | | `sessions.revokeOthers` |
| GET | `/user/api-tokens` | apiTokens | `tokens.list` |
| POST | `/user/api-tokens` | apiTokens | `tokens.create` |
| DELETE | `/user/api-tokens/:id` | apiTokens | `tokens.revoke` |
| GET | `/api/me` (so `{api}/auth/api/me`) | apiTokens | bearer only, `{ id, abilities }` |
| POST | `/user/passkeys/options` | passkeys | `passkeys.registrationOptions` |
| POST | `/user/passkeys` | passkeys | `passkeys.register` |
| GET | `/user/passkeys` | passkeys | `passkeys.list` |
| PATCH | `/user/passkeys/:id` | passkeys | `passkeys.rename` |
| DELETE | `/user/passkeys/:id` | passkeys | `passkeys.remove` |
| POST | `/passkeys/options` | passkeys | `authenticationOptions` (`mode`: passwordless, second-factor, confirm) |
| POST | `/passkeys/authenticate` | passkeys | `passkeys.authenticate` |
| GET | `/teams` | teams | `teams.list` |
| POST | `/teams` | teams | `teams.create` |
| POST | `/teams/:team/switch` | teams | `teams.switch` |
| GET, POST | `/teams/:team/invitations` | teams | `invitations`, `invite` |
| DELETE | `/teams/:team/invitations/:invitation` | teams | `revokeInvitation` |
| POST | `/team-invitations/accept` | teams | `accept` with `token` |
| GET, POST | `/team-invitations/:token` | teams | page, then `accept` |
| GET | `/teams/:team/members` | teams | `members` |
| PUT | `/teams/:team/members/:user` | teams | `changeRole` |
| DELETE | `/teams/:team/members/:user` | teams | `removeMember` |
| POST | `/impersonate/:user` | impersonation | `impersonation.start` |
| DELETE | `/impersonate` | impersonation | `impersonation.stop` |

**`createAuthHandler` pipeline** for each request:

1. Match method and path (path parameters at most 200 characters).
2. Build a cookie jar and an `AuthRequest` (ip, user agent).
3. For non-GET, non-bearer routes require `Sec-Fetch-Site: same-origin`, or no such header (or `none`) with `Origin` equal to `APP_URL`.
4. Read the body: at most 16 KiB, `application/json` object only (the invitation accept form may be urlencoded).
5. Run the handler. `AuthError` renders as a problem; anything else becomes `internal_error`.
6. Append `Set-Cookie` headers. JSON answers are `no-store`; `undefined` results are 204.

HTML pages (verify, invitation) carry a strict CSP, `no-referrer` and `no-store`.

### 4.4 Sign-up (`services/passwords.ts` → `register`)

```mermaid
sequenceDiagram
  %% With email verification on, the database work runs after the response.
  autonumber
  participant R as route
  participant P as passwords
  participant V as verification
  participant S as store
  participant M as mailer
  R->>P: register name, email, password
  P->>P: per IP limit, parse name and email, hash password
  alt email verification on
    P->>V: bindRegistration cookie
    P-->>R: verification-sent
    P->>S: background findUserByEmail then createUser
    alt new account
      P->>V: recordRegistration nonce
      P->>M: verify-email link
    else already exists
      P->>M: registration-attempt notice
    end
  else off
    P->>S: createUser or email_taken
    P->>S: startSession active
    P-->>R: signed-in
  end
```

1. The route calls `register`.
2. Hashing happens before the lookup, so both outcomes take the same time.
3. The browser gets a nonce cookie so that clicking the link in the same browser keeps the password.
4. The answer is identical for new and existing addresses.
5. The work continues in the background.
6. For a new account the nonce is stored.
7. The link is signed and expires (`verificationMs`).
8. An existing owner is warned instead.
9. Without verification the caller learns the address is taken.
10. A session starts and `login` is emitted.
11. The result is returned.

### 4.5 Email verification and the mailbox proof (`services/verification.ts`)

The link is `{appUrl}/email/verify/{id}/{hash}?expires=..&signature=..`: `hash` is a keyed digest of the email, `signature` an HMAC over id, hash and expiry. `GET` only shows a page; `POST` verifies.

```mermaid
flowchart TD
  %% What a valid verification link does.
  a["valid signature and not expired"]:::pkg --> b["already verified?"]:::pkg
  b -- "yes" --> ok["verified"]:::pkg
  b -- "no" --> c["same browser as sign-up?"]:::pkg
  c -- "yes" --> d["mark verified, keep the password"]:::pkg --> ok
  c -- "no" --> e["remove all credentials and clear password"]:::pkg
  e --> f["mail 'credentials-removed'"]:::pkg
  f --> g["set-password: a one-time reset token"]:::pkg
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The branch at the bottom is the pre-hijacking defence: someone who registered an address they do not own cannot keep a password on it.
2. `proveMailbox` is also used by the email-link flow.

### 4.6 Email link (`services/email-link.ts`)

```mermaid
sequenceDiagram
  %% The link only works in the browser that asked for it.
  autonumber
  participant B as Browser
  participant E as emailLink
  participant S as store
  participant M as mailer
  B->>E: POST /email-link
  E->>E: limits, set nonce cookie
  E-->>B: sent
  E->>S: background putOneTime with nonce digest
  E->>M: mail link
  B->>E: POST /email-link/token
  E->>S: findOneTime and compare nonce cookie
  E->>S: consumeOneTime then delete other email links
  E->>E: proveMailbox, then completeFirstFactor
  E-->>B: signed-in, or two-factor-required
```

1. The request is accepted for any address.
2. A nonce cookie binds the future link to this browser.
3. The same answer is given for unknown addresses.
4. The token digest and nonce digest are stored.
5. The URL is `{appUrl}/email-link/{token}`.
6. The app's page posts the token.
7. A different browser gets `email_link_other_browser`.
8. The token is single use.
9. 2FA still applies.
10. A `setPasswordToken` is added when the mailbox proof removed a password.

### 4.7 TOTP and recovery codes (`services/two-factor.ts`)

```mermaid
sequenceDiagram
  %% Turning 2FA on.
  autonumber
  participant B as Browser
  participant T as twoFactor
  participant S as store
  B->>T: POST enable, after password confirmation
  T->>S: save sealed secret, unconfirmed
  T-->>B: secret and otpauth URI
  B->>T: POST confirm with a 6 digit code
  T->>S: advanceTotpStep if the code matches
  T->>S: replaceRecoveryCodes with digests
  T->>S: set twoFactorConfirmedAt and rotate the session
  T-->>B: recovery codes, shown once
```

1. Enabling needs a recent confirmation and is refused when already confirmed (`conflict`).
2. A 20-byte secret is sealed with the user id as context.
3. The QR code is made by the client from the URI (SHA1, 6 digits, 30 seconds).
4. The code is checked with one step of drift each way.
5. A used time step is never accepted again.
6. 8 to 10 codes (`twoFactor.recoveryCodes`), stored as keyed digests.
7. 2FA is only enforced from now on.
8. Codes are never shown again.

The challenge (`challenge`) accepts `code` or `recoveryCode`, both protected by lockout key `2fa:<userId>` and `limits.twoFactorPerAccount`. A recovery code is consumed once and emits `recovery-code.used` with the number left. `rememberDevice: true` stores a trusted-device token for `rememberDeviceDays` (30).

### 4.8 Passkeys (`services/passkeys.ts`)

```mermaid
sequenceDiagram
  %% Registration, then authentication in one of three modes.
  autonumber
  participant B as Browser
  participant P as passkeys
  participant W as simplewebauthn
  participant S as store
  B->>P: POST /user/passkeys/options
  P->>W: generateRegistrationOptions
  P->>S: putOneTime challenge, nonce cookie
  B->>P: POST /user/passkeys with response
  P->>S: consume challenge once
  P->>W: verifyRegistrationResponse
  P->>S: addPasskey
  B->>P: POST /passkeys/options with mode
  P->>W: generateAuthenticationOptions
  B->>P: POST /passkeys/authenticate
  P->>S: find passkey by credential id
  P->>W: verifyAuthenticationResponse
  P->>S: advancePasskeyCounter compare and set
  P->>P: confirm, second factor or passwordless sign-in
```

1. Registration needs a session and a recent confirmation.
2. Resident key and user verification are required; attestation is `none`.
3. The challenge lives 5 minutes.
4. The browser posts the signed credential.
5. The challenge can be used once.
6. Origin and RP id are checked against the config.
7. The public key and counter are stored.
8. `mode` is `passwordless`, `second-factor` or `confirm`.
9. For `second-factor` and `confirm` only that user's credentials are allowed.
10. The browser posts the assertion.
11. The user handle must match the HMAC handle of the passkey owner.
12. User verification is required except as a second factor.
13. A concurrent replay loses the compare-and-set and is refused.
14. A passkey sign-in by a 2FA user counts as both factors.

`@simplewebauthn/server` is imported lazily (`core/lazy.ts`), so apps without passkeys never load it.

### 4.9 Bearer tokens on a request (`identity/native.ts` → `tokenActor`)

```mermaid
sequenceDiagram
  %% Which team and roles a token actor gets.
  autonumber
  participant R as request
  participant A as tokenActor
  participant T as tokens
  participant S as store
  R->>A: Authorization Bearer
  A->>T: authenticate
  A->>A: requested team is the header, else the bound team
  alt requested equals bound and membership row unchanged
    A->>S: findMember and findTeam
    A-->>R: actor with tenantId and team role
  else no team at all
    A->>S: global roles
    A-->>R: actor with global roles
  else team asked but not allowed
    A-->>R: actor with no roles
  end
```

1. The header is the configured tenant header.
2. An invalid token gives a `null` actor.
3. A token's bound team is only used when the header agrees or is absent.
4. `teamMemberSeq` must equal the current membership row, so a member removed and re-added does not revive old tokens.
5. The actor carries `tokenAbilities` and `tokenTeam` attributes.
6. An unbound token in no team reads the user's global roles.
7. It acts with those roles.
8. Anything else has no roles, so nothing is allowed.

### 4.10 Field rules (`field-rules.ts`)

```mermaid
sequenceDiagram
  %% How field-level rules apply to the generated CRUD API.
  autonumber
  participant F as CrudPipeline
  participant H as fieldHooks
  participant P as policy
  F->>H: resource.beforeWrite input
  H->>P: writableFields
  H-->>F: ForbiddenError if a field is not writable
  F->>H: resource.serialize record
  H->>P: readableFields
  H-->>F: record without unreadable fields
  F->>H: manifest.build
  H-->>F: hidden fields removed, unwritable marked readOnly
```

1. Only the validated fields the client sent are checked.
2. The policy knows which fields have write rules.
3. A forbidden field gives 403.
4. Each record leaving the API passes here.
5. Only fields with read rules are considered.
6. The record is copied, then trimmed.
7. The manifest drives the UI.
8. The UI therefore never offers what the API would refuse.

### 4.11 Permission question from the CRUD API

```mermaid
sequenceDiagram
  %% provider.ts to policy layer, for one record.
  autonumber
  participant C as framework
  participant P as provider
  participant R as roleLayer
  participant Q as policy
  C->>P: can actor, invoice.update, resource with record
  P->>P: resolve pattern, type and token abilities
  P->>R: grantsFor
  P->>Q: explain with record and grants
  Q->>Q: bind actor, evaluate deny then allow
  Q-->>C: decision with reason
```

1. The record is needed for `check` rules.
2. Wrong patterns deny.
3. Role grants are computed per request.
4. The same object also answers list filters.
5. The reason strings look like `allow:<rule>`, `deny:<rule>` or `default-deny`.
6. `explain` also lists every rule with `covers`, `does-not-cover`, `depends-on-record` or `not-applicable`.

### 4.12 User deletion (`user-deletion.ts`)

With a SQL store, a `resource.onWrite` handler (`auth.userDeletion`) deletes rows from `auth_sessions`, `personal_access_tokens`, `passkeys`, `two_factor_recovery_codes`, `auth_one_time_tokens`, `team_members` and `user_roles` **inside the delete's transaction**. With the memory store, a `resource.afterCommit` handler calls `system.forgetUser`.

### 4.13 Deadlock retry (`engine/store/retry.ts`)

```mermaid
flowchart TD
  %% transactionWithRetry and retryOnConflict.
  a["guarded work (last owner, last way in)"]:::pkg --> b["already inside a transaction?"]:::pkg
  b -- "yes" --> once["run once, errors go up"]:::pkg
  b -- "no" --> run["run in a transaction"]:::pkg
  run --> c["conflict error?"]:::pkg
  c -- "no" --> done["return or throw"]:::pkg
  c -- "yes, under 4 attempts" --> wait["short random pause"]:::pkg --> run
  c -- "yes, 4th time" --> done
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. Retryable: PostgreSQL `40001` and `40P01`, MySQL `ER_LOCK_DEADLOCK` (or errno 1213 with SQLSTATE `40001`), looked up in up to 5 levels of `cause`.
2. A lock wait timeout (1205) is not retried.
3. PostgreSQL stores lock rows with `SELECT ... FOR UPDATE`; SQLite uses `BEGIN IMMEDIATE` with a 5 s busy timeout.

### 4.14 First admin (`first-admin.ts`)

`createFirstAdmin(db, input)` checks the input, generates a one-time password if none is given, checks the auth tables, then in a transaction: PostgreSQL locks `user_roles` in `SHARE ROW EXCLUSIVE MODE`; MySQL and MariaDB lock the `auth_locks` row `first-admin`. It refuses when the role already exists (`first_admin_exists`) or the email is taken (`email_taken`).

## 5. Types and schemas

### 5.1 Columns added to `users`

| Column | Type | Nullable | Meaning |
|---|---|---|---|
| `two_factor_secret` | text | yes | AES-GCM sealed TOTP secret |
| `two_factor_confirmed_at` | timestamp | yes, hidden | 2FA enforced from here |
| `two_factor_last_step` | bigint | yes, hidden | last accepted TOTP step |
| `current_team_id` | string(36) | yes, hidden | last chosen team |

### 5.2 Auth tables

Every table has `seq` as auto-increment primary key and is `internal`.

| Table | Columns | Keys and indexes |
|---|---|---|
| `user_roles` | `user_id` (FK users, cascade), `role` string(64) | unique `(user_id, role)` |
| `auth_sessions` | `id` string(64), `user_id` string(36), `state` string(20), `method` string(20), `created_at`, `last_activity`, `expires_at`, `idle_ms` bigint, `remember` bool, `password_confirmed_at` bigint null, `impersonator_id` string(36) null, `ip_address` string(45) null, `user_agent` text null | unique `id`, index `user_id` |
| `auth_one_time_tokens` | `digest` string(64), `purpose` string(40), `user_id` string(36) null, `payload` json, `created_at`, `expires_at` | unique `(purpose, digest)`, index `(user_id, purpose)` |
| `two_factor_recovery_codes` | `user_id` string(36), `digest` string(64) | unique `(user_id, digest)` |
| `passkeys` | `id` string(36), `user_id`, `name` string(100), `credential_id` text, `credential_key` string(64), `public_key` text, `counter` bigint, `transports` json, `backed_up` bool, `created_at`, `last_used_at` null | unique `id`, unique `credential_key`, index `user_id` |
| `personal_access_tokens` | `id` string(36), `user_id`, `name` string(100), `token` string(64), `abilities` json, `created_at`, `last_used_at` null, `expires_at` null, `team_id` string(36) null, `team_member_seq` bigint null | unique `id`, unique `token`, index `user_id`, index `team_id` |
| `teams` | `id` string(36), `name` string(100), `slug` string(63) null, `personal` bool, `created_at` | unique `id`, unique `slug` |
| `team_members` | `team_id` string(36), `user_id`, `role` string(64) | unique `(team_id, user_id)`, index `user_id` |
| `team_invitations` | `id`, `team_id`, `email` string(255), `role`, `code` string(64), `invited_by`, `created_at`, `expires_at` | unique `id`, unique `code`, index `team_id` |
| `auth_counters` | `key` string(255), `value` bigint, `expires_at` bigint | unique `key` |
| `auth_locks` | `name` string(64) | unique `name` |

`user_id` columns are text so that a malformed id is "not found", not a SQL error. Store mappers translate `credential_key` from `credential_id` (SHA-256), `idle_ms`, and `method`.

### 5.3 The store port

`AuthStore` (`engine/ports/store.ts`) groups: users (`createUser` returns `undefined` when the email exists, `advanceTotpStep`), roles, sessions, one-time records (`consumeOneTime` is atomic), recovery codes, passkeys (`advancePasskeyCounter`, `deletePasskey`, optional `deletePasskeyKeepingSignIn`), tokens, teams (`createTeam` returns `false` for a taken slug, `changeMemberRole` and `removeMemberWithTokens` return `ok`, `not-found` or `last-admin`), and invitations (`consumeInvitation`). `CounterStore` is `increment(key, ttlMs)`, `get`, `set`, `delete`.

### 5.4 Events

`AuthEvent` types map to domain events (`events.ts`, `AUTH_DOMAIN_EVENTS`):

| Auth event | Domain event |
|---|---|
| `registered` | `auth.user.registered` |
| `login`, `login.failed`, `lockout`, `logout` | `auth.login.succeeded`, `auth.login.failed`, `auth.lockout`, `auth.logout` |
| `password.changed`, `password.rehashed`, `email.verified` | `auth.password.changed`, `auth.password.rehashed`, `auth.email.verified` |
| `two-factor.enabled`, `two-factor.disabled` | `auth.two_factor.enabled`, `auth.two_factor.disabled` |
| `recovery-codes.regenerated`, `recovery-code.used` | `auth.recovery_codes.regenerated`, `auth.recovery_code.used` |
| `passkey.added`, `passkey.removed` | `auth.passkey.added`, `auth.passkey.removed` |
| `session.revoked`, `token.created`, `token.revoked` | `auth.session.revoked`, `auth.token.created`, `auth.token.revoked` |
| `team.created`, `team.switched`, `team.invitation.*`, `team.member.changed` | `tenant.created`, `tenant.switched`, `tenant.invitation.*`, `tenant.member.changed` |
| `role.assigned` | `auth.role.assigned` |
| `impersonation.started`, `impersonation.stopped` | `auth.impersonation.started`, `auth.impersonation.stopped` |

The payload drops `type`, `at` and `ip`. `tenant.*` events carry `tenantId`.

### 5.5 Mail kinds

`password-reset`, `verify-email`, `email-link`, `registration-attempt`, `password-changed` (with what was removed), `credentials-removed`, `team-invitation`.

## 6. State machines

### 6.1 Session

```mermaid
stateDiagram-v2
  %% auth_sessions.state and how rows leave.
  [*] --> TwoFactor : startSession state two-factor
  [*] --> Active : startSession state active
  TwoFactor --> Active : completeSecondFactor
  TwoFactor --> Deleted : expired
  Active --> Active : rotateSession
  Active --> Deleted : logout, revoke, expiry, idle
  Active --> Deleted : impersonation no longer allowed
  Deleted --> [*]
```

1. A pending session is a different row from the active one that replaces it.
2. `activeSession` also deletes a session whose user no longer exists.

### 6.2 Two-factor setup

```mermaid
stateDiagram-v2
  %% Columns two_factor_secret and two_factor_confirmed_at.
  state "Off" as Off
  state "Secret saved, not confirmed" as Pending
  state "On" as On
  [*] --> Off
  Off --> Pending : enable
  Pending --> Pending : enable again, new secret
  Pending --> On : confirm with a valid code
  On --> Off : disable
  On --> Off : password reset or mailbox proof
```

1. `enable` answers `conflict` when already confirmed.
2. A reset removes 2FA because it is account recovery.

### 6.3 Lockout

```mermaid
stateDiagram-v2
  %% limits/lockout.ts, per key login:account or 2fa:user.
  [*] --> Counting
  Counting --> Counting : failure below threshold
  Counting --> Locked : failures reach threshold
  Locked --> Counting : lock time passes
  Counting --> Cleared : success
  Locked --> Cleared : password reset
  Cleared --> [*]
```

1. Default threshold 5, first lock 60 s, doubling, at most 3600 s. Failure counts live 24 hours.

## 7. Errors

### 7.1 Engine route errors (`engine/errors.ts`, status used by the `{api}/auth` engine routes)

| Code | Status | Meaning |
|---|---|---|
| `validation_failed` | 422 | Missing or invalid field (with `issues`) |
| `invalid_credentials` | 422 | Wrong email or password |
| `weak_password` | 422 | Password refused |
| `email_taken` | 422 | Address cannot be used |
| `invalid_token` | 422 | Link or token invalid or expired |
| `invalid_code` | 422 | Code or passkey invalid |
| `email_link_other_browser` | 422 | Open the link in the same browser |
| `invalid_signature` | 403 | Bad verification link |
| `signature_expired` | 403 | Verification link expired |
| `rate_limited` | 429 | With `Retry-After` |
| `unauthenticated` | 401 | Sign in first |
| `forbidden` | 403 | Not allowed (also cross-origin) |
| `email_not_verified` | 403 | Verify first |
| `not_found` | 404 | Also every disabled feature |
| `password_confirmation_required` | 423 | Confirm your password |
| `conflict` | 409 | State conflict |
| `last_admin` | 409 | A team needs an owner |
| `last_sign_in_method` | 409 | Only way to sign in |
| `internal_error` | 500 | |

Issue codes: `invalid`, `required`, `taken`, `too_short`, `too_long`, `too_large`, `json_required`, `invalid_json`, `object_required`, `compromised`, `check_unavailable`, `not_allowed`, `mismatch`, `not_member`.

### 7.2 Contract route and middleware errors

`IDENTITY_STATUS`: `validation_failed` 422, `invalid_credentials` **401**, `email_unavailable` 422, `rate_limited` 429, `invalid_token` **400**, `unauthenticated` 401, `two_factor_required` 401, `email_not_verified` 403, `forbidden` 403, `internal_error` 500. The same code can therefore have a different status on the contract routes (`/sign-in`) than on the engine routes (`/login`).

Other codes: `tenant_required` 400, `insufficient_token_ability` 403, `malformed_request` 400, `unsupported_media_type` 415, `payload_too_large` 413, `invalid_filter` 422.

`AUTH_ERRORS` (`errors.ts`) registers titles for these with the framework's error registry, owner `@strutvane/auth`.

### 7.3 Boot and library errors

| Error | When |
|---|---|
| `BootError auth_config_not_loaded` | `config/auth.ts` exists but is not in `config/index.ts` |
| `BootError invalid_policy_file` | A policy file exports nothing usable |
| `PolicyDefinitionError` | Bad policy or role map |
| `NotListFilterableError` | List filter asked for a rule with `check()` |
| `FieldNotLoadedError` | Record misses a field a rule needs |
| `ActorAttributeError` | Missing or wrong actor attribute |
| `InvalidFilterError` | Untrusted filter refused |
| `IdentitySetupError` | Database, key or driver setup is wrong |
| `IdentityAdminError` | Admin API refusal |
| `FirstAdminError` | `first_admin_exists`, `email_taken`, `validation_failed`, `auth_tables_missing` |
| `InvalidTenantIdError`, `TransactionAbortedError` | `withTenant` |

## 8. Configuration resolution

```mermaid
flowchart LR
  %% config/auth.ts to the engine config.
  c["config/auth.ts<br/>defineAuthConfig"]:::app --> e["engineConfigFrom<br/>features, roles, sessions"]:::pkg
  t["config/tenancy.ts enabled"]:::app --> e
  s["config/session.ts cookie"]:::app --> e
  e --> d["defineAuthConfig (engine)<br/>defaults and validation"]:::pkg
  u["APP_URL"]:::app --> d
  d --> a["frozen AuthConfig"]:::pkg
  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. `resolveFeatures`: `password` and `passwordConfirmation` are on unless set to `false`; every other feature only when `true`; `teams` also when tenancy is enabled; `passwordReset` follows `password` and cannot be turned off.
2. `session.idleMinutes` (old name) is used when `sessions.idleMinutes` is absent.
3. A role map `roles` is split by `partitionRoles` into global and tenant role names.
4. The engine config validates and fails the boot: `APP_URL` must be http(s), cookie features need https off localhost, passkeys need a config block with exact origins, impersonation needs password confirmation and a confirm method, `passwords.min >= 8`, recovery codes 8 to 10, a custom role list must include `admin` and not `owner`, the token prefix must look like `abc_`.

**Rate limit defaults** (`DEFAULT_LIMITS`)

| Name | Max / window |
|---|---|
| `loginPerIp` | 10 / 60 s |
| `loginPerAccount` | 20 / 900 s |
| `registerPerIp` | 10 / 3600 s |
| `resetPerIp` / `resetPerAccount` | 5 / 900 s, 3 / 900 s |
| `emailLinkPerIp` / `emailLinkPerAccount` | 5 / 900 s, 3 / 900 s |
| `verificationResendPerAccount` / cooldown | 6 / 3600 s, 1 / 60 s |
| `twoFactorPerAccount` | 10 / 300 s |
| `passkeyPerIp` | 20 / 60 s |
| `confirmPasswordPerAccount` | 5 / 300 s |
| `invitePerAccount` | 20 / 3600 s |

The limiter is a sliding window: the previous window's count is weighted by how much of it still overlaps.

**Database settings:** the provider reads `DB_CONNECTION`, `DB_URL`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `DB_SOCKET`, `DB_SSLMODE`, `DB_SSL_CA`, `DB_UNSAFE_NO_TLS`, `DB_UNSAFE_PRIVILEGED_ROLE`, `DB_STATEMENT_TIMEOUT_MS`, `DB_QUERY_CANCEL`, `DB_MAX_CANCELS`, `DB_CLIENT_CHECK_INTERVAL_MS`, `DB_RELEASE_CEILING_MS`, `DB_MIGRATION_URL`, `DB_MIGRATION_USERNAME`, `DB_MIGRATION_PASSWORD`, plus `APP_ENV` and `APP_KEY`.

## 9. Extension points

| Point | How |
|---|---|
| Mail | Bind `AuthMailerToken` (`strutvane.auth.mailer`) |
| Session cookie name | `config/session.ts`; bound as `SessionCookieToken` |
| Policies | `app/policies/*.policy.ts` with `definePolicy` |
| Role map | `config/auth.ts` `roles`, `wildcardExclude`, `newModelDefaults` |
| Events | Listen to `auth.*` and `tenant.*` domain events |
| Storage | Implement `AuthStore` and `CounterStore` |
| Engine | Implement `IdentityEngine` and pass `runIdentityContract` |
| Passwords | Custom `PasswordHasher`, legacy verifiers, `PasswordCheck` |
| Actor attributes | `actorAttributes` option of `createNativeEngine` |
| Audit | Implement `AuditSink` |
| Tenancy | Extra `TenantResolver`s with the middleware in standalone apps |

Connections used (integration map): contracts, container tokens (`PermissionProvider`, `SessionCookie`, `AuthMailer`, `ResourceCatalog`, `Database`), hooks (`http.onRequest`, `resource.serialize`, `resource.beforeWrite`, `resource.onWrite`, `resource.afterCommit`, `manifest.build`), domain events, and package.json `strutvane` contributions.

## 10. Tests

Tests live in `test/` and run with Vitest.

| Area | Files |
|---|---|
| Engine services | `test/engine/passwords`, `links`, `two-factor`, `passkeys`, `tokens`, `teams`, `impersonation`, `step-up`, `system` (`*.test.ts`) |
| Abuse and timing | `pre-hijacking`, `equal-work` (and `.perf`), `limit-order`, `redaction`, `parsers.fuzz` |
| Stores | `store-contract` over memory and SQL, `retry`, `storage-failures`, `migrations` |
| Policy | `policy`, `roles`, `filter-semantics`, `equivalence` (memory and SQL agree), `sql`, `field-rules`, `resource-catalog` |
| App wiring | `app-provider`, `app-identity`, `app-database`, `provider-v2`, `middleware`, `http-tenancy`, `teams-api`, `token-actor`, `token-teams` |
| Commands | `token-commands`, `user-create-command`, `user-password-command`, `team-commands`, `install` |
| Security | `security-regressions`, `vapt`, `csrf-origins`, `tenancy` |
| Types | `types.test-d.ts`, `engine/types.test-d.ts` |
| Real databases | `test/integration/` (`vitest.integration.config.ts`): PostgreSQL store, MySQL and MariaDB identity, tenancy RLS, skeleton config |

Run `npm run ci` for lint, typecheck, coverage and build; `npm run test:integration` needs database servers. `npm run test:perf` runs the timing suite.

## 11. Limits and open items

- **Social sign-in is not connected.** [social-login](../social-login/HLD.md) does not get an adapter from auth; auth binds no `SocialAccountsToken`.
- **No database audit sink.** Only the in-memory sink exists and the provider writes no audit events.
- **Narrowed API tokens** cannot call the app's own routes (403). Only `*` tokens can, because the framework route gate does not yet read abilities. They work for permission checks made through the provider and on `{api}/auth/api/me`.
- **RLS is PostgreSQL only** and is not applied automatically by the provider.
- **Two statuses for one code** between contract and engine routes (section 7.2).
- **Better Auth adapter** is deprecated; ADR-0023 says it may be removed no earlier than 0.3, and it is still shipped in 0.5.6.
- **MySQL guards inside an app transaction** run once; the app retries the whole transaction on `ER_LOCK_DEADLOCK` or `ER_SP_DOES_NOT_EXIST` (a framework issue noted in the CHANGELOG, framework#65).
- **Docs drift:** spec 07 lists `/api/v1/auth/...` routes, a `jwt` driver, `auth:role:create` and other commands that are not in the code; the security model describes JWT and SAML controls that are *(planned)*.
