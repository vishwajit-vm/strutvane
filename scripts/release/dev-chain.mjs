#!/usr/bin/env node
/**
 * dev-chain: gate a list of PRs 3× on one lane, and ship each one that is green.
 *
 * For each <dir>:<pr>:<branch>:<sha7>[:<versionPR>]:
 *  1. gate.mjs on the lane (3 runs, lane lock, capped CPU);
 *  2. if GREEN: when a <versionPR> is given, wait until it is merged first (the version must reach
 *     npm before a follow-up merge starts another release run), then ship-version.mjs with
 *     `--expect-head <sha7>`, so only the commit that was gated can merge.
 * Gates run one after another; the waits and ships run in parallel in the background.
 *
 * Usage:  node scripts/release/dev-chain.mjs <dir>:<pr>:<branch>:<sha7>[:<versionPR>] [...] [--lane a|b|c]
 * Exit:   0 every PR gated green and shipped · 1 some PR red, skipped or stopped · 2 usage
 *         3 gave up waiting somewhere · 4 identity-check failed somewhere
 */
import { gateOne } from './gate.mjs'
import { ship } from './ship-version.mjs'
import { EXIT, HOUR, MINUTE, UsageError, guarded, numberOption, parseCli, readJson, repoSlug, runIfMain, say, GiveUpError } from './lib.mjs'

export const HELP = `Usage: node scripts/release/dev-chain.mjs <dir>:<pr>:<branch>:<sha7>[:<versionPR>] [...] [--lane a|b|c] [--max-hours 10]

Gates each PR 3x (gate.mjs), then, if green, waits for <versionPR> to merge (when given) and ships
the PR with ship-version.mjs --expect-head <sha7>.

Exit codes: 0 all shipped · 1 some red/stopped · 2 usage · 3 gave up waiting · 4 identity-check failed`

/** Parses one chain spec. */
export function parseChainSpec(spec) {
  const m = String(spec).match(/^([\w.-]+):(\d+):([\w./-]+):([0-9a-f]{7,40})(?::(\d+))?$/)
  if (!m) throw new UsageError(`Expected <dir>:<pr>:<branch>:<sha7>[:<versionPR>], got ${spec}`)
  return { dir: m[1], pr: m[2], branch: m[3], sha: m[4], versionPr: m[5] }
}

/** Waits until a PR is merged. Returns true, or false when it was closed or the deadline passed. */
export async function waitMerged(ctx, slug, pr, deadline, pollMs = 3 * MINUTE) {
  for (;;) {
    let view
    try {
      view = await readJson(ctx, 'gh', ['pr', 'view', pr, '--repo', slug, '--json', 'state'], { deadline })
    } catch (error) {
      if (error instanceof GiveUpError) return false
      throw error
    }
    if (view.state === 'MERGED') return true
    if (view.state === 'CLOSED' || ctx.now() + pollMs > deadline) return false
    await ctx.sleep(pollMs)
  }
}

/** @param {string[]} argv @param {import('./lib.mjs').Context} ctx */
export async function main(argv, ctx) {
  return guarded(ctx, HELP, async () => {
    const { values, positionals } = parseCli(argv, { lane: { type: 'string', default: 'a' }, 'max-hours': { type: 'string' } })
    if (values.help) {
      ctx.log(HELP)
      return EXIT.OK
    }
    if (positionals.length === 0) throw new UsageError('Give at least one chain spec')
    const lane = String(values.lane)
    if (!['a', 'b', 'c'].includes(lane)) throw new UsageError(`Unknown lane "${lane}"`)
    const maxHours = numberOption(values['max-hours'], 10, 'max-hours')
    const specs = positionals.map(parseChainSpec)
    /** @type {Promise<number>[]} */
    const ships = []
    for (const s of specs) {
      const verdict = await gateOne(ctx, { dir: s.dir, branch: s.branch, sha: s.sha, lane, runs: 3, deadline: ctx.now() + maxHours * HOUR })
      if (verdict !== 'GREEN') {
        ships.push(Promise.resolve(verdict === 'TIMEOUT' ? EXIT.TIMEOUT : EXIT.STOPPED))
        continue
      }
      const slug = repoSlug(s.dir)
      ships.push(
        (async () => {
          if (s.versionPr && !(await waitMerged(ctx, slug, s.versionPr, ctx.now() + maxHours * HOUR))) {
            say(ctx, `${s.dir}#${s.pr}: version PR #${s.versionPr} not merged, gave up`)
            return EXIT.TIMEOUT
          }
          const code = await ship(ctx, { repo: s.dir, pr: s.pr, expectHead: s.sha, maxHours })
          say(ctx, `${s.dir}#${s.pr}: ship exit ${code}`)
          return code
        })(),
      )
    }
    const codes = await Promise.all(ships)
    if (codes.includes(EXIT.IDENTITY)) return EXIT.IDENTITY
    if (codes.includes(EXIT.TIMEOUT)) return EXIT.TIMEOUT
    return codes.every((c) => c === EXIT.OK) ? EXIT.OK : EXIT.STOPPED
  })
}

await runIfMain(import.meta.url, main)
