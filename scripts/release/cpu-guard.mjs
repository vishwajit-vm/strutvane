#!/usr/bin/env node
/**
 * cpu-guard: exits (so whoever started it is notified) when the machine's TOTAL CPU load stays above
 * a threshold for several samples in a row. Start it in the background next to local gates.
 *
 * Why the total: on Windows, `Win32_Processor.LoadPercentage` only reflects the first cores, and the
 * capped gates are pinned to exactly those, so it read 100% while the true total was 34–40% (28 Dec
 * 2026). This script measures busy time across ALL cores from os.cpus(), the same figure as
 * `\Processor(_Total)\% Processor Time`, on every OS.
 *
 * Usage:  node scripts/release/cpu-guard.mjs [--threshold 90] [--samples 3] [--interval-seconds 60] [--max-hours 12]
 * Exit:   0 the load stayed above the threshold (act now) · 3 max-hours passed without that · 2 usage
 */
import { cpus } from 'node:os'
import { EXIT, HOUR, guarded, numberOption, parseCli, runIfMain, say } from './lib.mjs'

export const HELP = `Usage: node scripts/release/cpu-guard.mjs [--threshold 90] [--samples 3] [--interval-seconds 60] [--max-hours 12]

Prints the total CPU load every interval and exits 0 when it stays above --threshold % for
--samples readings in a row (about 3 minutes by default).

Exit codes: 0 CPU stayed high · 2 usage · 3 max-hours passed`

/** Sums idle and total CPU time over all cores. */
export function cpuTimes(list = cpus()) {
  let idle = 0
  let total = 0
  for (const c of list) {
    idle += c.times.idle
    total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq
  }
  return { idle, total }
}

/** Busy percentage between two cpuTimes() readings (0–100). */
export function busyPercent(a, b) {
  const total = b.total - a.total
  if (total <= 0) return 0
  return Math.round(100 * (1 - (b.idle - a.idle) / total))
}

/**
 * @param {import('./lib.mjs').Context & { sampleCpu?: () => { idle: number, total: number } }} ctx
 * @param {{ threshold: number, samples: number, intervalMs: number, maxHours: number }} o
 */
export async function guard(ctx, { threshold, samples, intervalMs, maxHours }) {
  const sample = ctx.sampleCpu ?? (() => cpuTimes())
  const end = ctx.now() + maxHours * HOUR
  let high = 0
  for (;;) {
    const a = sample()
    await ctx.sleep(5000)
    const load = busyPercent(a, sample())
    high = load > threshold ? high + 1 : 0
    say(ctx, `cpu=${load}% high=${high}`)
    if (high >= samples) {
      say(ctx, `CPU ABOVE ${threshold}% FOR ${samples} SAMPLES`)
      return EXIT.OK
    }
    if (ctx.now() + intervalMs > end) return EXIT.TIMEOUT
    await ctx.sleep(intervalMs)
  }
}

/** @param {string[]} argv @param {import('./lib.mjs').Context} ctx */
export async function main(argv, ctx) {
  return guarded(ctx, HELP, async () => {
    const { values } = parseCli(argv, { threshold: { type: 'string' }, samples: { type: 'string' }, 'interval-seconds': { type: 'string' }, 'max-hours': { type: 'string' } })
    if (values.help) {
      ctx.log(HELP)
      return EXIT.OK
    }
    return guard(ctx, {
      threshold: numberOption(values.threshold, 90, 'threshold'),
      samples: numberOption(values.samples, 3, 'samples'),
      intervalMs: numberOption(values['interval-seconds'], 60, 'interval-seconds') * 1000,
      maxHours: numberOption(values['max-hours'], 12, 'max-hours'),
    })
  })
}

await runIfMain(import.meta.url, main)
