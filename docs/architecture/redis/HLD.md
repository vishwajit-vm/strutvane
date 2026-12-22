# @strutvane/redis: High-Level Design

> - **npm:** `@strutvane/redis` 0.2.1 (released)
> - **Read from:** the `main` snapshot of `strutvane-redis`
> - **Laravel equivalent:** the Redis connection, `Cache` Redis driver, `Cache::lock`, Redis sessions, `RateLimiter` and the Redis queue (`predis`/`phpredis` wiring in `laravel/framework`)
> - **Other file:** [LLD](LLD.md). Index: [../README.md](../README.md)

## 1. At a glance

A single Strutvane app on one server can keep its cache, sessions and rate-limit counters in memory or in files. As soon as there are two servers, those must be shared, or a user signed in on server A is unknown to server B and a `throttle` limit of 60 becomes 120. `@strutvane/redis` puts that shared state in Redis or Valkey.

| Feature | What it gives | Wired into the app automatically? |
|---|---|---|
| Cache store (`redis` driver) | `Cache`, `throttle` and `cache:clear` on Redis | Yes, when you choose it (`CACHE_STORE=redis` or a named store) |
| Atomic locks | "Only one process does this at a time" | Bound in the container, you call it |
| Session store | Sessions shared across servers | When `SESSION_DRIVER=redis` |
| Rate limiter | Fixed and sliding windows for your own code | Bound in the container, you call it |
| Idempotency store | A retried request is replayed, not run twice | When the default cache store is Redis |
| Used-signature store | One-time signed URLs across servers | No: the class is exported, nothing binds it |
| Queue driver | An experimental Redis queue | No: not connected to framework queues |

The provider class is `RedisServiceProvider` from `@strutvane/redis/provider`. The client library is `@redis/client` 6.3.1, the only runtime dependency.

## 2. Where it sits

```mermaid
flowchart LR
  %% The package among its neighbours. Each arrow label names the integration-map mechanism used.
  app["The app: config/, .env, bootstrap/providers.ts"]:::app
  fw["@strutvane/framework<br/>cache manager, throttle, sessions, idempotency"]:::pkg
  redisPkg["@strutvane/redis"]:::pkg
  server[("Redis 6.2+ or Valkey 7.2+")]:::ext
  cli["node strut (framework console)"]:::pkg

  app -- "lists RedisServiceProvider" --> redisPkg
  redisPkg -- "container tokens: binds CacheManager, SessionStore,<br/>IdempotencyStore and its own four tokens" --> fw
  redisPkg -- "container tokens: extend('redis') on CacheDriverRegistry" --> fw
  redisPkg -- "contracts (types): Logger, Installer" --> fw
  cli -- "package.json strutvane contribution:<br/>loads the installer" --> redisPkg
  redisPkg -. "RESP over TCP or TLS" .-> server

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. The app only adds the provider to `bootstrap/providers.ts` (the installer does it).
2. The package is an add-on: it depends on the **published** framework as a peer dependency and never imports another add-on.
3. It replaces framework defaults through **container tokens**, so application code keeps using `Cache` and `throttle` unchanged.

**Framework subpaths imported:**

| Subpath | What is imported |
|---|---|
| `@strutvane/framework` | `ServiceProvider`, `Application` (type), `createCacheManager`, `CacheManagerToken`, `CacheDriverRegistryToken`, `DatabaseConnectionToken`, `IdempotencyStoreToken`, `SessionStoreToken`, `IDEMPOTENCY_TTL_MS`, `BootError`, and the types `CacheStore`, `CacheManager`, `SessionStore`, `IdempotencyStore`, `defineConfig` (in the generated config) |
| `@strutvane/framework/contracts` | `Logger`, `Installer`, `InstallContext` (types) |
| `@strutvane/framework/core` | `StrutvaneError`, `ErrorDefinition`, `token`, `Token`, `Clock`, `ClockToken`, `ErrorRegistryToken`, `LoggerToken` |

**Mechanisms used:** 1 contracts (types), 2 container tokens, 5 package.json `strutvane` contributions (`installer`, `compat`). **Not used:** hooks, domain events, HTTP + manifest.

## 3. Responsibilities and non-goals

**Responsibilities**

- Read and check Redis settings, and refuse unsafe ones at boot.
- Open one lazy, shared connection and translate its failures into one error, `redis_unavailable`.
- Keep every key under an app prefix, optionally under a tenant, so apps and tenants cannot reach each other's keys.
- Implement the framework's store contracts (cache, session flush, idempotency) with atomic operations.

**Non-goals (today)**

| Not done | Note |
|---|---|
| Redis Sentinel and Cluster | *(planned)*; would plug in behind the `RedisDriver` seam |
| Redlock across several primaries | Locks are single-instance on purpose |
| `Cache.lock()` on a Redis cache store | *(planned)*; use `RedisLocksToken` |
| A driver for the framework's queue contract | *(planned)*; `./queue` is experimental and separate |
| Pub/sub broadcasting | *(planned)* |

## 4. Building blocks

```mermaid
flowchart TB
  %% Inside the package. Everything that touches the server goes through the RedisDriver interface.
  subgraph boot ["Boot"]
    provider["RedisServiceProvider<br/>provider.ts"]:::pkg
    config["resolveRedisSettings<br/>config.ts, env.ts, loopback.ts"]:::pkg
    installer["installer<br/>installer.ts"]:::pkg
  end
  subgraph stores ["Stores"]
    cache["RedisCacheStore<br/>cache-store.ts, cache-manager.ts"]:::pkg
    lock["RedisLocks<br/>lock.ts"]:::pkg
    session["RedisSessionStore"]:::pkg
    rate["RedisRateLimiter"]:::pkg
    idem["RedisIdempotencyStore"]:::pkg
    sig["RedisUsedSignatureStore"]:::pkg
    queue["RedisQueueDriver (experimental)"]:::pkg
  end
  subgraph base ["Base"]
    keys["KeySpace<br/>keys.ts, areas.ts"]:::pkg
    driver["RedisDriver interface<br/>driver.ts"]:::pkg
    conn["RedisConnection<br/>connection.ts"]:::pkg
  end
  server[("Redis or Valkey")]:::ext

  provider --> config
  provider -- "creates lazily" --> conn
  provider -- "binds" --> stores
  stores -- "name keys with" --> keys
  stores -- "call" --> driver
  conn -- "implements" --> driver
  conn --> server

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. **Boot** code turns `config/redis.ts` plus `REDIS_*` variables into frozen `RedisSettings`.
2. **Stores** never see the client library. They use three calls: `command`, `script` (atomic Lua) and `ping`.
3. **KeySpace** is the only place key names are built, so isolation rules live in one file.

## 5. Key flows

### 5.1 Boot

```mermaid
sequenceDiagram
  %% What the provider does before the app serves anything. No network connection is made here.
  autonumber
  participant App as Application
  participant P as RedisServiceProvider
  participant C as Settings
  participant R as CacheDriverRegistry
  App->>P: register(app)
  P->>C: resolveRedisSettings(config, env)
  C-->>P: frozen settings, or BootError
  P->>App: bind connection, keys, locks, limiter tokens
  P->>P: prepareRedisCacheConfig(cache config)
  P->>R: extend redis driver
  P->>App: bind CacheManager (and Session, Idempotency when chosen)
  App->>P: boot(app)
  P->>App: register error codes, warn about plain text or no password
```

1. The framework calls `register()`.
2. The provider resolves settings from the `redis` config tree (or `database.redis`) and `.env` under `process.env`.
3. A bad value stops the boot with `invalid_redis_config`.
4. Lazy singletons are bound. Nothing connects yet.
5. The `config/cache.ts` tree is checked, so a bad Redis store stops the boot and not a request.
6. The `redis` driver joins the framework's driver registry.
7. `CacheManagerToken` is rebound to the framework's own manager plus an implicit `redis` store.
8. The framework calls `boot()`.
9. Error codes are registered, and in production a warning is logged for a plain-text remote connection or a missing password.

### 5.2 A cached read with a rate limit

```mermaid
sequenceDiagram
  %% A request that passes the framework's throttle (counting in Redis) and reads the cache.
  autonumber
  participant B as Browser
  participant F as Framework
  participant S as RedisCacheStore
  participant Conn as RedisConnection
  participant Srv as Redis
  B->>F: HTTP request
  F->>S: increment the throttle counter
  S->>Conn: script INCREMENT
  Conn->>Srv: EVALSHA (EVAL if NOSCRIPT)
  Srv-->>Conn: count
  F->>S: get(key)
  S->>Conn: command GET
  Conn->>Srv: GET prefix cache key
  Srv-->>S: JSON or nil
  F-->>B: response
```

1. A request arrives.
2. The framework's `throttle` middleware counts in the default cache store, which is now Redis.
3. The counter is one Lua script, so parallel requests cannot lose an increment.
4. The script is sent by its SHA-1. The body is sent once if the server does not know it.
5. The count comes back and the middleware decides.
6. Application code reads the cache through the same `Cache` API as before.
7. The store prefixes the key.
8. One `GET` is sent.
9. A value that is not valid JSON counts as a miss.
10. The response goes out.

### 5.3 Holding a lock

```mermaid
sequenceDiagram
  %% Two workers compete for one named lock.
  autonumber
  participant A as Worker A
  participant B as Worker B
  participant R as Redis
  A->>R: SET lock ownerA NX PX ttl
  R-->>A: OK
  B->>R: SET lock ownerB NX PX ttl
  R-->>B: nil
  loop until the wait runs out
    B->>R: retry with backoff and jitter
  end
  A->>R: release script, only if value is ownerA
  R-->>A: 1
  B->>R: SET lock ownerB NX PX ttl
  R-->>B: OK
```

1. A asks for the lock. `NX` means "only if absent".
2. A holds it.
3. B asks.
4. B is refused.
5. `block(seconds)` polls: 10 ms, doubling up to 250 ms, plus jitter. If time runs out it throws `lock_timeout`.
6. A releases. The script deletes the key **only if** it still holds A's token.
7. The delete happened.
8. B's next try succeeds.
9. B holds the lock.

### 5.4 Lock lifecycle

```mermaid
stateDiagram-v2
  %% One RedisLock handle and the key behind it.
  [*] --> Free
  Free --> Held : acquire succeeds
  Held --> Held : extend by owner
  Held --> Free : release by owner
  Held --> Free : TTL expires (holder crashed)
  Held --> Free : forceRelease by an operator
```

1. A lock is always created with a lifetime, so a crashed holder cannot block for ever.
2. `release` and `extend` by a non-owner do nothing and return `false`.

### 5.5 Connection lifecycle

```mermaid
stateDiagram-v2
  %% RedisConnection states. Commands fail fast in every state except Ready.
  [*] --> Idle
  Idle --> Connecting : first command
  Connecting --> Ready : connected
  Connecting --> Backoff : connect failed
  Backoff --> Connecting : next command after 1 s
  Ready --> Reconnecting : socket dropped
  Reconnecting --> Ready : node redis reconnects
  Ready --> Closed : app shutdown
  Idle --> Closed : app shutdown
```

1. **Idle:** commands that never touch Redis work while it is down.
2. **Backoff:** for 1 second after a failed connect, callers get an immediate 503. This is a small circuit breaker.
3. **Reconnecting:** the offline queue is off, so commands fail at once instead of piling up in memory.
4. **Closed:** `close()` waits for pending replies (2 s by default), then drops the socket.

## 6. Data it owns

No database tables. It owns **keys** in Redis. Every key is `<app>:<environment>:<area>:<key>`, with `t:<tenant>:` inserted after the area for tenant scopes.

```mermaid
erDiagram
  %% The key families. These are not SQL tables: each box is one kind of Redis key and its value.
  APP_PREFIX ||--o{ CACHE_KEY : "cache area"
  APP_PREFIX ||--o{ LOCK_KEY : "lock area"
  APP_PREFIX ||--o{ SESSION_KEY : "session area"
  APP_PREFIX ||--o{ RATE_KEY : "rate area"
  APP_PREFIX ||--o{ IDEMPOTENCY_KEY : "idempotency area"
  CACHE_KEY {
    text key PK "prefix cache name"
    jsonb value "JSON string"
  }
  LOCK_KEY {
    text key PK "prefix lock name"
    text owner "random 128 bit token"
  }
  SESSION_KEY {
    text key PK "prefix session sha256 of id"
    jsonb value "session data"
  }
  RATE_KEY {
    text key PK "prefix rate f or s name"
    int count "counter or sorted set of hits"
  }
  IDEMPOTENCY_KEY {
    text key PK "prefix idempotency sha256"
    text fingerprint "hash field f"
    jsonb response "hash field r"
  }
```

1. `queue` and `signature` are two more reserved areas, used by the experimental queue and the signature store.
2. A cache store may not use any reserved area, so `cache:clear` can never sign users out or release locks.

## 7. Configuration

`config/redis.ts` holds non-secret keys. `config/database.ts` → `redis` is also read.

| Variable | Config key | Default |
|---|---|---|
| `REDIS_URL` | none (secret) | not set |
| `REDIS_HOST` | `host` | `127.0.0.1` |
| `REDIS_PORT` | `port` | `6379` |
| `REDIS_USERNAME` | `username` | not set |
| `REDIS_PASSWORD` | none (secret) | not set |
| `REDIS_DB` | `database` | `0` |
| `REDIS_TLS` | `tls` | `false` (`true` for `rediss://`) |
| `REDIS_TLS_CA` | `tls_ca` | system CAs |
| `REDIS_TLS_SERVERNAME` | `tls_servername` | the host |
| `REDIS_ALLOW_NO_PASSWORD` | none | `false` |
| `REDIS_PREFIX` | `prefix` | `<app slug>:<environment slug>:` |
| `REDIS_CONNECT_TIMEOUT` | `connect_timeout` | 5000 ms |
| `REDIS_COMMAND_TIMEOUT` | `command_timeout` | 5000 ms |

`CACHE_STORE=redis` and `SESSION_DRIVER=redis` (framework keys) switch the app over. `SESSION_LIFETIME` (the `session.lifetime` config, minutes) sets the session idle time.

## 8. Security

| Protection | How | Why |
|---|---|---|
| Secrets stay out of the config tree | `password` and `url` are refused in config | The tree is cached to disk and easy to dump |
| Verified TLS only | `rejectUnauthorized: true`, no switch to turn it off | A silent downgrade would expose the password |
| Production remote rules | Explicit TLS choice and a password required | Plain text across a network must be a decision |
| Key isolation | Two-part app prefix, validated tenant ids, escaped glob patterns | One app or tenant cannot read or flush another's keys |
| No `FLUSHDB` | Flush uses `SCAN` + `UNLINK` on the prefix | The server may be shared |
| Hashed identifiers | Session ids and idempotency keys are stored as SHA-256 | A dump or `MONITOR` shows nothing usable |
| Bounded input | Keys at most 1024 bytes, sessions 256 KiB, queue payloads 1 MiB | One caller cannot fill the server |
| Quiet errors | Clients get only "try again", logs never hold the password | No server details leak |

## 9. Failure handling

| Failure | Result |
|---|---|
| Server down or unreachable | 503 `redis_unavailable` with `Retry-After: 1` |
| Wrong password or missing ACL permission | Same 503, plus a `redis.access_denied` log entry |
| Command slower than the timeout | 503 `redis_unavailable` |
| `lock.block()` waited the whole time | 503 `lock_timeout` |
| Bad `REDIS_*` value | Boot stops (`invalid_redis_config`) |
| Bad Redis store in `config/cache.ts` | Boot stops (`invalid_cache_config`) |
| Background cache refresh fails | Stale value keeps being served, warning `redis.cache.refresh_failed` |
| Script cache lost after a failover | `NOSCRIPT` is caught and the script body is sent again |

## 10. Install and enable

`node strut add redis` (or `npm install @strutvane/redis` then `node strut install:redis` on framework 0.5+). The installer is idempotent:

1. Writes `config/redis.ts` if it does not exist.
2. Registers it in `config/index.ts`.
3. Adds `RedisServiceProvider` to `bootstrap/providers.ts`.
4. Allows `redis` as a `SESSION_DRIVER` choice in `config/session.ts`.
5. Adds `REDIS_URL`, `REDIS_HOST`, `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_TLS`, `REDIS_TLS_CA` and `REDIS_PREFIX` to `.env` and `.env.example`.

It does **not** switch the app to Redis. You do that in `.env` when the server is ready. A file with an unexpected shape is left alone and the manual step is printed. `node strut remove redis` reverses the edits and keeps a `config/redis.ts` you changed.

## 11. Decisions and references

- [Integration map](../../17-integration-map.md): `CacheDriverRegistry` row, and the store tokens.
- [v2 blueprint](../../18-v2-blueprint.md): background work and add-on packages.
- [RFC-0003](../../rfcs/0003-errors-and-messages.md): the error model (`redis_unavailable`, `lock_timeout`).
- [ADR-0007](../../adr/0007-tenancy-rls-enforcement-rules.md): the tenancy mindset behind the tenant key scopes.
- Difference from the code: `errors.ts` exports `REDIS_MESSAGES_EN` and says it gives clients a friendly title and detail, but `provider.ts` registers only the error definitions, not the message catalog.
