import { describe, it, expect } from 'vitest'
import { parsePro } from '../../src/core/pro'
import { scanSections } from '../../src/core/sections'

const run = (src: string) =>
  parsePro(scanSections(src.split('\n').map((text, line) => ({ text, line }))))

describe('parsePro: marker-prefixed format (test.DSF)', () => {
  const src = [
    '/PRO 12',
    '> W     _       AT      lHall',
    '                NOTZERO fSolidDoor',
    '                GOTO    lGrimeStreet1',
    '                RESTART',
  ].join('\n')

  it('reads the verb and noun from the entry line', () => {
    const e = run(src)[0]!.entries[0]!
    expect(e).toMatchObject({ verb: 'W', noun: '_' })
  })

  it('captures the inline first condact', () => {
    const e = run(src)[0]!.entries[0]!
    expect(e.condacts[0]).toMatchObject({ op: 'AT', args: ['lHall'] })
  })

  it('captures the indented condacts that follow', () => {
    const e = run(src)[0]!.entries[0]!
    expect(e.condacts.map((c) => c.op)).toEqual(['AT', 'NOTZERO', 'GOTO', 'RESTART'])
  })
})

describe('parsePro: lone-marker format (rabenstein.dsf)', () => {
  const src = ['/PRO 5', '>', 'HELP    _       PROCESS 7', '                WINDOW 2'].join('\n')

  it('takes the entry from the line after a lone marker', () => {
    const e = run(src)[0]!.entries[0]!
    expect(e).toMatchObject({ verb: 'HELP', noun: '_' })
    expect(e.condacts.map((c) => c.op)).toEqual(['PROCESS', 'WINDOW'])
  })
})

describe('parsePro: unmarked format (decompiled SCE)', () => {
  const src = [
    '/PRO 1',
    '_ _',
    ' AT      0',
    ' NOTZERO 255',
    ' GOTO    2',
    '_ _',
    ' AT      0',
  ].join('\n')

  it('treats a non-indented line as an entry when no markers exist', () => {
    const p = run(src)[0]!
    expect(p.entries.length).toBe(2)
    expect(p.entries[0]!.condacts.map((c) => c.op)).toEqual(['AT', 'NOTZERO', 'GOTO'])
  })
})

describe('parsePro: general', () => {
  it('records the process number and trailing comment', () => {
    const p = run('/PRO 12 ; Move Overrides\n> _ _ DONE')[0]!
    expect(p.id).toBe(12)
    expect(p.comment).toBe('Move Overrides')
  })

  it('flags indirection on the first argument', () => {
    const c = run('/PRO 0\n> _ _ MES @fPlayer')[0]!.entries[0]!.condacts[0]!
    expect(c).toMatchObject({ op: 'MES', args: ['@fPlayer'], indirect: true })
  })

  it('does not flag indirection for a plain argument', () => {
    const c = run('/PRO 0\n> _ _ MES 5')[0]!.entries[0]!.condacts[0]!
    expect(c.indirect).toBe(false)
  })

  it('handles a condact with no arguments', () => {
    const c = run('/PRO 0\n> _ _ DONE')[0]!.entries[0]!.condacts[0]!
    expect(c).toMatchObject({ op: 'DONE', args: [] })
  })

  it('handles a two-argument condact', () => {
    const c = run('/PRO 0\n> _ _ PLACE oKey lHall')[0]!.entries[0]!.condacts[0]!
    expect(c.args).toEqual(['oKey', 'lHall'])
  })

  it('keeps a quoted inline message as a single argument', () => {
    const c = run('/PRO 0\n> _ _ MESSAGE "It tastes good!"')[0]!.entries[0]!.condacts[0]!
    expect(c).toMatchObject({ op: 'MESSAGE', args: ['"It tastes good!"'] })
  })

  it('separates multiple process tables', () => {
    const p = run('/PRO 0\n> _ _ DONE\n/PRO 1\n> _ _ OK')
    expect(p.map((t) => t.id)).toEqual([0, 1])
  })

  it('records a source range for every condact', () => {
    const c = run('/PRO 0\n> _ _ AT 1\n      GOTO 2')[0]!.entries[0]!.condacts
    expect(c[0]!.range.start.line).toBe(1)
    expect(c[1]!.range.start.line).toBe(2)
  })

  it('ignores an entry line with fewer than two tokens', () => {
    expect(run('/PRO 0\n> _')[0]!.entries).toEqual([])
  })
})

describe('entry labels', () => {
  // DRC lexes $name as T_LABEL. A label declared on its own line names the
  // entry that follows, and SKIP jumps to it by entry offset.
  it('attaches a label to the entry that follows it', () => {
    const tables = run('/PRO 0\n$again\n> _ _ DONE')
    expect(tables[0]!.entries[0]!.label).toBe('$again')
  })

  it('leaves an unlabelled entry null', () => {
    const tables = run('/PRO 0\n> _ _ DONE')
    expect(tables[0]!.entries[0]!.label).toBeNull()
  })
})

describe('parsePro: token ranges', () => {
  const src = [
    '/PRO 12',
    '> PUT   CHEES   PREP    IN',
    '                PLACE   oTrap   CARRIED',
  ].join('\n')

  it('records the verb and noun columns of an entry line', () => {
    const e = run(src)[0]!.entries[0]!
    expect(e.verbRange).toEqual({
      start: { line: 1, character: 2 }, end: { line: 1, character: 5 },
    })
    expect(e.nounRange).toEqual({
      start: { line: 1, character: 8 }, end: { line: 1, character: 13 },
    })
  })

  it('records the operator column of an inline first condact', () => {
    const c = run(src)[0]!.entries[0]!.condacts[0]!
    expect(c.op).toBe('PREP')
    expect(c.opRange).toEqual({
      start: { line: 1, character: 16 }, end: { line: 1, character: 20 },
    })
  })

  it('records one range per argument, in order', () => {
    const c = run(src)[0]!.entries[0]!.condacts[1]!
    expect(c.op).toBe('PLACE')
    expect(c.args).toEqual(['oTrap', 'CARRIED'])
    expect(c.argRanges).toEqual([
      { start: { line: 2, character: 24 }, end: { line: 2, character: 29 } },
      { start: { line: 2, character: 32 }, end: { line: 2, character: 39 } },
    ])
  })

  it('keeps argRanges aligned with args when an argument is a bare number', () => {
    // The whole point of the change: a number has no name to search for,
    // so only its recorded position can identify which slot it fills.
    const numeric = ['/PRO 0', '> _ _', '                LET     fCrime  255'].join('\n')
    const c = run(numeric)[0]!.entries[0]!.condacts[0]!
    expect(c.args).toEqual(['fCrime', '255'])
    expect(c.argRanges).toHaveLength(2)
    expect(c.argRanges[1]).toEqual({
      start: { line: 2, character: 32 }, end: { line: 2, character: 35 },
    })
  })

  it('records the verb column when the noun column is numeric', () => {
    // test.DSF line 1521. The old entryLine grammar rule could not match
    // a numeric noun at all.
    const dial = ['/PRO 5', '> DIAL  77722   AT      lPhoneBox'].join('\n')
    const e = run(dial)[0]!.entries[0]!
    expect(e).toMatchObject({ verb: 'DIAL', noun: '77722' })
    expect(e.verbRange).toEqual({
      start: { line: 1, character: 2 }, end: { line: 1, character: 6 },
    })
  })

  it('records ranges for the lone-marker entry format', () => {
    const lone = ['/PRO 5', '>', 'HELP    _       PROCESS 7'].join('\n')
    const e = run(lone)[0]!.entries[0]!
    expect(e.verbRange).toEqual({
      start: { line: 2, character: 0 }, end: { line: 2, character: 4 },
    })
    expect(e.condacts[0]!.argRanges[0]).toEqual({
      start: { line: 2, character: 24 }, end: { line: 2, character: 25 },
    })
  })
})
