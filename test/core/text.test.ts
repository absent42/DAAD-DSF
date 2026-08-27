import { describe, it, expect } from 'vitest'
import {
  decodeWindows1252,
  stripComment,
  splitLines,
  hasReplacementChar,
} from '../../src/core/text'

describe('stripComment', () => {
  it('removes a trailing comment', () => {
    expect(stripComment('NORTE 4   ; go north')).toBe('NORTE 4   ')
  })

  it('keeps a semicolon that is inside a quoted string', () => {
    expect(stripComment('/0 "You wait; nothing happens."')).toBe(
      '/0 "You wait; nothing happens."',
    )
  })

  it('removes a comment that follows a closed string', () => {
    expect(stripComment('/0 "hello" ; a greeting')).toBe('/0 "hello" ')
  })

  it('leaves a line with no semicolon untouched', () => {
    expect(stripComment('  AT      lHall')).toBe('  AT      lHall')
  })

  it('returns an empty string for a whole-line comment', () => {
    expect(stripComment('; header banner')).toBe('')
  })

  it('does not treat an unterminated string as closed', () => {
    expect(stripComment('/0 "unterminated ; still string')).toBe(
      '/0 "unterminated ; still string',
    )
  })
})

describe('splitLines', () => {
  it('handles CRLF and LF alike', () => {
    expect(splitLines('a\r\nb\nc')).toEqual(['a', 'b', 'c'])
  })
})

describe('decodeWindows1252', () => {
  it('decodes high-bit bytes to their Windows-1252 characters', () => {
    // 0xE1 is a-acute, 0xF1 is n-tilde. Both are common in Spanish sources.
    expect(decodeWindows1252(new Uint8Array([0xe1, 0xf1]))).toBe('áñ')
  })

  it('decodes the 0x80 to 0x9F range using the Windows-1252 table, not Latin-1', () => {
    // 0x93 and 0x94 are curly double quotes in Windows-1252 and controls in Latin-1.
    expect(decodeWindows1252(new Uint8Array([0x93, 0x94]))).toBe('\u201c\u201d')
  })

  it('decodes ASCII unchanged', () => {
    expect(decodeWindows1252(new Uint8Array([0x41, 0x42]))).toBe('AB')
  })
})

describe('hasReplacementChar', () => {
  it('detects a mis-decoded document', () => {
    expect(hasReplacementChar('ARBOL \ufffd')).toBe(true)
    expect(hasReplacementChar('ARBOL')).toBe(false)
  })
})