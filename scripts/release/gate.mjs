#!/usr/bin/env node
/**
 * gate: the coordinator's local 3× quality gate for a PR head, one repo at a time per lane, on capped
 * CPU. Port of the scratchpad dep-gate.sh (Dependabot PRs at first, now any small-repo PR).
 *
 * For each <dir>:<branch>:<sha7>:
 *  1. fetch <branch> into packages/<dir> and check out that commit, detached, in the worktree
 *     packages/_work/dep-<dir> (created on first use). If the branch head is not <sha7> the PR moved
 *     since it was reviewed: skip it.
 *  2. take the lane lock (a directory, so the old bash gates and this script share it):
 *     lane a = packages/_work/.gate-lock, b = .gate-lock-b, c = .gate-lock-c.
 *  3. `npm ci`, then `npm run ci` up to 3 times, each through capped.mjs on the lane's 4 cores.
 *     Logs go to packages/_work/dep-<dir>-g<N>.log. The first red run stops that repo.
 *  4. release the lock (also on errors and Ctrl+C), print `VERDICT GREEN3` or `VERDICT RED`.
 *
 * Rules it encodes (skill release-train): 3 green runs in a row before a merge; at most two heavy gates
 * at once (framework-size gates do not run locally at all: decision #151, CI is their evidence).
 *
 * Usage:  node scripts/release/gate.mjs <dir>:<branch>:<sha7> [...] [--lane a|b|c] [--runs 3]
 * Exit:   0 every repo GREEN · 1 some repo RED or skipped · 2 usage · 3 gave up waiting for the lock
 */
import { mkdirSync, rmdirSync, existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { capCommand } from './capped.mjs'
import { EXIT, HOUR, MINUTE, UsageError, firstLine, guarded, numberOption, parseCli, runIfMain, say } from './lib.mjs'

export const HELP = `Usage: node scripts/release/gate.mjs <dir>:<branch>:<sha7> [...] [--lane a|b|c] [--runs 3] [--max-lock-hours 10]

Checks out <branch> of packages/<dir> at <sha7> in packages/_work/dep-<dir>, takes the lane lock,
runs npm ci and then npm run ci <runs> times on the lane's 4 cores, and prints a verdict per repo.

Exit codes: 0 all GREEN · 1 some RED/skipped · 2 usage · 3 gave up waiting for the lock`

/** Lock directory for a lane (the names the bash gates used, so both share one lock). */
export function lockPath(hub, lane) {
  return join(hub, 'packages', '_work', lane === 'a' ? '.gate-lock' : `.gate-lock-${lane}`)
}

/**
 * Takes a directory lock (mkdir is atomic on every OS), runs `fn`, and always removes the lock.
 *
 * @template T
 * @param {import('./lib.mjs').Context} ctx
 * @param {string} path
 * @param {{ deadline: number, pollMs?: number }} opts
 * @param {() => Promise<T>} fn
 * @returns {Promise<T | null>} null when the deadline passed before the lock was free
 */
export async function withLock(ctx, path, { deadline, pollMs = 2 * MINUTE }, fn) {
  for (;;) {
    try {
      mkdirSync(path)
      break
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error
      if (ctx.now() + pollMs > deadline) return null
      await ctx.sleep(pollMs)
    }
  }
  const release = () => {
    try {
      rmdirSync(path)
    } catch {
      // already gone
    }
  }
  const onSignal = () => {
    release()
    process.exit(130)
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  try {
    return await fn()
  } finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    release()
  }
}

/** The vitest summary line ("Tests  123 passed (123)") from a gate's output, or ''. */
export function testsLine(output) {
  const lines = String(output).split(/\r?\n/).filter((l) => /^\s+Tests\s/.test(l))
  return lines.length > 0 ? lines[lines.length - 1].trim().replace(/\s+/g, ' ') : ''
}

/** Parses `<dir>:<branch>:<sha7>`; branch names may hold `/` but not `:`. */
export function parseGateSpec(spec) {
  const m = String(spec).match(/^([\w.-]+):([\w./-]+):([0-9a-f]{7,40})$/)
  if (!m) throw new UsageError(`Expected <dir>:<branch>:<sha7>, got ${spec}`)
  return { dir: m[1], branch: m[2], sha: m[3] }
}

/** git with retries for the read-only network step (fetch). Returns the last result. */
async function gitRetry(ctx, cwd, args, tries = 3) {
  let r = { code: -1, stdout: '', stderr: '', timedOut: false }
  for (let attempt = 1; attempt <= tries; attempt++) {
    r = await ctx.run('git', args, { cwd, timeoutMs: 120_000 })
    if (r.code === 0) return r
    if (attempt < tries) await ctx.sleep(MINUTE)
  }
  return r
}

/**
 * Gates one repo. Returns 'GREEN' or 'RED' (or 'SKIP' when it never got to run, or 'TIMEOUT').
 *
 * @param {import('./lib.mjs').Context & { cpuCount?: number }} ctx
 * @param {{ dir: string, branch: string, sha: string, lane: string, runs: number, deadline: number }} o
 */
export async function gateOne(ctx, { dir, branch, sha, lane, runs, deadline }) {
  const repoDir = join(ctx.hub, 'packages', dir)
  const work = join(ctx.hub, 'packages', '_work')
  const wt = join(work, `dep-${dir}`)
  if (!existsSync(repoDir)) {
    say(ctx, `${dir}: no clone at packages/${dir}, skipped`)
    return 'SKIP'
  }
  if ((await gitRetry(ctx, repoDir, ['fetch', '-q', 'origin', branch])).code !== 0) {
    say(ctx, `${dir}: fetch of ${branch} failed, skipped`)
    return 'SKIP'
  }
  // FETCH_HEAD belongs to the main checkout; a linked worktree can't see it, so resolve it to a SHA here.
  const fetched = (await ctx.run('git', ['rev-parse', 'FETCH_HEAD'], { cwd: repoDir })).stdout.trim()
  if (!existsSync(wt)) await ctx.run('git', ['worktree', 'add', '-q', '--detach', wt, fetched], { cwd: repoDir, timeoutMs: 300_000 })
  await ctx.run('git', ['checkout', '-q', '--detach', fetched], { cwd: wt })
  const got = (await ctx.run('git', ['rev-parse', 'HEAD'], { cwd: wt })).stdout.trim()
  if (!got.startsWith(sha)) {
    say(ctx, `${dir}: head ${got.slice(0, 7) || '?'} != expected ${sha} (PR moved), skipped`)
    return 'SKIP'
  }
  const cpuCount = ctx.cpuCount ?? availableParallelism()
  const capped = (cmd, args) => capCommand({ lane, cmd, args, platform: ctx.platform, cpuCount })
  const verdict = await withLock(ctx, lockPath(ctx.hub, lane), { deadline }, async () => {
    const ci = capped('npm', ['ci'])
    const install = await ctx.run(ci.cmd, ci.args, { cwd: wt, verbatim: ci.verbatim, timeoutMs: HOUR })
    if (install.code !== 0) {
      say(ctx, `${dir}: npm ci failed (${firstLine(install.stderr) || `exit ${install.code}`})`)
      return 'RED'
    }
    for (let i = 1; i <= runs; i++) {
      const gate = capped('npm', ['run', 'ci'])
      const r = await ctx.run(gate.cmd, gate.args, { cwd: wt, verbatim: gate.verbatim, timeoutMs: 3 * HOUR, logFile: join(work, `dep-${dir}-g${i}.log`) })
      const tests = testsLine(r.stdout)
      say(ctx, `${dir} run ${i} rc=${r.code}${tests ? ` ${tests}` : ''}${r.timedOut ? ' (timed out)' : ''}`)
      if (r.code !== 0 || /Tests\s.*failed/.test(r.stdout)) return 'RED'
    }
    return 'GREEN'
  })
  if (verdict === null) {
    say(ctx, `${dir}: gave up waiting for the lane ${lane} lock`)
    return 'TIMEOUT'
  }
  say(ctx, `${dir} VERDICT ${verdict === 'GREEN' ? `GREEN${runs}` : 'RED'} head=${got.slice(0, 7)}`)
  return verdict
}

/** @param {string[]} argv @param {import('./lib.mjs').Context} ctx */
export async function main(argv, ctx) {
  return guarded(ctx, HELP, async () => {
    const { values, positionals } = parseCli(argv, { lane: { type: 'string', default: 'a' }, runs: { type: 'string' }, 'max-lock-hours': { type: 'string' } })
    if (values.help) {
      ctx.log(HELP)
      return EXIT.OK
    }
    if (positionals.length === 0) throw new UsageError('Give at least one <dir>:<branch>:<sha7>')
    const lane = String(values.lane)
    if (!['a', 'b', 'c'].includes(lane)) throw new UsageError(`Unknown lane "${lane}" (use a, b or c)`)
    const runs = numberOption(values.runs, 3, 'runs')
    const lockHours = numberOption(values['max-lock-hours'], 10, 'max-lock-hours')
    const specs = positionals.map(parseGateSpec)
    const verdicts = []
    for (const spec of specs) verdicts.push(await gateOne(ctx, { ...spec, lane, runs, deadline: ctx.now() + lockHours * HOUR }))
    if (verdicts.includes('TIMEOUT')) return EXIT.TIMEOUT
    return verdicts.every((v) => v === 'GREEN') ? EXIT.OK : EXIT.STOPPED
  })
}

await runIfMain(import.meta.url, main)
