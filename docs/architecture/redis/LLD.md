# @strutvane/redis: Low-Level Design

> - **npm:** `@strutvane/redis` 0.2.1 (released)
> - **Read from:** the `main` snapshot of `strutvane-redis`
> - **Laravel equivalent:** the Redis pieces of `laravel/framework`
> - **Other file:** [HLD](HLD.md). Index: [../README.md](../README.md)

## 1. Source layout

```text
src/
  index.ts              # public entry: stores, settings, tokens, errors, key helpers
  provider.ts           # RedisServiceProvider and redisProvider(): binds everything at boot
  config.ts             # resolveRedisSettings(), describeSettings(), defaultPrefix(), production checks
  env.ts                # loadRedisEnv(): <app>/.env merged under process.env
  loopback.ts           # isLoopbackHost(): is the server on this machine?
  connection.ts         # RedisConnection: lazy node-redis client, backoff, error translation
  driver.ts             # RedisDriver seam, Lua scripts, reply narrowing, deleteMatching()
  keys.ts               # KeySpace: <prefix><area>:[t:<tenant>:]<key>, prefix and tenant checks
  areas.ts              # the reserved key areas (lock, rate, session, idempotency, queue, signature)
  cache-manager.ts      # the redis cache driver and the check of config/cache.ts
  cache-store.ts        # RedisCacheStore: the framework CacheStore plus Laravel extras
  lock.ts               # RedisLocks and RedisLock: owner tokens, safe release
  session-store.ts      # RedisSessionStore: hashed ids, size cap, idle expiry
  rate-limiter.ts       # RedisRateLimiter: fixed and sliding window Lua scripts
  idempotency-store.ts  # RedisIdempotencyStore: claim, complete, release
  signature-store.ts    # RedisUsedSignatureStore: one-time signature claims (not bound)
  errors.ts             # redis_unavailable and lock_timeout definitions, factories, English catalog
  lazy-logger.ts        # a Logger that resolves the app logger on first use
  tokens.ts             # the four container tokens
  installer.ts          # config stub, .env keys and text edits of app files
  queue/
    index.ts            # the ./queue subpath
    contract.ts         # experimental QueueDriver, ReservedJob, PushOptions
    redis-queue.ts      # experimental RedisQueueDriver (lists and sorted sets)
```

## 2. Public API

### `@strutvane/redis`

| Export | Signature (short) |
|---|---|
| `createRedisCacheManager` | `(options: RedisCacheManagerOptions) => CacheManager` |
| `RedisCacheStore` | `new ({driver, space, logger?})` |
| `resolveRedisSettings` | `(options: ResolveOptions) => RedisSettings` |
| `describeSettings` | `(settings) => log-safe record` |
| `defaultPrefix` | `(appName?, environment = 'production') => string` |
| `RedisConnection` | `new (settings, {logger?, closeTimeoutMs?, retryAfterMs?, createClient?})` |
| `defineLua`, `asNullableString`, `asInteger`, `asArray`, `deleteMatching` | driver helpers |
| `loadRedisEnv` | `(basePath, processEnv = process.env) => env record` |
| `REDIS_ERRORS`, `REDIS_MESSAGES_EN`, `redisUnavailable`, `lockTimeout` | errors |
| `KeySpace`, `prefixProblem`, `isValidTenantId`, `globEscape`, `MAX_KEY_BYTES` | key helpers |
| `RedisIdempotencyStore`, `RedisLocks`, `RedisLock`, `RedisRateLimiter`, `RedisSessionStore`, `RedisUsedSignatureStore` | stores |
| `RedisConnectionToken`, `RedisKeySpaceToken`, `RedisLocksToken`, `RedisRateLimiterToken` | container tokens |

Types: `RedisCacheManagerOptions`, `RedisCacheStoreConfig`, `RedisCacheStoreOptions`, `RedisConfig`, `RedisSettings`, `ResolveOptions`, `RedisClientLike`, `RedisClientOptionsLike`, `RedisConnectionOptions`, `LuaScript`, `RedisDriver`, `RateLimit`, `RateLimitResult`, `RedisSessionStoreOptions`, `UsedSignatureStoreLike`.

### Other subpaths

| Subpath | Exports |
|---|---|
| `./provider` | `RedisServiceProvider`, `redisProvider(options)`, `RedisProviderOptions` (`env`, `closeTimeoutMs`), `name` |
| `./installer` | `installer`, `CONFIG_FILE`, `ENV_KEYS`, `addProvider`, `removeProvider`, `addConfigFile`, `removeConfigFile`, `allowRedisSessions` |
| `./queue` | `RedisQueueDriver`; types `QueueDriver`, `ReservedJob`, `PushOptions` (all experimental) |

Container token names: `strutvane.redis.connection`, `strutvane.redis.keys`, `strutvane.redis.locks`, `strutvane.redis.rateLimiter`.

## 3. Module by module

### 3.1 Boot and configuration

```mermaid
classDiagram
  %% The provider and the settings it resolves.
  class RedisServiceProvider {
    +register(app Application) void
    +boot(app Application) void
    +shutdown() Promise~void~
  }
  class RedisSettings {
    +string host
    +number port
    +number database
    +bool tls
    +string prefix
    +number connectTimeoutMs
    +number commandTimeoutMs
  }
  class RedisConnection {
    +settings RedisSettings
    +command(args List~string~) Promise
    +script(script LuaScript, keys List~string~, args List~string~) Promise
    +ping() Promise~number~
    +health() Promise
    +close() Promise~void~
  }
  class RedisDriver {
    <<interface>>
    +command() Promise
    +script() Promise
    +ping() Promise~number~
    +close() Promise~void~
  }
  RedisDriver <|.. RedisConnection
  RedisServiceProvider ..> RedisSettings : resolves
  RedisServiceProvider ..> RedisConnection : creates lazily
```

1. `RedisSettings` is frozen. It also holds `username`, `password`, `tlsCaFile` and `tlsServername`, which may be undefined.
2. Only one `RedisConnection` exists per app (`this.#connection ??=`).

**`config.ts` functions**

| Function | Job |
|---|---|
| `resolveRedisSettings()` | Config key wins over variable, `REDIS_URL` wins over host, port, user, password, database |
| `readConfig()` | Refuses `password`, `url`, unknown keys and non-scalar values |
| `parseUrl()` | Only `redis:` or `rediss:`, never echoes the URL in errors |
| `checkRemoteProduction()` | Production and non-loopback host: TLS must be chosen and a password set |
| `keyPrefix()` | Validates `REDIS_PREFIX`, refuses the shared fallback `strutvane:` in production |
| `integer()`, `flag()` | Strict parsing, `true/1/yes/on` and `false/0/no/off` |

`isLoopbackHost()` accepts `localhost`, `127.0.0.0/8`, `::1` and IPv4-mapped loopback in any spelling. Any other name counts as remote, which fails closed.

### 3.2 Connection and driver

`RedisConnection` private members and behaviour:

| Member | Behaviour |
|---|---|
| `#ready()` | Returns the ready client, reuses an in-flight connect, throws 503 while reconnecting or inside `retryAfterMs` |
| `#open()` | Creates the client, attaches an `error` listener (otherwise node-redis would crash the process), connects, destroys on failure |
| `#clientOptions()` | `disableOfflineQueue: true`, TLS with `rejectUnauthorized`, reconnect backoff `min(2000, 50 * 2^min(retries,6))` plus up to 50 ms jitter after the first success |
| `#translate()` | Auth errors (`WRONGPASS`, `NOAUTH`, `NOPERM`), socket codes and TLS errors become `redis_unavailable`. Other server replies (`WRONGTYPE`, script errors) stay loud |
| `#markDown()` | Logs `redis.unavailable` once per outage, later `redis.reconnected` |

`defineLua(source)` returns a frozen `{ source, sha1 }`. `script()` sends `EVALSHA` and falls back to `EVAL` on `NOSCRIPT`. The `as*` helpers throw a `TypeError` for a surprising reply type.

### 3.3 Keys

```mermaid
classDiagram
  %% KeySpace is immutable: area() and tenant() return new objects.
  class KeySpace {
    +string prefix
    +string tenantId
    +root(appPrefix string)$ KeySpace
    +area(name string) KeySpace
    +tenant(id string) KeySpace
    +key(key string) string
    +pattern() string
  }
```

1. `tenantId` is undefined in a global space.
2. Order is enforced: area first, then tenant. Re-scoping a tenant space throws.

| Rule | Pattern or limit |
|---|---|
| App prefix | `^[A-Za-z0-9_.-]{1,64}:[A-Za-z0-9_.-]{1,64}:$` (exactly two parts) |
| Area | `^[a-z][a-z0-9_-]{0,31}$` |
| Tenant id | `^[A-Za-z0-9_-]{1,128}$` |
| Key | non-empty, at most 1024 UTF-8 bytes, a global key may not start with `t:` |
| Flush pattern | `globEscape(prefix) + '*'` |

### 3.4 Cache

```mermaid
classDiagram
  %% The cache store implements the framework CacheStore contract and adds extras.
  class RedisCacheStore {
    +get(key string) Promise
    +has(key string) Promise~bool~
    +put(key string, value unknown, ttlSeconds number) Promise~void~
    +add(key string, value unknown, ttlSeconds number) Promise~bool~
    +increment(key string, by number, ttlSeconds number) Promise~number~
    +decrement(key string, by number) Promise~number~
    +ttl(key string) Promise~number~
    +forget(key string) Promise~bool~
    +flush() Promise~void~
    +many(keys List~string~) Promise
    +putMany(values object, ttlSeconds number) Promise~void~
    +forever(key string, value unknown) Promise~void~
    +remember(key string, ttl number, compute function) Promise
    +flexible(key string, window tuple, compute function) Promise
    +forTenant(tenantId string) RedisCacheStore
  }
```

1. `ttlSeconds` omitted means forever. Zero or less removes the key (`put`, `putMany`), returns `false` (`add`), and is a `RangeError` for `increment`.
2. `increment` uses the `INCREMENT` script: a missing or non-integer value restarts at `by`, an existing counter keeps its expiry.
3. `flexible([fresh, stale])` returns a young value as is, a middle-aged one at once while one process refreshes it (guard key `<key>:refreshing`, at most 30 s), and computes otherwise.
4. `many()` returns a prototype-less object, so a key called `__proto__` is just data.

`cache-manager.ts`:

| Function | Job |
|---|---|
| `prepareRedisCacheConfig(value)` | Validates the tree, checks each Redis store, adds an implicit `redis` store, says whether the default is Redis |
| `redisCacheDriver(options)` | The `CacheDriverFactory` registered as `redis` |
| `createRedisCacheManager(options)` | The framework's `createCacheManager` with the driver added |
| `redisAreaOf()` | Allows only `driver`, `area`, `max_value_bytes`, refuses reserved areas |

### 3.5 Locks, sessions, limits, idempotency, signatures

```mermaid
classDiagram
  %% The other stores. All receive a RedisDriver and a KeySpace.
  class RedisLocks {
    +create(name string, seconds number, owner string) RedisLock
    +restore(name string, owner string) RedisLock
    +forTenant(id string) RedisLocks
  }
  class RedisLock {
    +string name
    +string owner
    +acquire() Promise~bool~
    +block(seconds number, work function) Promise
    +run(work function) Promise
    +release() Promise~bool~
    +extend(seconds number) Promise~bool~
    +forceRelease() Promise~void~
    +isOwned() Promise~bool~
  }
  class RedisSessionStore {
    +read(id string) Promise
    +write(id string, data object) Promise~void~
    +touch(id string) Promise~bool~
    +destroy(id string) Promise~bool~
    +flush() Promise~number~
  }
  class RedisRateLimiter {
    +hit(key string, limit RateLimit) Promise~RateLimitResult~
    +attempt(key string, limit RateLimit, work function) Promise
    +clear(key string) Promise~void~
    +forTenant(id string) RedisRateLimiter
  }
  class RedisIdempotencyStore {
    +begin(key string, fingerprint string, now number) Promise~BeginOutcome~
    +complete(key string, response StoredResponse, now number) Promise~void~
    +release(key string) Promise~void~
  }
  class RedisUsedSignatureStore {
    +claim(signature string, expiresAt number) Promise~bool~
  }
  RedisLocks ..> RedisLock : creates
```

1. A lock owner token is 16 random bytes in base64url. A supplied owner must be 16 to 128 safe characters.
2. A session id must be 22 to 256 characters of `A-Z a-z 0-9 _ -`. A malformed one is refused before Redis is asked.
3. `RedisUsedSignatureStore.claim` returns `false` for an already-expired time, so it never reports a false "first use".

## 4. Flows in detail

### 4.1 Provider registration (`provider.ts` → `register()`)

```mermaid
sequenceDiagram
  %% Function-level view of register().
  autonumber
  participant P as provider
  participant E as env_ts
  participant C as config_ts
  participant M as cache_manager_ts
  participant K as container
  P->>E: loadRedisEnv(basePath)
  P->>C: resolveRedisSettings(config, env, appName, environment)
  P->>K: singleton RedisConnectionToken, value RedisKeySpaceToken
  P->>K: singleton RedisLocksToken and RedisRateLimiterToken
  P->>M: prepareRedisCacheConfig(cache)
  P->>K: CacheDriverRegistry.extend redis
  P->>K: singleton CacheManagerToken (seals the registry)
  opt session.driver is redis
    P->>K: singleton SessionStoreToken
  end
  opt default cache store is redis
    P->>K: singleton IdempotencyStoreToken
  end
```

1. Reads `.env` itself because the framework keeps its merged environment private.
2. Uses `redis` config, else `database.redis`. Uses `app.name` and `app.env`.
3. Binds the connection lazily and the root `KeySpace` as a value.
4. Binds locks (`area('lock')`) and limiter (`area('rate')`).
5. Fails the boot on a bad store.
6. Adds the driver to the framework registry.
7. When first resolved, the manager seals the registry, as the framework's own binding does.
8. Sessions use `area('session')` and `session.lifetime * 60` seconds.
9. Idempotency uses `area('idempotency')`.

`boot()` registers missing codes from `REDIS_ERRORS`, and in production logs `redis.plaintext` and `redis.no_password`. `shutdown()` calls `close()` on the connection if one was created.

### 4.2 Script execution and failure (`connection.ts` → `script()`)

```mermaid
sequenceDiagram
  %% EVALSHA first, EVAL only when the server has not seen the script.
  autonumber
  participant S as Store
  participant C as RedisConnection
  participant R as Redis
  S->>C: script(lua, keys, args)
  C->>C: ready() opens or fails fast
  C->>R: EVALSHA sha1
  alt server knows the script
    R-->>C: reply
  else NOSCRIPT
    R-->>C: error NOSCRIPT
    C->>R: EVAL source
    R-->>C: reply
  else unreachable or login refused
    C-->>S: redis_unavailable 503
  end
  C-->>S: reply
```

1. A store calls `script`.
2. `#ready()` opens the connection on first use.
3. The short form is sent.
4. Usually the reply arrives directly.
5. After a restart or `SCRIPT FLUSH` the server says `NOSCRIPT`.
6. The full source is sent once.
7. The reply arrives.
8. A network or auth error is translated.
9. The store narrows the reply with `asInteger` or `asArray`.

### 4.3 Rate limit (`rate-limiter.ts` → `hit()`)

| Algorithm | Script | Key | Cost | Note |
|---|---|---|---|---|
| `fixed` (default) | `FIXED`: `INCR`, then `PEXPIRE` if new or without expiry | `f:<key>` | one integer | up to twice `max` around a window edge |
| `sliding` | `SLIDING`: trims a sorted set, adds the hit only if below the limit | `s:<key>` | one entry per accepted hit | exact, refused hits are not recorded |

Both use the Redis server clock or TTL, so app servers with skewed clocks agree. The result is `allowed`, `limit`, `remaining`, `retryAfterSeconds`.

### 4.4 Idempotency (`idempotency-store.ts`)

```mermaid
sequenceDiagram
  %% A retried request with the same Idempotency-Key.
  autonumber
  participant F as Framework
  participant S as RedisIdempotencyStore
  participant R as Redis
  F->>S: begin(key, fingerprint)
  S->>R: BEGIN script HSETNX f, PEXPIRE
  R-->>S: empty list
  S-->>F: kind new
  F->>F: run the request
  F->>S: complete(key, response)
  S->>R: COMPLETE script, only if claim exists
  F->>S: begin again with the same key
  S->>R: HMGET f r
  R-->>S: fingerprint and response
  S-->>F: kind replay
```

1. The framework claims the key.
2. The script creates the hash only if absent, with a 24 h TTL (`IDEMPOTENCY_TTL_MS`).
3. An empty reply means this request is first.
4. The store says `new`.
5. The handler runs.
6. The response is saved.
7. `COMPLETE` never brings back a released or expired claim, and restarts the TTL.
8. A retry arrives.
9. The script reads both fields.
10. They come back.
11. Same fingerprint and a stored response give `replay`. A different fingerprint gives `mismatch`, no response yet gives `in_progress`.

### 4.5 Experimental queue (`queue/redis-queue.ts`)

```mermaid
stateDiagram-v2
  %% One job inside the RedisQueueDriver.
  [*] --> Ready : push
  [*] --> Delayed : push with delay
  Delayed --> Ready : due, moved by pop
  Ready --> Reserved : pop
  Reserved --> [*] : ack
  Reserved --> Ready : release, or reservation expired
  Reserved --> Delayed : release with delay
  Ready --> Failed : entry is not a valid job
```

1. Keys: `<prefix>queue:<name>` (list), `:delayed` and `:reserved` (sorted sets), `:failed` (list).
2. `pop` is one Lua script. It first moves due delayed jobs and expired reservations (up to 100 each), then reserves the head.
3. A damaged entry goes to `:failed`, so it cannot block the queue (at most 100 per call).
4. Defaults and limits: visibility 90 s, payload 1 MiB, queue name `^[A-Za-z0-9_.-]{1,64}$`.
5. Delivery is at-least-once, so handlers must be idempotent. There is no blocking pop.

### 4.6 Installer (`installer.ts` → `install()`)

1. Write `config/redis.ts` from `CONFIG_FILE` if missing.
2. `addConfigFile` edits `config/index.ts` (sorted names, import added after the last import).
3. `addProvider` edits the `providers` array.
4. `allowRedisSessions` changes `['file']` to `['file', 'redis']`.
5. `context.env.add` writes the keys. Existing values are never overwritten.

Each `edit` warns with the manual step when the file is missing or has another shape. `uninstall` reverses the edits, removes `config/redis.ts` only if unchanged (line endings ignored) and removes `ENV_KEYS`.

## 5. Types and schemas

No SQL tables. Key layouts and values:

| Area | Key suffix | Value | Expiry |
|---|---|---|---|
| `cache` (or a store's `area`) | your key | JSON | your TTL or none |
| `lock` | name | owner token | lock lifetime |
| `session` | SHA-256(id) | JSON object | idle `lifetimeSeconds` (default 7200) |
| `rate` | `f:<key>` / `s:<key>` | integer / sorted set | the window |
| `idempotency` | SHA-256(key) | hash `f`, `r` | 24 h |
| `queue` | name, `:delayed`, `:reserved`, `:failed` | list / sorted sets | none |
| `signature` | SHA-256(signature) | `1` | `PXAT expiresAt` |

The `flexible` value is `{ v, t }`: the value and the time it was computed.

## 6. State machines

See [HLD 5.4](HLD.md#54-lock-lifecycle) (lock), [HLD 5.5](HLD.md#55-connection-lifecycle) (connection) and 4.5 above (queue job).

## 7. Errors

| Code | HTTP | Raised by | Meaning |
|---|---|---|---|
| `redis_unavailable` | 503 (`Retry-After: 1`) | `redisUnavailable()` | Server unreachable, timed out, reconnecting, closed or login refused. `params.operation` names the step |
| `lock_timeout` | 503 (`Retry-After: 1`) | `lockTimeout()` | `block()` ran out of time. `params.lock`, `params.waited_seconds` |
| `invalid_redis_config` | boot | `config.ts`, `connection.ts` (`readCa`) | Bad setting or unreadable CA file |
| `invalid_cache_config` | boot | `cache-manager.ts` | Bad `config/cache.ts` shape or Redis store |

Programmer mistakes throw `TypeError` or `RangeError`: bad key, tenant, lock lifetime, rate limit, TTL, queue name, payload size, session size.

The English catalog keys are `errors.redis_unavailable.title/detail` and `errors.lock_timeout.title/detail`.

## 8. Configuration resolution

```mermaid
flowchart LR
  %% Order of precedence for one setting.
  cfg["config/redis.ts or database.redis<br/>(non-empty value)"]:::app
  env["process.env, then .env"]:::app
  def["built-in default"]:::pkg
  url["REDIS_URL"]:::app
  out["frozen RedisSettings"]:::pkg
  cfg -- "1. wins" --> out
  env -- "2. else" --> out
  def -- "3. else" --> out
  url -- "overrides host, port, user,<br/>password, database, forces TLS for rediss" --> out

  classDef pkg fill:#9fd0ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef app fill:#9fe8c8,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef ext fill:#ffe07a,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef actor fill:#b9a6ff,stroke:#15130f,stroke-width:2px,color:#15130f
  classDef planned fill:#fffdf8,stroke:#6f6a62,stroke-width:2px,color:#3b3832,stroke-dasharray:5 4
```

1. A blank string counts as unset.
2. `REDIS_PASSWORD` and `REDIS_URL` are read only from the environment.
3. `rediss://` with `REDIS_TLS=false` stops the boot.
4. The environment name is `app.env`, else `APP_ENV`, else `production`.
5. Timeouts must be 1 to 600000 ms, the port 1 to 65535, the database 0 to 1023.

## 9. Extension points

| Point | Use |
|---|---|
| `redisProvider({ env, closeTimeoutMs })` | Tests and unusual setups |
| `RedisDriver` interface | Another client or a fake in tests |
| `RedisConnectionOptions.createClient` | Inject a client |
| `config/cache.ts` `{ driver: 'redis', area }` | Several Redis stores |
| `forTenant(id)` on cache, locks, limiter | Tenant scoping |
| `QueueDriver` | Experimental: another queue backend |

Not bound by the provider: `RedisUsedSignatureStore` (the framework does not export its token yet, as the module notes say) and `RedisQueueDriver`.

## 10. Tests

| Folder | What | How to run |
|---|---|---|
| `test/unit/` | areas, cache manager, config, connection, driver, installer, keys, lazy logger, production checks, provider (with real SQLite `database` store next to Redis) | `npm test` (no Redis needed) |
| `test/integration/` | app, cache store, connection, locks, queue, rate limiter, stores | `npm run test:integration`: a real Redis in Docker with ACL users and a TLS port (`REDIS_TEST_URL` or `REDIS_TEST_IMAGE` change it) |

`areas.test.ts` fails when code names a key area that is not listed in `areas.ts`.

## 11. Limits and open items

- No Sentinel, Cluster or Unix socket URLs.
- Single-primary locks: a failover can lose a lock. Do not use them as the only guard for money movements.
- `Cache.lock()` on a Redis store is not supported.
- The queue driver is experimental and unused by framework queues.
- `RedisSessionStore` is bound under `SessionStoreToken`, which the framework uses for `session:flush`. The richer read and write methods await a session contract.
- The `provider.ts` boot does not register `REDIS_MESSAGES_EN`.
- Framework compatibility: `^0.3.0 || ^0.4.0 || ^0.5.0`. The repository's dev dependency is 0.5.0.
