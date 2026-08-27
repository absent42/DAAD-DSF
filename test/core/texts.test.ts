import { describe, it, expect } from 'vitest'
import { parseTexts } from '../../src/core/texts'
import { scanSections } from '../../src/core/sections'
import { preprocess } from '../../src/core/preprocess'

const run = (src: string, section: 'LTX' | 'MTX' | 'OTX' | 'STX') =>
  parseTexts(
    scanSections(src.split('\n').map((text, line) => ({ text, line }))),
    section,
  )

describe('parseTexts', () => {
  it('parses a quoted entry', () => {
    const t = run('/LTX\n/1 "You are in a red room."', 'LTX')
    expect(t[0]).toMatchObject({ id: 1, text: 'You are in a red room.' })
  })

  it('keeps a semicolon inside the text', () => {
    const t = run('/LTX\n/1 "You wait; nothing happens."', 'LTX')
    expect(t[0]!.text).toBe('You wait; nothing happens.')
  })

  it('preserves escape sequences verbatim', () => {
    const t = run('/MTX\n/0 "Line one#nLine two"', 'MTX')
    expect(t[0]!.text).toBe('Line one#nLine two')
  })

  it('handles an empty description', () => {
    const t = run('/LTX\n/4 ""', 'LTX')
    expect(t[0]!.text).toBe('')
  })

  it('only reads the requested section', () => {
    const src = '/LTX\n/0 "loc"\n/MTX\n/0 "msg"'
    expect(run(src, 'LTX')[0]!.text).toBe('loc')
    expect(run(src, 'MTX')[0]!.text).toBe('msg')
  })

  it('reads an id with no body as an empty entry', () => {
    const t = run('/LTX\n/1', 'LTX')
    expect(t).toEqual([expect.objectContaining({ id: 1, text: '' })])
  })
})

describe('split-line entries', () => {
  // An entry id may stand alone with its text on the following lines, in
  // two forms: quoted (rabenstein.dsf message 15) and unquoted (every
  // decompiled SCE). 5141 entries across the corpus use one of them and
  // none were parsed.
  const parse = (src: string) =>
    parseTexts(scanSections(preprocess(src, null).lines), 'MTX')

  it('reads an unquoted continuation line', () => {
    expect(parse('/MTX\n/0\nHello there\n/1\nSecond')).toEqual([
      expect.objectContaining({ id: 0, text: 'Hello there' }),
      expect.objectContaining({ id: 1, text: 'Second' }),
    ])
  })

  it('strips one surrounding pair of quotes from a continuation', () => {
    expect(parse('/MTX\n/0\n"Turns: "').map((e) => e.text)).toEqual(['Turns: '])
  })

  it('joins several continuation lines with newlines', () => {
    expect(parse('/MTX\n/0\nline one\nline two\n/1\nx').map((e) => e.text))
      .toEqual(['line one\nline two', 'x'])
  })

  it('treats a blank continuation as an empty message', () => {
    expect(parse('/MTX\n/0\n\n/1\nx').map((e) => e.text)).toEqual(['', 'x'])
  })

  it('stops at the next section header', () => {
    const lines = scanSections(preprocess('/MTX\n/0\ntext\n/OBJ\n/0 _ 1', null).lines)
    expect(parseTexts(lines, 'MTX').map((e) => e.text)).toEqual(['text'])
  })

  it('still reads the single-line quoted form unchanged', () => {
    expect(parse('/MTX\n/0 "Red Room"\n/1 "Hall"').map((e) => e.text))
      .toEqual(['Red Room', 'Hall'])
  })

  it('does not take a following single-line entry as a continuation', () => {
    expect(parse('/MTX\n/0\nalone\n/1 "quoted"').map((e) => e.text))
      .toEqual(['alone', 'quoted'])
  })

  it('skips continuation lines excluded by the build target', () => {
    const src = '/MTX\n#ifdef "a"\n/0\nA text\n#endif\n#ifdef "b"\n/0\nB text\n#endif'
    const lines = scanSections(preprocess(src, 'b').lines)
    expect(parseTexts(lines, 'MTX').map((e) => e.text)).toEqual(['B text'])
  })
})
