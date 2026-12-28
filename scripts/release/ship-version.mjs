#!/usr/bin/env node
/**
 * ship-version: takes a coordinator-prepared, already-gated PR (usually a version PR) to a staged npm
 * release, unattended.
 *
 *  1. Polls the PR until GitHub says it is CLEAN (all required checks green, threads resolved).
 *     A macOS job that GitHub cancelled with 0 steps (no runner) is re-run, and the script checks the
 *     re-run really started. Any other failed job stops the script for the coordinator to read.
 *  2. Runs identity-check (exit code checked, one retry after 40 s), then merges with
 *     `--match-head-commit <head>`: if anyone pushed after the gate, GitHub refuses the merge.
 *  3. Waits for release.yml on the merge commit and prints the staging id (stage-watch.mjs).
 *
 * Safety rules it keeps: never force, never `--admin`, never publish or approve on npm (the lead
 * approves each staged version on npmjs.com with 2FA). With `--expect-head` it also stops when the
 * PR head is not the commit the coordinator gated.
 *
 * Usage:  node scripts/release/ship-version.mjs <repo> <pr> [--expect-head <sha>] [--max-hours 10]
 * Exit:   0 staged, or the version was already on npm
 *         1 stopped: real CI failure, head moved, conflicts, PR closed, or the release run had no staging id
 *         2 usage error · 3 gave up waiting · 4 identity-check failed (nothing merged)
 */
import { describeResult, watchRelease } from './stage-watch.mjs'
import {
  EXIT,
  HOUR,
  MINUTE,
  UsageError,
  badJobs,
  firstLine,
  guarded,
  identityCheck,
  isRunnerShortage,
  numberOption,
  parseCli,
  readJson,
  readJsonOrNull,
  repoSlug,
  rerunFailed,
  runIfMain,
  say,
} from './lib.mjs'

export const HELP = `Usage: node scripts/release/ship-version.mjs <repo> <pr> [--expect-head <sha>] [--max-hours 10] [--poll-minutes 3]

Waits until the PR is CLEAN (re-running macOS jobs cancelled with 0 steps), merges it with
--match-head-commit after identity-check, waits for release.yml on the merge commit and prints the
staging id. Never forces, never uses --admin, never publishes or approves.

Exit codes: 0 staged/already on npm · 1 stopped (real failure, head moved, conflict, no staging id)
            2 usage · 3 gave up waiting · 4 identity-check failed`

/**
 * Merges one PR when clean and returns the merge commit, or an exit code when it must stop.
 *
 * @param {import('./lib.mjs').Context} ctx
 * @param {{ slug: string, pr: string, expectHead?: string, deadline: number, pollMs: number }} o
 * @returns {Promise<{ mergeCommit: string } | { code: number }>}
 */
export async function mergeWhenClean(ctx, { slug, pr, expectHead, deadline, pollMs }) {
  const label = `${slug.split('/')[1]}#${pr}`
  let mergeTries = 0
  for (;;) {
    const view = await readJson(ctx, 'gh', ['pr', 'view', pr, '--repo', slug, '--json', 'state,headRefOid,mergeStateStatus,mergeCommit'], { deadline })
    if (view.state === 'MERGED' && typeof view.mergeCommit?.oid !== 'string') {
      // GitHub can report MERGED a moment before it fills in the merge commit: read again.
      if (ctx.now() + MINUTE > deadline) return { code: EXIT.TIMEOUT }
      await ctx.sleep(MINUTE)
      continue
    }
    if (view.state === 'MERGED') {
      if (expectHead && !String(view.headRefOid).startsWith(expectHead)) {
        say(ctx, `${label} was merged at ${String(view.headRefOid).slice(0, 7)}, not the gated ${expectHead}: read it`)
        return { code: EXIT.STOPPED }
      }
      say(ctx, `${label} merged (${String(view.mergeCommit?.oid ?? '').slice(0, 7)})`)
      return { mergeCommit: view.mergeCommit.oid }
    }
    if (view.state === 'CLOSED') {
      say(ctx, `${label} is closed without a merge, stopping`)
      return { code: EXIT.STOPPED }
    }
    const head = String(view.headRefOid)
    if (expectHead && !head.startsWith(expectHead)) {
      say(ctx, `${label} head moved to ${head.slice(0, 7)} (gated ${expectHead}), stopping`)
      return { code: EXIT.STOPPED }
    }
    if (view.mergeStateStatus === 'DIRTY') {
      say(ctx, `${label} has merge conflicts, stopping`)
      return { code: EXIT.STOPPED }
    }
    if (view.mergeStateStatus === 'CLEAN') {
      if (!(await identityCheck(ctx))) {
        say(ctx, `${label} identity-check failed: nothing merged`)
        return { code: EXIT.IDENTITY }
      }
      const r = await ctx.run('gh', ['pr', 'merge', pr, '--repo', slug, '--merge', '--match-head-commit', head], { timeoutMs: 90_000 })
      // The merge call's own output is not trusted (a timeout can hide a success): re-read the PR.
      // It either shows MERGED, or the next poll merges again at the same head (idempotent).
      const after = await readJsonOrNull(ctx, 'gh', ['pr', 'view', pr, '--repo', slug, '--json', 'state'], { deadline })
      if (after?.state === 'MERGED') continue
      mergeTries += 1
      say(ctx, `${label} merge did not land (${firstLine(r.stderr) || (r.timedOut ? 'timed out' : 'no output')}), attempt ${mergeTries}/3`)
      if (mergeTries >= 3) {
        say(ctx, `${label} three merges refused while CLEAN, stopping`)
        return { code: EXIT.STOPPED }
      }
    } else {
      mergeTries = 0
    }
    const runs = await readJson(ctx, 'gh', ['run', 'list', '--repo', slug, '--commit', head, '--workflow', 'CI', '--limit', '1', '--json', 'databaseId,status'], { deadline })
    if (runs.length > 0 && runs[0].status === 'completed') {
      const run = await readJsonOrNull(ctx, 'gh', ['run', 'view', String(runs[0].databaseId), '--repo', slug, '--json', 'status,jobs'], { deadline })
      const bad = badJobs(run?.jobs)
      const real = bad.filter((j) => !isRunnerShortage(j))
      if (real.length > 0) {
        say(ctx, `${label} REAL CI FAILURE: ${real.map((j) => `${j.name} (${j.conclusion})`).join('; ')} (run ${runs[0].databaseId})`)
        return { code: EXIT.STOPPED }
      }
      if (bad.length > 0) {
        const started = await rerunFailed(ctx, slug, runs[0].databaseId)
        say(ctx, `${label} ${started ? 're-ran' : 'asked to re-run (not started yet)'} cancelled macOS: ${bad.map((j) => j.name).join('; ')}`)
      }
    }
    if (ctx.now() + pollMs > deadline) {
      say(ctx, `${label} gave up after waiting the full time`)
      return { code: EXIT.TIMEOUT }
    }
    await ctx.sleep(pollMs)
  }
}

/**
 * The whole ship: merge when clean, then watch the release run.
 *
 * @param {import('./lib.mjs').Context} ctx
 * @param {{ repo: string, pr: string, expectHead?: string, maxHours?: number, pollMs?: number }} o
 * @returns {Promise<number>} exit code
 */
export async function ship(ctx, { repo, pr, expectHead, maxHours = 10, pollMs = 3 * MINUTE }) {
  const slug = repoSlug(repo)
  if (!/^\d+$/.test(pr)) throw new UsageError(`PR must be a number, got ${pr}`)
  if (expectHead !== undefined && !/^[0-9a-f]{7,40}$/.test(expectHead)) throw new UsageError('--expect-head must be 7-40 hex characters')
  const merged = await mergeWhenClean(ctx, { slug, pr, expectHead, deadline: ctx.now() + maxHours * HOUR, pollMs })
  if ('code' in merged) return merged.code
  const result = await watchRelease(ctx, { slug, sha: merged.mergeCommit, deadline: ctx.now() + maxHours * HOUR, pollMs })
  say(ctx, describeResult(`${slug.split('/')[1]} ${merged.mergeCommit.slice(0, 7)}`, result))
  if (result.status === 'staged' || result.status === 'already') return EXIT.OK
  return result.status === 'timeout' ? EXIT.TIMEOUT : EXIT.STOPPED
}

/** @param {string[]} argv @param {import('./lib.mjs').Context} ctx */
export async function main(argv, ctx) {
  return guarded(ctx, HELP, async () => {
    const { values, positionals } = parseCli(argv, { 'expect-head': { type: 'string' }, 'max-hours': { type: 'string' }, 'poll-minutes': { type: 'string' } })
    if (values.help) {
      ctx.log(HELP)
      return EXIT.OK
    }
    if (positionals.length !== 2) throw new UsageError('Give <repo> <pr>')
    return ship(ctx, {
      repo: positionals[0],
      pr: positionals[1],
      expectHead: values['expect-head'],
      maxHours: numberOption(values['max-hours'], 10, 'max-hours'),
      pollMs: numberOption(values['poll-minutes'], 3, 'poll-minutes') * MINUTE,
    })
  })
}

await runIfMain(import.meta.url, main)
