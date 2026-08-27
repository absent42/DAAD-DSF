import { describe, it, expect } from 'vitest'
import { analyze } from '../../src/core/analyze'
import {
  computeSemanticTokens, TOKEN_TYPES, TOKEN_MODIFIERS,
} from '../../src/core/semanticTokens'

const typeOf = (i: number) => TOKEN_TYPES[i]
const modsOf = (bits: number) =>
  TOKEN_MODIFIERS.filter((_, i) => (bits & (1 << i)) !== 0)

function tokensFor(src: string) {
  const lines = src.split('\n')
  return computeSemanticTokens(analyze(src)).map((t) => ({
    text: lines[t.line]!.slice(t.start, t.start + t.length),
    type: typeOf(t.typeIndex),
    modifiers: modsOf(t.modifierBits),
  }))
}

describe('legend', () => {
  it('declares seven types and ten modifiers', () => {
    expect(TOKEN_TYPES).toEqual([
      'daadLocation', 'daadObject', 'daadFlag',
      'daadMessage', 'daadSysMessage', 'daadProcess', 'daadWord',
    ])
    expect(TOKEN_MODIFIERS).toHaveLength(10)
    expect(TOKEN_MODIFIERS).toEqual(expect.arrayContaining([
      'verb', 'noun', 'adjective', 'adverb', 'preposition',
      'pronoun', 'conjugation', 'system', 'reserved', 'declaration',
    ]))
  })
})

describe('computeSemanticTokens', () => {
  const src = [
    '#define oTrap 3',
    '/VOC',
    'LARGE   12      adjective',
    '/PRO 0',
    '> _ _',
    '                ADJECT1 LARGE',
    '                PLACE   oTrap   CARRIED',
  ].join('\n')

  it('emits a word token with its class for a vocabulary argument', () => {
    expect(tokensFor(src)).toContainEqual({
      text: 'LARGE', type: 'daadWord', modifiers: ['adjective'],
    })
  })

  it('emits an object token for the object slot', () => {
    expect(tokensFor(src)).toContainEqual({
      text: 'oTrap', type: 'daadObject', modifiers: [],
    })
  })

  it('emits a reserved location for the location slot', () => {
    expect(tokensFor(src)).toContainEqual({
      text: 'CARRIED', type: 'daadLocation', modifiers: ['reserved'],
    })
  })

  it('packs multiple modifiers into one bitmask', () => {
    // A system flag's #define site is the one fixture where a span
    // genuinely carries two modifiers at once: modifiersFor infers
    // 'system' from the value (0-63), and the declaration site always
    // appends 'declaration' on top. Comparing against a manually OR'd
    // bitmask - not just checking membership - means plain assignment in
    // bitsFor (last modifier wins) would fail this, not just pass it
    // vacuously.
    const flagSrc = [
      '#define fPlayer 38',
      '/PRO 0',
      '> _ _',
      '                SET     fPlayer',
    ].join('\n')
    const decl = computeSemanticTokens(analyze(flagSrc)).find((t) => t.line === 0)!
    const expectedBits =
      (1 << TOKEN_MODIFIERS.indexOf('system')) | (1 << TOKEN_MODIFIERS.indexOf('declaration'))
    expect(decl.modifierBits).toBe(expectedBits)
    expect(modsOf(decl.modifierBits).sort()).toEqual(['declaration', 'system'])
  })

  it('colours a conflicting symbol per site rather than suppressing it', () => {
    // Previously a symbol with two inferred kinds got no token anywhere.
    // The argument slot is site-local truth, and DRC enforces it.
    const conflict = [
      '#define oKey 5',
      '/PRO 0',
      '> _ _',
      '                PLACE   oKey    CARRIED',
      '                LET     oKey    1',
    ].join('\n')
    const got = tokensFor(conflict).filter((t) => t.text === 'oKey')
    expect(got.map((t) => t.type)).toEqual(
      expect.arrayContaining(['daadObject', 'daadFlag']),
    )
  })

  it('emits tokens in ascending line then column order', () => {
    const got = computeSemanticTokens(analyze(src))
    const sorted = [...got].sort((a, b) => a.line - b.line || a.start - b.start)
    expect(got).toEqual(sorted)
  })
})
