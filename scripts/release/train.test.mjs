// Tests for first-release, gate, dev-chain, cancel-noop-releases, cpu-guard and sync-prs with a fake
// gh/git/npm and temporary folders. Run: node --test scripts/release/
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { cancelPass, main as cancelMain } from './cancel-noop-releases.mjs'
import { busyPercent, guard } from './cpu-guard.mjs'
import { parseChainSpec, main as chainMain } from './dev-chain.mjs'
import { FORBIDDEN, callsMatching, fakeContext, indexOf } from './fake-context.mjs'
import { main as firstMain } from './first-release.mjs'
import { lockPath, main as gateMain, parseGateSpec, testsLine, withLock } from './gate.mjs'
import { changedPaths, syncTargets } from './sync-prs.mjs'

const temps = []
/** A throwaway hub with packages/<dir> and packages/_work/dep-<dir>. */
function tempHub(dir = 'tags') {
  const hub = mkdtempSync(join(tmpdir(), 'sv-release-test-'))
  temps.push(hub)
  mkdirSync(join(hub, 'packages', dir), { recursive: true })
  mkdirSync(join(hub, 'packages', '_work', `dep-${dir}`), { recursive: true })
  return hub
}
after(() => {
  for (const t of temps) rmSync(t, { recursive: true, force: true })
})

const GATED = 'a'.repeat(40)
const MAINSHA = 'b'.repeat(40)
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64')

describe('first-release: the order that never stages 0.0.0', () => {
  /** A fake world where the feature PR is CLEAN at the gated head. */
  function world({ releaseVar = null, version = '0.1.0', identity = 0 } = {}) {
    const hub = tempHub()
    const wt = join(hub, 'packages', '_work', 'dep-tags')
    let merged = false
    let varValue = releaseVar
    let prCreated = false
    const ctx = fakeContext({
      hub,
      handlers: [
        { match: /identity-check/, reply: { code: identity } },
        { match: /^git rev-parse HEAD/, reply: { stdout: GATED } },
        { match: /^git rev-parse FETCH_HEAD/, reply: { stdout: MAINSHA } },
        { match: /^git (fetch|checkout|add|commit|push)/, reply: { code: 0 } },
        { match: /variable list/, reply: () => ({ stdout: varValue === null ? [] : [{ name: 'RELEASE_ENABLED', value: varValue }] }) },
        { match: /variable set RELEASE_ENABLED/, reply: () => ((varValue = 'true'), { code: 0 }) },
        { match: /pr list .*--head release\//, reply: () => ({ stdout: prCreated ? [{ number: 9, url: 'https://github.com/x/pull/9', state: 'OPEN' }] : [] }) },
        { match: /pr create/, reply: () => ((prCreated = true), { code: 0 }) },
        { match: /pr merge 4/, reply: () => ((merged = true), { code: 0 }) },
        { match: /pr view 4/, reply: () => ({ stdout: merged ? { state: 'MERGED', headRefOid: GATED, mergeCommit: { oid: MAINSHA } } : { state: 'OPEN', headRefOid: GATED, mergeStateStatus: 'CLEAN' } }) },
        {
          match: /changeset version/,
          reply: () => {
            writeFileSync(join(wt, 'package.json'), JSON.stringify({ name: '@strutvane/tags', version }))
            return { code: 0 }
          },
        },
        { match: /install --package-lock-only/, reply: { code: 0 } },
        { match: /run list .*--branch release/, reply: { stdout: [{ databaseId: 55, workflowName: 'CI' }] } },
      ],
    })
    return ctx
  }

  test('merge (variable unset) → version commit → push → set RELEASE_ENABLED → version PR', async () => {
    const ctx = world()
    assert.equal(await firstMain(['tags', '4', '0.1.0', '--why', 'First release.'], ctx), 0)
    const merge = indexOf(ctx, /pr merge 4 .*--match-head-commit a{40}/)
    const commit = indexOf(ctx, /^git commit -q -s/)
    const push = indexOf(ctx, /^git push -q -u origin release\/0\.1\.0/)
    const setVar = indexOf(ctx, /variable set RELEASE_ENABLED/)
    const pr = indexOf(ctx, /pr create/)
    assert.ok(merge >= 0 && merge < commit && commit < push && push < setVar && setVar < pr, 'steps run in the safe order')
    assert.match(ctx.calls[commit].args.join(' '), /chore\(release\): @strutvane\/tags@0\.1\.0[\s\S]*Co-Authored-By: Claude/)
    assert.match(ctx.calls[pr].args.join(' '), /Generated with \[Claude Code\]/)
    assert.equal(callsMatching(ctx, FORBIDDEN).length, 0)
    assert.equal(callsMatching(ctx, /pr merge 9|pr merge .*release/).length, 0, 'never merges the version PR itself')
  })

  test('refuses (and merges nothing) when RELEASE_ENABLED already exists, even as "false"', async () => {
    for (const value of ['true', 'false']) {
      const ctx = world({ releaseVar: value })
      assert.equal(await firstMain(['tags', '4', '0.1.0', '--why', 'x'], ctx), 1)
      assert.equal(callsMatching(ctx, /pr merge|git push|variable set/).length, 0)
    }
  })

  test('an empty variable list (gh timeout) is retried, never read as "unset"', async () => {
    const ctx = world()
    ctx.handlers.unshift({ match: /variable list/, reply: { stdout: '' } })
    assert.equal(await firstMain(['tags', '4', '0.1.0', '--why', 'x'], ctx), 3)
    assert.equal(callsMatching(ctx, /pr merge/).length, 0)
  })

  test('stops before the commit when changeset version gives another number', async () => {
    const ctx = world({ version: '0.2.0' })
    assert.equal(await firstMain(['tags', '4', '0.1.0', '--why', 'x'], ctx), 1)
    assert.equal(callsMatching(ctx, /git commit|git push|variable set/).length, 0)
  })

  test('identity-check failure: exit 4, nothing merged', async () => {
    const ctx = world({ identity: 1 })
    assert.equal(await firstMain(['tags', '4', '0.1.0', '--why', 'x'], ctx), 4)
    assert.equal(callsMatching(ctx, /pr merge/).length, 0)
  })

  test('re-running after the version PR exists only checks the variable', async () => {
    const ctx = world()
    assert.equal(await firstMain(['tags', '4', '0.1.0', '--why', 'x'], ctx), 0)
    const before = ctx.calls.length
    assert.equal(await firstMain(['tags', '4', '0.1.0', '--why', 'x'], ctx), 0)
    assert.equal(callsMatching({ calls: ctx.calls.slice(before) }, /pr merge|git commit|pr create/).length, 0)
  })

  test('0.0.0 and a missing --why are usage errors', async () => {
    assert.equal(await firstMain(['tags', '4', '0.0.0', '--why', 'x'], fakeContext()), 2)
    assert.equal(await firstMain(['tags', '4', '0.1.0'], fakeContext()), 2)
  })
})

describe('gate: lane-locked 3x gate on capped CPU', () => {
  function gateWorld({ head = GATED, results = [0, 0, 0], ciCode = 0 } = {}) {
    const hub = tempHub()
    const q = [...results]
    const ctx = fakeContext({
      hub,
      handlers: [
        { match: /^git fetch/, reply: { code: 0 } },
        { match: /^git rev-parse FETCH_HEAD/, reply: { stdout: head } },
        { match: /^git rev-parse HEAD/, reply: { stdout: head } },
        { match: /^git checkout/, reply: { code: 0 } },
        { match: /npm ci$/, reply: { code: ciCode } },
        {
          match: /npm run ci$/,
          reply: () => {
            assert.ok(existsSync(lockPath(hub, 'b')), 'the lane lock is held while the gate runs')
            const code = q.shift() ?? 0
            return { code, stdout: code === 0 ? '      Tests  42 passed (42)\n' : '      Tests  1 failed | 41 passed (42)\n' }
          },
        },
      ],
    })
    return ctx
  }

  test('three green runs on lane b give GREEN3 and release the lock', async () => {
    const ctx = gateWorld()
    assert.equal(await gateMain([`tags:dependabot/npm/x:${GATED.slice(0, 7)}`, '--lane', 'b'], ctx), 0)
    assert.equal(callsMatching(ctx, /npm run ci/).length, 3)
    assert.ok(callsMatching(ctx, /npm run ci/).every((c) => c.line.includes('taskset -c 4-7')), 'runs capped on lane b cores')
    assert.ok(ctx.logs.some((l) => l.includes('VERDICT GREEN3')))
    assert.equal(existsSync(lockPath(ctx.hub, 'b')), false)
  })

  test('the first red run stops the repo (RED) and still releases the lock', async () => {
    const ctx = gateWorld({ results: [0, 1, 0] })
    assert.equal(await gateMain([`tags:main:${GATED.slice(0, 7)}`, '--lane', 'b'], ctx), 1)
    assert.equal(callsMatching(ctx, /npm run ci/).length, 2)
    assert.equal(existsSync(lockPath(ctx.hub, 'b')), false)
  })

  test('a moved PR head is skipped before any test runs', async () => {
    const ctx = gateWorld({ head: 'c'.repeat(40) })
    assert.equal(await gateMain([`tags:main:${GATED.slice(0, 7)}`], ctx), 1)
    assert.equal(callsMatching(ctx, /npm/).length, 0)
  })

  test('withLock waits for a held lock and gives up at the deadline', async () => {
    const hub = tempHub()
    const path = lockPath(hub, 'a')
    mkdirSync(path)
    const ctx = fakeContext({ hub })
    assert.equal(await withLock(ctx, path, { deadline: ctx.now() + 10 * 60_000 }, async () => 'ran'), null)
    rmSync(path, { recursive: true })
    assert.equal(await withLock(ctx, path, { deadline: ctx.now() + 60_000 }, async () => 'ran'), 'ran')
    assert.equal(existsSync(path), false)
  })

  test('helpers: lock names match the bash gates; spec and summary parsing', () => {
    assert.match(lockPath('/h', 'a'), /_work[\\/]\.gate-lock$/)
    assert.match(lockPath('/h', 'c'), /_work[\\/]\.gate-lock-c$/)
    assert.deepEqual(parseGateSpec('tags:dependabot/npm_and_yarn/x-1.2:abc1234'), { dir: 'tags', branch: 'dependabot/npm_and_yarn/x-1.2', sha: 'abc1234' })
    assert.equal(testsLine(' Test Files  3 passed\n      Tests  12 passed (12)\n'), 'Tests 12 passed (12)')
  })
})

describe('dev-chain', () => {
  test('a red gate ships nothing', async () => {
    const hub = tempHub()
    const ctx = fakeContext({
      hub,
      handlers: [
        { match: /^git rev-parse/, reply: { stdout: GATED } },
        { match: /^git/, reply: { code: 0 } },
        { match: /npm ci$/, reply: { code: 0 } },
        { match: /npm run ci$/, reply: { code: 1, stdout: 'Tests 1 failed' } },
      ],
    })
    assert.equal(await chainMain([`tags:7:feat/x:${GATED.slice(0, 7)}:6`], ctx), 1)
    assert.equal(callsMatching(ctx, /pr (view|merge)/).length, 0)
  })
  test('spec parsing', () => {
    assert.deepEqual(parseChainSpec('tags:7:feat/x:abc1234:6'), { dir: 'tags', pr: '7', branch: 'feat/x', sha: 'abc1234', versionPr: '6' })
    assert.equal(parseChainSpec('tags:7:feat/x:abc1234').versionPr, undefined)
  })
})

describe('cancel-noop-releases: cancels only a provably useless run', () => {
  const SHA = 'd'.repeat(40)
  const PARENT = 'e'.repeat(40)
  function world({ now = '0.1.0', before = '0.1.0', npm = { stdout: '"0.1.0"' }, contents = true } = {}) {
    return fakeContext({
      handlers: [
        { match: /run list .*release\.yml/, reply: { stdout: [{ databaseId: 31, status: 'queued', headSha: SHA }, { databaseId: 30, status: 'completed', headSha: PARENT }] } },
        { match: new RegExp(`commits/${SHA}`), reply: { stdout: { parents: [{ sha: PARENT }] } } },
        { match: new RegExp(`contents/package\\.json\\?ref=${SHA}`), reply: contents ? { stdout: { content: b64({ name: '@strutvane/tags', version: now }) } } : { code: 1, stderr: 'timeout' } },
        { match: new RegExp(`contents/package\\.json\\?ref=${PARENT}`), reply: { stdout: { content: b64({ name: '@strutvane/tags', version: before }) } } },
        { match: /npm view/, reply: npm },
        { match: /run cancel/, reply: { code: 0 } },
      ],
    })
  }
  test('version unchanged vs first parent AND on npm → cancelled', async () => {
    const ctx = world()
    assert.deepEqual(await cancelPass(ctx, ['vishwajit-vm/strutvane-tags']), [31])
    assert.equal(callsMatching(ctx, /run cancel 30/).length, 0, 'finished runs are left alone')
  })
  test('a version bump is never cancelled', async () => {
    const ctx = world({ now: '0.1.1' })
    assert.deepEqual(await cancelPass(ctx, ['o/r']), [])
  })
  test('a version not on npm yet (never staged, or npm 403) is never cancelled', async () => {
    assert.deepEqual(await cancelPass(world({ npm: { code: 1, stderr: 'npm error code E404' } }), ['o/r']), [])
  })
  test('anything unknown (npm or GitHub unreachable) leaves the run running', async () => {
    assert.deepEqual(await cancelPass(world({ npm: { code: 1, stderr: 'ETIMEDOUT' } }), ['o/r']), [])
    assert.deepEqual(await cancelPass(world({ contents: false }), ['o/r']), [])
  })
  test('--once does one pass; no repo is a usage error', async () => {
    assert.equal(await cancelMain(['tags', '--once'], world()), 0)
    assert.equal(await cancelMain([], fakeContext()), 2)
  })
})

describe('cpu-guard', () => {
  test('busyPercent over all cores', () => {
    assert.equal(busyPercent({ idle: 0, total: 0 }, { idle: 50, total: 200 }), 75)
    assert.equal(busyPercent({ idle: 0, total: 0 }, { idle: 0, total: 0 }), 0)
  })
  test('trips after N high samples in a row; a low sample resets the count', async () => {
    const loads = [95, 95, 40, 95, 95, 95]
    let t = { idle: 0, total: 0 }
    let i = 0
    let half = false
    const ctx = Object.assign(fakeContext(), {
      sampleCpu: () => {
        if (half) {
          const load = loads[i++]
          t = { idle: t.idle + (100 - load), total: t.total + 100 }
        }
        half = !half
        return t
      },
    })
    assert.equal(await guard(ctx, { threshold: 90, samples: 3, intervalMs: 60_000, maxHours: 12 }), 0)
    assert.equal(i, 6)
  })
})

describe('sync-prs helpers', () => {
  test('targets skip the hub and tooling; dir defaults to name', () => {
    const t = syncTargets({ targets: [{ name: 'framework' }, { name: 'hub', dir: '..' }, { name: 'tooling' }, 'ui', { name: 'x', dir: 'y' }] })
    assert.deepEqual(t, [{ name: 'framework', dir: 'framework' }, { name: 'ui', dir: 'ui' }, { name: 'x', dir: 'y' }])
  })
  test('changedPaths reads porcelain output, renames included', () => {
    assert.deepEqual(changedPaths(' M .github/workflows/ci.yml\n?? .npmrc\nR  a.txt -> b.txt\n'), ['.github/workflows/ci.yml', '.npmrc', 'b.txt'])
  })
})
