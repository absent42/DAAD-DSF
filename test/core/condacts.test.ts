import { describe, it, expect } from 'vitest'
import { CONDACTS, lookupCondact } from '../../src/core/condacts'
import { argKindFor, ARG_KINDS, isWordArg, WORD_ARGS } from '../../src/core/argKinds'

describe('CONDACTS', () => {
  // A bare count (e.g. ">= 128") cannot pin this table: MALUVA extensions
  // share the same namespace, so the table holds 135 entries against a
  // floor of 128 - seven slots of slack the generator could lose a real
  // core condact into without this test noticing. Assert the exact set of
  // core slot numbers (0-127, minus the three reserved/unused ones)
  // instead, so a gap names the missing condact rather than just failing
  // a count comparison.
  it('covers every core condact slot 0-127 except the reserved ones', () => {
    const RESERVED = new Set([120, 122, 124])
    const expected = new Set<number>()
    for (let n = 0; n <= 127; n++) {
      if (!RESERVED.has(n)) expected.add(n)
    }

    const coreNums = Object.values(CONDACTS)
      .map((c) => c.num)
      .filter((n) => n >= 0 && n <= 127)
    const actual = new Set(coreNums)

    const missing = [...expected].filter((n) => !actual.has(n)).sort((a, b) => a - b)
    const unexpected = [...actual].filter((n) => !expected.has(n)).sort((a, b) => a - b)

    expect(missing, `missing core condact slots: ${missing.join(', ')}`).toEqual([])
    expect(
      unexpected,
      `unexpected core condact slots (should be reserved/absent): ${unexpected.join(', ')}`,
    ).toEqual([])
  })

  it('includes exactly the ten MALUVA virtual condacts', () => {
    const maluva = Object.values(CONDACTS).filter((c) => c.num === -1)
    expect(maluva.length).toBe(10)
  })

  it('describes AT as a one-argument condition numbered 0', () => {
    expect(lookupCondact('AT')).toMatchObject({ num: 0, arity: 1, kind: 'condition' })
  })

  it('resolves case-insensitively', () => {
    expect(lookupCondact('goto')?.name).toBe('GOTO')
  })

  it('returns undefined for an unknown condact', () => {
    expect(lookupCondact('NOTACONDACT')).toBeUndefined()
  })

  it('includes the MALUVA virtual condacts', () => {
    expect(lookupCondact('XPICTURE')).toMatchObject({ arity: 1, kind: 'action' })
    expect(lookupCondact('XUNDONE')?.arity).toBe(0)
  })
})

describe('argKindFor', () => {
  it('types the argument of location condacts', () => {
    expect(argKindFor('AT', 0)).toBe('location')
    expect(argKindFor('GOTO', 0)).toBe('location')
  })

  it('types the argument of object condacts', () => {
    expect(argKindFor('CARRIED', 0)).toBe('object')
    expect(argKindFor('PRESENT', 0)).toBe('object')
  })

  it('types PLACE as object then location', () => {
    expect(argKindFor('PLACE', 0)).toBe('object')
    expect(argKindFor('PLACE', 1)).toBe('location')
  })

  it('types flag condacts', () => {
    expect(argKindFor('SET', 0)).toBe('flag')
    expect(argKindFor('NOTZERO', 0)).toBe('flag')
    expect(argKindFor('LET', 0)).toBe('flag')
  })

  it('types message and process condacts', () => {
    expect(argKindFor('MESSAGE', 0)).toBe('message')
    expect(argKindFor('PROCESS', 0)).toBe('process')
  })

  it('returns null for an untyped position', () => {
    expect(argKindFor('LET', 1)).toBeNull()
    expect(argKindFor('DONE', 0)).toBeNull()
    expect(argKindFor('UNKNOWNOP', 0)).toBeNull()
  })

  it('only lists condacts that exist in the generated table', () => {
    for (const name of [...Object.keys(ARG_KINDS), ...Object.keys(WORD_ARGS)]) {
      expect(lookupCondact(name), `${name} is not a known condact`).toBeDefined()
    }
  })
})

describe('isWordArg', () => {
  it('marks arguments that are vocabulary words rather than symbols', () => {
    expect(isWordArg('SYNONYM', 0)).toBe(true)
    expect(isWordArg('SYNONYM', 1)).toBe(true)
    expect(isWordArg('ADJECT1', 0)).toBe(true)
    expect(isWordArg('NOUN2', 0)).toBe(true)
  })

  it('leaves every other argument unmarked', () => {
    expect(isWordArg('AT', 0)).toBe(false)
    expect(isWordArg('SYNONYM', 2)).toBe(false)
  })
})
