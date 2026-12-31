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
  installedVersions,
  parseCliJson,
  parseSearch,
  planAddOns,
  redactor,
  renderSummary,
  resourcePath,
  runChecks,
  satisfies,
  seedFrom,
  shuffled,
  smokeRoutes,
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
