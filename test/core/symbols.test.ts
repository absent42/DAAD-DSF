import { describe, it, expect } from 'vitest'
import { buildSymbols, resolverFor } from '../../src/core/symbols'
import { parsePro } from '../../src/core/pro'
import { scanSections } from '../../src/core/sections'
import { range } from '../../src/core/model'
import type { ObjectDef, ObjectStart } from '../../src/core/model'

const procs = (src: string) =>
  parsePro(scanSections(src.split('\n').map((text, line) => ({ text, line }))))

const def = (name: string, rawValue: string) => ({
  name, rawValue, line: 0, start: 0, end: 0,
})

const build = (defines: ReturnType<typeof def>[], src = '') =>
  buildSymbols({ defines, processes: procs(src), locations: [], objects: [] })

const obj = (startRaw: string, start: ObjectStart): ObjectDef => ({
  id: 1,
  startRaw,
  startRange: range(0, 0, 0),
  nounRange: range(0, 0, 0),
  adjectiveRange: range(0, 0, 0),
  start,
  weight: null,
  carriable: false,
  wearable: false,
  attrs: [],
  noun: '',
  adjective: '',
  text: '',
  range: range(0, 0, 0),
  active: true,
})

describe('buildSymbols', () => {
  it('evaluates literal values', () => {
    expect(build([def('lHall', '3')])[0]!.value).toBe(3)
  })

  it('evaluates expression values', () => {
    const s = build([def('COLS', '32'), def('Turns_TAB', 'COLS-13')])
    expect(s.find((x) => x.name === 'Turns_TAB')!.value).toBe(19)
  })

  it('infers location from an AT argument', () => {
    const s = build([def('lHall', '3')], '/PRO 0\n> _ _ AT lHall')
    expect(s[0]!.kinds).toEqual(['location'])
  })

  it('infers object from a CARRIED argument', () => {
    const s = build([def('oKey', '5')], '/PRO 0\n> _ _ CARRIED oKey')
    expect(s[0]!.kinds).toEqual(['object'])
  })

  it('infers flag from a SET argument', () => {
    const s = build([def('fDark', '0')], '/PRO 0\n> _ _ SET fDark')
    expect(s[0]!.kinds).toEqual(['flag'])
  })

  it('infers both argument kinds of PLACE', () => {
    const s = build(
      [def('oKey', '5'), def('lHall', '3')],
      '/PRO 0\n> _ _ PLACE oKey lHall',
    )
    expect(s.find((x) => x.name === 'oKey')!.kinds).toEqual(['object'])
    expect(s.find((x) => x.name === 'lHall')!.kinds).toEqual(['location'])
  })

  it('does not infer a kind from a naming prefix alone', () => {
    // Named like a location but never used, so it stays a constant.
    expect(build([def('lUnused', '9')])[0]!.kinds).toEqual(['constant'])
  })

  it('records a conflict when a symbol is used as two kinds', () => {
    const s = build([def('x', '1')], '/PRO 0\n> _ _ AT x\n      SET x')
    expect(s[0]!.kinds.sort()).toEqual(['flag', 'location'])
  })

  it('collects a reference range for each use site', () => {
    const s = build([def('lHall', '3')], '/PRO 0\n> _ _ AT lHall\n      GOTO lHall')
    expect(s[0]!.refs.length).toBe(2)
  })

  it('strips the indirection prefix before matching a symbol', () => {
    const s = build([def('fPlayer', '38')], '/PRO 0\n> _ _ MES @fPlayer')
    expect(s[0]!.refs.length).toBe(1)
  })

  it('ignores a numeric argument', () => {
    const s = build([def('lHall', '3')], '/PRO 0\n> _ _ AT 3')
    expect(s[0]!.refs).toEqual([])
  })

  it('marks the members of a define cycle', () => {
    const s = build([def('a', 'b+1'), def('b', 'a+1')])
    expect(s.every((x) => x.cyclic)).toBe(true)
    expect(build([def('a', '1')])[0]!.cyclic).toBe(false)
  })

  it('does not treat a vocabulary-word argument as a symbol reference', () => {
    const s = build([def('UP', '1')], '/PRO 0\n> _ _ SYNONYM CLIMB UP')
    expect(s[0]!.refs).toEqual([])
  })

  it('does not treat an object CARRIED start marker as a symbol reference', () => {
    const s = buildSymbols({
      defines: [def('CARRIED', '5')],
      processes: [],
      locations: [],
      objects: [obj('CARRIED', 'CARRIED')],
    })
    expect(s[0]!.kinds).toEqual(['constant'])
    expect(s[0]!.refs).toEqual([])
  })

  it('does not treat an object NOTCREATED start marker as a symbol reference', () => {
    const s = buildSymbols({
      defines: [def('NOTCREATED', '7')],
      processes: [],
      locations: [],
      objects: [obj('NOTCREATED', 'NOTCREATED')],
    })
    expect(s[0]!.kinds).toEqual(['constant'])
    expect(s[0]!.refs).toEqual([])
  })

  it('still infers location from a genuine symbolic object start', () => {
    const s = buildSymbols({
      defines: [def('lHall', '3')],
      processes: [],
      locations: [],
      objects: [obj('lHall', 3)],
    })
    expect(s[0]!.kinds).toEqual(['location'])
    expect(s[0]!.refs.length).toBe(1)
  })
})

describe('resolverFor', () => {
  it('resolves a symbol to its numeric value', () => {
    const resolve = resolverFor(build([def('lHall', '3')]))
    expect(resolve('lHall')).toBe(3)
  })

  it('is case sensitive, matching #define semantics', () => {
    const resolve = resolverFor(build([def('lHall', '3')]))
    expect(resolve('lhall')).toBeNull()
  })

  it('returns null for an unknown symbol', () => {
    expect(resolverFor([])('nope')).toBeNull()
  })
})
