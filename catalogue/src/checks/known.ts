/**
 * Known findings: drift that is already recorded, so `check` fails only on what is new.
 *
 * **Why.** Most `check` errors are about other repositories, and many are about releases that
 * can never change (an npm version is immutable): a long description in inspector 0.1.2, the docs
 * site's package data. A hub pull request cannot fix them, so a PR job that fails on them is red
 * forever and stops meaning anything. Turning the check off would hide new drift too.
 *
 * So `known-findings.json` lists the errors someone has looked at, one `{ check, subject, message }`
 * each, and `check --known known-findings.json`:
 * - still prints every known finding, in its own section, so nothing is hidden;
 * - fails (error) on every finding that is **not** in the file: new drift stays loud;
 * - fails (error) on every entry that is **no longer found**, so the file shrinks as packages
 *   fix their releases and a fixed problem cannot come back unnoticed.
 *
 * Warnings are never recorded: they never fail a run. The builder's fail-closed rules do not read
 * this file at all: a manifest the build refuses is refused whatever the file says.
 *
 * Record the current errors with `check --record-known known-findings.json` (after a snapshot
 * refresh, say), and review the diff like code: every added line is drift someone accepted.
 *
 * @module
 */
import { z } from 'zod'
import { byCodeUnit } from '../graph.ts'
import { sortFindings, type Finding } from './findings.ts'

/** One recorded finding: the exact check, subject and message `check` printed. */
export const knownFindingSchema = z.strictObject({
  check: z.enum(['manifest', 'npm', 'repos', 'docs']),
  subject: z.string().min(1).max(300),
  message: z.string().min(1).max(2_000),
})
export type KnownFinding = z.output<typeof knownFindingSchema>

/** `known-findings.json`. */
export const knownFindingsFileSchema = z.strictObject({
  knownFindingsVersion: z.literal(1),
  note: z.string().max(2_000),
  findings: z.array(knownFindingSchema).max(10_000),
})
export type KnownFindingsFile = z.output<typeof knownFindingsFileSchema>

/** What the file says, in its own words (written by `--record-known`). */
export const KNOWN_FINDINGS_NOTE =
  'Errors from `check` that are already recorded (see src/checks/known.ts). `check --known` prints them, fails on anything not listed here, and fails on an entry that is no longer found. Regenerate with `node src/cli/catalogue.ts check --offline --docs <strutvane-docs> --record-known known-findings.json` and review the diff: every added line is drift someone accepted.'

const keyOf = (finding: Pick<Finding, 'check' | 'subject' | 'message'>): string => `${finding.check}\u0000${finding.subject}\u0000${finding.message}`

/** The result of comparing findings with the recorded list. */
export interface KnownSplit {
  /** What still counts: new errors, every warning, and one error per stale entry. */
  readonly findings: readonly Finding[]
  /** Errors that match a recorded entry: printed, never counted. */
  readonly known: readonly Finding[]
}

/**
 * Split findings into new ones and recorded ones, and report recorded entries that are gone.
 *
 * @example
 * const { findings, known } = applyKnown(all, file.findings)
 * process.exitCode = findings.some((f) => f.severity === 'error') ? 1 : 0
 */
export function applyKnown(findings: readonly Finding[], recorded: readonly KnownFinding[]): KnownSplit {
  const recordedKeys = new Set(recorded.map(keyOf))
  const seen = new Set<string>()
  const counted: Finding[] = []
  const known: Finding[] = []
  for (const finding of findings) {
    const key = keyOf(finding)
    if (finding.severity === 'error' && recordedKeys.has(key)) {
      known.push(finding)
      seen.add(key)
    } else counted.push(finding)
  }
  for (const entry of recorded) {
    if (seen.has(keyOf(entry))) continue
    counted.push({
      check: entry.check,
      severity: 'error',
      subject: entry.subject,
      message: `is recorded in known-findings.json ("${entry.message}") but is no longer found; remove that entry`,
    })
  }
  return { findings: sortFindings(counted), known: sortFindings(known) }
}

/**
 * The file `--record-known` writes: every error, sorted and without duplicates, so it only
 * changes when the findings do.
 */
export function recordKnown(findings: readonly Finding[]): KnownFindingsFile {
  const unique = new Map<string, KnownFinding>()
  for (const finding of findings) {
    if (finding.severity !== 'error') continue
    unique.set(keyOf(finding), { check: finding.check, subject: finding.subject, message: finding.message })
  }
  const sorted = [...unique.values()].sort(
    (a, b) => byCodeUnit(a.check, b.check) || byCodeUnit(a.subject, b.subject) || byCodeUnit(a.message, b.message),
  )
  return { knownFindingsVersion: 1, note: KNOWN_FINDINGS_NOTE, findings: sorted }
}

/**
 * The known findings as a report section (empty string when there are none).
 *
 * @example
 * process.stdout.write(formatKnown(known))
 */
export function formatKnown(known: readonly Finding[]): string {
  if (known.length === 0) return ''
  const lines = [`Known findings (recorded in known-findings.json, not counted): ${known.length}.`]
  let check: string | undefined
  for (const finding of sortFindings(known)) {
    if (finding.check !== check) {
      check = finding.check
      lines.push('', `  ${check}`)
    }
    lines.push(`    known   ${finding.subject}: ${finding.message}`)
  }
  return `${lines.join('\n')}\n`
}
