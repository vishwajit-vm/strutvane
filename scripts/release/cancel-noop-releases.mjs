#!/usr/bin/env node
/**
 * cancel-noop-releases: cancels queued or running release.yml runs on `main` that can only end in
 * "already on npm", so they stop holding scarce macOS runner slots.
 *
 * A run is cancelled only when ALL of these are known to be true:
 *  1. its commit does not change package.json "version" compared with its FIRST parent, and
 *  2. that exact name@version is already published on npm.
 * Anything unknown (a gh or npm read that failed, a missing package.json) means "leave it running".
 * A version that is not on npm yet (never staged, or refused as files' npm 403 was) is never
 * cancelled: that run may be the one that releases it.
 *
 * Usage:  node scripts/release/cancel-noop-releases.mjs <repo> [<repo> ...] [--hours 12] [--interval-minutes 10] [--once]
 * Exit:   0 finished (time up, or one pass with --once) · 2 usage error
 */
import { EXIT, HOUR, MINUTE, UsageError, guarded, numberOption, onNpm, packageJsonAt, parseCli, readJsonOrNull, repoSlug, runIfMain, say } from './lib.mjs'

export const HELP = `Usage: node scripts/release/cancel-noop-releases.mjs <repo> [...] [--hours 12] [--interval-minutes 10] [--once]

Every interval, cancels release.yml runs on main that are not finished, whose commit keeps
package.json "version" equal to its first parent's AND whose version is already on npm.
Anything it cannot confirm is left running.

Exit codes: 0 done · 2 usage`

/**
 * Should this release run be cancelled? Returns a reason string when yes, null when no or unknown.
 *
 * @param {import('./lib.mjs').Context} ctx
 * @param {string} slug
 * @param {string} sha the run's head commit
 */
export async function noopReason(ctx, slug, sha) {
  const commit = await readJsonOrNull(ctx, 'gh', ['api', `repos/${slug}/commits/${sha}`], { tries: 3 })
  const parent = commit?.parents?.[0]?.sha
  if (typeof parent !== 'string') return null
  const now = await packageJsonAt(ctx, slug, sha)
  const before = await packageJsonAt(ctx, slug, parent)
  if (now === null || before === null) return null
  if (now.version !== before.version || now.name !== before.name) return null
  if ((await onNpm(ctx, now.name, now.version)) !== true) return null
  return `${now.name}@${now.version} unchanged and already on npm`
}

/** One pass over the repos. Returns the run ids it cancelled. */
export async function cancelPass(ctx, slugs) {
  const cancelled = []
  for (const slug of slugs) {
    const runs = await readJsonOrNull(ctx, 'gh', ['run', 'list', '--repo', slug, '--workflow', 'release.yml', '--branch', 'main', '--limit', '5', '--json', 'databaseId,status,headSha'], { tries: 3 })
    for (const run of runs ?? []) {
      if (run.status === 'completed' || typeof run.headSha !== 'string') continue
      const reason = await noopReason(ctx, slug, run.headSha)
      if (reason === null) continue
      const r = await ctx.run('gh', ['run', 'cancel', String(run.databaseId), '--repo', slug], { timeoutMs: 40_000 })
      if (r.code === 0) {
        cancelled.push(run.databaseId)
        say(ctx, `cancelled ${slug.split('/')[1]} release run ${run.databaseId} (${run.headSha.slice(0, 7)}: ${reason})`)
      }
    }
  }
  return cancelled
}

/** @param {string[]} argv @param {import('./lib.mjs').Context} ctx */
export async function main(argv, ctx) {
  return guarded(ctx, HELP, async () => {
    const { values, positionals } = parseCli(argv, { hours: { type: 'string' }, 'interval-minutes': { type: 'string' }, once: { type: 'boolean' } })
    if (values.help) {
      ctx.log(HELP)
      return EXIT.OK
    }
    if (positionals.length === 0) throw new UsageError('Give at least one repo')
    const slugs = positionals.map(repoSlug)
    const end = ctx.now() + numberOption(values.hours, 12, 'hours') * HOUR
    const interval = numberOption(values['interval-minutes'], 10, 'interval-minutes') * MINUTE
    for (;;) {
      await cancelPass(ctx, slugs)
      if (values.once || ctx.now() + interval > end) return EXIT.OK
      await ctx.sleep(interval)
    }
  })
}

await runIfMain(import.meta.url, main)
