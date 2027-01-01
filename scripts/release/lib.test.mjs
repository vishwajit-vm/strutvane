// Unit tests for scripts/release/lib.mjs and capped.mjs. Run: node --test scripts/release/
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { capCommand } from './capped.mjs'
import { fakeContext } from './fake-context.mjs'
import {
  DefinitiveError,
  EXIT,
  GiveUpError,
  UsageError,
  cmdQuote,
  guarded,
  identityCheck,
  isRunnerShortage,
  onNpm,
  packageDir,
  packageJsonAt,
  parseReleaseLog,
  readJson,
  repoSlug,
  rerunFailed,
} from './lib.mjs'

describe('repo names', () => {
  test('repoSlug accepts every spelling the coordinator uses', () => {
    assert.equal(repoSlug('framework'), 'vishwajit-vm/strutvane-framework')
    assert.equal(repoSlug('strutvane-storage'), 'vishwajit-vm/strutvane-storage')
    assert.equal(repoSlug('create-strutvane'), 'vishwajit-vm/create-strutvane')
    assert.equal(repoSlug('strutvane'), 'vishwajit-vm/strutvane')
    assert.equal(repoSlug('someone/else'), 'someone/else')
  })
  test('repoSlug refuses shell-looking input', () => {
    assert.throws(() => repoSlug('files; rm -rf /'), UsageError)
    assert.throws(() => repoSlug('a/b/c'), UsageError)
  })
  test('packageDir strips the org and the strutvane- prefix', () => {
    assert.equal(packageDir('vishwajit-vm/strutvane-storage'), 'storage')
    assert.equal(packageDir('create-strutvane'), 'create-strutvane')
  })
})

describe('readJson: a sleeping laptop never stops a watcher', () => {
  test('retries empty output and timeouts, then returns the parsed answer', async () => {
    const ctx = fakeContext({
      handlers: [{ match: /^gh pr view/, reply: [{ stdout: '' }, { code: -1, timedOut: true }, { code: 1, stderr: 'TLS handshake timeout' }, { stdout: { state: 'OPEN' } }] }],
    })
    const t0 = ctx.now()
    assert.deepEqual(await readJson(ctx, 'gh', ['pr', 'view', '1']), { state: 'OPEN' })
    assert.equal(ctx.calls.length, 4)
    assert.equal(ctx.now() - t0, 3 * 60_000)
  })
  test('unparseable output is retried, not trusted', async () => {
    const ctx = fakeContext({ handlers: [{ match: /gh/, reply: [{ stdout: '{"trunc' }, { stdout: '[]' }] }] })
    assert.deepEqual(await readJson(ctx, 'gh', ['run', 'list']), [])
  })
  test('gives up only at the deadline', async () => {
    const ctx = fakeContext({ handlers: [{ match: /gh/, reply: { stdout: '' } }] })
    await assert.rejects(readJson(ctx, 'gh', ['x'], { deadline: ctx.now() + 10 * 60_000 }), GiveUpError)
    assert.ok(ctx.calls.length >= 10)
  })
  test('a 404 is definitive; a 403 (rate limit) is retried', async () => {
    const a = fakeContext({ handlers: [{ match: /gh/, reply: { code: 1, stderr: 'HTTP 404: Not Found' } }] })
    await assert.rejects(readJson(a, 'gh', ['api', 'x']), DefinitiveError)
    const b = fakeContext({ handlers: [{ match: /gh/, reply: [{ code: 1, stderr: 'HTTP 403: secondary rate limit' }, { stdout: '{}' }] }] })
    assert.deepEqual(await readJson(b, 'gh', ['api', 'x']), {})
  })
})

describe('identityCheck', () => {
  test('checks the exit code and retries once after 40 s', async () => {
    const ctx = fakeContext({ handlers: [{ match: /identity-check\.mjs/, reply: [{ code: 1 }, { code: 0 }] }] })
    const t0 = ctx.now()
    assert.equal(await identityCheck(ctx), true)
    assert.equal(ctx.now() - t0, 40_000)
  })
  test('two failures mean false (never push)', async () => {
    const ctx = fakeContext({ handlers: [{ match: /identity-check\.mjs/, reply: { code: 1, stdout: 'OK' } }] })
    assert.equal(await identityCheck(ctx), false)
    assert.equal(ctx.calls.length, 2)
  })
})

describe('runner shortage vs real failure', () => {
  test('a macOS job cancelled or failed with 0 steps is a shortage', () => {
    assert.equal(isRunnerShortage({ name: 'verify (macos-latest, node 24)', conclusion: 'cancelled', steps: [] }), true)
    assert.equal(isRunnerShortage({ name: 'verify (macos-latest, node 24)', conclusion: 'failure', steps: [] }), true)
  })
  test('a job that ran steps, or any non-macOS job, is real', () => {
    assert.equal(isRunnerShortage({ name: 'verify (macos-latest, node 24)', conclusion: 'failure', steps: [{}] }), false)
    assert.equal(isRunnerShortage({ name: 'verify (macos-latest, node 24)', conclusion: 'cancelled', steps: [{}] }), false)
    assert.equal(isRunnerShortage({ name: 'verify (ubuntu-latest, node 24)', conclusion: 'cancelled', steps: [] }), false)
  })
  test('the release watcher also re-runs a started-then-cancelled macOS job', () => {
    assert.equal(isRunnerShortage({ name: 'build (macos)', conclusion: 'cancelled', steps: [{}] }, { anySteps: true }), true)
    assert.equal(isRunnerShortage({ name: 'build (macos)', conclusion: 'failure', steps: [{}] }, { anySteps: true }), false)
  })
})

describe('rerunFailed', () => {
  test('true only when the attempt number rose', async () => {
    const ctx = fakeContext({
      handlers: [
        { match: /run view .* attempt/, reply: [{ stdout: { attempt: 1 } }, { stdout: { attempt: 2 } }] },
        { match: /run rerun/, reply: { code: 0 } },
      ],
    })
    assert.equal(await rerunFailed(ctx, 'o/r', 7), true)
  })
  test('a re-run swallowed by a gh timeout reports false', async () => {
    const ctx = fakeContext({
      handlers: [
        { match: /run view .* attempt/, reply: { stdout: { attempt: 3 } } },
        { match: /run rerun/, reply: { code: -1, timedOut: true } },
      ],
    })
    assert.equal(await rerunFailed(ctx, 'o/r', 7), false)
  })
})

describe('parseReleaseLog', () => {
  test('finds the staging id', () => {
    const r = parseReleaseLog('stage\tRun x\n2026 ok: @strutvane/tags@0.1.0 staged with id abc-123 (approve on npmjs.com)\n')
    assert.equal(r.stagedId, 'abc-123')
  })
  test('finds "already on npm" and npm errors', () => {
    assert.equal(parseReleaseLog('x: version 0.1.0 already on npm, skipping').alreadyOnNpm, true)
    const r = parseReleaseLog('stage\tnpm error code E403\nstage\tnpm error 403 Forbidden - PUT\n')
    assert.equal(r.stagedId, null)
    assert.deepEqual(r.errors, ['npm error code E403', 'npm error 403 Forbidden - PUT'])
  })
})

describe('packageJsonAt / onNpm', () => {
  test('decodes package.json from the contents API', async () => {
    const content = Buffer.from(JSON.stringify({ name: '@strutvane/tags', version: '0.1.0' })).toString('base64')
    const ctx = fakeContext({ handlers: [{ match: /contents\/package\.json/, reply: { stdout: { content } } }] })
    assert.deepEqual(await packageJsonAt(ctx, 'o/r', 'abc'), { name: '@strutvane/tags', version: '0.1.0' })
  })
  test('unreadable package.json is null (unknown)', async () => {
    const ctx = fakeContext({ handlers: [{ match: /contents/, reply: { stdout: { content: 'not-json!!' } } }] })
    assert.equal(await packageJsonAt(ctx, 'o/r', 'abc'), null)
  })
  test('onNpm: published, E404, and unknown', async () => {
    const yes = fakeContext({ handlers: [{ match: /npm view/, reply: { stdout: '"0.1.0"' } }] })
    assert.equal(await onNpm(yes, '@strutvane/tags', '0.1.0'), true)
    const no = fakeContext({ handlers: [{ match: /npm view/, reply: { code: 1, stderr: 'npm error code E404' } }] })
    assert.equal(await onNpm(no, '@strutvane/tags', '0.1.0'), false)
    const unknown = fakeContext({ handlers: [{ match: /npm view/, reply: { code: 1, stderr: 'ETIMEDOUT' } }] })
    assert.equal(await onNpm(unknown, '@strutvane/tags', '0.1.0'), null)
  })
})

describe('cmd.exe quoting and CPU capping', () => {
  test('cmdQuote passes plain args and refuses cmd metacharacters', () => {
    assert.equal(cmdQuote('@strutvane/tags@0.1.0'), '@strutvane/tags@0.1.0')
    assert.equal(cmdQuote('a b'), '"a b"')
    for (const bad of ['a&b', '%PATH%', 'x|y', 'a"b', 'hi!', 'a^b']) assert.throws(() => cmdQuote(bad), UsageError)
  })
  test('Windows: start /low /affinity per lane, exit code passed through', () => {
    const c = capCommand({ lane: 'b', cmd: 'npm', args: ['run', 'ci'], platform: 'win32', cpuCount: 16 })
    assert.equal(c.cmd, 'cmd.exe')
    assert.equal(c.verbatim, true)
    assert.deepEqual(c.args.slice(0, 4), ['/d', '/v:on', '/s', '/c'])
    assert.equal(c.args[4], '"start "" /b /wait /low /affinity F0 cmd /d /c npm run ci & exit !errorlevel!"')
  })
  test('Linux: nice + taskset; macOS: nice only; few cores: no affinity', () => {
    assert.deepEqual(capCommand({ lane: 'c', cmd: 'npm', args: ['ci'], platform: 'linux', cpuCount: 16 }).args, ['-n', '19', 'taskset', '-c', '8-11', 'npm', 'ci'])
    assert.deepEqual(capCommand({ lane: 'a', cmd: 'npm', args: ['ci'], platform: 'darwin', cpuCount: 16 }).args, ['-n', '19', 'npm', 'ci'])
    assert.doesNotMatch(capCommand({ lane: 'c', cmd: 'npm', args: ['ci'], platform: 'win32', cpuCount: 8 }).args[4], /affinity/)
  })
  test('unknown lane is a usage error', () => {
    assert.throws(() => capCommand({ lane: 'd', cmd: 'x', platform: 'linux', cpuCount: 16 }), UsageError)
  })
})

describe('guarded', () => {
  test('maps errors to the documented exit codes', async () => {
    const ctx = fakeContext()
    assert.equal(await guarded(ctx, 'help', async () => { throw new UsageError('bad') }), EXIT.USAGE)
    assert.equal(await guarded(ctx, 'help', async () => { throw new GiveUpError('slept') }), EXIT.TIMEOUT)
    assert.equal(await guarded(ctx, 'help', async () => { throw new DefinitiveError('404') }), EXIT.STOPPED)
  })
})
