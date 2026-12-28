# RFC-0007: Several database connections, and every key in the app `.env`
- Status: Draft
- Created: 2026-11-20
- Affects: framework (`/database`, `/console`), skeleton, create-strutvane
- Decision: CONSISTENCY #132 (project lead, 2026-11-20)

## Summary

An app can use several databases at the same time. `DB_*` stays the **default** connection; each
extra connection is declared by name in `config/database.ts` and reads its own `DB_<NAME>_*` keys.
Code reaches it with `db.connection('<name>')`, a model with the `connection` option (or
`Model.on('<name>')` for one query), and the CLI with `--database=<name>`. A connection is checked
when it is first used, never at boot, so an app with every optional key empty still starts.

## Motivation

B2B apps read from a reporting database, a legacy MySQL next to a new PostgreSQL, or a local SQLite
cache. Today the framework has exactly one connection (`DatabaseConnectionToken`), and the only way
to reach another is to build a `Connection` by hand, without the app's settings, test database,
lazy opening or shutdown.

## Design

### Declaring a connection (`config/database.ts`)

```ts
export default defineConfig((env) => ({
  default: env.oneOf('DB_CONNECTION', CONNECTIONS, 'sqlite'),
  // … the default connection's keys, unchanged …
  connections: {
    // Each reads DB_<NAME>_* from .env when first used.
    mysql: { driver: 'mysql' },
    pgsql: { driver: 'pgsql' },
    reports: { driver: 'pgsql', database: 'reports' },
  },
}))
```

- A name is lowercase letters, digits and `_`, starting with a letter. `default` is reserved: it
  is the `DB_*` connection.
- Keys, each from config first, then from `.env`: `driver` (`DB_<NAME>_DRIVER`; defaults to the
  name when the name is an engine: `mysql`, `mariadb`, `pgsql`, `postgres`, `sqlite`), `host`,
  `port`, `database`, `username`, `socket`, `sslmode`, `ssl_ca`, `test_database`.
- `DB_<NAME>_PASSWORD` and `DB_<NAME>_URL` are read from the environment only, when the connection
  opens. `password` or `url` in the config file is refused (`secret_in_config`), because the
  config tree is cached and easy to dump.
- `database` is required for an extra connection (no silent `strutvane` default): a missing one is
  reported on first use as `database_not_configured`, naming `DB_<NAME>_DATABASE`.
- With `APP_ENV=testing`, `test_database` (`DB_<NAME>_TEST_DATABASE`) replaces `database`, as for
  the default connection.

### Using it

```ts
import { db, Model } from '@strutvane/framework/database'

await db.connection('reports').run(sql`SELECT count(*) AS n FROM visits`)
await db.connection('reports').transaction(async () => { … })   // only on reports
db.connection()                                                  // the default connection

export class Visit extends Model('visits', { connection: 'reports' }) {}   // always reports
await Post.on('archive').where('year', 2019).get()                        // one query elsewhere
```

- `db.connection(name?)` returns the ORM `Connection`. Inside an application it is that app's
  connection (opened lazily, closed by `app.shutdown()`); outside one, the connection a script set
  with `useConnection(connection, name)`.
- The `connection` model option is Laravel's `$connection`; `Model.on(name)` is Laravel's
  `Model::on()`: a subclass of the model bound to that connection, so its queries, saves,
  `afterCommit` and model events all use it. `Model.connection()` keeps returning the model's
  `Connection`.
- Transactions are per connection: a transaction on one never covers or rolls back another.
- `DatabaseManagerToken` (container) resolves named connections; binding
  `DatabaseConnectionToken` before boot still replaces the default one.

### The CLI

`migrate`, `migrate:status`, `migrate:rollback`, `migrate:reset`, `migrate:refresh`,
`migrate:fresh` and `db:seed` take `--database=<name>`: the same migrations (and seeders) against
that connection, which keeps its own `migrations` table. The CLI reads the declaration from
`config/database.ts` and the keys from `.env`, exactly as the app does.

### Errors (lowercase codes, each with a hint naming the key)

| Code | When |
|---|---|
| `unknown_connection` | the name is not declared in `config/database.ts` (lists the declared names) |
| `invalid_connection_name` | the name has other characters, or is `default` in `connections` |
| `database_not_configured` | a required key is empty (`DB_<NAME>_DATABASE`, or `DB_<NAME>_DRIVER` for a name that is not an engine) |
| `invalid_database_config` | a key has a bad value (port, sslmode, driver, CA file) |
| `secret_in_config` | `password` or `url` in `config/database.ts` for an extra connection |

All are `BootError`s raised on first use, never during boot.

### Every key in `.env` and `.env.example`

The skeleton's `.env.example` lists every key the framework reads (app, database with the extra
connections, logging, cache, session, queue, mail, filesystems/S3, broadcast) plus `REDIS_*`
(commented as needing `@strutvane/redis`), grouped with a comment each. Values that work without a
server are filled in (`REDIS_HOST=127.0.0.1`, `REDIS_PORT=6379`); secrets are empty. The installer
writes the same keys into `.env`, and generated secrets only there.

## Compatibility & migration

Additive. Apps without `connections` behave as before. `runWithConnection(resolve, work)` keeps its
signature; a named connection inside it is refused (`unknown_connection`) unless the resolver was
created with `runWithConnections`.

## Alternatives

- **Laravel's shape** (`DB_CONNECTION` picks one entry of `connections`): rejected by #132, which
  keeps `DB_*` as the default connection so existing apps and docs stay valid.
- **Env-only connections** (any `DB_<NAME>_*` works without a declaration): rejected; a typo in a
  name would silently open nothing or the wrong database. Declaring the name fails closed.
- **Eager validation at boot:** rejected by #132: an empty key must never stop an app that does not
  use that connection.

## Open questions

- Per-connection migration folders (`--path`) and a migration's own `connection`: not in this RFC.
- Read/write splitting (replicas) for one connection: later.

## Amendment 1 (2026-12-27): MySQL sign-in without TLS (`DB_SERVER_PUBLIC_KEY`, `DB_ALLOW_PUBLIC_KEY_RETRIEVAL`)

- Status: Accepted (by the project lead on 2026-12-28; decision #152). Implementation: framework#69, framework#70
- Source: mysql2 v3.26.0 release notes, 2026-11-30 ("require opt-in to retrieve the server RSA public
  key without TLS", commit cdf1b82), checked 2026-12-27 at
  <https://github.com/sidorares/node-mysql2/releases/tag/v3.26.0>.

### Why

MySQL 8's default sign-in, `caching_sha2_password`, needs the server's RSA public key for a full
sign-in (the first one after the server starts, or after the account changes) when the connection
has no TLS. Since mysql2 3.26.0 the client no longer asks the server for that key over plain text
unless it opts in: someone on the network path could hand it their own key and recover the
password. Without TLS or an opt-in the sign-in fails with mysql2's `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`.
The framework's raised floor (`mysql2 >=3.27.0`, GHSA-f763-mv98-7rv9) makes every app hit this.
Connections over TLS or a Unix socket (`DB_SOCKET`) are not affected; MariaDB's default plugins
don't use the key.

### Keys (each also with a connection's prefix, `DB_<NAME>_…`; read from `.env` only)

| Key | Values | Effect |
|---|---|---|
| `DB_SERVER_PUBLIC_KEY` | path to a PEM file, relative to the project root or absolute | The server's RSA public key (`-----BEGIN PUBLIC KEY-----`, from the server's `public_key.pem` or `SHOW STATUS LIKE 'Caching_sha2_password_rsa_public_key'`). The client encrypts the password with it and never asks the server for a key. MySQL and MariaDB only. The file must be a regular file of at most 16 KiB (bytes, checked before reading); one that isn't, can't be read, isn't a PEM public key, isn't RSA or holds a private key is a problem naming the key (`invalid_database_config`). |
| `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` | `true`/`1`, `false`/`0`, empty (default: off) | Lets mysql2 ask the server for its key over a connection without TLS. Anything else is a problem (a typo never reads as yes). Meant for a server on this machine (a local Docker database) or a network you trust. |

- **Order of fixes:** verified TLS first (`DB_SSLMODE=verify-full`, with `DB_SSL_CA` for a private
  CA; the certificate must name the host), the pinned key second, retrieval last. `require` also
  signs in but doesn't check the certificate, so it only protects against passive listeners.
- The same values apply to the version probe, the migration connection (`DB_MIGRATION_*`) and the
  server-cancel connection, which use the same pool options.
- **MySQL/MariaDB URL parameters are an allowlist:** mysql2 applies every URL parameter as a
  connection option, so a MySQL URL may carry only `connectTimeout`, `socketPath` and the TLS
  mode; every other parameter (including the two above and any option a later mysql2 adds) is a
  problem naming it. PostgreSQL URLs are unchanged.
- `node strut security:check` **fails** for plaintext to another machine while public key
  retrieval is on, in every environment and even with `DB_UNSAFE_NO_TLS=true`.
- `DB_SSL_CA` follows the same file rules (regular file, checked before reading) with a 1 MiB
  limit, enough for a provider's CA bundle.

### Error

The CLI database commands report the sign-in failure with a new stable code,
**`database_public_key_required`** (exit 5, like `database_login_failed`), whose hint names the
fixes in the order above with the exact keys (with the connection's prefix):
`DB_SSLMODE=verify-full`, `DB_SERVER_PUBLIC_KEY=<file>`, `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true`, and
notes what `require` does and doesn't protect. Only the driver's code is shown, never its text, a
password or the key. `--json` `data`: `{ code, engine, where, user, keys }`. A refused login
(`database_login_failed`) while a key is pinned gets a hint that also says to check that the key
still matches the server.

### Compatibility

Additive keys, off by default. Apps on MySQL 8 without TLS that resolved mysql2 3.26+ already
failed to sign in on a cold server cache; they now get a clear error and three fixes. Follow-up in
the skeleton and installer: write both keys into `.env` / `.env.example` (#132), and decide
whether the local Docker setup uses the opt-in (a server on this machine) or TLS. A MySQL URL with
other query parameters must drop them (the framework already pins the character set and time zone).

### Alternatives

- **Turn retrieval on for loopback hosts automatically:** rejected for now; the framework stays
  fail-closed and the opt-in is one line. Can be revisited for the installer's local defaults.
- **Require TLS for MySQL:** too strict for local development, where the server is on this machine.
