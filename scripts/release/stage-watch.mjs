#!/usr/bin/env node
/**
 * stage-watch: waits for the release.yml run on each given commit, re-runs macOS jobs that GitHub
 * cancelled for lack of runners, and prints the npm staging id (or why there is none).
 *
 * Why: after a merge into a release-enabled `main`, the release run can sit for hours waiting for a
 * macOS runner. The staging id is what the lead needs for the morning approval on npmjs.com, so the
 * coordinator collects one line per package instead of polling by hand.
 *
 * It never publishes, approves or moves a dist-tag: it only reads runs, re-runs cancelled jobs and
 * reads logs.
 *
 * Before a re-run it checks npm: a run whose version is already published is reported as "already on
 * npm" and left alone. --no-rerun makes the script purely read-only.
 *
 * Usage:  node scripts/release/stage-watch.mjs <repo>:<sha> [<repo>:<sha> ...] [--max-hours 10] [--no-rerun]
 *         repo = framework | strutvane-framework | create-strutvane | owner/name; sha = 7+ hex chars
 * Exit:   0 every run staged a version or found it already on npm
 *         1 some run finished without a staging line (E40x, failure, or nothing to stage)
 *         2 usage error · 3 gave up waiting on some run
 */
import {
  EXIT,
  HOUR,
  MINUTE,
  UsageError,
  badJobs,
  guarded,
  isRunnerShortage,
  numberOption,
  onNpm,
  packageJsonAt,
  parseCli,
  parseReleaseLog,
  readJson,
  readJsonOrNull,
  repoSlug,
  rerunFailed,
  runIfMain,
  say,
  GiveUpError,
} from './lib.mjs'

export const HELP = `Usage: node scripts/release/stage-watch.mjs <repo>:<sha> [...] [--max-hours 10] [--poll-minutes 3] [--no-rerun]

Waits for each release.yml run on <sha>, re-runs macOS jobs cancelled for lack of runners
(unless the version is already on npm, or --no-rerun is given), and prints "STAGED <id>", "already on npm" or the npm errors.

Exit codes: 0 all staged/already on npm · 1 some run had no staging line · 2 usage · 3 gave up waiting`

/**
 * @typedef {{ status: 'staged' | 'already' | 'none' | 'failed' | 'timeout', stagedId?: string | null, runId?: number, errors?: string[] }} ReleaseResult
 */

/**
 * Watches the release.yml run of one commit until it finishes or `deadline` passes.
 *
 * @param {import('./lib.mjs').Context} ctx
 * @param {{ slug: string, sha: string, deadline: number, pollMs?: number, noRerun?: boolean }} opts
 * @returns {Promise<ReleaseResult>}
 */
export async function watchRelease(ctx, { slug, sha, deadline, pollMs = 3 * MINUTE, noRerun = false }) {
  const label = `${slug.split('/')[1]} ${sha.slice(0, 7)}`
  for (;;) {
    let runs
    try {
      runs = await readJson(ctx, 'gh', ['run', 'list', '--repo', slug, '--workflow', 'release.yml', '--limit', '20', '--json', 'databaseId,status,conclusion,headSha'], { deadline })
    } catch (error) {
      if (error instanceof GiveUpError) return { status: 'timeout' }
      throw error
    }
    const run = runs.find((r) => typeof r.headSha === 'string' && r.headSha.startsWith(sha))
    if (run && run.status === 'completed') {
      const view = await readJsonOrNull(ctx, 'gh', ['run', 'view', String(run.databaseId), '--repo', slug, '--json', 'jobs'], { deadline })
      const bad = badJobs(view?.jobs)
      const shortage = bad.filter((j) => isRunnerShortage(j, { anySteps: true }))
      if (run.conclusion !== 'success' && bad.length > 0) {
        // A run whose version is already on npm can only end "already on npm": re-running it would
        // just hold a scarce macOS runner (found on an old run during this script's own smoke test).
        const pkg = await packageJsonAt(ctx, slug, run.headSha)
        if (pkg !== null && (await onNpm(ctx, pkg.name, pkg.version)) === true) return { status: 'already', runId: run.databaseId }
      }
      // Re-run only when every bad job is a macOS runner shortage; a real failure is reported as is.
      if (run.conclusion !== 'success' && shortage.length > 0 && shortage.length === bad.length) {
        if (noRerun) return { status: 'failed', runId: run.databaseId, errors: [`macOS runner shortage: ${shortage.map((j) => j.name).join('; ')} (not re-run: --no-rerun)`] }
        if (await rerunFailed(ctx, slug, run.databaseId)) say(ctx, `${label} re-ran cancelled macOS in run ${run.databaseId}`)
        else say(ctx, `${label} re-run of ${run.databaseId} did not start yet; will try again`)
        if (ctx.now() + pollMs > deadline) return { status: 'timeout', runId: run.databaseId }
        await ctx.sleep(pollMs)
        continue
      }
      const log = await ctx.run('gh', ['run', 'view', String(run.databaseId), '--repo', slug, '--log'], { timeoutMs: 200_000 })
      if (!log.timedOut && /log not found/i.test(log.stderr)) {
        // A job cancelled before its first step has no log at all: retrying would never end.
        return { status: 'failed', runId: run.databaseId, errors: [`no log (${run.conclusion} before any step): ${bad.map((j) => j.name).join('; ') || 'no failed jobs listed'}`] }
      }
      if (log.stdout.trim() === '') {
        // An empty log is a gh timeout (or sleep), never "nothing staged": read it again.
        if (ctx.now() + MINUTE > deadline) return { status: 'timeout', runId: run.databaseId }
        await ctx.sleep(MINUTE)
        continue
      }
      const parsed = parseReleaseLog(log.stdout)
      if (parsed.stagedId) return { status: 'staged', stagedId: parsed.stagedId, runId: run.databaseId }
      if (parsed.alreadyOnNpm) return { status: 'already', runId: run.databaseId }
      return { status: parsed.errors.length > 0 || run.conclusion !== 'success' ? 'failed' : 'none', runId: run.databaseId, errors: parsed.errors }
    }
    if (ctx.now() + pollMs > deadline) return { status: 'timeout', runId: run?.databaseId }
    await ctx.sleep(pollMs)
  }
}

/** One human line for a release result. */
export function describeResult(label, r) {
  switch (r.status) {
    case 'staged':
      return `${label} run ${r.runId}: STAGED ${r.stagedId}`
    case 'already':
      return `${label} run ${r.runId}: version already on npm (skip)`
    case 'timeout':
      return `${label}: gave up waiting${r.runId ? ` (run ${r.runId})` : ' (no release run seen)'}`
    case 'none':
      return `${label} run ${r.runId}: no staging line (a changeset-only merge stages nothing: run changeset version first)`
    default:
      return `${label} run ${r.runId}: NO STAGING ID${r.errors?.length ? ` — ${r.errors.join(' | ')}` : ''} (read the run)`
  }
}

/** Exit code for a set of results. */
export function exitFor(results) {
  if (results.some((r) => r.status === 'timeout')) return EXIT.TIMEOUT
  return results.every((r) => r.status === 'staged' || r.status === 'already') ? EXIT.OK : EXIT.STOPPED
}

/** @param {string[]} argv @param {import('./lib.mjs').Context} ctx */
export async function main(argv, ctx) {
  return guarded(ctx, HELP, async () => {
    const { values, positionals } = parseCli(argv, { 'max-hours': { type: 'string' }, 'poll-minutes': { type: 'string' }, 'no-rerun': { type: 'boolean' } })
    if (values.help) {
      ctx.log(HELP)
      return EXIT.OK
    }
    if (positionals.length === 0) throw new UsageError('Give at least one <repo>:<sha>')
    const pairs = positionals.map((p) => {
      const m = p.match(/^([\w./-]+):([0-9a-f]{7,40})$/)
      if (!m) throw new UsageError(`Expected <repo>:<sha>, got ${p}`)
      return { slug: repoSlug(m[1]), sha: m[2] }
    })
    const deadline = ctx.now() + numberOption(values['max-hours'], 10, 'max-hours') * HOUR
    const pollMs = numberOption(values['poll-minutes'], 3, 'poll-minutes') * MINUTE
    const results = await Promise.all(
      pairs.map(async ({ slug, sha }) => {
        const r = await watchRelease(ctx, { slug, sha, deadline, pollMs, noRerun: Boolean(values['no-rerun']) })
        say(ctx, describeResult(`${slug.split('/')[1]} ${sha.slice(0, 7)}`, r))
        return r
      }),
    )
    return exitFor(results)
  })
}

await runIfMain(import.meta.url, main)
