import { describe, it, expect } from 'vitest'
import { parseVoc, vocKey, lookupWord } from '../../src/core/voc'
import { scanSections } from '../../src/core/sections'

const parse = (src: string, language: string | null = null) =>
  parseVoc(
    scanSections(src.split('\n').map((text, line) => ({ text, line }))),
    language,
  )

describe('vocKey', () => {
  it('uppercases and truncates to five characters', () => {
    expect(vocKey('noroeste')).toBe('NOROE')
    expect(vocKey('w')).toBe('W')
  })
})

describe('parseVoc', () => {
  it('parses word, id and type', () => {
    const { words } = parse('/VOC\nNORTE  13  noun')
    expect(words[0]).toMatchObject({ word: 'NORTE', key: 'NORTE', id: 13, type: 'noun' })
  })

  it('accepts every documented word type', () => {
    const src = [
      '/VOC',
      'A 1 verb', 'B 2 noun', 'C 3 adjective', 'D 4 adverb',
      'E 5 preposition', 'F 6 pronoun', 'G 7 conjugation',
    ].join('\n')
    expect(parse(src).words.map((w) => w.type)).toEqual([
      'verb', 'noun', 'adjective', 'adverb', 'preposition', 'pronoun', 'conjugation',
    ])
  })

  it('captures an optional language tag', () => {
    const { words } = parse('/VOC\nNORTE 13 noun S')
    expect(words[0]!.lang).toBe('S')
  })

  it('excludes a word tagged for another compile language', () => {
    const { words } = parse('/VOC\nNORTE 13 noun S\nNORTH 13 noun E', 'E')
    expect(words.map((w) => w.word)).toEqual(['NORTH'])
  })

  it('includes all tagged words when no language is selected', () => {
    const { words } = parse('/VOC\nNORTE 13 noun S\nNORTH 13 noun E', null)
    expect(words.length).toBe(2)
  })

  it('reports a value above 254, where 255 is the reserved null word', () => {
    const { problems } = parse('/VOC\nBAD 255 noun\nALSOBAD 300 noun')
    expect(problems.filter((p) => p.code === 'voc-value-range').length).toBe(2)
  })

  it('accepts value 0, which the lowest movement verbs use', () => {
    expect(parse('/VOC\nNORTE 0 verb').problems).toEqual([])
  })

  it('reports a duplicate at five-character truncation', () => {
    const { problems } = parse('/VOC\nNOROESTE 6 noun\nNOROE 7 noun')
    expect(problems.map((p) => p.code)).toContain('voc-duplicate')
  })

  it('reports an unknown word type', () => {
    const { problems } = parse('/VOC\nX 1 conjunction')
    expect(problems.map((p) => p.code)).toContain('voc-bad-type')
  })

  it('ignores lines outside the VOC section', () => {
    expect(parse('/CON\nNORTE 13 noun').words).toEqual([])
  })

  it('reports a malformed row with too few columns', () => {
    const { problems } = parse('/VOC\nNORTE 13')
    expect(problems.map((p) => p.code)).toContain('voc-malformed')
    expect(problems[0]!.severity).toBe('warning')
  })

  it('reports a malformed row with non-numeric id', () => {
    const { problems } = parse('/VOC\nNORTE THIRTEEN noun')
    expect(problems.map((p) => p.code)).toContain('voc-malformed')
    expect(problems[0]!.severity).toBe('warning')
  })

  it('does not report a blank line inside VOC', () => {
    const { problems } = parse('/VOC\n\nNORTE 13 noun')
    expect(problems.filter((p) => p.code === 'voc-malformed')).toEqual([])
  })

  it('anchors the word range to the word column, not the line start', () => {
    const { words } = parse('/VOC\nNORTE  13  noun')
    expect(words[0]!.range.start.character).toBe(0)
    expect(words[0]!.range.end.character).toBe(5)
  })

  it('handles range correctly with leading whitespace', () => {
    const { words } = parse('/VOC\n  NORTE 13 noun')
    expect(words[0]!.range.start.character).toBe(2)
    expect(words[0]!.range.end.character).toBe(7)
  })

  it('anchors the range of a voc-value-range problem to the word', () => {
    const { problems } = parse('/VOC\nBAD 255 noun')
    const valueRangeProblem = problems.find((p) => p.code === 'voc-value-range')
    expect(valueRangeProblem!.range.start.character).toBe(0)
    expect(valueRangeProblem!.range.end.character).toBe(3)
  })
})

describe('lookupWord', () => {
  it('resolves case-insensitively on the truncated key', () => {
    const { words } = parse('/VOC\nW 5 noun')
    expect(lookupWord(words, 'w')!.id).toBe(5)
  })

  it('returns undefined for an unknown word', () => {
    const { words } = parse('/VOC\nW 5 noun')
    expect(lookupWord(words, 'ZZZZZ')).toBeUndefined()
  })
})
