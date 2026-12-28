/**
 * Test double for the release scripts' Context: a fake `gh`/`git`/`npm` runner with scripted
 * answers, a fake clock (sleep advances time instantly) and captured log lines. No network, no
 * child processes. Used only by the *.test.mjs files next to it.
 */

/**
 * @typedef {{ code?: number, stdout?: string | object, stderr?: string, timedOut?: boolean }} Reply
 * @typedef {{ match: RegExp | ((line: string, call: Call) => boolean), reply: Reply | Reply[] | ((call: Call) => Reply) }} Handler
 * @typedef {{ cmd: string, args: string[], opts: object, line: string, at: number }} Call
 */

/** Turns a reply into a RunResult; objects in stdout become JSON. */
function normalize(reply) {
  const stdout = reply.stdout === undefined ? '' : typeof reply.stdout === 'string' ? reply.stdout : JSON.stringify(reply.stdout)
  return { code: reply.code ?? 0, stdout, stderr: reply.stderr ?? '', timedOut: reply.timedOut ?? false }
}

/**
 * @param {{ handlers?: Handler[], platform?: string, hub?: string, cpuCount?: number, start?: number }} [o]
 */
export function fakeContext({ handlers = [], platform = 'linux', hub = '/hub', cpuCount = 16, start = Date.UTC(2026, 11, 28, 20, 0) } = {}) {
  let now = start
  /** @type {Call[]} */
  const calls = []
  /** @type {string[]} */
  const logs = []
  const queues = new Map()
  const ctx = {
    calls,
    logs,
    handlers,
    platform,
    hub,
    cpuCount,
    env: {},
    now: () => now,
    sleep: async (ms) => {
      now += ms
    },
    log: (line) => logs.push(line),
    /** @param {string} cmd @param {string[]} args */
    run: async (cmd, args, opts = {}) => {
      const line = [cmd, ...args].join(' ')
      const call = { cmd, args, opts, line, at: now }
      calls.push(call)
      for (const h of ctx.handlers) {
        const hit = typeof h.match === 'function' ? h.match(line, call) : h.match.test(line)
        if (!hit) continue
        if (typeof h.reply === 'function') return normalize(h.reply(call))
        if (Array.isArray(h.reply)) {
          const q = queues.get(h) ?? [...h.reply]
          queues.set(h, q)
          return normalize(q.length > 1 ? q.shift() : q[0])
        }
        return normalize(h.reply)
      }
      return { code: 1, stdout: '', stderr: `fake: no handler for ${line}`, timedOut: false }
    },
  }
  return ctx
}

/** Calls whose command line matches. */
export function callsMatching(ctx, re) {
  return ctx.calls.filter((c) => re.test(c.line))
}

/** Index of the first call matching, or -1. */
export function indexOf(ctx, re) {
  return ctx.calls.findIndex((c) => re.test(c.line))
}

/** Every write that must never happen in these scripts, whatever the inputs. */
export const FORBIDDEN = /npm publish|npm stage (approve|publish)|dist-tag|--admin|--force|push -f|--no-verify|gh auth (switch|login)|git config/
