import { describe, it, expect } from 'vitest'
import { splitSpans } from '../../src/core/spans'

describe('splitSpans', () => {
  it('records the start and end of each whitespace-separated token', () => {
    expect(splitSpans('AT      lHall')).toEqual([
      { text: 'AT', start: 0, end: 2 },
      { text: 'lHall', start: 8, end: 13 },
    ])
  })

  it('preserves leading indentation in the offsets', () => {
    expect(splitSpans('                DONE')).toEqual([
      { text: 'DONE', start: 16, end: 20 },
    ])
  })

  it('keeps a quoted string as one token, spaces included', () => {
    // DRC allows an inline message. Splitting it would make every word a
    // separate argument and shift every following argument index.
    expect(splitSpans('MESSAGE "You wait here."')).toEqual([
      { text: 'MESSAGE', start: 0, end: 7 },
      { text: '"You wait here."', start: 8, end: 24 },
    ])
  })

  it('tolerates an unterminated quote by running to end of line', () => {
    expect(splitSpans('MESSAGE "oops')).toEqual([
      { text: 'MESSAGE', start: 0, end: 7 },
      { text: '"oops', start: 8, end: 13 },
    ])
  })

  it('returns nothing for a blank line', () => {
    expect(splitSpans('        ')).toEqual([])
  })

  it('does not leak regex state between calls', () => {
    // A module-level regex with the g flag carries lastIndex across calls
    // and would silently drop the first token of every second call.
    expect(splitSpans('GOTO lHall')).toHaveLength(2)
    expect(splitSpans('GOTO lHall')).toHaveLength(2)
  })
})

import { analyze } from '../../src/core/analyze'

/** The spans covering `needle`, located by slicing the source back. */
function spansOver(src: string, needle: string) {
  const model = analyze(src)
  const lines = src.split('\n')
  return model.spans.filter(
    (s) => lines[s.line]!.slice(s.start, s.start + s.length) === needle,
  )
}

describe('collectSpans: condact arguments', () => {
  const src = [
    '#define oTrap 3',
    '#define fCrime 90',
    '/VOC',
    'PUT     52      verb',
    'CHEES   61      noun',
    'LARGE   12      adjective',
    'IN      70      preposition',
    '/PRO 0',
    '> PUT   CHEES   PREP    IN',
    '                ADJECT1 LARGE',
    '                PLACE   oTrap   CARRIED',
    '                LET     fCrime  255',
    '                AT      5',
  ].join('\n')

  it('types a vocabulary argument as a word, with its class', () => {
    // The reported defect: ADJECT1's argument had no colour at all.
    const [s] = spansOver(src, 'LARGE').filter((x) => x.line === 9)
    expect(s).toMatchObject({ kind: 'word', modifiers: ['adjective'] })
  })

  it('types a PREP argument as a word', () => {
    const [s] = spansOver(src, 'IN').filter((x) => x.line === 8)
    expect(s).toMatchObject({ kind: 'word', modifiers: ['preposition'] })
  })

  it('types each slot of a two-argument signature separately', () => {
    expect(spansOver(src, 'oTrap')[0]).toMatchObject({ kind: 'object' })
    const carried = spansOver(src, 'CARRIED')[0]!
    expect(carried).toMatchObject({ kind: 'location', modifiers: ['reserved'] })
  })

  it('types a bare number by the slot it fills, not by being a number', () => {
    expect(spansOver(src, '5').filter((x) => x.line === 12)[0])
      .toMatchObject({ kind: 'location' })
  })

  it('gives a plain value slot no span', () => {
    // LET takes flag then value. 255 is a value: typing it would be a lie.
    expect(spansOver(src, '255')).toEqual([])
  })

  it('marks a flag below 64 as a system flag, documented or not', () => {
    // Flag 38 (fPlayer) has a SYSTEM_FLAGS entry; flag 10 does not, since
    // that table is a sparse documentation aid, not the classification
    // rule. Both are system flags 0-63, so both must get the modifier -
    // otherwise this test would pass on the documented flag alone and not
    // actually pin the "below 64" behaviour its name claims.
    const sys = [
      '/PRO 0', '> _ _',
      '                SET     38',
      '                SET     10',
    ].join('\n')
    expect(spansOver(sys, '38')[0])
      .toMatchObject({ kind: 'flag', modifiers: ['system'] })
    expect(spansOver(sys, '10')[0])
      .toMatchObject({ kind: 'flag', modifiers: ['system'] })
  })

  it('marks the define site as a declaration', () => {
    expect(spansOver(src, 'oTrap').find((s) => s.line === 0))
      .toMatchObject({ kind: 'object', modifiers: ['declaration'] })
  })

  it('emits a word span with no class when the word is not in /VOC', () => {
    const unknown = ['/PRO 0', '> _ _', '                NOUN2   WIDGET'].join('\n')
    expect(spansOver(unknown, 'WIDGET')[0])
      .toMatchObject({ kind: 'word', modifiers: [] })
  })

  it('types an indirected argument as a flag, not by the condact\'s declared kind', () => {
    // MES expects a message id, but @dual means "print the message
    // numbered by flag dual" - dual is a flag reference here, never a
    // message, the same rule symbols.ts already applies to symbol kinds.
    const indirect = ['/PRO 0', '> _ _', '                MES     @dual'].join('\n')
    expect(spansOver(indirect, '@dual')[0]).toMatchObject({ kind: 'flag' })
  })

  it('types an indirected value-slot argument as a flag too', () => {
    // LET's second slot is a plain value (kind null, no span at all for a
    // literal) but @something there still names the flag holding the
    // value, so the override applies even though the declared kind is
    // null, mirroring symbols.ts's unconditional actual = raw.startsWith
    // ('@') ? 'flag' : kind.
    const indirect = ['/PRO 0', '> _ _', '                LET     fCrime  @dual'].join('\n')
    expect(spansOver(indirect, '@dual')[0]).toMatchObject({ kind: 'flag' })
  })

  it('does not type an inline quoted message literal as a message', () => {
    // The reported defect: MESSAGE "..." typed the whole literal, quotes
    // included, as a message id - a string is not an id in any namespace.
    const quoted = [
      '/PRO 0', '> _ _', '                MESSAGE "It tastes good!"',
    ].join('\n')
    expect(spansOver(quoted, '"It tastes good!"')).toEqual([])
  })
})

describe('collectSpans: other sections', () => {
  const src = [
    '/VOC',
    'NORTH   2       noun',
    '/CON',
    '/0',
    'NORTH   5',
    '/OBJ',
    '/0      NOTCREATED  1  _ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _  KEY  LARGE',
  ].join('\n')

  it('types a /VOC word by its declared class', () => {
    expect(spansOver(src, 'NORTH').find((s) => s.line === 1))
      .toMatchObject({ kind: 'word', modifiers: ['noun'] })
  })

  it('types a /CON direction as a word and its destination as a location', () => {
    expect(spansOver(src, 'NORTH').find((s) => s.line === 4))
      .toMatchObject({ kind: 'word' })
    expect(spansOver(src, '5')[0]).toMatchObject({ kind: 'location' })
  })

  it('types the /OBJ start column, marking a reserved value', () => {
    expect(spansOver(src, 'NOTCREATED')[0])
      .toMatchObject({ kind: 'location', modifiers: ['reserved'] })
  })

  it('types the /OBJ noun and adjective columns', () => {
    expect(spansOver(src, 'KEY')[0]).toMatchObject({ kind: 'word' })
  })
})

describe('collectSpans: inactive build-target branches', () => {
  const src = [
    '#define lHall 1',
    '#ifdef ZXNEXT',
    '/PRO 0',
    '> _ _',
    '                GOTO    lHall',
    '#else',
    '/PRO 0',
    '> _ _',
    '                DESC    lHall',
    '#endif',
  ].join('\n')

  it('colours the excluded branch identically to the active one', () => {
    // Spec section 9: no accidental dimming. Both GOTO and DESC take a
    // location, so lHall must be a location span on both lines.
    const model = analyze(src, { target: 'ZXNEXT' })
    const lines = src.split('\n')
    const hits = model.spans.filter(
      (s) => lines[s.line]!.slice(s.start, s.start + s.length) === 'lHall',
    )
    expect(hits.map((h) => h.line)).toEqual(expect.arrayContaining([4, 8]))
    expect(hits.every((h) => h.kind === 'location')).toBe(true)
  })

  it('leaves the target-filtered model contents alone', () => {
    const model = analyze(src, { target: 'ZXNEXT' })
    expect(model.processes).toHaveLength(1)
  })
})
