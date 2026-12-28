#!/usr/bin/env node
/**
 * capped: runs one command on a fixed set of 4 CPU cores at low priority, so test gates leave the
 * laptop usable and stay under the lead's CPU limit (overheating on 27–28 Dec 2026 with ~9 gates).
 *
 * Lanes (each with its own lock in gate.mjs, so at most three light gates run at once):
 *   a = cores 0–3 (mask F)    b = cores 4–7 (mask F0)    c = cores 8–11 (mask F00)
 *
 * Windows: `start /b /wait /low /affinity <mask>`. The exit code comes back through `exit !errorlevel!`
 * with delayed expansion (a plain one-line `cmd /c "start /wait ..."` always returns 0).
 * Linux: `nice -n 19 taskset -c <cores>`. macOS has no CPU affinity, so only `nice -n 19`.
 *
 * Usage:  node scripts/release/capped.mjs [--lane a|b|c] -- <command> [args...]
 * Exit:   the command's own exit code; 2 on a usage error.
 */
import { EXIT, UsageError, cmdQuote, guarded, parseCli, runIfMain } from './lib.mjs'

export const HELP = `Usage: node scripts/release/capped.mjs [--lane a|b|c] -- <command> [args...]

Runs <command> on 4 cores at low priority (lane a = cores 0-3, b = 4-7, c = 8-11).
Exit code: the command's own; 2 = usage error.`

/** Core masks per lane. */
export const LANES = Object.freeze({ a: { mask: 'F', cores: '0-3', need: 4 }, b: { mask: 'F0', cores: '4-7', need: 8 }, c: { mask: 'F00', cores: '8-11', need: 12 } })

/**
 * Wraps a command so it runs capped. With fewer cores than the lane needs, only the low priority is
 * applied (an affinity mask naming missing cores would fail to start on Windows).
 *
 * @param {{ lane?: string, cmd: string, args?: string[], platform: string, cpuCount: number }} spec
 * @returns {{ cmd: string, args: string[], verbatim: boolean }}
 */
export function capCommand({ lane = 'a', cmd, args = [], platform, cpuCount }) {
  const l = LANES[/** @type {'a'|'b'|'c'} */ (lane)]
  if (!l) throw new UsageError(`Unknown lane "${lane}" (use a, b or c)`)
  const affinity = cpuCount >= l.need
  if (platform === 'win32') {
    const line = [cmd, ...args].map(cmdQuote).join(' ')
    const start = `start "" /b /wait /low${affinity ? ` /affinity ${l.mask}` : ''} cmd /d /c ${line}`
    return { cmd: 'cmd.exe', args: ['/d', '/v:on', '/s', '/c', `"${start} & exit !errorlevel!"`], verbatim: true }
  }
  if (platform === 'linux' && affinity) return { cmd: 'nice', args: ['-n', '19', 'taskset', '-c', l.cores, cmd, ...args], verbatim: false }
  return { cmd: 'nice', args: ['-n', '19', cmd, ...args], verbatim: false }
}

/** @param {string[]} argv @param {import('./lib.mjs').Context} ctx */
export async function main(argv, ctx) {
  return guarded(ctx, HELP, async () => {
    const split = argv.indexOf('--')
    const { values } = parseCli(split === -1 ? argv : argv.slice(0, split), { lane: { type: 'string', default: 'a' } })
    if (values.help) {
      ctx.log(HELP)
      return EXIT.OK
    }
    const command = split === -1 ? [] : argv.slice(split + 1)
    if (command.length === 0) throw new UsageError('Give the command after --')
    const { availableParallelism } = await import('node:os')
    const c = capCommand({ lane: String(values.lane), cmd: command[0], args: command.slice(1), platform: ctx.platform, cpuCount: availableParallelism() })
    const r = await ctx.run(c.cmd, c.args, { verbatim: c.verbatim, inherit: true, timeoutMs: 0 })
    return r.code
  })
}

await runIfMain(import.meta.url, main)
