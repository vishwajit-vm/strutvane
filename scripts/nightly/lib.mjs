// Pure helpers of the ecosystem nightly (scripts/nightly/driver.mjs): no process, file or network
// access here, so every rule the nightly applies is unit-tested (scripts/nightly/lib.test.mjs).
//
// Why a nightly at all: production-readiness gate R6 (docs/19) asks that every published package
// installs together with every other one, in any order, that re-installing changes nothing, and
// that the app the installer builds still works. Each package's own CI can't see that: it never
// installs its siblings. This job does, every night, from public npm only.

/** The scope every first-party package is published under. */
export const SCOPE = '@strutvane/'

/** A valid first-party package name (what `node strut add` accepts after the scope). */
const SCOPED_NAME = /^@strutvane\/[a-z0-9][a-z0-9-]{0,63}$/

/**
 * Scoped packages that are never installed with `node strut add`, and why. Everything else in the
 * scope is judged by its own manifest (see {@link classifyPackage}), never by a hard-coded list of
 * add-ons, so a new add-on is tested the night after it is published.
 */
export const NOT_ADD_ONS = new Map([
  ['@strutvane/framework', 'the framework itself (every app has it)'],
  ['@strutvane/auth', 'part of every full app (the installer adds it)'],
  ['@strutvane/ui', 'part of every full app (the installer adds it)'],
  // Absorbed into the framework (ECOSYSTEM.md §2); their npm names are being deprecated.
  ['@strutvane/contracts', 'absorbed into @strutvane/framework'],
  ['@strutvane/core', 'absorbed into @strutvane/framework'],
  ['@strutvane/cli', 'absorbed into @strutvane/framework'],
  ['@strutvane/devkit', 'absorbed into @strutvane/framework'],
])

/**
 * The scoped package names in a search answer, sorted and without duplicates. Accepts both the
 * registry's `/-/v1/search` shape (`{ objects: [{ package: { name } }] }`) and `npm search --json`
 * (`[{ name }]`). Anything that is not a valid `@strutvane/` name is dropped: registry text is
 * untrusted and ends up on a command line.
 *
 * @example
 * parseSearch('{"objects":[{"package":{"name":"@strutvane/charts"}},{"package":{"name":"left-pad"}}]}')
 * // ['@strutvane/charts']
 */
export function parseSearch(json) {
  const parsed = JSON.parse(json)
  const items = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.objects)
      ? parsed.objects.map((object) => object?.package)
      : undefined
  if (items === undefined) throw new Error('The npm search answer has neither a list nor objects[]')
  const names = new Set()
  for (const item of items) {
    const name = item?.name
    if (typeof name === 'string' && SCOPED_NAME.test(name)) names.add(name)
  }
  return [...names].sort()
}

// ── Version ranges ─────────────────────────────────────────────────────────────────────────────
// A small subset of npm semver: enough for the peer ranges Strutvane publishes (^0.5.0,
// ^0.4.0 || ^0.5.0, >=24.3). Anything it does not understand answers `undefined` ("unknown"), and
// the caller then lets `node strut add` decide instead of guessing.

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
const PARTIAL = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?$/

/** `[major, minor, patch]` of a full version, or `undefined`. Prereleases are not compared. */
export function parseVersion(version) {
  const match = VERSION.exec(String(version).trim())
  if (match === null || match[4] !== undefined) return undefined
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
const isWild = (part) => part === undefined || /^[xX*]$/.test(part)

/** One comparator (`^0.5`, `>=1.2.3`, `0.5.x`) as a test on a parsed version, or `undefined`. */
function comparator(token) {
  if (token === '*' || token === '' || /^[xX]$/.test(token)) return () => true
  const op = /^(\^|~|>=|<=|>|<|=)?(.*)$/.exec(token)
  const operator = op?.[1] ?? ''
  const match = PARTIAL.exec(op?.[2] ?? '')
  if (match === null || match[4] !== undefined) return undefined
  const [, a, b, c] = match
  if (isWild(a)) return () => true
  const major = Number(a)
  const minor = isWild(b) ? undefined : Number(b)
  const patch = minor === undefined || isWild(c) ? undefined : Number(c)
  const low = [major, minor ?? 0, patch ?? 0]
  const within = (lo, hi) => (v) => compare(v, lo) >= 0 && compare(v, hi) < 0
  switch (operator) {
    case '^':
      if (major > 0 || minor === undefined) return within(low, [major + 1, 0, 0])
      if (minor > 0 || patch === undefined) return within(low, [0, minor + 1, 0])
      return within(low, [0, 0, patch + 1])
    case '~':
      return minor === undefined ? within(low, [major + 1, 0, 0]) : within(low, [major, minor + 1, 0])
    case '>=':
      return (v) => compare(v, low) >= 0
    case '>':
      // `>1.2` means "above every 1.2.x".
      if (minor === undefined) return (v) => v[0] > major
      if (patch === undefined) return (v) => compare(v, [major, minor + 1, 0]) >= 0
      return (v) => compare(v, low) > 0
    case '<':
      return (v) => compare(v, low) < 0
    case '<=':
      if (minor === undefined) return (v) => v[0] <= major
      if (patch === undefined) return (v) => compare(v, [major, minor + 1, 0]) < 0
      return (v) => compare(v, low) <= 0
    default:
      // A bare version: exact when complete, a range when partial (`0.5` = `0.5.x`).
      if (minor === undefined) return within(low, [major + 1, 0, 0])
      if (patch === undefined) return within(low, [major, minor + 1, 0])
      return (v) => compare(v, low) === 0
  }
}

/**
 * Whether `version` is inside `range`: `true`, `false`, or `undefined` when either one uses syntax
 * this subset does not know (hyphen ranges, prereleases).
 *
 * @example
 * satisfies('0.5.9', '^0.4.0 || ^0.5.0') // true
 * satisfies('0.6.0', '^0.5.8')           // false
 * satisfies('1.0.0', '1.0.0 - 2.0.0')    // undefined
 */
export function satisfies(version, range) {
  const parsed = parseVersion(version)
  if (parsed === undefined || typeof range !== 'string') return undefined
  let unknown = false
  for (const set of range.split('||')) {
    const tokens = set.trim().split(/\s+/).filter(Boolean)
    if (tokens.includes('-')) {
      unknown = true
      continue
    }
    const tests = tokens.map(comparator)
    if (tests.some((test) => test === undefined)) {
      unknown = true
      continue
    }
    if (tests.every((test) => test(parsed))) return true
  }
  return unknown ? undefined : false
}

// ── The add-on plan ────────────────────────────────────────────────────────────────────────────

/**
 * What the nightly does with one published package, judged only from its `latest` manifest:
 * - `install`: a released add-on with an installer whose framework range includes the app's;
 * - `skip`: not an add-on (framework, auth, ui, designs), a placeholder, or deprecated;
 * - `incompatible`: a released add-on whose `peerDependencies` or `strutvane.compat` excludes the
 *   framework the installer gave the app. That is an R6 failure: an app can't have both.
 *
 * @example
 * classifyPackage({ name: '@strutvane/charts', version: '0.1.3',
 *   peerDependencies: { '@strutvane/framework': '^0.5.0' }, strutvane: { installer: './dist/installer.js' } }, '0.5.9')
 * // { name: '@strutvane/charts', id: 'charts', version: '0.1.3', action: 'install', reason: '' }
 */
export function classifyPackage(manifest, frameworkVersion) {
  const name = String(manifest?.name ?? '')
  const version = String(manifest?.version ?? '')
  const id = name.startsWith(SCOPE) ? name.slice(SCOPE.length) : name
  const result = (action, reason) => ({ name, id, version, action, reason })
  if (!SCOPED_NAME.test(name)) return result('skip', 'not a valid @strutvane/ package name')
  const known = NOT_ADD_ONS.get(name)
  if (known !== undefined) return result('skip', known)
  if (version === '' || /^0\.0\.0(?:-|$)/.test(version))
    return result('skip', `not released yet (latest is ${version || 'missing'})`)
  if (manifest.deprecated !== undefined && manifest.deprecated !== false && manifest.deprecated !== '')
    return result('skip', 'deprecated')
  const strutvane = typeof manifest.strutvane === 'object' && manifest.strutvane !== null ? manifest.strutvane : {}
  if (strutvane.kind === 'design' || id.startsWith('design-'))
    return result('skip', 'a design (one per app, chosen with --design or node strut design:use)')
  if (typeof strutvane.installer !== 'string')
    return result('skip', 'no strutvane.installer, so node strut add has nothing to run')
  for (const [label, range] of [
    ['peerDependencies @strutvane/framework', manifest.peerDependencies?.['@strutvane/framework']],
    ['strutvane.compat', strutvane.compat],
  ]) {
    if (typeof range !== 'string') continue
    if (satisfies(frameworkVersion, range) === false)
      return result('incompatible', `${label} "${range}" excludes the app's framework ${frameworkVersion}`)
  }
  return result('install', '')
}

/**
 * A 32-bit seed from any text (FNV-1a), so a run's install order can be reproduced from the seed
 * printed in its report.
 */
export function seedFrom(text) {
  let hash = 0x811c9dc5
  for (const char of String(text)) {
    hash ^= char.codePointAt(0) ?? 0
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/** A deterministic random number generator (mulberry32) in [0, 1). */
function mulberry32(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The items in an order fixed by `seed` (Fisher–Yates). R6 says "in any order": each night (and
 * each database) installs the add-ons in a different order, and the seed in the report replays it.
 *
 * @example
 * shuffled(['a', 'b', 'c'], 42) // always the same order for 42
 */
export function shuffled(items, seed) {
  const out = [...items]
  const random = mulberry32(seed)
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * The night's plan: every published package classified, the ones to install in seeded order.
 *
 * @example
 * planAddOns(manifests, '0.5.9', 'run-123-sqlite').install.map((entry) => entry.id)
 */
export function planAddOns(manifests, frameworkVersion, seedText) {
  const classified = manifests
    .map((manifest) => classifyPackage(manifest, frameworkVersion))
    .sort((a, b) => a.name.localeCompare(b.name))
  const seed = seedFrom(seedText)
  return {
    seed: String(seedText),
    frameworkVersion,
    install: shuffled(
      classified.filter((entry) => entry.action === 'install'),
      seed,
    ),
    incompatible: classified.filter((entry) => entry.action === 'incompatible'),
    skipped: classified.filter((entry) => entry.action === 'skip'),
  }
}

/** The `node strut add` arguments for one add-on: non-interactive, defaults accepted. */
export function addCommand(id) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new Error(`Refusing to add "${id}": not a package id`)
  return ['strut', 'add', id, '--yes']
}

// ── The installer command line ─────────────────────────────────────────────────────────────────

/** The databases the nightly runs, with the own-server defaults of the job's service containers. */
export const DATABASES = {
  sqlite: undefined,
  postgres: { host: '127.0.0.1', port: 5432, name: 'nightly', user: 'nightly' },
  mysql: { host: '127.0.0.1', port: 3306, name: 'nightly', user: 'nightly' },
}

/** An npm version or dist-tag for create-strutvane (`latest`, `0.5.7`, `next`). */
const INSTALLER_SPEC = /^(?:latest|next|canary|\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/

/**
 * The `npx` arguments that create the nightly app. Flags are the installer's real ones (checked
 * against `create-strutvane --help` 0.5.7): no Docker, the job's own database server, a typed admin
 * password read from STRUT_ADMIN_PASSWORD (never a flag: flags end up in logs), no add-ons yet
 * (they are added one by one afterwards, so a failure names its package), UTC, and git on (the
 * re-install check diffs against the commit).
 *
 * @example
 * createArgs({ db: 'sqlite', installer: 'latest', adminEmail: 'nightly@example.test' })
 */
export function createArgs({ db, installer = 'latest', adminEmail, server }) {
  if (!Object.hasOwn(DATABASES, db)) throw new Error(`Unknown database "${db}": use ${Object.keys(DATABASES).join(', ')}`)
  if (!INSTALLER_SPEC.test(installer)) throw new Error(`"${installer}" is not a create-strutvane version or tag`)
  const args = [
    '--yes',
    `create-strutvane@${installer}`,
    'nightly-app',
    '--db',
    db,
    '--no-docker',
    '--admin-email',
    adminEmail,
    '--admin-password',
    'type',
    '--features',
    'none',
    '--timezone',
    'UTC',
    '--git',
    '--no-dev',
    '--yes',
  ]
  const own = db === 'sqlite' ? undefined : { ...DATABASES[db], ...server }
  if (own !== undefined) {
    args.push('--db-host', own.host, '--db-port', String(own.port), '--db-name', own.name, '--db-user', own.user)
  }
  return args
}

// ── Generated resource ─────────────────────────────────────────────────────────────────────────

/**
 * Add a `title` column to a migration written by `node strut make:migration create_*_table`, so
 * the generated CRUD API has a field to create, read and update. Throws when the template changed
 * shape: the nightly must fail loudly then, not test an empty table.
 */
export function addTitleColumn(source) {
  const marker = /^(\s*)t\.id\(\)\s*$/m
  const match = marker.exec(source)
  if (match === null) throw new Error('The generated migration has no t.id() line to add a column after')
  return source.replace(marker, `${match[0]}\n${match[1]}t.string('title')`)
}

// ── Output parsing ─────────────────────────────────────────────────────────────────────────────

/**
 * The JSON object a `node strut <command> --json` run printed (anything before the first `{`, such
 * as an npm notice, is ignored). Throws when the command reported `ok: false`.
 */
export function parseCliJson(stdout) {
  const start = stdout.indexOf('{')
  if (start === -1) throw new Error('The command printed no JSON')
  const parsed = JSON.parse(stdout.slice(start))
  if (parsed?.ok !== true) throw new Error(`The command reported a failure: ${JSON.stringify(parsed).slice(0, 500)}`)
  return parsed
}

/** Paths a smoke request must never hit: they end the session or change who is signed in. */
const UNSAFE_PATH = /sign-?out|log-?out|impersonat|revoke|delete|destroy/i

/**
 * The GET routes to smoke-test from `node strut route:list --json` data: no path parameters, no
 * fallback, nothing that signs out. Every add-on's routes are in there, so a crash in any of them
 * (a 5xx) shows up without this script knowing the add-on.
 *
 * @example
 * smokeRoutes([{ method: 'GET|HEAD', uri: '/health.json', fallback: false }]) // ['/health.json']
 */
export function smokeRoutes(routes) {
  const paths = new Set()
  for (const route of routes ?? []) {
    const methods = String(route?.method ?? '').split('|')
    const uri = String(route?.uri ?? '')
    if (!methods.includes('GET') || route?.fallback === true) continue
    if (!uri.startsWith('/') || uri.includes('{') || uri.includes('*') || UNSAFE_PATH.test(uri)) continue
    paths.add(uri)
  }
  return [...paths].sort()
}

/** The index route of a generated resource (`widgets.index`), or the conventional path. */
export function resourcePath(routes, table) {
  const route = (routes ?? []).find((candidate) => candidate?.name === `${table}.index`)
  return typeof route?.uri === 'string' ? route.uri : `/api/${table}`
}

/**
 * The `@strutvane/*` and other direct dependencies from `npm ls --depth=0 --json`, as
 * `{ name: version }`, plus npm's own problem lines (peer conflicts, missing packages).
 */
export function installedVersions(json) {
  const parsed = JSON.parse(json)
  const versions = {}
  for (const [name, info] of Object.entries(parsed?.dependencies ?? {})) {
    versions[name] = typeof info?.version === 'string' ? info.version : 'missing'
  }
  return { versions, problems: Array.isArray(parsed?.problems) ? parsed.problems.map(String) : [] }
}

/**
 * A function that replaces every secret in a text with `***`. GitHub masks registered secrets in
 * its own log, but our log files are uploaded as artifacts, so they are redacted before writing.
 */
export function redactor(secrets) {
  const values = secrets.filter((secret) => typeof secret === 'string' && secret.length >= 4)
  return (text) => values.reduce((out, secret) => out.split(secret).join('***'), String(text))
}

// ── HTTP checks ────────────────────────────────────────────────────────────────────────────────

/**
 * A minimal cookie jar for one origin: enough for the session cookie and the XSRF-TOKEN cookie the
 * framework's CSRF check compares with the `x-xsrf-token` header.
 */
export class CookieJar {
  #cookies = new Map()

  /** Store the Set-Cookie headers of a response (an expired or empty cookie is removed). */
  update(headers) {
    const lines = typeof headers?.getSetCookie === 'function' ? headers.getSetCookie() : []
    for (const line of lines) {
      const [pair, ...attributes] = line.split(';')
      const at = pair.indexOf('=')
      if (at <= 0) continue
      const name = pair.slice(0, at).trim()
      const value = pair.slice(at + 1).trim()
      const expired = attributes.some((attribute) => /^\s*max-age\s*=\s*(0|-\d+)\s*$/i.test(attribute))
      if (value === '' || expired) this.#cookies.delete(name)
      else this.#cookies.set(name, value)
    }
  }

  /** One cookie's value, or `undefined`. */
  get(name) {
    return this.#cookies.get(name)
  }

  /** The Cookie request header, or `undefined` when the jar is empty. */
  header() {
    if (this.#cookies.size === 0) return undefined
    return [...this.#cookies].map(([name, value]) => `${name}=${value}`).join('; ')
  }
}

/**
 * An HTTP client for the checks: JSON in and out, the Origin header the CSRF check wants, cookies
 * kept, and a polite retry when the app's rate limiter answers 429.
 */
export function createClient({ baseUrl, fetch, sleep, timeoutMs = 15_000 }) {
  const jar = new CookieJar()
  async function send(method, path, { body, csrf = false, session = true, readBody = true } = {}) {
    const headers = { accept: 'application/json', origin: baseUrl }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const cookie = session ? jar.header() : undefined
    if (cookie !== undefined) headers.cookie = cookie
    const token = jar.get('XSRF-TOKEN')
    if (csrf && token !== undefined) headers['x-xsrf-token'] = token
    for (let attempt = 0; ; attempt += 1) {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (session) jar.update(response.headers)
      if (response.status === 429 && attempt < 2) {
        await response.body?.cancel()
        const wait = Math.min(Number(response.headers.get('retry-after')) || 5, 30)
        await sleep(wait * 1000)
        continue
      }
      let json
      if (readBody) {
        const text = await response.text()
        try {
          json = text === '' ? undefined : JSON.parse(text)
        } catch {
          json = undefined
        }
      } else {
        // Smoke requests only need the status; a streaming endpoint (log tail) never ends.
        await response.body?.cancel()
      }
      return { status: response.status, json }
    }
  }
  return { send, jar }
}

/**
 * Run the night's HTTP checks against a booted app and return one result per check. Never throws
 * for an HTTP answer: a wrong status is a failed result, so the report lists every problem at once.
 *
 * What is checked, and why:
 * 1. `/up` and `/api/health` answer: the app booted with every add-on installed.
 * 2. A protected resource refuses a signed-out request (deny by default) and a wrong password is
 *    refused.
 * 3. The admin signs in through the API with the password the job generated, and `/api/auth/user`
 *    shows the admin role.
 * 4. The generated CRUD API works end to end: list (seeded rows), CSRF refusal, create, show,
 *    update, delete, and 404 afterwards.
 * 5. Every GET route without parameters (framework, auth and every add-on) answers below 500.
 */
export async function runChecks({ baseUrl, email, password, resource, smoke = [], fetch, sleep }) {
  const client = createClient({ baseUrl, fetch, sleep })
  const results = []
  async function check(name, method, path, expected, options = {}, verify) {
    let status = 0
    let detail = ''
    let json
    try {
      ;({ status, json } = await client.send(method, path, options))
      if (!expected(status)) detail = `unexpected status ${status}`
      else if (verify !== undefined) detail = verify(json) ?? ''
    } catch (error) {
      detail = error instanceof Error ? error.message : String(error)
    }
    results.push({ name, method, path, status, ok: detail === '', detail })
    return detail === '' ? json : undefined
  }
  const is = (...codes) => (status) => codes.includes(status)

  await check('liveness', 'GET', '/up', is(200), { session: false })
  await check('api health', 'GET', '/api/health', is(200), { session: false }, (json) =>
    json?.status === 'ok' ? undefined : 'body is not {"status":"ok"}',
  )
  await check('resource refuses a signed-out request', 'GET', resource, is(401, 403), { session: false })
  await check('wrong password is refused', 'POST', '/api/auth/sign-in', is(401, 422), {
    body: { email, password: `${password}-wrong` },
    session: false,
  })
  await check('admin signs in', 'POST', '/api/auth/sign-in', is(200), { body: { email, password } })
  await check('current user is the admin', 'GET', '/api/auth/user', is(200), {}, (json) =>
    json?.user?.email !== email
      ? 'the signed-in user is not the admin'
      : Array.isArray(json?.roles) && json.roles.includes('admin')
        ? undefined
        : 'the admin role is missing',
  )
  await check('resource list (seeded rows)', 'GET', resource, is(200), {}, (json) =>
    Array.isArray(json?.data) && json.data.length > 0 ? undefined : 'no rows (the seeder did not run?)',
  )
  await check('create without CSRF token is refused', 'POST', resource, is(419), { body: { title: 'no token' } })
  const created = await check('create', 'POST', resource, is(201), { body: { title: 'nightly' }, csrf: true }, (json) =>
    json?.data?.id === undefined ? 'no id in the answer' : undefined,
  )
  const id = created?.data?.id
  if (id === undefined) {
    results.push({ name: 'show / update / delete', method: '-', path: resource, status: 0, ok: false, detail: 'skipped: create failed' })
  } else {
    const item = `${resource}/${encodeURIComponent(String(id))}`
    await check('show', 'GET', item, is(200), {}, (json) => (json?.data?.title === 'nightly' ? undefined : 'title differs'))
    await check('update', 'PATCH', item, is(200), { body: { title: 'renamed' }, csrf: true }, (json) =>
      json?.data?.title === 'renamed' ? undefined : 'title not updated',
    )
    await check('delete', 'DELETE', item, is(200, 204), { csrf: true })
    await check('deleted row is gone', 'GET', item, is(404))
  }
  const below500 = (status) => status > 0 && status < 500
  for (const path of smoke) {
    await check(`smoke ${path}`, 'GET', path, below500, { readBody: false })
  }
  return results
}

// ── Report ─────────────────────────────────────────────────────────────────────────────────────

const cell = (text) => String(text ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ')

/**
 * The Markdown report for the job summary and the artifact: verdict first, then each phase.
 * `report` holds what each phase wrote (missing phases count as failed: they never ran).
 */
export function renderSummary(report, { allowIncompatible = false } = {}) {
  const { db, plan, addons, checks, reinstall, versions, phases = {} } = report
  const problems = verdictProblems(report, { allowIncompatible })
  const lines = [`## Ecosystem nightly: ${db}`, '']
  lines.push(problems.length === 0 ? '**Passed.**' : `**Failed** (${problems.length}):`, '')
  for (const problem of problems) lines.push(`- ${cell(problem)}`)
  if (problems.length > 0) lines.push('')
  if (versions !== undefined) {
    lines.push(`Installer: create-strutvane ${cell(versions.installer)}; framework ${cell(versions.versions?.['@strutvane/framework'])}.`, '')
  }
  if (plan !== undefined) {
    lines.push(`Install order seed: \`${cell(plan.seed)}\` (replay with \`--seed\`).`, '')
    lines.push('| Add-on | Version | Result |', '|---|---|---|')
    const added = new Map((addons?.results ?? []).map((result) => [result.id, result]))
    for (const entry of plan.install) {
      const result = added.get(entry.id)
      lines.push(`| ${cell(entry.id)} | ${cell(entry.version)} | ${result === undefined ? 'not run' : result.ok ? `added (${Math.round(result.ms / 1000)} s)` : `**failed** (exit ${result.code})`} |`)
    }
    for (const entry of plan.incompatible) lines.push(`| ${cell(entry.id)} | ${cell(entry.version)} | **incompatible**: ${cell(entry.reason)} |`)
    lines.push('', `Not installed on purpose: ${plan.skipped.map((entry) => `${entry.id} (${entry.reason})`).join('; ') || 'none'}.`, '')
  }
  if (checks !== undefined) {
    lines.push('| Check | Request | Status | Result |', '|---|---|---|---|')
    for (const result of checks.results ?? []) {
      lines.push(`| ${cell(result.name)} | ${cell(result.method)} ${cell(result.path)} | ${result.status} | ${result.ok ? 'ok' : `**${cell(result.detail)}**`} |`)
    }
    lines.push('')
  }
  if (reinstall !== undefined) {
    lines.push(reinstall.ok ? 'Re-install: every installer ran again and changed nothing.' : `Re-install changed: ${cell(reinstall.changed.join(', '))}.`, '')
  }
  const ran = Object.entries(phases).map(([name, outcome]) => `${name} ${outcome}`)
  if (ran.length > 0) lines.push(`Phases: ${ran.join(', ')}.`, '')
  return lines.join('\n')
}

/** Every reason the night failed, in plain sentences (empty = passed). */
export function verdictProblems(report, { allowIncompatible = false } = {}) {
  const problems = []
  const { plan, addons, checks, reinstall, versions, phases = {} } = report
  for (const [name, outcome] of Object.entries(phases)) {
    if (outcome !== 'ok') problems.push(`phase ${name}: ${outcome}`)
  }
  for (const required of ['create', 'plan', 'addons', 'resource', 'prepare', 'check', 'reinstall', 'versions']) {
    if (phases[required] === undefined) problems.push(`phase ${required} did not run`)
  }
  if (plan !== undefined && !allowIncompatible) {
    for (const entry of plan.incompatible) problems.push(`${entry.id} ${entry.version} is incompatible: ${entry.reason}`)
  }
  for (const result of addons?.results ?? []) {
    if (!result.ok) problems.push(`node strut add ${result.id} failed (exit ${result.code})`)
  }
  for (const result of checks?.results ?? []) {
    if (!result.ok) problems.push(`check "${result.name}" (${result.method} ${result.path}): ${result.detail}`)
  }
  if (reinstall !== undefined && !reinstall.ok) problems.push(`re-install changed files: ${reinstall.changed.join(', ')}`)
  for (const problem of versions?.problems ?? []) problems.push(`npm ls: ${problem}`)
  return [...new Set(problems)]
}
