import { describe, it, expect, vi } from 'vitest'

// The conversion helpers are the only part of the extension layer with
// logic worth unit testing. vscode is stubbed because it is not available
// outside the editor host.
vi.mock('vscode', () => ({
  Range: class { constructor(public sl: number, public sc: number, public el: number, public ec: number) {} },
  Position: class { constructor(public line: number, public character: number) {} },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
}))

const { toVsRange, toVsPos, toVsSeverity } = await import('../../src/extension/convert')

describe('convert', () => {
  it('maps a plain range to a vscode range', () => {
    const r = toVsRange({ start: { line: 1, character: 2 }, end: { line: 1, character: 7 } })
    expect(r).toMatchObject({ sl: 1, sc: 2, el: 1, ec: 7 })
  })

  it('maps a plain position to a vscode position', () => {
    expect(toVsPos({ line: 3, character: 4 })).toMatchObject({ line: 3, character: 4 })
  })

  it('maps severities', () => {
    expect(toVsSeverity('error')).toBe(0)
    expect(toVsSeverity('warning')).toBe(1)
    expect(toVsSeverity('hint')).toBe(3)
  })
})
