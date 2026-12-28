// Tests for ship-version.mjs and stage-watch.mjs with a fake gh. Run: node --test scripts/release/
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { FORBIDDEN, callsMatching, fakeContext, indexOf } from './fake-context.mjs'
import { main as shipMain } from './ship-version.mjs'
import { main as watchMain, watchRelease } from './stage-watch.mjs'

const HEAD = 'aaaaaaa1111111111111111111111111111111111'.slice(0, 40)
const MERGE = 'bbbbbbb2222222222222222222222222222222222'.slice(0, 40)
const macCancelled = { name: 'verify (macos-latest, node 24)', conclusion: 'cancelled', steps: [] }
const linuxFailed = { name: 'verify (ubuntu-latest, node 24)', conclusion: 'failure', steps: [{}, {}] }

/** gh answers for a release run on MERGE that finishes with `log`. */
function releaseHandlers(log) {
  return [
    { match: /run list .*release\.yml/, reply: { stdout: [{ databaseId: 900, status: 'completed', conclusion: 'success', headSha: MERGE }] } },
    { match: /run view 900 .*--json jobs/, reply: { stdout: { jobs: [] } } },
    { match: /run view 900 .*--log/, reply: { stdout: log } },
  ]
}

describe('ship-version', () => {
  test('merges a CLEAN PR at its head with --match-head-commit, then prints the staging id', async () => {
    let merged = false
    const ctx = fakeContext({
      handlers: [
        { match: /identity-check\.mjs/, reply: { code: 0 } },
        { match: /pr merge/, reply: () => ((merged = true), { code: 0 }) },
        { match: /pr view 5 .*--json state$/, reply: () => ({ stdout: { state: merged ? 'MERGED' : 'OPEN' } }) },
        {
          match: /pr view 5/,
          reply: () => ({ stdout: merged ? { state: 'MERGED', headRefOid: HEAD, mergeStateStatus: 'UNKNOWN', mergeCommit: { oid: MERGE } } : { state: 'OPEN', headRefOid: HEAD, mergeStateStatus: 'CLEAN' } }),
        },
        ...releaseHandlers('x staged with id 1234-abcd (approve)'),
      ],
    })
    assert.equal(await shipMain(['tags', '5', '--expect-head', HEAD.slice(0, 7)], ctx), 0)
    const merge = callsMatching(ctx, /pr merge/)
    assert.equal(merge.length, 1)
    assert.deepEqual(merge[0].args, ['pr', 'merge', '5', '--repo', 'vishwajit-vm/strutvane-tags', '--merge', '--match-head-commit', HEAD])
    assert.ok(indexOf(ctx, /identity-check/) < indexOf(ctx, /pr merge/), 'identity-check runs before the merge')
    assert.ok(ctx.logs.some((l) => l.includes('STAGED 1234-abcd')))
    assert.equal(callsMatching(ctx, FORBIDDEN).length, 0)
  })

  test('stops without merging when the head moved after the gate', async () => {
    const ctx = fakeContext({ handlers: [{ match: /pr view/, reply: { stdout: { state: 'OPEN', headRefOid: 'ccccccc' + '0'.repeat(33), mergeStateStatus: 'CLEAN' } } }] })
    assert.equal(await shipMain(['tags', '5', '--expect-head', 'aaaaaaa'], ctx), 1)
    assert.equal(callsMatching(ctx, /pr merge/).length, 0)
  })

  test('identity-check failing twice means exit 4 and no merge', async () => {
    const ctx = fakeContext({
      handlers: [
        { match: /identity-check/, reply: { code: 1 } },
        { match: /pr view/, reply: { stdout: { state: 'OPEN', headRefOid: HEAD, mergeStateStatus: 'CLEAN' } } },
      ],
    })
    assert.equal(await shipMain(['tags', '5'], ctx), 4)
    assert.equal(callsMatching(ctx, /pr merge/).length, 0)
  })

  test('re-runs a macOS job cancelled with 0 steps, then merges once CLEAN', async () => {
    let polls = 0
    let merged = false
    const ctx = fakeContext({
      handlers: [
        { match: /identity-check/, reply: { code: 0 } },
        { match: /pr merge/, reply: () => ((merged = true), { code: 0 }) },
        { match: /pr view 5 .*--json state$/, reply: () => ({ stdout: { state: merged ? 'MERGED' : 'OPEN' } }) },
        {
          match: /pr view 5/,
          reply: () => {
            polls += 1
            if (merged) return { stdout: { state: 'MERGED', headRefOid: HEAD, mergeCommit: { oid: MERGE } } }
            return { stdout: { state: 'OPEN', headRefOid: HEAD, mergeStateStatus: polls < 3 ? 'BLOCKED' : 'CLEAN' } }
          },
        },
        { match: /run list .*--workflow CI/, reply: { stdout: [{ databaseId: 77, status: 'completed' }] } },
        { match: /run view 77 .*status,jobs/, reply: { stdout: { status: 'completed', jobs: [macCancelled] } } },
        { match: /run view 77 .*attempt/, reply: [{ stdout: { attempt: 1 } }, { stdout: { attempt: 2 } }] },
        { match: /run rerun 77/, reply: { code: 0 } },
        ...releaseHandlers('already on npm'),
      ],
    })
    assert.equal(await shipMain(['tags', '5'], ctx), 0)
    assert.ok(callsMatching(ctx, /run rerun 77 .*--failed/).length >= 1)
    assert.equal(callsMatching(ctx, /pr merge/).length, 1)
  })

  test('a real CI failure stops the script for the coordinator (no re-run, no merge)', async () => {
    const ctx = fakeContext({
      handlers: [
        { match: /pr view/, reply: { stdout: { state: 'OPEN', headRefOid: HEAD, mergeStateStatus: 'BLOCKED' } } },
        { match: /run list .*--workflow CI/, reply: { stdout: [{ databaseId: 77, status: 'completed' }] } },
        { match: /run view 77/, reply: { stdout: { status: 'completed', jobs: [macCancelled, linuxFailed] } } },
      ],
    })
    assert.equal(await shipMain(['tags', '5'], ctx), 1)
    assert.equal(callsMatching(ctx, /run rerun|pr merge/).length, 0)
    assert.ok(ctx.logs.some((l) => l.includes('REAL CI FAILURE')))
  })

  test('merge conflicts stop at once', async () => {
    const ctx = fakeContext({ handlers: [{ match: /pr view/, reply: { stdout: { state: 'OPEN', headRefOid: HEAD, mergeStateStatus: 'DIRTY' } } }] })
    assert.equal(await shipMain(['tags', '5'], ctx), 1)
  })

  test('gh going silent for hours (laptop asleep) only delays the merge', async () => {
    let calls = 0
    let merged = false
    const ctx = fakeContext({
      handlers: [
        { match: /identity-check/, reply: { code: 0 } },
        { match: /pr merge/, reply: () => ((merged = true), { code: 0 }) },
        { match: /pr view 5 .*--json state$/, reply: () => ({ stdout: { state: merged ? 'MERGED' : 'OPEN' } }) },
        {
          match: /pr view 5/,
          reply: () => {
            calls += 1
            if (calls < 120) return { code: -1, timedOut: true }
            return { stdout: merged ? { state: 'MERGED', headRefOid: HEAD, mergeCommit: { oid: MERGE } } : { state: 'OPEN', headRefOid: HEAD, mergeStateStatus: 'CLEAN' } }
          },
        },
        ...releaseHandlers('staged with id zz-1'),
      ],
    })
    assert.equal(await shipMain(['tags', '5'], ctx), 0)
    assert.equal(callsMatching(ctx, /pr merge/).length, 1)
  })

  test('three refused merges while CLEAN stop the script', async () => {
    const ctx = fakeContext({
      handlers: [
        { match: /identity-check/, reply: { code: 0 } },
        { match: /pr merge/, reply: { code: 1, stderr: 'Head branch was modified' } },
        { match: /pr view 5 .*--json state$/, reply: { stdout: { state: 'OPEN' } } },
        { match: /pr view 5/, reply: { stdout: { state: 'OPEN', headRefOid: HEAD, mergeStateStatus: 'CLEAN' } } },
        { match: /run list .*--workflow CI/, reply: { stdout: [] } },
      ],
    })
    assert.equal(await shipMain(['tags', '5'], ctx), 1)
    assert.equal(callsMatching(ctx, /pr merge/).length, 3)
  })

  test('usage errors exit 2; --help exits 0', async () => {
    assert.equal(await shipMain(['tags'], fakeContext()), 2)
    assert.equal(await shipMain(['tags', 'abc'], fakeContext()), 2)
    assert.equal(await shipMain(['--help'], fakeContext()), 0)
  })
})

describe('stage-watch', () => {
  test('prints staged / already / error lines and the right exit code', async () => {
    const ctx = fakeContext({ handlers: releaseHandlers('npm error code E403\nnpm error 403 Forbidden') })
    assert.equal(await watchMain([`files:${MERGE.slice(0, 7)}`], ctx), 1)
    assert.ok(ctx.logs.some((l) => l.includes('NO STAGING ID') && l.includes('E403')))
    const ok = fakeContext({ handlers: releaseHandlers('staged with id s-1') })
    assert.equal(await watchMain([`tags:${MERGE.slice(0, 7)}`], ok), 0)
  })

  test('re-runs a release run whose only bad jobs are cancelled macOS jobs', async () => {
    let attempt = 1
    const ctx = fakeContext({
      handlers: [
        {
          match: /run list .*release\.yml/,
          reply: () => ({ stdout: [{ databaseId: 900, status: 'completed', conclusion: attempt === 1 ? 'cancelled' : 'success', headSha: MERGE }] }),
        },
        { match: /run view 900 .*--json jobs/, reply: () => ({ stdout: { jobs: attempt === 1 ? [{ ...macCancelled, steps: [{}] }] : [] } }) },
        { match: /run view 900 .*attempt/, reply: () => ({ stdout: { attempt } }) },
        { match: /run rerun 900/, reply: () => ((attempt = 2), { code: 0 }) },
        { match: /run view 900 .*--log/, reply: { stdout: 'staged with id after-rerun' } },
      ],
    })
    const r = await watchRelease(ctx, { slug: 'vishwajit-vm/strutvane-tags', sha: MERGE.slice(0, 7), deadline: ctx.now() + 3600_000 })
    assert.equal(r.status, 'staged')
    assert.equal(r.stagedId, 'after-rerun')
  })

  test('a cancelled run whose version is already on npm is not re-run (it could only say "already on npm")', async () => {
    const content = Buffer.from(JSON.stringify({ name: '@strutvane/redis', version: '0.2.2' })).toString('base64')
    const ctx = fakeContext({
      handlers: [
        { match: /run list .*release\.yml/, reply: { stdout: [{ databaseId: 901, status: 'completed', conclusion: 'cancelled', headSha: MERGE }] } },
        { match: /run view 901 .*--json jobs/, reply: { stdout: { jobs: [macCancelled] } } },
        { match: /contents\/package\.json/, reply: { stdout: { content } } },
        { match: /npm view @strutvane\/redis@0\.2\.2/, reply: { stdout: '"0.2.2"' } },
      ],
    })
    const r = await watchRelease(ctx, { slug: 'vishwajit-vm/strutvane-redis', sha: MERGE, deadline: ctx.now() + 3600_000 })
    assert.equal(r.status, 'already')
    assert.equal(callsMatching(ctx, /run rerun/).length, 0)
  })

  test('--no-rerun reports a runner shortage without touching the run', async () => {
    const ctx = fakeContext({
      handlers: [
        { match: /run list .*release\.yml/, reply: { stdout: [{ databaseId: 902, status: 'completed', conclusion: 'cancelled', headSha: MERGE }] } },
        { match: /run view 902 .*--json jobs/, reply: { stdout: { jobs: [macCancelled] } } },
        { match: /npm view/, reply: { code: 1, stderr: 'npm error code E404' } },
      ],
    })
    assert.equal(await watchMain([`tags:${MERGE.slice(0, 7)}`, '--no-rerun'], ctx), 1)
    assert.equal(callsMatching(ctx, /run rerun|run cancel/).length, 0)
    assert.ok(ctx.logs.some((l) => l.includes('runner shortage')))
  })

  test('a run cancelled before any step ("log not found") is reported, not retried forever', async () => {
    const ctx = fakeContext({
      handlers: [
        { match: /run list .*release\.yml/, reply: { stdout: [{ databaseId: 903, status: 'completed', conclusion: 'cancelled', headSha: MERGE }] } },
        { match: /run view 903 .*--json jobs/, reply: { stdout: { jobs: [{ name: 'release', conclusion: 'cancelled', steps: [] }] } } },
        { match: /npm view/, reply: { code: 1, stderr: 'npm error code E404' } },
        { match: /run view 903 .*--log/, reply: { code: 1, stderr: 'log not found: 161893580603' } },
      ],
    })
    const r = await watchRelease(ctx, { slug: 'o/r', sha: MERGE, deadline: ctx.now() + 3600_000 })
    assert.equal(r.status, 'failed')
    assert.match(r.errors?.[0] ?? '', /no log/)
    assert.equal(callsMatching(ctx, /--log/).length, 1)
  })

  test('an empty log (gh timeout) is read again, never taken as "nothing staged"', async () => {
    const ctx = fakeContext({
      handlers: [
        { match: /run list .*release\.yml/, reply: { stdout: [{ databaseId: 900, status: 'completed', conclusion: 'success', headSha: MERGE }] } },
        { match: /run view 900 .*--json jobs/, reply: { stdout: { jobs: [] } } },
        { match: /run view 900 .*--log/, reply: [{ stdout: '' }, { stdout: 'staged with id late' }] },
      ],
    })
    const r = await watchRelease(ctx, { slug: 'o/r', sha: MERGE, deadline: ctx.now() + 3600_000 })
    assert.equal(r.stagedId, 'late')
  })

  test('a changeset-only merge (no staging line, success) is reported as "none"', async () => {
    const ctx = fakeContext({ handlers: releaseHandlers('nothing to publish') })
    const r = await watchRelease(ctx, { slug: 'o/r', sha: MERGE, deadline: ctx.now() + 3600_000 })
    assert.equal(r.status, 'none')
  })

  test('gives up (exit 3) when no run finishes before --max-hours', async () => {
    const ctx = fakeContext({ handlers: [{ match: /run list/, reply: { stdout: [] } }] })
    assert.equal(await watchMain([`tags:${MERGE.slice(0, 7)}`, '--max-hours', '1'], ctx), 3)
  })

  test('bad pairs are usage errors', async () => {
    assert.equal(await watchMain(['tags'], fakeContext()), 2)
    assert.equal(await watchMain(['tags:xyz'], fakeContext()), 2)
  })
})
