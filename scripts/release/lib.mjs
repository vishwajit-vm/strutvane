/**
 * Shared helpers for the release-train scripts in scripts/release/ (skill: .claude/skills/release-train).
 *
 * Why this file exists: the coordinator's release tooling used to be throw-away bash in a session
 * scratchpad. A reboot lost it, and every copy re-learned the same lessons (gh timeouts after a laptop
 * sleep, macOS runner shortages, re-runs that never started). These helpers hold those lessons once:
 *
 *  - Every external command goes through a small runner interface (`ctx.run`), so tests inject a fake
 *    `gh`/`git`/`npm` and never touch the network.
 *  - Reads are retried on empty, unparseable or timed-out output until a deadline. A sleeping laptop
 *    or a flaky network makes a watcher wait, never stop or decide something from an empty answer.
 *  - Writes (merge, re-run, cancel, variable set) are never retried blindly: the caller re-reads the
 *    state afterwards and acts again only if the write did not land, so every step is idempotent.
 *
 * Exit codes shared by every script (each script's --help repeats the ones it uses):
 *   0 done · 1 stopped, the coordinator must look · 2 usage error · 3 gave up waiting · 4 identity-check failed
 */
import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

/** The GitHub org every Strutvane repo lives in. */
export const ORG = 'vishwajit-vm'
export const MINUTE = 60_000
export const HOUR = 60 * MINUTE

/** Exit codes, the same in every script so a chain can branch on them. */
export const EXIT = Object.freeze({ OK: 0, STOPPED: 1, USAGE: 2, TIMEOUT: 3, IDENTITY: 4 })

/** A bad command line. `main` turns it into exit code 2 plus the message. */
export class UsageError extends Error {}
/** A read kept failing until its deadline (network down, laptop asleep for hours). Exit code 3. */
export class GiveUpError extends Error {}
/** A read failed in a way retrying cannot fix (404, unknown PR). Exit code 1. */
export class DefinitiveError extends Error {}

/**
 * Errors that will not go away on retry. 403 is deliberately absent: GitHub's secondary rate limit
 * answers 403 and clears by itself. Auth errors are absent too: a gh keyring timeout looks like one.
 */
const DEFINITIVE = /HTTP 404|HTTP 422|Could not resolve to a|no pull requests found|E404/i

/**
 * Finds the hub folder (the one holding HANDOFF.md and packages/). Walks up from this file, so the
 * scripts also work from a hub worktree under packages/_work/<name>. `STRUTVANE_HUB` overrides it.
 *
 * @param {string} [start] folder to start from
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
export function findHub(start = import.meta.dirname, env = process.env) {
  if (env.STRUTVANE_HUB) return resolve(env.STRUTVANE_HUB)
  let dir = resolve(start)
  for (;;) {
    if (existsSync(join(dir, 'HANDOFF.md')) && existsSync(join(dir, 'packages'))) return dir
    const up = dirname(dir)
    if (up === dir) return resolve(import.meta.dirname, '..', '..')
    dir = up
  }
}

/**
 * `owner/name` for a repo argument. Accepts `framework`, `strutvane-framework`, `create-strutvane`,
 * `strutvane` (the hub) or a full `owner/name`.
 *
 * @param {string} name
 * @returns {string}
 */
export function repoSlug(name) {
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(name)) throw new UsageError(`Not a repo name: ${name}`)
  if (name.includes('/')) return name
  if (name === 'strutvane' || name.startsWith('strutvane-') || name.startsWith('create-')) return `${ORG}/${name}`
  return `${ORG}/strutvane-${name}`
}

/**
 * The local folder name under packages/ for a repo argument (`strutvane-storage` → `storage`).
 *
 * @param {string} name
 * @returns {string}
 */
export function packageDir(name) {
  const bare = name.includes('/') ? name.split('/')[1] : name
  return bare.startsWith('strutvane-') ? bare.slice('strutvane-'.length) : bare
}

/** HH:MM in local time, the prefix of every progress line. */
export function stamp(ms) {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** First non-empty line of a text, for short error messages. */
export function firstLine(text) {
  return (
    String(text ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) ?? ''
  )
}

/**
 * Quotes one argument for a `cmd.exe /c "..."` line. Characters that cmd expands or treats as
 * operators are refused instead of escaped: no argument these scripts build needs them, and a
 * refusal is safer than an escaping bug.
 *
 * @param {string} arg
 * @returns {string}
 */
export function cmdQuote(arg) {
  const s = String(arg)
  if (/["%^&|<>!\r\n]/.test(s)) throw new UsageError(`Refusing to pass ${JSON.stringify(s)} through cmd.exe`)
  return /^[\w@+=:,./\\-]+$/.test(s) ? s : `"${s}"`
}

/**
 * Turns (cmd, args) into what `spawn` needs. On Windows, npm and npx are `.cmd` files, which Node
 * only starts through cmd.exe; everything else (gh, git, node) is an .exe and runs directly.
 */
function resolveCommand(cmd, args, platform) {
  if (platform === 'win32' && (cmd === 'npm' || cmd === 'npx')) {
    return {
      file: process.env.ComSpec || 'cmd.exe',
      argv: ['/d', '/s', '/c', `"${[cmd, ...args].map(cmdQuote).join(' ')}"`],
      verbatim: true,
    }
  }
  return { file: cmd, argv: args, verbatim: false }
}

/** Kills a child and, on Windows, its whole process tree (npm spawns grandchildren). */
function killTree(child) {
  if (child.pid === undefined) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else child.kill('SIGTERM')
}

/** How much of a long log `run` keeps in memory when it also writes a log file. */
const TAIL_BYTES = 256 * 1024

/**
 * @typedef {object} RunResult
 * @property {number} code      exit code (-1 when the command could not start or was killed)
 * @property {string} stdout    standard output (with `logFile`: the last 256 KB of stdout+stderr)
 * @property {string} stderr
 * @property {boolean} timedOut true when `timeoutMs` passed and the process was killed
 *
 * @typedef {object} RunOptions
 * @property {number} [timeoutMs] kill the process after this long (default 60 s; 0 = never)
 * @property {string} [cwd]
 * @property {string} [logFile]   append stdout+stderr to this file (long gates)
 * @property {boolean} [inherit]  share the terminal instead of capturing (the `capped` CLI)
 * @property {boolean} [verbatim] pass args to cmd.exe unquoted (already-built cmd lines)
 *
 * @typedef {(cmd: string, args: string[], opts?: RunOptions) => Promise<RunResult>} Run
 */

/**
 * The real runner: spawns the command with a timeout and never throws.
 *
 * @param {string} [platform]
 * @returns {Run}
 */
export function realRun(platform = process.platform) {
  return (cmd, args, opts = {}) =>
    new Promise((done) => {
      const { timeoutMs = MINUTE, cwd, logFile, inherit = false } = opts
      const resolved = opts.verbatim ? { file: cmd, argv: args, verbatim: true } : resolveCommand(cmd, args, platform)
      let child
      try {
        child = spawn(resolved.file, resolved.argv, {
          cwd,
          windowsHide: true,
          windowsVerbatimArguments: resolved.verbatim,
          stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
        })
      } catch (error) {
        done({ code: -1, stdout: '', stderr: String(error), timedOut: false })
        return
      }
      const file = logFile ? createWriteStream(logFile, { flags: 'a' }) : null
      let stdout = ''
      let stderr = ''
      let timedOut = false
      const keep = (prev, chunk) => {
        const next = prev + chunk
        return file && next.length > TAIL_BYTES ? next.slice(-TAIL_BYTES) : next
      }
      child.stdout?.setEncoding('utf8').on('data', (d) => {
        file?.write(d)
        stdout = keep(stdout, d)
      })
      child.stderr?.setEncoding('utf8').on('data', (d) => {
        file?.write(d)
        if (file) stdout = keep(stdout, d)
        else stderr += d
      })
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              timedOut = true
              killTree(child)
            }, timeoutMs)
          : null
      child.on('error', (error) => {
        stderr += String(error)
      })
      child.on('close', (code) => {
        if (timer) clearTimeout(timer)
        const finish = () => done({ code: code ?? -1, stdout, stderr, timedOut })
        if (file) file.end(finish)
        else finish()
      })
    })
}

/**
 * @typedef {object} Context
 * @property {Run} run
 * @property {(ms: number) => Promise<void>} sleep
 * @property {() => number} now
 * @property {(line: string) => void} log
 * @property {string} hub
 * @property {string} platform
 * @property {Record<string, string | undefined>} env
 */

/** The context the scripts use outside tests. */
export function realContext() {
  return {
    run: realRun(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
    log: (line) => console.log(line),
    hub: findHub(),
    platform: process.platform,
    env: process.env,
  }
}

/** Prints one timestamped progress line. */
export function say(ctx, line) {
  ctx.log(`${stamp(ctx.now())} ${line}`)
}

/**
 * Runs a read-only command and parses its JSON output, retrying on a timeout, a failure or empty
 * output until `deadline` (or `tries`). Never use it for writes.
 *
 * @param {Context} ctx
 * @param {string} cmd
 * @param {string[]} args
 * @param {{ timeoutMs?: number, retryMs?: number, deadline?: number, tries?: number, cwd?: string }} [opts]
 * @returns {Promise<any>}
 * @throws {GiveUpError} when the deadline or the tries run out
 * @throws {DefinitiveError} on an error retrying cannot fix (404, unknown PR)
 */
export async function readJson(ctx, cmd, args, opts = {}) {
  const { timeoutMs = 40_000, retryMs = MINUTE, deadline = Number.POSITIVE_INFINITY, tries = Number.POSITIVE_INFINITY, cwd } = opts
  const what = `${cmd} ${args.slice(0, 3).join(' ')}`
  let last = ''
  for (let attempt = 1; ; attempt++) {
    const r = await ctx.run(cmd, args, { timeoutMs, cwd })
    const out = r.stdout.trim()
    if (r.code === 0 && out !== '') {
      try {
        return JSON.parse(out)
      } catch {
        last = 'unparseable output'
      }
    } else if (!r.timedOut && DEFINITIVE.test(r.stderr)) {
      throw new DefinitiveError(`${what}: ${firstLine(r.stderr)}`)
    } else {
      last = r.timedOut ? 'timed out' : firstLine(r.stderr) || 'empty output'
    }
    if (attempt >= tries || ctx.now() + retryMs > deadline) throw new GiveUpError(`${what}: ${last} (${attempt} attempt(s))`)
    await ctx.sleep(retryMs)
  }
}

/** Same as readJson, but returns null instead of throwing (callers where "unknown" means "do nothing"). */
export async function readJsonOrNull(ctx, cmd, args, opts = {}) {
  try {
    return await readJson(ctx, cmd, args, opts)
  } catch (error) {
    if (error instanceof GiveUpError || error instanceof DefinitiveError) return null
    throw error
  }
}

/**
 * Runs the hub's identity-check (personal email + personal gh account) and checks its EXIT CODE.
 * Retries once after 40 s, because gh keyring/TLS timeouts make it fail now and then (HANDOFF §5).
 *
 * @param {Context} ctx
 * @returns {Promise<boolean>} true only when it printed OK and exited 0
 */
export async function identityCheck(ctx) {
  const script = join(ctx.hub, 'scripts', 'identity-check.mjs')
  for (let attempt = 1; attempt <= 2; attempt++) {
    const r = await ctx.run(process.execPath, [script], { timeoutMs: 170_000, cwd: ctx.hub })
    if (r.code === 0) return true
    if (attempt === 1) await ctx.sleep(40_000)
  }
  return false
}

/**
 * Is this failed or cancelled job a GitHub runner shortage rather than a real failure?
 *
 * A macOS job that never got a runner ends "cancelled" (sometimes "failure") with 0 steps. That is
 * not a test result: re-run it. Any job that ran steps and failed is real and goes to the coordinator.
 * `anySteps` also accepts a cancelled macOS job that did start (the release watcher's old rule).
 *
 * @param {{ name: string, conclusion: string | null, steps?: unknown[] }} job
 * @param {{ anySteps?: boolean }} [opts]
 */
export function isRunnerShortage(job, { anySteps = false } = {}) {
  if (!/macos/i.test(job.name)) return false
  const steps = Array.isArray(job.steps) ? job.steps.length : 0
  if (job.conclusion === 'cancelled') return anySteps || steps === 0
  if (job.conclusion === 'failure') return steps === 0
  return false
}

/** Jobs that ended badly (failure or cancelled). */
export function badJobs(jobs) {
  return (jobs ?? []).filter((j) => j.conclusion === 'failure' || j.conclusion === 'cancelled')
}

/**
 * Re-runs the failed jobs of a run and checks the re-run really started (`attempt` went up). A gh
 * timeout can swallow the request silently; then the next poll simply tries again (HANDOFF §5).
 *
 * @returns {Promise<boolean>} true when the attempt number rose
 */
export async function rerunFailed(ctx, slug, runId) {
  const before = await readJsonOrNull(ctx, 'gh', ['run', 'view', String(runId), '--repo', slug, '--json', 'attempt'], { tries: 3 })
  await ctx.run('gh', ['run', 'rerun', String(runId), '--repo', slug, '--failed'], { timeoutMs: 60_000 })
  await ctx.sleep(15_000)
  const after = await readJsonOrNull(ctx, 'gh', ['run', 'view', String(runId), '--repo', slug, '--json', 'attempt'], { tries: 3 })
  return before !== null && after !== null && after.attempt > before.attempt
}

/**
 * What a finished release.yml log says.
 *
 * @param {string} log
 * @returns {{ stagedId: string | null, alreadyOnNpm: boolean, errors: string[] }}
 */
export function parseReleaseLog(log) {
  const text = String(log ?? '')
  const staged = text.match(/staged with id ([^\s)"]+)/)
  const errors = [
    ...new Set(
      text
        .split(/\r?\n/)
        .filter((l) => /E40\d|npm error/.test(l))
        .map((l) => l.replace(/^.*?(npm error|E40\d)/, '$1').trim()),
    ),
  ].slice(0, 5)
  return { stagedId: staged ? staged[1] : null, alreadyOnNpm: /already on npm/.test(text), errors }
}

/**
 * `{ name, version }` of package.json at a git ref, read through the GitHub contents API.
 * Returns null when it cannot be read; callers treat null as "unknown, do nothing".
 */
export async function packageJsonAt(ctx, slug, ref, opts = { tries: 3 }) {
  const data = await readJsonOrNull(ctx, 'gh', ['api', `repos/${slug}/contents/package.json?ref=${ref}`], opts)
  if (data === null || typeof data.content !== 'string') return null
  try {
    const pkg = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'))
    return typeof pkg.name === 'string' && typeof pkg.version === 'string' ? { name: pkg.name, version: pkg.version } : null
  } catch {
    return null
  }
}

/**
 * Is `name@version` published on npm? true / false, or null when npm could not be asked.
 * Only an E404 counts as "not published"; any other failure is unknown.
 */
export async function onNpm(ctx, name, version, tries = 3) {
  for (let attempt = 1; attempt <= tries; attempt++) {
    const r = await ctx.run('npm', ['view', `${name}@${version}`, 'version', '--json'], { timeoutMs: 40_000 })
    if (r.code === 0) {
      const out = r.stdout.trim()
      if (out === '') return false
      try {
        const v = JSON.parse(out)
        return Array.isArray(v) ? v.includes(version) : v === version
      } catch {
        // fall through to retry
      }
    } else if (/E404/.test(r.stderr) && !r.timedOut) return false
    if (attempt < tries) await ctx.sleep(30_000)
  }
  return null
}

/**
 * Parses a command line with node:util parseArgs (strict), adding `--help`.
 *
 * @param {string[]} argv
 * @param {Record<string, { type: 'string' | 'boolean', default?: string | boolean, short?: string }>} options
 */
export function parseCli(argv, options) {
  try {
    return parseArgs({ args: argv, options: { help: { type: 'boolean', short: 'h' }, ...options }, allowPositionals: true, strict: true })
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error))
  }
}

/** A positive number option, or the default. */
export function numberOption(value, fallback, name) {
  if (value === undefined) return fallback
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) throw new UsageError(`--${name} must be a positive number`)
  return n
}

/**
 * Runs a script's main with the shared error handling: usage → 2, give-up → 3, definitive → 1.
 *
 * @param {Context} ctx
 * @param {string} help
 * @param {() => Promise<number>} body
 */
export async function guarded(ctx, help, body) {
  try {
    return await body()
  } catch (error) {
    if (error instanceof UsageError) {
      ctx.log(`${error.message}\n\n${help}`)
      return EXIT.USAGE
    }
    if (error instanceof GiveUpError) {
      say(ctx, `gave up waiting: ${error.message}`)
      return EXIT.TIMEOUT
    }
    if (error instanceof DefinitiveError) {
      say(ctx, `stopped: ${error.message}`)
      return EXIT.STOPPED
    }
    throw error
  }
}

/** Calls main when the file is run directly (not when a test imports it). */
export async function runIfMain(metaUrl, main) {
  if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(metaUrl)) {
    process.exitCode = await main(process.argv.slice(2), realContext())
  }
}
