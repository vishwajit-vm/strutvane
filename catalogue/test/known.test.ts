import { describe, expect, it } from 'vitest'
import type { Finding } from '../src/checks/findings.ts'
import { applyKnown, formatKnown, knownFindingsFileSchema, recordKnown } from '../src/checks/known.ts'

const error = (subject: string, message = 'is wrong'): Finding => ({ check: 'manifest', severity: 'error', subject, message })
const warning = (subject: string): Finding => ({ check: 'npm', severity: 'warning', subject, message: 'worth knowing' })

describe('known findings', () => {
  it('sets recorded errors aside and keeps new errors and every warning counted', () => {
    const split = applyKnown([error('a'), error('b'), warning('c')], [{ check: 'manifest', subject: 'a', message: 'is wrong' }])
    expect(split.known).toEqual([error('a')])
    expect(split.findings).toEqual([error('b'), warning('c')])
  })

  it('matches on check, subject and message exactly: a changed message is new drift', () => {
    const split = applyKnown([error('a', 'is wrong in a new way')], [{ check: 'manifest', subject: 'a', message: 'is wrong' }])
    expect(split.known).toEqual([])
    expect(split.findings.map((f) => f.message)).toEqual([
      'is recorded in known-findings.json ("is wrong") but is no longer found; remove that entry',
      'is wrong in a new way',
    ])
  })

  it('fails on an entry that is no longer found, so a fixed problem cannot come back unnoticed', () => {
    const split = applyKnown([], [{ check: 'docs', subject: 'docs:x', message: 'gone' }])
    expect(split.findings).toEqual([
      { check: 'docs', severity: 'error', subject: 'docs:x', message: 'is recorded in known-findings.json ("gone") but is no longer found; remove that entry' },
    ])
  })

  it('never sets a warning aside, even when it is recorded', () => {
    const split = applyKnown([warning('c')], [{ check: 'npm', subject: 'c', message: 'worth knowing' }])
    expect(split.known).toEqual([])
    expect(split.findings.map((f) => f.severity)).toEqual(['error', 'warning'])
  })

  it('records errors only, sorted and without duplicates, in a file the schema accepts', () => {
    const file = recordKnown([error('b'), warning('c'), error('a'), error('b')])
    expect(file.findings).toEqual([
      { check: 'manifest', subject: 'a', message: 'is wrong' },
      { check: 'manifest', subject: 'b', message: 'is wrong' },
    ])
    expect(knownFindingsFileSchema.safeParse(file).success).toBe(true)
    expect(knownFindingsFileSchema.safeParse({ ...file, extra: 1 }).success).toBe(false)
  })

  it('prints the known findings in their own section', () => {
    expect(formatKnown([])).toBe('')
    expect(formatKnown([error('a')])).toBe('Known findings (recorded in known-findings.json, not counted): 1.\n\n  manifest\n    known   a: is wrong\n')
  })
})
