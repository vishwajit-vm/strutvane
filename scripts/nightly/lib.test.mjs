// Unit tests for the pure parts of the ecosystem nightly. Run: node --test "scripts/nightly/*.test.mjs"
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { config } from './driver.mjs'
import {
  addCommand,
  addTitleColumn,
  classifyPackage,
  CookieJar,
  createArgs,
  envValue,
  INSTALLER_DB,
  installedVersions,
  parseCliJson,
  parseSearch,
  planAddOns,
  problemNote,
  redactor,
  renderSummary,
  resourcePath,
  runChecks,
  runTeamChecks,
  satisfies,
  seedFrom,
  shuffled,
  smokeRoutes,
  TEAM_OWNERS,
  teamPolicyArgs,
  teamSetupCommands,
  verdictProblems,
} from './lib.mjs'

const addOn = (name, version, extra = {}) => ({
  name,
  version,
  peerDependencies: { '@strutvane/framework': '^0.4.0 || ^0.5.0' },
  strutvane: { installer: './dist/installer.js', compat: '^0.4.0 || ^0.5.0' },
  ...extra,
})

describe('parseSearch', () => {
  test('reads the registry search shape, keeps only valid @strutvane/ names, sorted and unique', () => {
    const json = JSON.stringify({
      objects: [
        { package: { name: '@strutvane/search' } },
        { package: { name: 'create-strutvane' } },
        { package: { name: '@strutvane/charts' } },
        { package: { name: '@strutvane/charts' } },
        { package: { name: '@strutvane/../evil' } },
        { package: { name: '@strutvane/Upper' } },
        { package: {} },
        null,
      ],
    })
    assert.deepEqual(parseSearch(json), ['@strutvane/charts', '@strutvane/search'])
  })
  test('reads the npm search --json shape', () => {
    assert.deepEqual(parseSearch('[{"name":"@strutvane/tags"},{"name":"strutvane"}]'), ['@strutvane/tags'])
  })
  test('an answer of another shape is an error, never an empty catalogue', () => {
    assert.throws(() => parseSearch('{"error":"rate limited"}'), /neither a list nor objects/)
    assert.throws(() => parseSearch('not json'))
  })
})

describe('satisfies', () => {
  const cases = [
    ['0.5.9', '^0.5.0', true],
    ['0.6.0', '^0.5.0', false],
    ['0.5.9', '^0.4.0 || ^0.5.0', true],
    ['0.4.2', '^0.5.8', false],
    ['0.5.8', '^0.5.8', true],
    ['0.5.9', '^0.5', true],
    ['0.0.4', '^0.0.3', false],
    ['0.0.3', '^0.0.3', true],
    ['1.9.0', '^1.2.3', true],
    ['2.0.0', '^1.2.3', false],
    ['0.5.3', '~0.5.1', true],
    ['0.6.0', '~0.5.1', false],
    ['24.3.0', '>=24.3', true],
    ['24.2.9', '>=24.3', false],
    ['0.5.9', '>=0.5.0 <0.6.0', true],
    ['0.6.0', '>=0.5.0 <0.6.0', false],
    ['0.5.9', '0.5.x', true],
    ['0.5.9', '0.5.9', true],
    ['0.5.9', '0.5.8', false],
    ['0.5.9', '*', true],
    ['0.5.9', '>0.5', false],
    ['0.6.0', '>0.5', true],
    ['0.5.9', '<=0.5', true],
  ]
  for (const [version, range, expected] of cases) {
    test(`${version} in "${range}" is ${expected}`, () => assert.equal(satisfies(version, range), expected))
  }
  test('syntax outside the subset is unknown, not a guess', () => {
    assert.equal(satisfies('1.0.0', '1.0.0 - 2.0.0'), undefined)
    assert.equal(satisfies('1.0.0-beta.1', '^1.0.0'), undefined)
    assert.equal(satisfies('1.0.0', '^1.0.0-beta'), undefined)
    assert.equal(satisfies('1.0.0', undefined), undefined)
  })
  test('one known set that matches wins over an unknown one', () => {
    assert.equal(satisfies('0.5.9', '1.0.0 - 2.0.0 || ^0.5.0'), true)
    assert.equal(satisfies('0.4.0', '1.0.0 - 2.0.0 || ^0.5.0'), undefined)
  })
})

describe('classifyPackage', () => {
  test('a released add-on with an installer and a matching range is installed', () => {
    assert.deepEqual(classifyPackage(addOn('@strutvane/charts', '0.1.3'), '0.5.9'), {
      name: '@strutvane/charts',
      id: 'charts',
      version: '0.1.3',
      action: 'install',
      reason: '',
    })
  })
  test('core packages, placeholders, deprecated packages, designs and packages without installer are skipped', () => {
    const skip = (manifest) => classifyPackage(manifest, '0.5.9')
    assert.match(skip(addOn('@strutvane/framework', '0.5.9')).reason, /framework itself/)
    assert.match(skip(addOn('@strutvane/auth', '0.5.8')).reason, /every full app/)
    assert.match(skip(addOn('@strutvane/core', '0.1.0')).reason, /absorbed/)
    assert.match(skip(addOn('@strutvane/files', '0.0.0-reserved.0')).reason, /not released/)
    assert.match(skip(addOn('@strutvane/old', '0.2.0', { deprecated: 'use x' })).reason, /deprecated/)
    assert.match(skip(addOn('@strutvane/design-strata', '0.5.0', { strutvane: { kind: 'design' } })).reason, /design/)
    assert.match(skip(addOn('@strutvane/design-vivid', '0.5.0', { strutvane: {} })).reason, /design/)
    assert.match(skip(addOn('@strutvane/thing', '0.1.0', { strutvane: {} })).reason, /no strutvane.installer/)
    assert.match(skip({ name: 'left-pad', version: '1.0.0' }).reason, /not a valid/)
    for (const manifest of [addOn('@strutvane/files', '0.0.0-reserved.0'), addOn('@strutvane/thing', '0.1.0', { strutvane: {} })]) {
      assert.equal(skip(manifest).action, 'skip')
    }
  })
  test('a framework range that excludes the app is incompatible (an R6 failure), from peers or compat', () => {
    const peer = classifyPackage(addOn('@strutvane/pdf', '0.1.1', { peerDependencies: { '@strutvane/framework': '^0.5.8' } }), '0.5.7')
    assert.equal(peer.action, 'incompatible')
    assert.match(peer.reason, /peerDependencies @strutvane\/framework "\^0.5.8" excludes the app's framework 0.5.7/)
    const compat = classifyPackage(addOn('@strutvane/x', '0.1.0', { strutvane: { installer: 'i.js', compat: '^0.6.0' } }), '0.5.9')
    assert.equal(compat.action, 'incompatible')
    assert.match(compat.reason, /strutvane.compat/)
  })
  test('an unknown range syntax lets node strut add decide', () => {
    const odd = classifyPackage(addOn('@strutvane/x', '0.1.0', { peerDependencies: { '@strutvane/framework': '0.1.0 - 1.0.0' } }), '0.5.9')
    assert.equal(odd.action, 'install')
  })
})

describe('shuffled / seedFrom / planAddOns', () => {
  const items = Array.from({ length: 20 }, (_, i) => `p${i}`)
  test('the same seed gives the same order; a different seed a different one; nothing lost', () => {
    assert.deepEqual(shuffled(items, 7), shuffled(items, 7))
    assert.notDeepEqual(shuffled(items, 7), shuffled(items, 8))
    assert.deepEqual([...shuffled(items, 7)].sort(), [...items].sort())
    assert.deepEqual(items[0], 'p0', 'the input is not changed')
  })
  test('seedFrom is a stable 32-bit number', () => {
    assert.equal(seedFrom('123-sqlite'), seedFrom('123-sqlite'))
    assert.notEqual(seedFrom('123-sqlite'), seedFrom('123-mysql'))
    assert.ok(Number.isInteger(seedFrom('x')) && seedFrom('x') >= 0 && seedFrom('x') < 2 ** 32)
  })
  test('the plan sorts every package into install, incompatible or skipped, and records the seed', () => {
    const plan = planAddOns(
      [
        addOn('@strutvane/charts', '0.1.3'),
        addOn('@strutvane/tags', '0.1.1'),
        addOn('@strutvane/pdf', '0.1.1', { peerDependencies: { '@strutvane/framework': '^0.6.0' } }),
        addOn('@strutvane/ui', '0.5.2'),
      ],
      '0.5.9',
      'run-1-sqlite',
    )
    assert.equal(plan.seed, 'run-1-sqlite')
    assert.equal(plan.frameworkVersion, '0.5.9')
    assert.deepEqual(plan.install.map((e) => e.id).sort(), ['charts', 'tags'])
    assert.deepEqual(plan.incompatible.map((e) => e.id), ['pdf'])
    assert.deepEqual(plan.skipped.map((e) => e.id), ['ui'])
  })
})

describe('command lines', () => {
  test('addCommand is non-interactive and refuses anything but a package id', () => {
    assert.deepEqual(addCommand('log-viewer'), ['strut', 'add', 'log-viewer', '--yes'])
    for (const bad of ['', '../x', '--force', 'a b', 'Charts', '@strutvane/charts']) assert.throws(() => addCommand(bad))
  })
  test('createArgs for SQLite: no Docker, typed password from the environment, no add-ons, git on', () => {
    const args = createArgs({ db: 'sqlite', adminEmail: 'a@example.test' })
    assert.equal(args[1], 'create-strutvane@latest')
    for (const flag of ['--no-docker', '--git', '--no-dev', '--yes']) assert.ok(args.includes(flag), flag)
    assert.deepEqual(args.slice(args.indexOf('--admin-password'), args.indexOf('--admin-password') + 2), ['--admin-password', 'type'])
    assert.deepEqual(args.slice(args.indexOf('--features'), args.indexOf('--features') + 2), ['--features', 'none'])
    assert.ok(!args.includes('--db-host'))
    assert.ok(!args.some((arg) => /password=|secret/i.test(arg)), 'no secret ever goes on the command line')
  })
  test('createArgs for PostgreSQL and MySQL points at the job service (own-server flags)', () => {
    const pg = createArgs({ db: 'postgres', adminEmail: 'a@example.test' })
    assert.deepEqual(pg.slice(pg.indexOf('--db-host')), ['--db-host', '127.0.0.1', '--db-port', '5432', '--db-name', 'nightly', '--db-user', 'nightly'])
    const my = createArgs({ db: 'mysql', installer: '0.5.7', adminEmail: 'a@example.test', server: { port: 3307 } })
    assert.equal(my[1], 'create-strutvane@0.5.7')
    assert.equal(my[my.indexOf('--db-port') + 1], '3307')
  })
  test('createArgs for MariaDB is the installer\'s mysql choice on the job\'s MariaDB service', () => {
    const maria = createArgs({ db: 'mariadb', adminEmail: 'a@example.test' })
    assert.deepEqual(maria.slice(maria.indexOf('--db'), maria.indexOf('--db') + 2), ['--db', 'mysql'])
    assert.equal(maria[maria.indexOf('--db-port') + 1], '3306')
    assert.deepEqual(Object.keys(INSTALLER_DB).sort(), ['mariadb', 'mysql', 'postgres', 'sqlite'])
    assert.ok(Object.values(INSTALLER_DB).every((value) => ['mysql', 'postgres', 'sqlite'].includes(value)), 'only real installer choices')
  })
  test('createArgs with teams adds --teams and the switcher resolver; without, no teams flag at all', () => {
    const teams = createArgs({ db: 'postgres', adminEmail: 'a@example.test', teams: true })
    assert.deepEqual(teams.slice(teams.indexOf('--teams'), teams.indexOf('--teams') + 3), ['--teams', '--tenant', 'switcher'])
    const plain = createArgs({ db: 'postgres', adminEmail: 'a@example.test' })
    assert.ok(!plain.includes('--teams') && !plain.includes('--tenant'))
  })
  test('createArgs refuses an unknown database or a suspicious installer spec', () => {
    assert.throws(() => createArgs({ db: 'oracle', adminEmail: 'a@example.test' }), /Unknown database/)
    assert.throws(() => createArgs({ db: 'sqlite', installer: 'file:../x', adminEmail: 'a@example.test' }), /not a create-strutvane version/)
    assert.throws(() => createArgs({ db: 'sqlite', installer: 'latest --registry=x', adminEmail: 'a@example.test' }))
  })
  test('config reads the phase and defaults, and refuses unknown phases and databases', () => {
    const ctx = config(['plan', '--db', 'mysql', '--dir', 'work'], { GITHUB_RUN_ID: '42' })
    assert.equal(ctx.phase, 'plan')
    assert.equal(ctx.seed, '42-mysql')
    assert.equal(ctx.installer, 'latest')
    assert.equal(ctx.registry, 'https://registry.npmjs.org')
    assert.throws(() => config(['deploy'], {}), /Name a phase/)
    assert.throws(() => config(['plan', '--db', 'oracle'], {}), /--db must be/)
    assert.throws(() => config(['plan', '--dbb', 'x'], {}))
  })
  test('config reads mariadb and teams from flags or the environment', () => {
    assert.equal(config(['create', '--db', 'mariadb'], {}).db, 'mariadb')
    assert.equal(config(['check'], {}).teams, false)
    assert.equal(config(['check', '--teams'], {}).teams, true)
    assert.equal(config(['check'], { NIGHTLY_TEAMS: 'true' }).teams, true)
    assert.equal(config(['check'], { NIGHTLY_TEAMS: 'yes' }).teams, false)
  })
  test('envValue reads one key from a .env text: last assignment wins, quotes and export removed', () => {
    assert.equal(envValue('APP_NAME=x\nDB_CONNECTION=mysql\nDB_CONNECTION="mariadb"\n', 'DB_CONNECTION'), 'mariadb')
    assert.equal(envValue('export DB_CONNECTION=pgsql\r\n', 'DB_CONNECTION'), 'pgsql')
    assert.equal(envValue('# DB_CONNECTION=mysql\nXDB_CONNECTION=y', 'DB_CONNECTION'), undefined)
  })
  test('teamPolicyArgs gives the generated resource the framework team policy, and refuses odd names', () => {
    assert.deepEqual(teamPolicyArgs('widgets'), ['make:policy', 'Widget', '--template', 'team'])
    for (const bad of ['widget', 'Widgets', '../xs', 'a b s', '']) assert.throws(() => teamPolicyArgs(bad))
  })
  test('teamSetupCommands: two accounts, password from the environment only, then one team each', () => {
    const commands = teamSetupCommands(TEAM_OWNERS, 'NIGHTLY_ADMIN_PASSWORD')
    assert.deepEqual(commands.map((args) => args[0]), ['auth:user:create', 'auth:user:create', 'tenant:create', 'tenant:create'])
    assert.ok(commands.slice(0, 2).every((args) => args.includes('--verified') && args[args.indexOf('--password-env') + 1] === 'NIGHTLY_ADMIN_PASSWORD'))
    assert.deepEqual(commands[2], ['tenant:create', '--name', 'Nightly A', '--slug', 'nightly-a', '--owner', 'nightly-owner-a@example.test'])
    assert.throws(() => teamSetupCommands(TEAM_OWNERS, 'lower; rm'), /not an environment variable name/)
    assert.throws(() => teamSetupCommands([{ email: 'a@b.test', team: 'X', slug: '--force x' }], 'P'), /unexpected characters/)
  })
})

describe('addTitleColumn', () => {
  const generated = "    schema.create('widgets', (t) => {\n      t.id()\n      t.timestamps()\n    })\n"
  test('adds a title column right after t.id(), with the same indentation', () => {
    assert.equal(addTitleColumn(generated), "    schema.create('widgets', (t) => {\n      t.id()\n      t.string('title')\n      t.timestamps()\n    })\n")
  })
  test('a template without t.id() fails loudly', () => {
    assert.throws(() => addTitleColumn("schema.create('w', (t) => {})"), /no t.id\(\) line/)
  })
})

describe('output parsing', () => {
  test('parseCliJson skips text before the JSON and refuses ok: false', () => {
    assert.deepEqual(parseCliJson('npm notice x\n{"ok":true,"data":{"routes":[]}}').data, { routes: [] })
    assert.throws(() => parseCliJson('{"ok":false,"error":"boom"}'), /reported a failure/)
    assert.throws(() => parseCliJson('nothing'), /no JSON/)
  })
  const routes = [
    { method: 'GET', uri: '/api/widgets', name: 'widgets.index', fallback: false },
    { method: 'GET', uri: '/api/widgets/{widget}', name: 'widgets.show', fallback: false },
    { method: 'POST', uri: '/api/widgets', fallback: false },
    { method: 'GET|HEAD', uri: '/health.json', fallback: false },
    { method: 'GET', uri: '/api/auth/sign-out', fallback: false },
    { method: 'GET', uri: '/logout', fallback: false },
    { method: 'GET', uri: '/api/admin/impersonate/stop', fallback: false },
    { method: 'GET', uri: '/*', fallback: true },
    { method: 'GET', uri: '/health.json', fallback: false },
    { method: 'GET', uri: 'relative', fallback: false },
  ]
  test('smokeRoutes keeps parameterless GET routes and never one that signs out or impersonates', () => {
    assert.deepEqual(smokeRoutes(routes), ['/api/widgets', '/health.json'])
    assert.deepEqual(smokeRoutes(undefined), [])
  })
  test('resourcePath finds the generated index route, else the conventional path', () => {
    assert.equal(resourcePath(routes, 'widgets'), '/api/widgets')
    assert.equal(resourcePath([], 'widgets'), '/api/widgets')
    assert.equal(resourcePath([{ name: 'widgets.index', uri: '/api/v2/widgets' }], 'widgets'), '/api/v2/widgets')
  })
  test('installedVersions reads npm ls and keeps its problems', () => {
    const json = JSON.stringify({
      dependencies: { '@strutvane/framework': { version: '0.5.9' }, '@strutvane/pdf': { missing: true } },
      problems: ['invalid: @strutvane/pdf'],
    })
    assert.deepEqual(installedVersions(json), {
      versions: { '@strutvane/framework': '0.5.9', '@strutvane/pdf': 'missing' },
      problems: ['invalid: @strutvane/pdf'],
    })
  })
  test('redactor hides every secret, and ignores empty or tiny values', () => {
    const redact = redactor(['s3cret-value', '', undefined, 'ab'])
    assert.equal(redact('pw=s3cret-value and s3cret-value; ab'), 'pw=*** and ***; ab')
  })
})

describe('problemNote', () => {
  test('keeps only a catalog code and a short detail from a problem answer', () => {
    assert.equal(problemNote({ code: 'tenant_required', detail: 'Select a workspace  (tenant)\nfirst.' }), ' (tenant_required: Select a workspace (tenant) first.)')
    assert.equal(problemNote({ code: 'forbidden' }), ' (forbidden)')
    assert.equal(problemNote({ code: 'Not A Code', detail: 'x' }), '')
    assert.equal(problemNote(undefined), '')
    assert.equal(problemNote({ code: 'x'.repeat(65) }), '')
  })
})

describe('CookieJar', () => {
  test('keeps cookies from Set-Cookie, replaces and removes them', () => {
    const jar = new CookieJar()
    assert.equal(jar.header(), undefined)
    jar.update(new Headers([['set-cookie', 'sid=abc; Path=/; HttpOnly'], ['set-cookie', 'XSRF-TOKEN=t1; Path=/']]))
    assert.equal(jar.header(), 'sid=abc; XSRF-TOKEN=t1')
    jar.update(new Headers([['set-cookie', 'XSRF-TOKEN=t2'], ['set-cookie', 'sid=; Max-Age=0']]))
    assert.equal(jar.get('XSRF-TOKEN'), 't2')
    assert.equal(jar.get('sid'), undefined)
    jar.update(new Headers([['set-cookie', 'broken']]))
    assert.equal(jar.header(), 'XSRF-TOKEN=t2')
  })
})

// ── runChecks against a fake app ───────────────────────────────────────────────────────────────

const EMAIL = 'nightly-admin@example.test'
const PASSWORD = 'generated-in-the-job' // trufflehog:ignore (a test value, not a credential)
const json = (status, body, cookies = []) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: [['content-type', 'application/json'], ...cookies.map((cookie) => ['set-cookie', cookie])],
  })

/** A fake Strutvane app: the behaviour the real one showed on 2027-01-01 (create-strutvane 0.5.7). */
function fakeApp({ breaks = {} } = {}) {
  const rows = new Map([[1, { id: 1, title: 'seeded' }]])
  let nextId = 2
  const requests = []
  const fetch = async (url, init = {}) => {
    const { pathname } = new URL(url)
    const method = init.method ?? 'GET'
    const headers = init.headers ?? {}
    requests.push({ method, pathname, headers })
    const signedIn = String(headers.cookie ?? '').includes('session=ok')
    const csrfOk = headers['x-xsrf-token'] === 'tok'
    if (breaks[pathname] !== undefined) return breaks[pathname](method)
    if (pathname === '/up') return json(200, { status: 'ok' })
    if (pathname === '/api/health') return json(200, { status: 'ok' })
    if (pathname === '/api/auth/sign-in') {
      const body = JSON.parse(String(init.body))
      if (headers.origin !== 'http://app.test') return json(419, {})
      return body.email === EMAIL && body.password === PASSWORD
        ? json(200, { actor: { id: '1' } }, ['session=ok; Path=/; HttpOnly', 'XSRF-TOKEN=tok; Path=/'])
        : json(401, { code: 'invalid_credentials' })
    }
    if (!signedIn) return json(401, { code: 'unauthenticated' })
    if (pathname === '/api/auth/user') return json(200, { user: { email: EMAIL }, roles: ['admin'] })
    if (pathname === '/api/widgets') {
      if (method === 'GET') return json(200, { data: [...rows.values()] })
      if (!csrfOk) return json(419, { code: 'csrf_token_mismatch' })
      const row = { id: nextId++, title: JSON.parse(String(init.body)).title }
      rows.set(row.id, row)
      return json(201, { data: row })
    }
    const item = /^\/api\/widgets\/(\d+)$/.exec(pathname)
    if (item !== null) {
      const id = Number(item[1])
      if (!rows.has(id)) return json(404, { code: 'not_found' })
      if (method === 'GET') return json(200, { data: rows.get(id) })
      if (!csrfOk) return json(419, {})
      if (method === 'PATCH') {
        rows.set(id, { ...rows.get(id), ...JSON.parse(String(init.body)) })
        return json(200, { data: rows.get(id) })
      }
      if (method === 'DELETE') {
        rows.delete(id)
        return new Response(null, { status: 204 })
      }
    }
    if (pathname === '/health.json') return json(200, { status: 'ok' })
    return json(404, {})
  }
  return { fetch, requests }
}

const checks = (app, extra = {}) =>
  runChecks({
    baseUrl: 'http://app.test',
    email: EMAIL,
    password: PASSWORD,
    resource: '/api/widgets',
    smoke: ['/health.json', '/api/widgets'],
    fetch: app.fetch,
    sleep: async () => {},
    ...extra,
  })

describe('runChecks', () => {
  test('a healthy app passes every check, in the documented order', async () => {
    const results = await checks(fakeApp())
    assert.deepEqual(
      results.filter((result) => !result.ok),
      [],
    )
    assert.deepEqual(
      results.map((result) => result.name),
      [
        'liveness',
        'api health',
        'resource refuses a signed-out request',
        'wrong password is refused',
        'admin signs in',
        'current user is the admin',
        'resource list (seeded rows)',
        'create without CSRF token is refused',
        'create',
        'show',
        'update',
        'delete',
        'deleted row is gone',
        'smoke /health.json',
        'smoke /api/widgets',
      ],
    )
  })
  test('the signed-out and wrong-password requests send no session; writes send the CSRF token', async () => {
    const app = fakeApp()
    await checks(app)
    const signedOut = app.requests.filter((request) => request.headers.cookie === undefined).map((r) => r.pathname)
    assert.ok(signedOut.includes('/api/widgets'))
    const writes = app.requests.filter((r) => r.method !== 'GET' && r.pathname.startsWith('/api/widgets'))
    assert.equal(writes.filter((r) => r.headers['x-xsrf-token'] === undefined).length, 1, 'only the deliberate no-token create')
    assert.ok(app.requests.every((r) => r.headers.origin === 'http://app.test'))
  })
  test('a wrong password, an open resource or a crashing add-on route are each reported, not thrown', async () => {
    const results = await checks(
      fakeApp({
        breaks: {
          '/health.json': () => json(500, { code: 'boom' }),
          '/api/health': () => json(200, { status: 'degraded' }),
        },
      }),
      { password: 'not-the-password' },
    )
    const failed = Object.fromEntries(results.filter((r) => !r.ok).map((r) => [r.name, r.detail]))
    assert.equal(failed['admin signs in'], 'unexpected status 401 (invalid_credentials)')
    assert.equal(failed['smoke /health.json'], 'unexpected status 500')
    assert.match(failed['api health'], /status":"ok/)
    assert.equal(failed['show / update / delete'], 'skipped: create failed')
  })
  test('a network error becomes a failed result with its message', async () => {
    const results = await checks({
      fetch: async () => {
        throw new Error('connect ECONNREFUSED')
      },
    })
    assert.ok(results.every((result) => !result.ok))
    assert.equal(results[0].detail, 'connect ECONNREFUSED')
  })
  test('a 429 from the rate limiter is retried after Retry-After, at most twice', async () => {
    const app = fakeApp()
    let limited = 2
    const waits = []
    const results = await checks(
      {
        fetch: async (url, init) =>
          new URL(url).pathname === '/up' && limited-- > 0
            ? new Response(null, { status: 429, headers: { 'retry-after': '3' } })
            : app.fetch(url, init),
      },
      { sleep: async (ms) => waits.push(ms) },
    )
    assert.equal(results[0].ok, true)
    assert.deepEqual(waits, [3000, 3000])
  })
})

// ── runChecks / runTeamChecks against a fake teams app ─────────────────────────────────────────

/**
 * A fake teams app: the behaviour the real one showed on 2027-01-01 (create-strutvane 0.5.8, framework
 * 0.5.9): a platform admin with no team gets 403 tenant_required on the resource; owners switch to their
 * team; rows are scoped by the current team and another team's row answers 404. `leak` turns the scope off.
 */
function fakeTeamsApp({ leak = false } = {}) {
  const owners = new Map([
    ['nightly-owner-a@example.test', { team: 'ta', slug: 'nightly-a' }],
    ['nightly-owner-b@example.test', { team: 'tb', slug: 'nightly-b' }],
  ])
  const sessions = new Map()
  const rows = new Map()
  let nextId = 1
  const requests = []
  const fetch = async (url, init = {}) => {
    const { pathname } = new URL(url)
    const method = init.method ?? 'GET'
    const headers = init.headers ?? {}
    requests.push({ method, pathname, headers })
    const sid = /session=(\w+)/.exec(String(headers.cookie ?? ''))?.[1]
    const session = sid === undefined ? undefined : sessions.get(sid)
    if (method !== 'GET' && headers['x-xsrf-token'] !== 'tok' && pathname !== '/api/auth/sign-in') return json(419, { code: 'csrf_token_mismatch' })
    if (pathname === '/api/auth/sign-in') {
      const body = JSON.parse(String(init.body))
      if (body.password !== PASSWORD || !(owners.has(body.email) || body.email === EMAIL)) return json(401, { code: 'invalid_credentials' })
      const id = `s${sessions.size + 1}`
      sessions.set(id, { email: body.email, team: null })
      return json(200, {}, [`session=${id}; Path=/`, 'XSRF-TOKEN=tok; Path=/'])
    }
    if (session === undefined) return json(401, { code: 'unauthenticated' })
    if (pathname === '/api/auth/user') return json(200, { user: { email: session.email }, roles: session.email === EMAIL ? ['admin'] : [] })
    if (pathname === '/api/auth/teams') {
      const own = owners.get(session.email)
      return json(200, own === undefined ? [] : [{ id: own.team, slug: own.slug, role: 'owner' }])
    }
    const switching = /^\/api\/auth\/teams\/(\w+)\/switch$/.exec(pathname)
    if (switching !== null) {
      if (owners.get(session.email)?.team !== switching[1]) return json(403, { code: 'forbidden' })
      session.team = switching[1]
      return json(200, { id: switching[1] })
    }
    if (session.team === null && pathname.startsWith('/api/widgets')) return json(403, { code: 'tenant_required', detail: 'Select a workspace (tenant) before doing this.' })
    const visible = (row) => leak || row.team === session.team
    if (pathname === '/api/widgets') {
      if (method === 'GET') return json(200, { data: [...rows.values()].filter(visible) })
      const row = { id: nextId++, title: JSON.parse(String(init.body)).title, team: session.team }
      rows.set(row.id, row)
      return json(201, { data: row })
    }
    const item = /^\/api\/widgets\/(\d+)$/.exec(pathname)
    if (item !== null) {
      const row = rows.get(Number(item[1]))
      if (row === undefined || !visible(row)) return json(404, { code: 'not_found' })
      if (method === 'GET') return json(200, { data: row })
      if (method === 'PATCH') {
        Object.assign(row, JSON.parse(String(init.body)))
        return json(200, { data: row })
      }
      if (method === 'DELETE') {
        rows.delete(row.id)
        return new Response(null, { status: 204 })
      }
    }
    return json(404, {})
  }
  return { fetch, requests }
}

const teamChecks = (app) =>
  runTeamChecks({ baseUrl: 'http://app.test', owners: TEAM_OWNERS, password: PASSWORD, resource: '/api/widgets', fetch: app.fetch, sleep: async () => {} })

describe('runTeamChecks', () => {
  test('an isolated teams app passes every check, in order', async () => {
    const results = await teamChecks(fakeTeamsApp())
    assert.deepEqual(results.filter((result) => !result.ok), [])
    assert.deepEqual(results.map((result) => result.name), [
      'team owner nightly-a signs in',
      'team owner nightly-a lists its teams',
      'team owner nightly-a switches to its team',
      'team A creates a row',
      'team A lists its row',
      'team owner nightly-b signs in',
      'team owner nightly-b lists its teams',
      'team owner nightly-b switches to its team',
      "team B's list hides team A's row",
      "team B can't read team A's row",
      "team B can't change team A's row",
      "team A's row is unchanged",
      'team A updates its row',
      'team A deletes its row',
      "team A's deleted row is gone",
    ])
  })
  test('a leak between teams fails the list, read and write checks', async () => {
    const failed = (await teamChecks(fakeTeamsApp({ leak: true }))).filter((result) => !result.ok).map((result) => result.name)
    assert.deepEqual(failed, ["team B's list hides team A's row", "team B can't read team A's row", "team B can't change team A's row", "team A's row is unchanged"])
  })
  test('the two owners use separate sessions, and writes carry the CSRF token', async () => {
    const app = fakeTeamsApp()
    await teamChecks(app)
    const cookies = new Set(app.requests.filter((r) => r.pathname === '/api/widgets').map((r) => r.headers.cookie))
    assert.ok(cookies.size >= 2, 'owner B never reuses owner A\'s session')
    assert.ok(app.requests.filter((r) => r.method !== 'GET').every((r) => r.pathname === '/api/auth/sign-in' || r.headers['x-xsrf-token'] === 'tok'))
  })
  test('an owner who cannot switch to its team stops the run with one skipped result', async () => {
    const app = fakeTeamsApp()
    const results = await runTeamChecks({
      baseUrl: 'http://app.test',
      owners: [{ ...TEAM_OWNERS[0], slug: 'missing' }, TEAM_OWNERS[1]],
      password: PASSWORD,
      resource: '/api/widgets',
      fetch: app.fetch,
      sleep: async () => {},
    })
    assert.equal(results.at(-1).detail, 'skipped: owner missing could not sign in and switch to its team')
    assert.match(results.find((r) => r.name.endsWith('lists its teams')).detail, /team missing is not in the list/)
  })
  test('in teams mode runChecks expects the team-less admin to be asked for a team, not CRUD', async () => {
    const results = await runChecks({ baseUrl: 'http://app.test', email: EMAIL, password: PASSWORD, resource: '/api/widgets', fetch: fakeTeamsApp().fetch, sleep: async () => {}, teams: true })
    const names = results.map((result) => result.name)
    assert.ok(names.includes('admin without a team must pick one first'))
    assert.ok(!names.includes('create'))
    assert.ok(results.find((r) => r.name === 'admin without a team must pick one first').ok)
  })
})

describe('verdict', () => {
  const phases = Object.fromEntries(['create', 'plan', 'addons', 'resource', 'prepare', 'check', 'reinstall', 'versions'].map((p) => [p, 'ok']))
  const plan = { seed: 's', install: [{ id: 'charts', version: '0.1.3' }], incompatible: [], skipped: [{ id: 'ui', reason: 'part of every full app' }] }
  const green = {
    db: 'sqlite',
    plan,
    addons: { results: [{ id: 'charts', ok: true, code: 0, ms: 2000 }] },
    checks: { results: [{ name: 'liveness', method: 'GET', path: '/up', status: 200, ok: true, detail: '' }] },
    reinstall: { ok: true, changed: [] },
    versions: { installer: '0.5.7', versions: { '@strutvane/framework': '0.5.9' }, problems: [] },
    phases,
  }
  test('a green night has no problems and says so', () => {
    assert.deepEqual(verdictProblems(green), [])
    const summary = renderSummary(green)
    assert.match(summary, /\*\*Passed\.\*\*/)
    assert.match(summary, /\| charts \| 0\.1\.3 \| added \(2 s\) \|/)
    assert.match(summary, /framework 0\.5\.9/)
  })
  test('every kind of failure is listed; a phase that never ran counts as failed', () => {
    const red = {
      ...green,
      plan: { ...plan, incompatible: [{ id: 'pdf', version: '0.1.1', reason: 'peer excludes 0.5.7' }] },
      addons: { results: [{ id: 'charts', ok: false, code: 1, ms: 1 }] },
      checks: { results: [{ name: 'liveness', method: 'GET', path: '/up', status: 503, ok: false, detail: 'unexpected status 503' }] },
      reinstall: { ok: false, changed: ['config/charts.ts'] },
      versions: { ...green.versions, problems: ['invalid: x'] },
      phases: { ...phases, check: 'failure', reinstall: undefined },
    }
    delete red.phases.reinstall
    const problems = verdictProblems(red)
    for (const expected of [/phase check: failure/, /phase reinstall did not run/, /pdf 0\.1\.1 is incompatible/, /node strut add charts failed/, /check "liveness"/, /re-install changed files: config\/charts.ts/, /npm ls: invalid: x/]) {
      assert.ok(problems.some((problem) => expected.test(problem)), String(expected))
    }
    assert.match(renderSummary(red), /\*\*Failed\*\*/)
  })
  test('incompatible add-ons can be allowed on a manual run', () => {
    const withIncompatible = { ...green, plan: { ...plan, incompatible: [{ id: 'pdf', version: '0.1.1', reason: 'r' }] } }
    assert.equal(verdictProblems(withIncompatible).length, 1)
    assert.deepEqual(verdictProblems(withIncompatible, { allowIncompatible: true }), [])
  })
  test('table cells escape pipes and new lines', () => {
    const odd = { ...green, checks: { results: [{ name: 'a|b', method: 'GET', path: '/x', status: 500, ok: false, detail: 'line1\nline2' }] } }
    assert.match(renderSummary(odd), /a\\\|b/)
    assert.doesNotMatch(renderSummary(odd), /line1\nline2/)
  })
})
