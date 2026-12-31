#!/usr/bin/env node
// The ecosystem nightly (production-readiness gate R6, docs/19): build a real app with the
// published installer, add every published add-on to it in a seeded random order, boot it, sign in
// through the API and exercise it, then check that re-running every installer changes nothing.
// Everything comes from public npm; the only servers are the app itself and the job's database.
//
// Run by .github/workflows/ecosystem-nightly.yml, one phase per workflow step (clear logs, and a
// failed add-on still lets the boot checks run):
//
//   node scripts/nightly/driver.mjs <phase> --db sqlite|postgres|mysql|mariadb [--teams] [--dir <work dir>]
//
//   create     npx create-strutvane@<installer> nightly-app (no Docker, the job's database;
//              --teams builds a teams app, mariadb is the installer's mysql choice on MariaDB)
//   plan       list the published @strutvane packages and pick the add-ons to install
//   addons     node strut add <id> --yes for each, in the plan's order
//   resource   node strut make:migration create_widgets_table --seeder (+ a title column)
//   prepare    node strut migrate, node strut doctor, node strut build (teams app: also
//              node strut make:policy Widget --template team after migrate)
//   check      node strut start, wait for /up, run the HTTP checks (lib.mjs runChecks); in a teams
//              app first create two team owners and their teams, then also run runTeamChecks
//   reinstall  commit, re-run every add-on's installer and migrate; git must show no change
//   versions   npm ls --depth=0 --json (the artifact that says what was tested)
//   verdict    the summary (job summary + report/summary.md); fails if anything failed
//
// Environment:
//   NIGHTLY_ADMIN_PASSWORD  the admin password (required for create and check; never printed)
//   STRUT_DB_PASSWORD       the database password for postgres/mysql (the installer reads it)
//   NIGHTLY_SEED            the install-order seed (default: GITHUB_RUN_ID-db, or "local-db")
//   NIGHTLY_INSTALLER       the create-strutvane version or tag (default: latest)
//   NIGHTLY_TEAMS=true      build a teams app and check team isolation (same as --teams)
//   NIGHTLY_ALLOW_INCOMPATIBLE=true  an add-on whose framework range excludes the app's is
//                           reported but does not fail the verdict (manual runs only)
//   NPM_CONFIG_REGISTRY     the registry to read the catalogue from (default: public npm)
//
// Failure handling: every phase writes its result to <dir>/report/<phase>.json before it exits,
// the verdict treats a missing result as a failure, the server is always stopped, and secrets are
// redacted from every log file before it is written (logs are uploaded as artifacts).
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  addCommand,
  addTitleColumn,
  createArgs,
  DATABASES,
  envValue,
  installedVersions,
  parseCliJson,
  parseSearch,
  planAddOns,
  redactor,
  renderSummary,
  resourcePath,
  runChecks,
  runTeamChecks,
  smokeRoutes,
  TEAM_OWNERS,
  teamPolicyArgs,
  teamSetupCommands,
  verdictProblems,
} from './lib.mjs'

const PHASES = ['create', 'plan', 'addons', 'resource', 'prepare', 'check', 'reinstall', 'versions', 'verdict']
const APP = 'nightly-app'
const TABLE = 'widgets'
const ADMIN_EMAIL = 'nightly-admin@example.test'
const isWindows = process.platform === 'win32'

/** The parsed command line and the paths every phase shares. */
export function config(argv, env = process.env) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      db: { type: 'string' },
      dir: { type: 'string' },
      port: { type: 'string' },
      seed: { type: 'string' },
      installer: { type: 'string' },
      teams: { type: 'boolean' },
    },
  })
  const phase = positionals[0]
  if (!PHASES.includes(phase ?? '')) throw new Error(`Name a phase: ${PHASES.join(', ')}`)
  const db = values.db ?? env.NIGHTLY_DB ?? 'sqlite'
  if (!Object.hasOwn(DATABASES, db)) throw new Error(`--db must be one of ${Object.keys(DATABASES).join(', ')}`)
  const dir = resolve(values.dir ?? env.NIGHTLY_DIR ?? join(env.RUNNER_TEMP ?? '.', 'strutvane-nightly'))
  return {
    phase,
    db,
    dir,
    app: join(dir, APP),
    logs: join(dir, 'logs'),
    report: join(dir, 'report'),
    port: Number(values.port ?? env.NIGHTLY_PORT ?? 3100),
    seed: values.seed ?? env.NIGHTLY_SEED ?? `${env.GITHUB_RUN_ID ?? 'local'}-${db}`,
    installer: values.installer ?? env.NIGHTLY_INSTALLER ?? 'latest',
    teams: values.teams ?? env.NIGHTLY_TEAMS === 'true',
    allowIncompatible: env.NIGHTLY_ALLOW_INCOMPATIBLE === 'true',
    password: env.NIGHTLY_ADMIN_PASSWORD ?? '',
    dbPassword: env.STRUT_DB_PASSWORD ?? '',
    registry: (env.NPM_CONFIG_REGISTRY ?? env.npm_config_registry ?? 'https://registry.npmjs.org').replace(/\/+$/, ''),
  }
}

// ── Process helpers ────────────────────────────────────────────────────────────────────────────

/**
 * Run a command, streaming its output (redacted) to the console and to a log file. Resolves with
 * the exit code and the captured stdout; never rejects for a non-zero exit (the caller decides).
 */
function run(ctx, command, args, { cwd = ctx.app, log, env = {}, timeoutMs = 15 * 60_000, quiet = false } = {}) {
  const redact = redactor([ctx.password, ctx.dbPassword])
  mkdirSync(ctx.logs, { recursive: true })
  const file = createWriteStream(join(ctx.logs, `${log}.log`), { flags: 'a' })
  file.write(`$ ${command} ${args.join(' ')}\n`)
  return new Promise((done) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      // npx/npm are .cmd shims on Windows (local dry runs only); our arguments contain no spaces.
      shell: isWindows && !command.endsWith('.exe') && command !== process.execPath,
      windowsHide: true,
    })
    let stdout = ''
    const timer = setTimeout(() => {
      file.write(`\n[nightly] timed out after ${timeoutMs} ms\n`)
      child.kill('SIGKILL')
    }, timeoutMs)
    const pipe = (stream, sink) =>
      stream.on('data', (chunk) => {
        const text = redact(chunk.toString())
        file.write(text)
        if (!quiet) sink.write(text)
        if (sink === process.stdout) stdout += chunk.toString()
      })
    pipe(child.stdout, process.stdout)
    pipe(child.stderr, process.stderr)
    child.on('error', (error) => {
      file.write(`\n[nightly] could not start: ${error.message}\n`)
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      file.end(`\n[nightly] exit ${code ?? signal}\n`)
      done({ code: code ?? 1, stdout })
    })
  })
}

/** `node strut <args>` in the app. */
const strut = (ctx, args, options) => run(ctx, process.execPath, ['strut', ...args], options)

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const writeResult = (ctx, phase, data) => {
  mkdirSync(ctx.report, { recursive: true })
  writeFileSync(join(ctx.report, `${phase}.json`), `${JSON.stringify(data, null, 2)}\n`)
}
const readResult = (ctx, phase) => {
  const file = join(ctx.report, `${phase}.json`)
  return existsSync(file) ? readJson(file) : undefined
}

/** Fetch with a timeout and retries (the registry is a network dependency; a blip is not a failure). */
async function fetchJson(url, attempts = 4) {
  let last
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000) })
      if (response.ok) return await response.json()
      last = new Error(`${url}: HTTP ${response.status}`)
      if (response.status < 500 && response.status !== 429) break
    } catch (error) {
      last = error
    }
    await delay(attempt * 2000)
  }
  throw last
}

/** Map with at most `limit` promises in flight. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      out[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return out
}

// ── Phases ─────────────────────────────────────────────────────────────────────────────────────

async function create(ctx) {
  if (ctx.password.length < 12) throw new Error('NIGHTLY_ADMIN_PASSWORD must be set (12+ characters, generated by the job)')
  if (ctx.db !== 'sqlite' && ctx.dbPassword === '') throw new Error('STRUT_DB_PASSWORD must be set for postgres and mysql')
  // A leftover app would make every later result ambiguous: refuse instead of reusing it.
  if (existsSync(ctx.app)) throw new Error(`${ctx.app} already exists: use an empty --dir`)
  mkdirSync(ctx.dir, { recursive: true })
  // createArgs validates the database and the installer spec before anything runs.
  const args = createArgs({ db: ctx.db, installer: ctx.installer, adminEmail: ADMIN_EMAIL, teams: ctx.teams })
  const version = await run(ctx, 'npx', ['--yes', args[1], '--version'], { cwd: ctx.dir, log: 'create' })
  const installer = version.stdout.trim().split(/\s+/).pop() ?? 'unknown'
  const result = await run(ctx, 'npx', args, {
    cwd: ctx.dir,
    log: 'create',
    env: { STRUT_ADMIN_PASSWORD: ctx.password, CI: 'true' },
    timeoutMs: 20 * 60_000,
  })
  const ok = result.code === 0 && existsSync(join(ctx.app, 'strut.js'))
  // Which driver setup wrote (MariaDB: mysql or mariadb), for the report. Only this key is read.
  const envFile = join(ctx.app, '.env')
  const connection = existsSync(envFile) ? envValue(readFileSync(envFile, 'utf8'), 'DB_CONNECTION') : undefined
  if (connection !== undefined) console.log(`DB_CONNECTION=${connection}`)
  writeResult(ctx, 'create', { ok, code: result.code, installer, teams: ctx.teams, connection })
  if (!ok) throw new Error(`The installer failed (exit ${result.code}; 2 = created but setup unfinished). See logs/create.log`)
}

async function plan(ctx) {
  const framework = readJson(join(ctx.app, 'node_modules', '@strutvane', 'framework', 'package.json')).version
  // The same source `node strut add` (no name) lists: the registry's @strutvane scope.
  const search = await fetchJson(`${ctx.registry}/-/v1/search?text=${encodeURIComponent('@strutvane')}&size=250`)
  const names = parseSearch(JSON.stringify(search))
  if (names.length === 0) throw new Error('The npm search found no @strutvane packages')
  const manifests = await mapLimit(names, 6, (name) => fetchJson(`${ctx.registry}/${name.replace('/', '%2F')}/latest`))
  const result = planAddOns(manifests, framework, ctx.seed)
  writeResult(ctx, 'plan', result)
  console.log(`Framework ${framework}; install order (seed ${result.seed}): ${result.install.map((e) => `${e.id}@${e.version}`).join(' ')}`)
  for (const entry of result.incompatible) console.log(`::warning::${entry.id} ${entry.version}: ${entry.reason}`)
  if (result.install.length === 0) throw new Error('No add-on to install: the catalogue answer looks wrong')
}

async function addons(ctx) {
  const { install } = readJson(join(ctx.report, 'plan.json'))
  const results = []
  for (const entry of install) {
    const started = Date.now()
    console.log(`::group::node strut add ${entry.id} (${entry.version})`)
    const { code } = await strut(ctx, addCommand(entry.id).slice(1), { log: `add-${entry.id}`, timeoutMs: 10 * 60_000 })
    console.log('::endgroup::')
    results.push({ id: entry.id, ok: code === 0, code, ms: Date.now() - started })
    if (code !== 0) console.log(`::error::node strut add ${entry.id} failed (exit ${code}); see logs/add-${entry.id}.log`)
    // Written after each add-on, so a cancelled run still says how far it got.
    writeResult(ctx, 'addons', { results })
  }
  writeResult(ctx, 'addons', { results })
  const failed = results.filter((result) => !result.ok)
  if (failed.length > 0) throw new Error(`${failed.length} add-on(s) failed: ${failed.map((f) => f.id).join(', ')}`)
}

async function resource(ctx) {
  const { code } = await strut(ctx, ['make:migration', `create_${TABLE}_table`, '--seeder'], { log: 'resource' })
  if (code !== 0) throw new Error('node strut make:migration failed')
  const folder = join(ctx.app, 'database', 'migrations')
  const file = readdirSync(folder).find((name) => name.endsWith(`_create_${TABLE}_table.ts`))
  if (file === undefined) throw new Error(`No *_create_${TABLE}_table.ts migration was written`)
  writeFileSync(join(folder, file), addTitleColumn(readFileSync(join(folder, file), 'utf8')))
  writeResult(ctx, 'resource', { ok: true, table: TABLE, migration: file })
}

async function prepare(ctx) {
  const steps = []
  for (const [name, args] of [
    ['migrate', ['migrate']],
    // Teams app: the generated resource needs the team policy, or only the team-less admin may use it.
    ...(ctx.teams ? [['policy', teamPolicyArgs(TABLE)]] : []),
    ['doctor', ['doctor']],
    ['build', ['build']],
  ]) {
    const { code } = await strut(ctx, args, { log: `prepare-${name}` })
    steps.push({ name, ok: code === 0, code })
    writeResult(ctx, 'prepare', { steps })
    if (code !== 0) throw new Error(`node strut ${args.join(' ')} failed (exit ${code})`)
  }
}

/** Start `node strut start` in its own process group, so stopping it stops everything it spawned. */
function startServer(ctx) {
  const redact = redactor([ctx.password, ctx.dbPassword])
  mkdirSync(ctx.logs, { recursive: true })
  const log = createWriteStream(join(ctx.logs, 'server.log'))
  const child = spawn(process.execPath, ['strut', 'start'], {
    cwd: ctx.app,
    // APP_URL must be the address the checks use: auth's own routes (team switch, invitations)
    // accept a write only when its Origin equals APP_URL. The environment wins over .env.
    env: { ...process.env, APP_PORT: String(ctx.port), APP_URL: `http://127.0.0.1:${ctx.port}` },
    detached: !isWindows,
    windowsHide: true,
  })
  child.stdout.on('data', (chunk) => log.write(redact(chunk.toString())))
  child.stderr.on('data', (chunk) => log.write(redact(chunk.toString())))
  let exited = false
  child.on('exit', () => {
    exited = true
  })
  return {
    get exited() {
      return exited
    },
    async stop() {
      if (exited) return log.end()
      const signal = (name) => {
        try {
          if (isWindows) child.kill(name)
          else process.kill(-(child.pid ?? 0), name)
        } catch {
          // Already gone.
        }
      }
      signal('SIGTERM')
      for (let i = 0; i < 20 && !exited; i += 1) await delay(500)
      if (!exited) signal('SIGKILL')
      log.end()
    },
  }
}

async function check(ctx) {
  if (ctx.password === '') throw new Error('NIGHTLY_ADMIN_PASSWORD must be set')
  const listed = await strut(ctx, ['route:list', '--json'], { log: 'routes', quiet: true })
  if (listed.code !== 0) throw new Error('node strut route:list --json failed; see logs/routes.log')
  const routes = parseCliJson(listed.stdout).data?.routes ?? []
  const baseUrl = `http://127.0.0.1:${ctx.port}`
  // Teams app: two ordinary accounts, each owning one team, made with the app's own commands
  // before it boots. Their password is the job's generated one, read from the environment.
  const setup = []
  if (ctx.teams) {
    for (const args of teamSetupCommands(TEAM_OWNERS, 'NIGHTLY_ADMIN_PASSWORD')) {
      const { code } = await strut(ctx, args, { log: 'teams-setup' })
      setup.push({ name: `setup: node strut ${args[0]} ${args[2]}`, method: 'CLI', path: args[0], status: code, ok: code === 0, detail: code === 0 ? '' : `exit ${code}; see logs/teams-setup.log` })
    }
  }
  const server = startServer(ctx)
  let results = [...setup]
  try {
    let up = false
    for (let i = 0; i < 120 && !server.exited && !up; i += 1) {
      try {
        up = (await fetch(`${baseUrl}/up`, { signal: AbortSignal.timeout(2000) })).status === 200
      } catch {
        // Not listening yet.
      }
      if (!up) await delay(1000)
    }
    if (!up) throw new Error(`The app never answered /up with 200 (exited: ${server.exited}); see logs/server.log`)
    const resource = resourcePath(routes, TABLE)
    results.push(
      ...(await runChecks({
        baseUrl,
        email: ADMIN_EMAIL,
        password: ctx.password,
        resource,
        smoke: smokeRoutes(routes),
        fetch,
        sleep: delay,
        teams: ctx.teams,
      })),
    )
    if (ctx.teams) {
      if (setup.every((step) => step.ok))
        results.push(...(await runTeamChecks({ baseUrl, owners: TEAM_OWNERS, password: ctx.password, resource, fetch, sleep: delay })))
      else results.push({ name: 'team isolation', method: '-', path: resource, status: 0, ok: false, detail: 'skipped: the team setup failed' })
    }
  } finally {
    await server.stop()
    writeResult(ctx, 'check', { results, routes: routes.length })
  }
  for (const result of results) console.log(`${result.ok ? 'ok  ' : 'FAIL'} ${result.status} ${result.method} ${result.path} ${result.name}${result.detail ? `: ${result.detail}` : ''}`)
  const failed = results.filter((result) => !result.ok)
  if (failed.length > 0) throw new Error(`${failed.length} check(s) failed`)
}

/** Git with a fixed identity (the runner has none), never touching global config. */
function git(ctx, args) {
  const result = spawnSync('git', args, {
    cwd: ctx.app,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Strutvane nightly',
      GIT_AUTHOR_EMAIL: 'nightly@example.invalid',
      GIT_COMMITTER_NAME: 'Strutvane nightly',
      GIT_COMMITTER_EMAIL: 'nightly@example.invalid',
    },
  })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`)
  return result.stdout
}

const envHash = (ctx) => {
  const file = join(ctx.app, '.env')
  return existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : 'missing'
}

async function reinstall(ctx) {
  const added = (readResult(ctx, 'addons')?.results ?? []).filter((result) => result.ok).map((result) => result.id)
  git(ctx, ['add', '-A'])
  git(ctx, ['commit', '--quiet', '--allow-empty', '--no-verify', '-m', 'nightly: add-ons installed'])
  const before = envHash(ctx)
  const failures = []
  for (const id of added) {
    const { code } = await strut(ctx, addCommand(id).slice(1), { log: `reinstall-${id}` })
    if (code !== 0) failures.push(`node strut add ${id} (exit ${code})`)
  }
  const migrated = await strut(ctx, ['migrate'], { log: 'reinstall-migrate' })
  if (migrated.code !== 0) failures.push(`node strut migrate (exit ${migrated.code})`)
  const changed = git(ctx, ['status', '--porcelain', '--untracked-files=all'])
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3))
  // .env is git-ignored (it holds secrets), so it is compared by hash instead.
  if (envHash(ctx) !== before) changed.push('.env')
  changed.push(...failures)
  const ok = changed.length === 0
  writeResult(ctx, 'reinstall', { ok, changed, readded: added.length })
  if (!ok) {
    console.log(git(ctx, ['diff', '--stat']))
    throw new Error(`Re-installing changed: ${changed.join(', ')}`)
  }
}

async function versions(ctx) {
  // npm ls exits 1 when it finds problems (peer conflicts); the problems are part of the result.
  const listed = await run(ctx, 'npm', ['ls', '--depth=0', '--json'], { log: 'versions', quiet: true })
  writeFileSync(join(ctx.report, 'npm-ls.json'), listed.stdout)
  const { versions: installed, problems } = installedVersions(listed.stdout || '{}')
  const installer = readResult(ctx, 'create')?.installer ?? 'unknown'
  writeResult(ctx, 'versions', { installer, node: process.version, versions: installed, problems })
  console.log(JSON.stringify({ installer, versions: installed }, null, 2))
  if (problems.length > 0) throw new Error(`npm ls reports ${problems.length} problem(s)`)
}

async function verdict(ctx) {
  const phases = {}
  for (const phase of PHASES.slice(0, -1)) {
    // In the workflow each step's outcome comes in through the environment. Run by hand, a phase
    // counts as run when it left a result, and as failed when that result says so.
    const outcome = process.env[`NIGHTLY_OUTCOME_${phase.toUpperCase()}`]
    if (outcome !== undefined && outcome !== '') {
      phases[phase] = outcome === 'success' ? 'ok' : outcome
      continue
    }
    const result = readResult(ctx, phase)
    if (result === undefined) continue
    const failed = result.ok === false || (Array.isArray(result.steps) && result.steps.some((step) => !step.ok))
    phases[phase] = failed ? 'failure' : 'ok'
  }
  const report = {
    db: ctx.db,
    plan: readResult(ctx, 'plan'),
    addons: readResult(ctx, 'addons'),
    checks: readResult(ctx, 'check'),
    reinstall: readResult(ctx, 'reinstall'),
    versions: readResult(ctx, 'versions'),
    phases,
  }
  const summary = renderSummary(report, { allowIncompatible: ctx.allowIncompatible })
  mkdirSync(ctx.report, { recursive: true })
  writeFileSync(join(ctx.report, 'summary.md'), `${summary}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
  console.log(summary)
  const problems = verdictProblems(report, { allowIncompatible: ctx.allowIncompatible })
  if (problems.length > 0) throw new Error(`The ecosystem nightly failed (${problems.length} problem(s)); see the summary`)
}

const HANDLERS = { create, plan, addons, resource, prepare, check, reinstall, versions, verdict }

async function main() {
  const ctx = config(process.argv.slice(2))
  try {
    await HANDLERS[ctx.phase](ctx)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`::error::${ctx.phase}: ${redactor([ctx.password, ctx.dbPassword])(message)}`)
    process.exitCode = 1
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
