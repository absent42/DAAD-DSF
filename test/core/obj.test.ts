import { describe, it, expect } from 'vitest'
import { parseObj } from '../../src/core/obj'
import { scanSections } from '../../src/core/sections'
import { analyze } from '../../src/core/analyze'

const run = (src: string, symbols: Record<string, number> = {}) =>
  parseObj(
    scanSections(src.split('\n').map((text, line) => ({ text, line }))),
    (n) => symbols[n] ?? null,
  )

const BITS18 = '_ Y  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _'
const BITS18_ALL = '_ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _'

describe('parseObj', () => {
  it('parses a hand-written row with symbolic start location and weight', () => {
    const { objects } = run(`/OBJ\n/0 lRedRoom 5 ${BITS18} DUNGA _`, { lRedRoom: 1 })
    expect(objects[0]).toMatchObject({
      id: 0, start: 1, weight: 5, noun: 'DUNGA', adjective: '_',
      carriable: false, wearable: true,
    })
  })

  it('parses a decompiled row with numeric start marker and weight', () => {
    const { objects } = run(`/OBJ\n/0 252 12 ${BITS18_ALL} LINTE _`)
    expect(objects[0]).toMatchObject({ id: 0, start: 'NOTCREATED', weight: 12, noun: 'LINTE' })
  })

  it('maps the raw start markers to their names', () => {
    const { objects } = run(
      `/OBJ\n/0 252 1 ${BITS18_ALL} A _\n/1 253 1 ${BITS18_ALL} B _\n/2 254 1 ${BITS18_ALL} C _`,
    )
    expect(objects.map((o) => o.start)).toEqual(['NOTCREATED', 'WORN', 'CARRIED'])
  })

  it('maps the keyword start markers', () => {
    const { objects } = run(
      `/OBJ\n/0 NOTCREATED 1 ${BITS18_ALL} A _\n/1 CARRIED 1 ${BITS18_ALL} B _`,
    )
    expect(objects.map((o) => o.start)).toEqual(['NOTCREATED', 'CARRIED'])
  })

  it('records all sixteen attribute bits in source column order', () => {
    const bits = '_ _  Y _ _ _ _ _ _ _ _ _ _ _ _ _ _ Y'
    const { objects } = run(`/OBJ\n/0 1 5 ${bits} A _`)
    expect(objects[0]!.attrs.length).toBe(16)
    expect(objects[0]!.attrs[0]).toBe(true)
    expect(objects[0]!.attrs[15]).toBe(true)
  })

  it('rejects a row with fewer than 22 tokens', () => {
    const { problems } = run('/OBJ\n/0 1 1 _ _ A _')
    expect(problems.map((p) => p.code)).toContain('obj-columns')
    expect(problems[0]!.severity).toBe('error')
  })

  it('parses a standard 22-token row correctly', () => {
    const { objects } = run(`/OBJ\n/0 1 5 ${BITS18_ALL} A _`)
    expect(objects).toHaveLength(1)
    expect(objects[0]).toMatchObject({ id: 0, start: 1, weight: 5, noun: 'A', adjective: '_' })
  })

  it('parses a 23-token row with extra leading column and emits warning', () => {
    const { objects, problems } = run(`/OBJ\n/0 99 1 5 ${BITS18_ALL} A _`)
    expect(objects).toHaveLength(1)
    expect(objects[0]).toMatchObject({ id: 0, start: 99, weight: 5, noun: 'A' })
    expect(problems.filter((p) => p.code === 'obj-columns')).toHaveLength(1)
    expect(problems[0]!.severity).toBe('warning')
  })

  it('ignores the descriptive comment header rows', () => {
    const src = `/OBJ\n;obj starts weight c w bits noun adj\n/0 1 5 ${BITS18_ALL} A _`
    expect(run(src).objects.length).toBe(1)
  })
})

describe('the blank placeholder in the start column', () => {
  // DRC's lexer maps both _ and * to T_UNDERSCORE, and USintactic.pas
  // reads one in this column as LOC_NOT_CREATED. The extension resolved it
  // as a symbol instead and reported '"_" is not defined' - an error, so it
  // bypassed every diagnostic toggle and disabled the last-good map. Found
  // by comparing the extension against DRC's own checks.
  const row = (start: string) =>
    `/VOC\nKEY 20 noun\n/OBJ\n/0 ${start} 1 _ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ KEY _`

  it('reads _ as NOTCREATED, not as a symbol', () => {
    const m = analyze(row('_'))
    expect(m.objects[0]!.start).toBe('NOTCREATED')
    expect(m.problems.map((p) => p.code)).not.toContain('undefined-symbol')
  })

  it('reads * the same way, as DRC lexes both to one token', () => {
    const m = analyze(row('*'))
    expect(m.objects[0]!.start).toBe('NOTCREATED')
    expect(m.problems.map((p) => p.code)).not.toContain('undefined-symbol')
  })

  it('still reports a genuinely undefined symbol in that column', () => {
    expect(analyze(row('lNowhere')).problems.map((p) => p.code))
      .toContain('undefined-symbol')
  })
})

describe('parseObj: column ranges', () => {
  const row =
    '/5      lLivingRoom         1       _ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _    KEY    LARGE'
  const src = ['/OBJ', row].join('\n')

  it('records the start column', () => {
    const o = run(src).objects[0]!
    expect(o.startRange).toEqual({
      start: { line: 1, character: 8 }, end: { line: 1, character: 19 },
    })
  })

  it('records the noun and adjective columns', () => {
    const o = run(src).objects[0]!
    expect(o.noun).toBe('KEY')
    expect(o.adjective).toBe('LARGE')
    expect(row.slice(o.nounRange.start.character, o.nounRange.end.character)).toBe('KEY')
    expect(
      row.slice(o.adjectiveRange.start.character, o.adjectiveRange.end.character),
    ).toBe('LARGE')
  })

  it('records a reserved start marker at its own position', () => {
    const reserved =
      '/1      NOTCREATED          1       _ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _    _      _'
    const o = run(['/OBJ', reserved].join('\n')).objects[0]!
    expect(o.start).toBe('NOTCREATED')
    expect(
      reserved.slice(o.startRange.start.character, o.startRange.end.character),
    ).toBe('NOTCREATED')
  })
})
