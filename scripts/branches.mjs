#!/usr/bin/env node
/**
 * branches: one place to see, open and close every branch of every Strutvane repo, so switching
 * between branches is a `cd`, never a `git checkout`.
 *
 * Why: the hub holds ~30 repos, several of them with 10+ live branches, and more than one session
 * (and Claude account) works at the same time. `git checkout` in a shared folder pulls the floor
 * from under whoever else is working there, and git refuses to check out a branch that another
 * worktree already holds. So the layout is:
 *
 *   packages/<repo>/                      the repo's main folder; stays on `main`
 *   packages/_work/<repo>@<branch-slug>/  one git worktree per other branch (slug: `/` → `-`)
 *
 * Every branch therefore has a fixed folder, and "switch to branch X" means "go to X's folder".
 * Older worktrees with other names (for example `_work/fw-mail`) keep working: the script finds a
 * branch by asking git where it is checked out, never by guessing from the folder name.
 *
 * Commands (all read-only except `open` and `close`; none of them ever deletes a branch,
 * stashes, resets or force-removes anything):
 *
 *   node scripts/branches.mjs [list] [repo] [--fetch]
 *       Every branch: where it is checked out, uncommitted changes, pushed or not, merged or not.
 *       Ends with advice (main folders not on `main`, stale worktree records). --fetch first runs
 *       `git fetch --prune origin` in each repo so "pushed" and "merged" are current.
 *   node scripts/branches.mjs open <repo> <branch> [--new [--from <base>]] [--path]
 *       Prints the folder that holds <branch>, creating its worktree when it has none (from the
 *       local branch, else from origin/<branch>). --new creates a new branch from origin/main (or
 *       <base>). --path prints only the folder, for `cd (node scripts/branches.mjs open … --path)`.
 *   node scripts/branches.mjs close <repo> <branch>
 *       Removes the branch's worktree folder. Refuses when the folder has uncommitted changes,
 *       when the branch has commits that are not on GitHub, or when it is the repo's main folder.
 *       The branch itself is kept.
 *
 * <repo> is a folder name under packages/ (framework, auth, create-strutvane, …) or `hub`.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Thrown for user mistakes; the CLI prints the message (which says how to fix it) and exits 1. */
export class UsageError extends Error {}

/**
 * The hub's main folder. Resolved through git's common dir rather than `..`, so the script works
 * the same when it is run from a hub worktree (for example packages/_work/hub@some-branch).
 */
function findHub() {
  const here = resolve(import.meta.dirname, '..')
  const common = git(here, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  return common === null ? here : dirname(resolve(common))
}

/** Run git in `cwd`; returns trimmed stdout, or null when git exits non-zero (never throws). */
export function git(cwd, ...args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

/** Like `git`, but a failure is an error with git's own message, for the steps that change things. */
function gitOrThrow(cwd, ...args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch (error) {
    const stderr = error instanceof Error && 'stderr' in error ? String(error.stderr).trim() : ''
    throw new UsageError(`git ${args.join(' ')} failed in ${cwd}${stderr ? `:\n${stderr}` : ''}`)
  }
}

/**
 * A path in its one canonical spelling: absolute, symlinks and Windows 8.3 short names
 * (`VISHWA~1`) expanded, lower-cased on Windows. git prints long names while `os.tmpdir()` and
 * some shells give short ones, so a plain string compare would call one folder two folders.
 */
function canonical(p) {
  let r = resolve(p)
  try {
    r = realpathSync.native(r)
  } catch {
    // The folder may not exist (a pruned worktree); compare the resolved spelling instead.
  }
  return process.platform === 'win32' ? r.toLowerCase() : r
}

/** Compare two filesystem paths the way the OS does. */
export function samePath(a, b) {
  return canonical(a) === canonical(b)
}

/**
 * The folder name for a branch's worktree: `<repo>@<branch>` with `/` turned into `-` and anything
 * outside [A-Za-z0-9._-] dropped, so a branch name can never steer the path outside packages/_work.
 */
export function worktreeName(repo, branch) {
  const slug = branch.replaceAll('/', '-').replace(/[^A-Za-z0-9._-]/g, '').replace(/^[.-]+/, '')
  if (slug === '') throw new UsageError(`Branch name "${branch}" leaves no usable folder name.`)
  return `${repo}@${slug}`
}

/**
 * Parse `git worktree list --porcelain` into `{ path, head, branch, prunable }` records.
 * `branch` is the short name, or null for a detached HEAD; `prunable` means the folder is gone.
 */
export function parseWorktrees(porcelain) {
  const result = []
  for (const block of porcelain.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/).filter(Boolean)
    const first = lines[0]
    if (first === undefined || !first.startsWith('worktree ')) continue
    const entry = { path: resolve(first.slice('worktree '.length)), head: '', branch: null, prunable: false }
    for (const line of lines.slice(1)) {
      if (line.startsWith('HEAD ')) entry.head = line.slice(5)
      else if (line.startsWith('branch ')) entry.branch = line.slice(7).replace(/^refs\/heads\//, '')
      else if (line === 'prunable' || line.startsWith('prunable ')) entry.prunable = true
    }
    result.push(entry)
  }
  return result
}

/** Every repo the script manages: the hub plus each git repo directly under packages/. */
export function discoverRepos(hub) {
  const repos = [{ name: 'hub', dir: hub }]
  const pkgDir = join(hub, 'packages')
  if (existsSync(pkgDir)) {
    for (const name of readdirSync(pkgDir).sort()) {
      // `_work`, `_carry` and similar hold worktrees and copies, not repos of their own.
      if (name.startsWith('_')) continue
      const dir = join(pkgDir, name)
      if (existsSync(join(dir, '.git'))) repos.push({ name, dir })
    }
  }
  return repos
}

/** Look up a repo by name; the error lists the valid names so a typo is easy to fix. */
export function findRepo(name, hub) {
  const repos = discoverRepos(hub)
  const repo = repos.find((r) => r.name === name)
  if (repo === undefined) {
    throw new UsageError(`Unknown repo "${name}". Use one of: ${repos.map((r) => r.name).join(', ')}`)
  }
  return repo
}

/** Number of lines in `git status --porcelain` for a folder (0 when clean or unreadable). */
function dirtyCount(dir) {
  return (git(dir, 'status', '--porcelain') ?? '').split('\n').filter(Boolean).length
}

/**
 * Everything `list` shows about one repo. Uses only local refs (`origin/*` as of the last fetch),
 * so it is fast and works offline; `--fetch` refreshes them first.
 */
export function inspectRepo(repo) {
  const worktrees = parseWorktrees(git(repo.dir, 'worktree', 'list', '--porcelain') ?? '')
  const mainline = git(repo.dir, 'rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main') !== null ? 'origin/main' : 'main'
  const merged = new Set((git(repo.dir, 'for-each-ref', '--format=%(refname:short)', '--merged', mainline, 'refs/heads') ?? '').split('\n').filter(Boolean))
  const refs = (git(repo.dir, 'for-each-ref', '--format=%(refname:short)%09%(upstream:short)%09%(upstream:track,nobracket)', 'refs/heads') ?? '')
    .split('\n')
    .filter(Boolean)
  const branches = refs.map((line) => {
    const [name = '', upstream = '', track = ''] = line.split('\t')
    const wt = worktrees.find((w) => w.branch === name && !w.prunable)
    let remote
    if (upstream === '') remote = 'not on GitHub'
    else if (track === 'gone') remote = 'gone from GitHub'
    else if (track === '') remote = 'pushed'
    else remote = track // e.g. "ahead 2", "behind 44", "ahead 1, behind 3"
    return {
      name,
      folder: wt?.path ?? null,
      // git always lists the main folder first, so this needs no path comparison.
      inMainFolder: wt !== undefined && wt === worktrees[0],
      dirty: wt ? dirtyCount(wt.path) : 0,
      remote,
      unpushed: upstream === '' || /ahead/.test(track),
      merged: name !== 'main' && merged.has(name),
    }
  })
  const mainFolder = worktrees[0]
  const advice = []
  if (mainFolder !== undefined && mainFolder.branch !== 'main' && repo.name !== 'hub') {
    advice.push(
      `${repo.name}: its main folder is on ${mainFolder.branch ?? 'a detached HEAD'}, not main. When nobody is working there, move it: ` +
        `git -C "${repo.dir}" switch main, then node scripts/branches.mjs open ${repo.name} ${mainFolder.branch ?? '<branch>'}`,
    )
  }
  if (worktrees.some((w) => w.prunable)) {
    advice.push(`${repo.name}: git still lists worktree folders that no longer exist; clear them with git -C "${repo.dir}" worktree prune`)
  }
  return { repo, branches, advice }
}

/** Render one repo for `list`. */
function printRepo({ repo, branches }, hub) {
  console.log(`\n${repo.name}`)
  for (const b of branches) {
    const where = b.folder === null ? '(no folder: open it to work on it)' : b.inMainFolder ? '(main folder)' : relativeTo(hub, b.folder)
    const flags = [b.remote, b.dirty ? `${b.dirty} uncommitted` : '', b.merged ? 'merged into main' : ''].filter(Boolean).join(', ')
    console.log(`  ${b.name.padEnd(34)} ${where.padEnd(48)} ${flags}`)
  }
}

/** `path` relative to the hub with forward slashes, or the full path when it lives elsewhere. */
function relativeTo(hub, path) {
  const rel = relative(canonical(hub), canonical(path))
  return rel === '' || rel.startsWith('..') || isAbsolute(rel) ? path : rel.replaceAll('\\', '/')
}

/**
 * `open`: return the folder that holds `branch`, creating a worktree at the standard place when
 * none does. Never switches the branch of an existing folder.
 */
export function openBranch(repo, branch, { hub, create = false, from = 'origin/main' }) {
  if (git(repo.dir, 'check-ref-format', '--branch', branch) === null) throw new UsageError(`"${branch}" is not a valid branch name.`)
  const worktrees = parseWorktrees(git(repo.dir, 'worktree', 'list', '--porcelain') ?? '')
  const existing = worktrees.find((w) => w.branch === branch && !w.prunable)
  const hasLocal = git(repo.dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`) !== null
  if (existing !== undefined) {
    if (create) throw new UsageError(`Branch ${branch} already exists in ${repo.name} (at ${existing.path}); drop --new to open it.`)
    return { path: existing.path, created: false }
  }
  if (worktrees.some((w) => w.branch === branch && w.prunable)) {
    // A deleted folder still "holds" the branch until pruned; prune only that bookkeeping.
    gitOrThrow(repo.dir, 'worktree', 'prune')
  }
  const target = join(hub, 'packages', '_work', worktreeName(repo.name, branch))
  if (existsSync(target)) {
    throw new UsageError(`${target} already exists but does not hold ${branch}. Move or close it first (node scripts/branches.mjs list ${repo.name}).`)
  }
  if (create) {
    if (hasLocal) throw new UsageError(`Branch ${branch} already exists in ${repo.name}; drop --new to open it.`)
    if (git(repo.dir, 'rev-parse', '--verify', '--quiet', `${from}^{commit}`) === null) {
      throw new UsageError(`Base "${from}" does not exist in ${repo.name}. Fetch first (list --fetch) or pass --from <branch>.`)
    }
    // --no-track: a new branch must not track its base (origin/main), or `git push` would aim at main.
    gitOrThrow(repo.dir, 'worktree', 'add', '--no-track', '-b', branch, target, from)
  } else if (hasLocal) {
    gitOrThrow(repo.dir, 'worktree', 'add', target, branch)
  } else if (git(repo.dir, 'rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`) !== null) {
    gitOrThrow(repo.dir, 'worktree', 'add', '--track', '-b', branch, target, `origin/${branch}`)
  } else {
    throw new UsageError(`${repo.name} has no branch ${branch}, locally or on origin. Run list --fetch, or pass --new to create it.`)
  }
  return { path: target, created: true }
}

/**
 * `close`: remove the worktree folder that holds `branch`, keeping the branch. Fails closed: any
 * uncommitted change or unpushed commit stops it, because removing the folder would lose or hide it.
 */
export function closeBranch(repo, branch) {
  const worktrees = parseWorktrees(git(repo.dir, 'worktree', 'list', '--porcelain') ?? '')
  const wt = worktrees.find((w) => w.branch === branch)
  if (wt === undefined) throw new UsageError(`${repo.name}: no folder holds ${branch}; nothing to close.`)
  // git lists the main folder first; checking position (not path spelling) can't be fooled.
  if (wt === worktrees[0] || samePath(wt.path, repo.dir)) throw new UsageError(`${branch} is in ${repo.name}'s main folder, which is never removed.`)
  if (wt.prunable) {
    gitOrThrow(repo.dir, 'worktree', 'prune')
    return { path: wt.path }
  }
  const dirty = dirtyCount(wt.path)
  if (dirty > 0) throw new UsageError(`${wt.path} has ${dirty} uncommitted change(s). Commit (or discard) them first.`)
  const upstream = git(repo.dir, 'rev-parse', '--abbrev-ref', `${branch}@{upstream}`)
  if (upstream === null) throw new UsageError(`${branch} has never been pushed. Push it first (git -C "${wt.path}" push -u origin ${branch}).`)
  const ahead = git(repo.dir, 'rev-list', '--count', `${upstream}..${branch}`)
  if (ahead !== '0') throw new UsageError(`${branch} has ${ahead ?? 'some'} commit(s) not on ${upstream}. Push them first.`)
  gitOrThrow(repo.dir, 'worktree', 'remove', wt.path)
  return { path: wt.path }
}

/** Parse argv into `{ command, positional, flags }`; unknown flags are an error, never ignored. */
export function parseArgs(argv) {
  const known = new Set(['--fetch', '--new', '--path', '--from'])
  const positional = []
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? ''
    if (arg.startsWith('--')) {
      if (!known.has(arg)) throw new UsageError(`Unknown flag ${arg}. Known: ${[...known].join(', ')}`)
      if (arg === '--from') {
        const value = argv[++i]
        if (value === undefined || value.startsWith('--')) throw new UsageError('--from needs a base branch, e.g. --from origin/main')
        flags.from = value
      } else flags[arg.slice(2)] = true
    } else positional.push(arg)
  }
  const command = ['list', 'open', 'close'].includes(positional[0] ?? '') ? (positional.shift() ?? 'list') : 'list'
  return { command, positional, flags }
}

function main(argv) {
  const { command, positional, flags } = parseArgs(argv)
  const HUB = findHub()
  if (command === 'list') {
    const repos = positional[0] === undefined ? discoverRepos(HUB) : [findRepo(positional[0], HUB)]
    if (flags.fetch) for (const repo of repos) git(repo.dir, 'fetch', '--quiet', '--prune', 'origin')
    const reports = repos.map(inspectRepo)
    for (const report of reports) printRepo(report, HUB)
    const advice = reports.flatMap((r) => r.advice)
    if (advice.length > 0) {
      console.log('\nAdvice')
      for (const line of advice) console.log(`  - ${line}`)
    }
    return
  }
  const [repoName, branch] = positional
  if (repoName === undefined || branch === undefined) throw new UsageError(`Usage: node scripts/branches.mjs ${command} <repo> <branch>`)
  const repo = findRepo(repoName, HUB)
  if (command === 'open') {
    const { path, created } = openBranch(repo, branch, { hub: HUB, create: flags.new === true, from: flags.from ?? "origin/main" })
    if (flags.path) console.log(path)
    else {
      console.log(`${created ? 'Created' : 'Already open'}: ${repo.name} ${branch} → ${path}`)
      console.log(`  cd "${path}"`)
      if (created) console.log('  (new folder: run npm ci there before the gate)')
    }
    return
  }
  const { path } = closeBranch(repo, branch)
  console.log(`Closed ${path} (branch ${branch} is kept).`)
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    console.error(error.message)
    process.exitCode = 1
  }
}
