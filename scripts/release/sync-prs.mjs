#!/usr/bin/env node
/**
 * sync-prs: after a strutvane-tooling merge, syncs the canonical files into every target repo on a
 * fresh branch, and (with --open-prs) commits, pushes and opens one PR per repo that changed.
 *
 * How: a detached worktree of tooling's origin/main at packages/_work/_sync-tooling-<branch>; one
 * worktree per target repo, on <branch> from its origin/main, under packages/_work/_sync-<branch>/;
 * then tooling's own `scripts/sync.mjs --root <that folder> --repo <name> ...`. Targets come from
 * tooling's manifest.json (`dir` defaults to `name`; the hub (`..`) and tooling itself are skipped).
 *
 * Without --open-prs it only reports what changed, for the coordinator to review first. With it, each
 * changed repo gets: `git add` of exactly the changed paths, `git commit -s` (with the attribution
 * line), identity-check (exit code checked), `git push -u`, `gh pr create` (skipped if a PR for the
 * branch exists). It never pushes to main and never merges.
 *
 * Usage:  node scripts/release/sync-prs.mjs <branch> "<title>" "<PR body>" [--open-prs]
 * Exit:   0 done · 1 something failed (see the lines) · 2 usage · 4 identity-check failed (nothing pushed after it)
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ATTRIBUTION, PR_FOOTER } from './first-release.mjs'
import { EXIT, UsageError, firstLine, guarded, identityCheck, parseCli, readJsonOrNull, repoSlug, runIfMain, say } from './lib.mjs'

export const HELP = `Usage: node scripts/release/sync-prs.mjs <branch> "<title>" "<PR body>" [--open-prs]

Syncs tooling's canonical files into every manifest target on <branch> (worktrees under
packages/_work/_sync-<branch>/) and reports which repos changed. With --open-prs it also commits
(signed off), runs identity-check, pushes and opens one PR per changed repo. Never merges.

Exit codes: 0 done · 1 some step failed · 2 usage · 4 identity-check failed`

/** Target folders from tooling's manifest, without the hub and tooling. */
export function syncTargets(manifest) {
  return (manifest.targets ?? [])
    .map((t) => (typeof t === 'string' ? { name: t, dir: t } : { name: t.name, dir: t.dir ?? t.name }))
    .filter((t) => t.dir !== '..' && t.name !== 'tooling')
}

/** Paths from `git status --porcelain` (handles renames "a -> b"). */
export function changedPaths(porcelain) {
  return String(porcelain)
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => l.slice(3).split(' -> ').pop()?.replace(/^"|"$/g, '') ?? '')
    .filter(Boolean)
}

/**
 * @param {import('./lib.mjs').Context} ctx
 * @param {{ branch: string, title: string, body: string, openPrs: boolean }} o
 */
export async function syncPrs(ctx, { branch, title, body, openPrs }) {
  const P = join(ctx.hub, 'packages')
  const root = join(P, '_work', `_sync-${branch.replace(/\//g, '-')}`)
  const tw = join(P, '_work', `_sync-tooling-${branch.replace(/\//g, '-')}`)
  const git = (cwd, args, timeoutMs = 120_000) => ctx.run('git', args, { cwd, timeoutMs })
  let failed = false
  mkdirSync(root, { recursive: true })
  await git(join(P, 'tooling'), ['fetch', '-q', 'origin'])
  if (!existsSync(tw)) await git(join(P, 'tooling'), ['worktree', 'add', '-q', '--detach', tw, 'origin/main'], 300_000)
  const targets = syncTargets(JSON.parse(readFileSync(join(tw, 'manifest.json'), 'utf8')))
  const ready = []
  for (const t of targets) {
    if (!existsSync(join(P, t.dir, '.git'))) {
      say(ctx, `skip ${t.dir} (no repo)`)
      continue
    }
    if ((await git(join(P, t.dir), ['fetch', '-q', 'origin', 'main'])).code !== 0) {
      say(ctx, `skip ${t.dir} (fetch failed)`)
      continue
    }
    const wt = join(root, t.dir)
    if (!existsSync(wt) && (await git(join(P, t.dir), ['worktree', 'add', '-q', '-b', branch, wt, 'origin/main'], 300_000)).code !== 0) {
      say(ctx, `skip ${t.dir} (worktree failed: the branch may exist already)`)
      continue
    }
    ready.push(t)
  }
  const sync = await ctx.run(process.execPath, ['scripts/sync.mjs', '--root', root, ...ready.flatMap((t) => ['--repo', t.name])], { cwd: tw, timeoutMs: 600_000 })
  for (const line of sync.stdout.split(/\r?\n/).slice(-40)) if (line.trim()) ctx.log(line)
  if (sync.code !== 0) {
    say(ctx, `sync.mjs failed: ${firstLine(sync.stderr)}`)
    return EXIT.STOPPED
  }
  for (const t of ready) {
    const wt = join(root, t.dir)
    const paths = changedPaths((await git(wt, ['status', '--porcelain'])).stdout)
    // A commit from an earlier, interrupted run still needs its push and PR (re-runs resume).
    const ahead = Number((await git(wt, ['rev-list', '--count', 'origin/main..HEAD'])).stdout.trim()) || 0
    if (paths.length === 0 && ahead === 0) {
      say(ctx, `${t.dir}: no change`)
      continue
    }
    say(ctx, `${t.dir}: ${paths.length > 0 ? paths.join(' ') : `${ahead} commit(s) not in a PR yet`}`)
    if (!openPrs) continue
    if (paths.length > 0) {
      await git(wt, ['add', '-A', '--', ...paths])
      if ((await git(wt, ['commit', '-q', '-s', '-m', `${title}\n\n${ATTRIBUTION}`])).code !== 0) {
        say(ctx, `${t.dir}: commit failed`)
        failed = true
        continue
      }
    }
    if (!(await identityCheck(ctx))) {
      say(ctx, `${t.dir}: identity-check failed: stopping before any more pushes`)
      return EXIT.IDENTITY
    }
    const push = await git(wt, ['push', '-q', '-u', 'origin', branch], 300_000)
    if (push.code !== 0) {
      say(ctx, `${t.dir}: push failed (${firstLine(push.stderr)})`)
      failed = true
      continue
    }
    const slug = repoSlug(t.dir)
    const existing = await readJsonOrNull(ctx, 'gh', ['pr', 'list', '--repo', slug, '--head', branch, '--state', 'all', '--json', 'url'], { tries: 3 })
    if (existing && existing.length > 0) {
      say(ctx, `${t.dir}: PR exists ${existing[0].url}`)
      continue
    }
    const fullBody = body.includes(PR_FOOTER) ? body : `${body}\n\n${PR_FOOTER}`
    const pr = await ctx.run('gh', ['pr', 'create', '--repo', slug, '--base', 'main', '--head', branch, '--title', title, '--body', fullBody], { timeoutMs: 60_000 })
    if (pr.code === 0) say(ctx, `${t.dir}: PR ${firstLine(pr.stdout)}`)
    else {
      say(ctx, `${t.dir}: PR create failed (${firstLine(pr.stderr)}); re-run to retry`)
      failed = true
    }
  }
  return failed ? EXIT.STOPPED : EXIT.OK
}

/** @param {string[]} argv @param {import('./lib.mjs').Context} ctx */
export async function main(argv, ctx) {
  return guarded(ctx, HELP, async () => {
    const { values, positionals } = parseCli(argv, { 'open-prs': { type: 'boolean' } })
    if (values.help) {
      ctx.log(HELP)
      return EXIT.OK
    }
    if (positionals.length !== 3) throw new UsageError('Give <branch> "<title>" "<PR body>"')
    const [branch, title, body] = positionals
    if (!/^[\w.-]+(\/[\w.-]+)*$/.test(branch) || branch === 'main') throw new UsageError(`Not a work branch name: ${branch}`)
    return syncPrs(ctx, { branch, title, body, openPrs: Boolean(values['open-prs']) })
  })
}

await runIfMain(import.meta.url, main)
