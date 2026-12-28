#!/usr/bin/env node
/**
 * first-release: the first npm release of a new add-on, in the only order that never stages the
 * unversioned `0.0.0` (HANDOFF §5, 2026-12-09):
 *
 *   1. merge the coordinator-gated feature PR while RELEASE_ENABLED is still UNSET (so the merge runs
 *      no release), with identity-check and `--match-head-commit <gated head>`;
 *   2. on `release/<version>` from the new `main`: `changeset version` + a lockfile refresh (capped
 *      CPU), check package.json says <version>, commit (signed off), identity-check, push;
 *   3. set RELEASE_ENABLED=true, open the version PR, print its CI run id.
 * Merging the version PR (which stages <version>) is ship-version.mjs's job, after its CI is green.
 *
 * The gated head is the HEAD of packages/_work/dep-<dir> (where gate.mjs ran the 3× gate).
 *
 * Idempotent: if the version PR already exists, it only makes sure RELEASE_ENABLED is set and prints
 * the PR. It refuses when RELEASE_ENABLED is already set but no version PR exists (step 1 would then
 * stage 0.0.0). An unreadable variable list counts as "unknown" and is retried, never as "unset".
 *
 * Usage:  node scripts/release/first-release.mjs <dir> <featurePR> <version> --why "<one line>" [--lane a]
 * Exit:   0 version PR open · 1 stopped (refusal, PR not ready, version mismatch, push failed)
 *         2 usage · 3 gave up waiting · 4 identity-check failed
 */
import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { capCommand } from './capped.mjs'
import {
  EXIT,
  HOUR,
  MINUTE,
  UsageError,
  firstLine,
  guarded,
  identityCheck,
  parseCli,
  readJson,
  repoSlug,
  runIfMain,
  say,
} from './lib.mjs'

export const HELP = `Usage: node scripts/release/first-release.mjs <dir> <featurePR> <version> --why "<one line>" [--lane a|b|c] [--repo <name>]

First release of an add-on without ever staging 0.0.0:
  merge the gated feature PR (RELEASE_ENABLED unset) -> version on release/<version> -> push
  -> set RELEASE_ENABLED=true -> open the version PR (merge it later with ship-version.mjs).
The gated head is HEAD of packages/_work/dep-<dir>.

Exit codes: 0 version PR open · 1 stopped · 2 usage · 3 gave up waiting · 4 identity-check failed`

export const ATTRIBUTION = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>'
export const PR_FOOTER = '🤖 Generated with [Claude Code](https://claude.com/claude-code)'

/**
 * The repo's RELEASE_ENABLED value, or null when the variable does not exist. Retries until gh gives a
 * real answer: an empty or timed-out answer is never read as "unset".
 */
export async function releaseVar(ctx, slug, deadline) {
  const vars = await readJson(ctx, 'gh', ['variable', 'list', '--repo', slug, '--json', 'name,value'], { deadline })
  const found = vars.find((v) => v.name === 'RELEASE_ENABLED')
  return found ? String(found.value) : null
}

/**
 * @param {import('./lib.mjs').Context & { cpuCount?: number }} ctx
 * @param {{ dir: string, pr: string, version: string, why: string, lane: string, repo?: string, maxHours?: number }} o
 */
export async function firstRelease(ctx, { dir, pr, version, why, lane, repo, maxHours = 2 }) {
  const slug = repoSlug(repo ?? dir)
  const pkgName = `@strutvane/${dir}`
  const branch = `release/${version}`
  const repoDir = join(ctx.hub, 'packages', dir)
  const wt = join(ctx.hub, 'packages', '_work', `dep-${dir}`)
  const deadline = ctx.now() + maxHours * HOUR
  const git = (args, cwd = wt, timeoutMs = 120_000) => ctx.run('git', args, { cwd, timeoutMs })

  // Resume: a version PR for this branch already exists.
  const existing = await readJson(ctx, 'gh', ['pr', 'list', '--repo', slug, '--head', branch, '--state', 'all', '--json', 'number,url,state'], { deadline })
  if (existing.length > 0) {
    if ((await releaseVar(ctx, slug, deadline)) !== 'true' && !(await setReleaseEnabled(ctx, slug, deadline))) return EXIT.STOPPED
    say(ctx, `${dir}: version PR already exists: ${existing[0].url} (${existing[0].state}); RELEASE_ENABLED is set`)
    return EXIT.OK
  }
  // Any value counts here, even "false": the refusal must not depend on how the workflow reads it.
  if ((await releaseVar(ctx, slug, deadline)) !== null) {
    say(ctx, `${dir}: RELEASE_ENABLED already exists and no version PR: refusing (merging the feature would stage the unversioned package)`)
    return EXIT.STOPPED
  }

  // 1. Merge the gated feature PR.
  const gated = (await git(['rev-parse', 'HEAD'])).stdout.trim()
  if (!/^[0-9a-f]{40}$/.test(gated)) {
    say(ctx, `${dir}: no gated worktree at packages/_work/dep-${dir} (run gate.mjs first)`)
    return EXIT.STOPPED
  }
  let view = await readJson(ctx, 'gh', ['pr', 'view', pr, '--repo', slug, '--json', 'state,headRefOid,mergeStateStatus,mergeCommit'], { deadline })
  if (view.state === 'MERGED' && view.headRefOid === gated) {
    say(ctx, `${dir}: #${pr} already merged at the gated head`)
  } else {
    if (!(view.state === 'OPEN' && view.headRefOid === gated && view.mergeStateStatus === 'CLEAN')) {
      say(ctx, `${dir}: PR #${pr} not ready (${view.state} ${String(view.headRefOid).slice(0, 7)} ${view.mergeStateStatus}, gated ${gated.slice(0, 7)})`)
      return EXIT.STOPPED
    }
    if (!(await identityCheck(ctx))) {
      say(ctx, `${dir}: identity-check failed: nothing merged`)
      return EXIT.IDENTITY
    }
    await ctx.run('gh', ['pr', 'merge', pr, '--repo', slug, '--merge', '--match-head-commit', gated], { timeoutMs: 90_000 })
    view = await readJson(ctx, 'gh', ['pr', 'view', pr, '--repo', slug, '--json', 'state,headRefOid,mergeStateStatus,mergeCommit'], { deadline })
    if (view.state !== 'MERGED') {
      say(ctx, `${dir}: #${pr} did not merge (${view.state} ${view.mergeStateStatus})`)
      return EXIT.STOPPED
    }
  }
  say(ctx, `${dir} #${pr} MERGED ${String(view.mergeCommit?.oid ?? '').slice(0, 7)}`)

  // 2. Version on release/<version> from the new main.
  if ((await git(['fetch', '-q', 'origin', 'main'], repoDir)).code !== 0) {
    say(ctx, `${dir}: fetch of main failed`)
    return EXIT.STOPPED
  }
  const main = (await git(['rev-parse', 'FETCH_HEAD'], repoDir)).stdout.trim()
  if (!/^[0-9a-f]{40}$/.test(main) || (await git(['checkout', '-q', '-B', branch, main])).code !== 0) {
    say(ctx, `${dir}: could not create ${branch} from main in packages/_work/dep-${dir}`)
    return EXIT.STOPPED
  }
  const cpuCount = ctx.cpuCount ?? availableParallelism()
  for (const args of [
    ['changeset', 'version'],
    ['install', '--package-lock-only', '--ignore-scripts'],
  ]) {
    const c = capCommand({ lane, cmd: args[0] === 'changeset' ? 'npx' : 'npm', args, platform: ctx.platform, cpuCount })
    const r = await ctx.run(c.cmd, c.args, { cwd: wt, verbatim: c.verbatim, timeoutMs: 30 * MINUTE })
    if (r.code !== 0) {
      say(ctx, `${dir}: ${args.join(' ')} failed (${firstLine(r.stderr) || firstLine(r.stdout) || `exit ${r.code}`})`)
      return EXIT.STOPPED
    }
  }
  let got = ''
  try {
    got = JSON.parse(readFileSync(join(wt, 'package.json'), 'utf8')).version
  } catch {
    got = '(unreadable)'
  }
  if (got !== version) {
    say(ctx, `${dir}: package.json says ${got}, expected ${version}: stopping before the commit`)
    return EXIT.STOPPED
  }
  await git(['add', '-A', '--', 'package.json', 'package-lock.json', 'CHANGELOG.md', '.changeset'])
  const message = `chore(release): ${pkgName}@${version}\n\n${why}\n\n${ATTRIBUTION}`
  if ((await git(['commit', '-q', '-s', '-m', message])).code !== 0) {
    say(ctx, `${dir}: commit failed`)
    return EXIT.STOPPED
  }
  if (!(await identityCheck(ctx))) {
    say(ctx, `${dir}: identity-check failed before the push: committed locally only`)
    return EXIT.IDENTITY
  }
  const push = await git(['push', '-q', '-u', 'origin', branch], wt, 300_000)
  if (push.code !== 0) {
    say(ctx, `${dir}: push failed (${firstLine(push.stderr)})`)
    return EXIT.STOPPED
  }

  // 3. RELEASE_ENABLED, then the version PR.
  if (!(await setReleaseEnabled(ctx, slug, deadline))) return EXIT.STOPPED
  const body = [
    `Versions the first release of \`${pkgName}\` from its changeset. ${why}`,
    '',
    `- \`package.json\` → ${version}, CHANGELOG entry, lockfile refreshed.`,
    `- Feature PR #${pr} was gated 3× by the coordinator and merged.`,
    `- \`RELEASE_ENABLED=true\` is set, so merging this stages ${version} through trusted publishing for the lead to approve on npmjs.com.`,
    '',
    PR_FOOTER,
  ].join('\n')
  await ctx.run('gh', ['pr', 'create', '--repo', slug, '--base', 'main', '--head', branch, '--title', `chore(release): ${pkgName}@${version}`, '--body', body], { timeoutMs: 60_000 })
  const created = await readJson(ctx, 'gh', ['pr', 'list', '--repo', slug, '--head', branch, '--state', 'all', '--json', 'number,url'], { deadline })
  if (created.length === 0) {
    say(ctx, `${dir}: the version PR did not appear; re-run this script (it resumes)`)
    return EXIT.STOPPED
  }
  say(ctx, `${dir} PR ${created[0].url}`)
  await ctx.sleep(40_000)
  const runs = await readJson(ctx, 'gh', ['run', 'list', '--repo', slug, '--branch', branch, '--limit', '5', '--json', 'databaseId,workflowName'], { deadline })
  const ci = runs.find((r) => r.workflowName === 'CI')
  say(ctx, `${dir} CI ${ci ? ci.databaseId : '(not started yet)'}`)
  return EXIT.OK
}

/**
 * Sets RELEASE_ENABLED=true and reads it back (the write is idempotent; the read proves it landed).
 * @returns {Promise<boolean>}
 */
async function setReleaseEnabled(ctx, slug, deadline) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await ctx.run('gh', ['variable', 'set', 'RELEASE_ENABLED', '--repo', slug, '--body', 'true'], { timeoutMs: 40_000 })
    if ((await releaseVar(ctx, slug, deadline)) === 'true') {
      say(ctx, `${slug.split('/')[1]} RELEASE_ENABLED set`)
      return true
    }
    await ctx.sleep(MINUTE)
  }
  say(ctx, `${slug.split('/')[1]}: could not set RELEASE_ENABLED; set it in the repo settings and re-run (the script resumes)`)
  return false
}

/** @param {string[]} argv @param {import('./lib.mjs').Context} ctx */
export async function main(argv, ctx) {
  return guarded(ctx, HELP, async () => {
    const { values, positionals } = parseCli(argv, { why: { type: 'string' }, lane: { type: 'string', default: 'a' }, repo: { type: 'string' } })
    if (values.help) {
      ctx.log(HELP)
      return EXIT.OK
    }
    if (positionals.length !== 3) throw new UsageError('Give <dir> <featurePR> <version>')
    const [dir, pr, version] = positionals
    if (!/^[a-z0-9][a-z0-9-]*$/.test(dir)) throw new UsageError(`Not a package folder: ${dir}`)
    if (!/^\d+$/.test(pr)) throw new UsageError(`PR must be a number, got ${pr}`)
    if (!/^\d+\.\d+\.\d+$/.test(version) || version === '0.0.0') throw new UsageError(`Version must be x.y.z and not 0.0.0, got ${version}`)
    if (!values.why) throw new UsageError('--why "<one line>" is required (it goes in the commit and the PR)')
    const lane = String(values.lane)
    if (!['a', 'b', 'c'].includes(lane)) throw new UsageError(`Unknown lane "${lane}"`)
    return firstRelease(ctx, { dir, pr, version, why: values.why, lane, repo: values.repo })
  })
}

await runIfMain(import.meta.url, main)
