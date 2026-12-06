// Tests for scripts/branches.mjs against real git repos in a temp folder (no mocks: the script's
// whole job is driving git, so only real git proves it). Run: node --test scripts/branches.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import {
  closeBranch,
  discoverRepos,
  findRepo,
  inspectRepo,
  openBranch,
  parseArgs,
  parseWorktrees,
  samePath,
  UsageError,
  worktreeName,
} from './branches.mjs'

/** git with a fixed identity, so the tests never depend on (or touch) the machine's config. */
function sh(cwd, ...args) {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

describe('worktreeName', () => {
  test('repo@branch with slashes turned into dashes', () => {
    assert.equal(worktreeName('framework', 'v2/mail'), 'framework@v2-mail')
    assert.equal(worktreeName('hub', 'fix/release-0.2'), 'hub@fix-release-0.2')
  })
  test('a branch name can never climb out of packages/_work', () => {
    assert.equal(worktreeName('ui', '../../evil'), 'ui@evil')
    assert.ok(!worktreeName('ui', 'a\\..\\b').includes('\\'))
  })
  test('a name with nothing usable is an error, not an empty folder name', () => {
    assert.throws(() => worktreeName('ui', '///'), UsageError)
  })
})

describe('parseWorktrees', () => {
  test('reads branch, detached and prunable entries', () => {
    const text = [
      'worktree /a/main',
      'HEAD 1111',
      'branch refs/heads/main',
      '',
      'worktree /a/_work/x',
      'HEAD 2222',
      'detached',
      '',
      'worktree /a/_work/gone',
      'HEAD 3333',
      'branch refs/heads/v2/gone',
      'prunable gitdir file points to non-existent location',
      '',
    ].join('\n')
    const list = parseWorktrees(text)
    assert.equal(list.length, 3)
    assert.equal(list[0]?.branch, 'main')
    assert.equal(list[1]?.branch, null)
    assert.equal(list[2]?.branch, 'v2/gone')
    assert.equal(list[2]?.prunable, true)
    assert.equal(list[0]?.prunable, false)
  })
  test('CRLF output (git on Windows) parses the same', () => {
    assert.equal(parseWorktrees('worktree /a\r\nHEAD 1\r\nbranch refs/heads/main\r\n')[0]?.branch, 'main')
  })
})

describe('parseArgs', () => {
  test('list is the default command', () => {
    assert.deepEqual(parseArgs([]), { command: 'list', positional: [], flags: {} })
    assert.deepEqual(parseArgs(['framework', '--fetch']), { command: 'list', positional: ['framework'], flags: { fetch: true } })
  })
  test('open with --new --from --path', () => {
    assert.deepEqual(parseArgs(['open', 'ui', 'feat/x', '--new', '--from', 'v2/base', '--path']), {
      command: 'open',
      positional: ['ui', 'feat/x'],
      flags: { new: true, from: 'v2/base', path: true },
    })
  })
  test('a typo in a flag fails instead of being ignored', () => {
    assert.throws(() => parseArgs(['open', 'ui', 'x', '--nwe']), /Unknown flag --nwe/)
    assert.throws(() => parseArgs(['open', 'ui', 'x', '--from']), /--from needs a base branch/)
  })
})

describe('with real repos', () => {
  /** @type {string} */ let root
  /** @type {string} */ let hub
  /** @type {{ name: string, dir: string }} */ let repo
  /** @type {string} */ let origin

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'sv-branches-'))
    origin = join(root, 'origin.git')
    hub = join(root, 'hub')
    sh(root, 'init', '-q', '--bare', '-b', 'main', origin)
    // Seed origin: main, plus a remote-only branch.
    const seed = join(root, 'seed')
    sh(root, 'clone', '-q', origin, seed)
    sh(seed, 'switch', '-q', '-c', 'main')
    writeFileSync(join(seed, 'a.txt'), 'a\n')
    sh(seed, 'add', 'a.txt')
    sh(seed, 'commit', '-q', '-m', 'init')
    sh(seed, 'push', '-q', '-u', 'origin', 'main')
    sh(seed, 'switch', '-q', '-c', 'v2/remote-only')
    writeFileSync(join(seed, 'b.txt'), 'b\n')
    sh(seed, 'add', 'b.txt')
    sh(seed, 'commit', '-q', '-m', 'remote work')
    sh(seed, 'push', '-q', '-u', 'origin', 'v2/remote-only')
    // The hub with one package repo, plus a `_work` folder that must not count as a repo.
    mkdirSync(join(hub, 'packages', '_work'), { recursive: true })
    sh(hub, 'init', '-q', '-b', 'main')
    sh(join(hub, 'packages'), 'clone', '-q', origin, 'demo')
    repo = { name: 'demo', dir: join(hub, 'packages', 'demo') }
    sh(repo.dir, 'branch', 'v2/local')
    sh(repo.dir, 'push', '-q', '-u', 'origin', 'v2/local')
  })
  after(() => rmSync(root, { recursive: true, force: true }))

  test('discoverRepos finds the hub and package repos, never _work', () => {
    assert.deepEqual(
      discoverRepos(hub).map((r) => r.name),
      ['hub', 'demo'],
    )
    assert.throws(() => findRepo('nope', hub), /Unknown repo "nope". Use one of: hub, demo/)
  })

  test('open on the branch the main folder holds returns the main folder', () => {
    const result = openBranch(repo, 'main', { hub })
    assert.ok(samePath(result.path, repo.dir))
    assert.equal(result.created, false)
  })

  test('open on a local branch creates its worktree at the standard place, and is idempotent', () => {
    const first = openBranch(repo, 'v2/local', { hub })
    assert.equal(first.created, true)
    assert.ok(samePath(first.path, join(hub, 'packages', '_work', 'demo@v2-local')))
    assert.equal(sh(first.path, 'branch', '--show-current'), 'v2/local')
    const second = openBranch(repo, 'v2/local', { hub })
    assert.equal(second.created, false)
    assert.ok(samePath(second.path, first.path))
    // The main folder never moved.
    assert.equal(sh(repo.dir, 'branch', '--show-current'), 'main')
  })

  test('open on a branch that only exists on origin creates a tracking branch', () => {
    const { path } = openBranch(repo, 'v2/remote-only', { hub })
    assert.equal(sh(path, 'rev-parse', '--abbrev-ref', '@{upstream}'), 'origin/v2/remote-only')
    assert.ok(existsSync(join(path, 'b.txt')))
  })

  test('open --new starts from origin/main and does NOT track main (a push must never aim at main)', () => {
    const { path } = openBranch(repo, 'feat/new-thing', { hub, create: true, from: 'origin/main' })
    assert.equal(sh(path, 'branch', '--show-current'), 'feat/new-thing')
    assert.throws(() => sh(path, 'rev-parse', '--abbrev-ref', '@{upstream}'))
    assert.throws(() => openBranch(repo, 'feat/new-thing', { hub, create: true }), /already exists/)
  })

  test('open fails clearly for missing branches, bad names and bad bases', () => {
    assert.throws(() => openBranch(repo, 'nope/none', { hub }), /no branch nope\/none.*--new/)
    assert.throws(() => openBranch(repo, 'bad..name', { hub }), /not a valid branch name/)
    assert.throws(() => openBranch(repo, 'feat/x', { hub, create: true, from: 'origin/nope' }), /Base "origin\/nope" does not exist/)
  })

  test('open refuses to reuse a standard folder that holds something else', () => {
    mkdirSync(join(hub, 'packages', '_work', 'demo@v2-occupied'))
    sh(repo.dir, 'branch', 'v2/occupied')
    assert.throws(() => openBranch(repo, 'v2/occupied', { hub }), /already exists but does not hold v2\/occupied/)
  })

  test('list: where each branch is, pushed state, and advice for a main folder not on main', () => {
    const report = inspectRepo(repo)
    const local = report.branches.find((b) => b.name === 'v2/local')
    assert.equal(local?.remote, 'pushed')
    assert.ok(local?.folder !== null && local?.folder !== undefined)
    assert.equal(local?.merged, true) // same commit as main: nothing left to merge
    const fresh = report.branches.find((b) => b.name === 'feat/new-thing')
    assert.equal(fresh?.remote, 'not on GitHub')
    assert.equal(fresh?.unpushed, true)
    assert.deepEqual(report.advice, [])

    const other = join(hub, 'packages', 'other')
    sh(join(hub, 'packages'), 'clone', '-q', origin, 'other')
    sh(other, 'switch', '-q', 'v2/remote-only')
    const advice = inspectRepo({ name: 'other', dir: other }).advice
    assert.equal(advice.length, 1)
    assert.match(advice[0] ?? '', /main folder is on v2\/remote-only, not main/)
  })

  test('close refuses uncommitted changes, unpushed commits and the main folder', () => {
    assert.throws(() => closeBranch(repo, 'main'), /main folder, which is never removed/)
    assert.throws(() => closeBranch(repo, 'feat/new-thing'), /never been pushed/)

    const { path } = openBranch(repo, 'v2/local', { hub })
    writeFileSync(join(path, 'wip.txt'), 'wip\n')
    assert.throws(() => closeBranch(repo, 'v2/local'), /1 uncommitted change/)
    sh(path, 'add', 'wip.txt')
    sh(path, 'commit', '-q', '-m', 'wip')
    assert.throws(() => closeBranch(repo, 'v2/local'), /1 commit\(s\) not on origin\/v2\/local/)
    sh(path, 'push', '-q')

    const closed = closeBranch(repo, 'v2/local')
    assert.ok(samePath(closed.path, path))
    assert.equal(existsSync(path), false)
    // The branch itself is kept.
    assert.notEqual(sh(repo.dir, 'rev-parse', '--verify', 'refs/heads/v2/local'), '')
    assert.throws(() => closeBranch(repo, 'v2/local'), /no folder holds v2\/local/)
  })

  test('a worktree folder deleted by hand is pruned and can be opened again', () => {
    const { path } = openBranch(repo, 'v2/local', { hub })
    rmSync(path, { recursive: true, force: true })
    assert.match(inspectRepo(repo).advice.join('\n'), /worktree prune/)
    const again = openBranch(repo, 'v2/local', { hub })
    assert.equal(again.created, true)
    assert.ok(existsSync(again.path))
  })
})
