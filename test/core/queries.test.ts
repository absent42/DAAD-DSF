import { describe, it, expect } from 'vitest'
import { analyze } from '../../src/core/analyze'
import {
  tokenAt, hoverFor, definitionFor, referencesFor, outlineFor,
} from '../../src/core/queries'

const SRC = [
  '#define lHall 3',
  '#define fDark 0',
  '/VOC',
  'N 2 noun',
  '/LTX',
  '/3 "The hall."',
  '/OTX',
  '/0 "a large key"',
  '/CON',
  '/3',
  'N 3',
  '/OBJ',
  '/0 lHall 1 Y _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ KEY LARGE',
  '/PRO 12 ; Move Overrides',
  '> _ _ AT lHall',
  '      SET fDark',
].join('\n')

const model = analyze(SRC)
const lineOf = (needle: string) => SRC.split('\n').findIndex((l) => l.includes(needle))

describe('tokenAt', () => {
  it('finds a symbol under the cursor', () => {
    const line = lineOf('> _ _ AT lHall')
    const t = tokenAt(SRC, { line, character: SRC.split('\n')[line]!.indexOf('lHall') + 2 })
    expect(t).toMatchObject({ text: 'lHall', kind: 'symbol' })
  })

  it('finds a condact under the cursor', () => {
    const line = lineOf('      SET fDark')
    const t = tokenAt(SRC, { line, character: 7 })
    expect(t).toMatchObject({ text: 'SET', kind: 'condact' })
  })

  it('strips the indirection prefix from the token text', () => {
    const src = '/PRO 0\n> _ _ MES @fDark'
    const t = tokenAt(src, { line: 1, character: src.split('\n')[1]!.indexOf('fDark') })
    expect(t!.text).toBe('fDark')
  })

  it('returns undefined for whitespace', () => {
    expect(tokenAt(SRC, { line: 0, character: 7 })).toBeUndefined()
  })

  it('returns undefined past the end of a line', () => {
    expect(tokenAt(SRC, { line: 0, character: 500 })).toBeUndefined()
  })
})

describe('hoverFor', () => {
  const hoverOf = (needle: string, offset = 0) => {
    const line = lineOf(needle)
    const text = SRC.split('\n')[line]!
    const t = tokenAt(SRC, { line, character: text.search(/\S/) + offset })
    return t === undefined ? undefined : hoverFor(model, t)
  }

  it('shows the location number and description for a location symbol', () => {
    const line = lineOf('> _ _ AT lHall')
    const t = tokenAt(SRC, { line, character: SRC.split('\n')[line]!.indexOf('lHall') })
    const h = hoverFor(model, t!)
    expect(h).toContain('3')
    expect(h).toContain('The hall.')
  })

  it('shows the documented meaning of a system flag', () => {
    const line = lineOf('      SET fDark')
    const t = tokenAt(SRC, { line, character: SRC.split('\n')[line]!.indexOf('fDark') })
    expect(hoverFor(model, t!)!.toLowerCase()).toContain('dark')
  })

  it('shows arity and description for a condact', () => {
    const line = lineOf('      SET fDark')
    const t = tokenAt(SRC, { line, character: 6 })
    const h = hoverFor(model, t!)
    expect(h).toContain('SET')
    expect(h).toMatch(/argument|arity|1/)
  })

  it('shows object text and start location for an object symbol', () => {
    const src = '#define oKey 0\n/OTX\n/0 "a large key"\n/PRO 0\n> _ _ CARRIED oKey'
    const m = analyze(src)
    const t = tokenAt(src, { line: 4, character: src.split('\n')[4]!.indexOf('oKey') })
    expect(hoverFor(m, t!)).toContain('a large key')
  })

  it('returns undefined for an unknown token', () => {
    const src = 'ZZZZ'
    expect(hoverFor(model, tokenAt(src, { line: 0, character: 1 })!)).toBeUndefined()
  })
})

describe('definitionFor', () => {
  it('jumps from a symbol use to its #define', () => {
    const line = lineOf('> _ _ AT lHall')
    const t = tokenAt(SRC, { line, character: SRC.split('\n')[line]!.indexOf('lHall') })
    expect(definitionFor(model, t!)!.start.line).toBe(lineOf('#define lHall 3'))
  })

  it('returns undefined for a condact', () => {
    const line = lineOf('      SET fDark')
    expect(definitionFor(model, tokenAt(SRC, { line, character: 6 })!)).toBeUndefined()
  })
})

describe('referencesFor', () => {
  it('finds every use of a symbol', () => {
    const line = lineOf('> _ _ AT lHall')
    const t = tokenAt(SRC, { line, character: SRC.split('\n')[line]!.indexOf('lHall') })
    // used in /OBJ start column and in the AT condact
    expect(referencesFor(model, t!).length).toBeGreaterThanOrEqual(2)
  })
})

describe('outlineFor', () => {
  const items = outlineFor(model)

  it('lists process tables with their number and comment', () => {
    const pro = items.find((i) => i.label.includes('PRO 12'))
    expect(pro).toBeDefined()
    expect(pro!.detail).toBe('Move Overrides')
  })

  it('lists entries as children of their process', () => {
    const pro = items.find((i) => i.label.includes('PRO 12'))!
    expect(pro.children.length).toBe(1)
  })
})
