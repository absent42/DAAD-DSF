import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { CONDACTS } from '../../src/core/condacts'

const grammar = JSON.parse(readFileSync('syntaxes/daad-dsf.tmLanguage.json', 'utf8'))
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))

function patternFor(name: string): { match?: string; begin?: string; end?: string } {
  const found = grammar.repository[name]
  if (!found) throw new Error(`no repository entry named ${name}`)
  return found
}

describe('language contribution', () => {
  it('registers daad-dsf for both dsf and sce extensions in either case', () => {
    const lang = pkg.contributes.languages.find(
      (l: { id: string }) => l.id === 'daad-dsf',
    )
    expect(lang.extensions).toEqual(
      expect.arrayContaining(['.dsf', '.DSF', '.sce', '.SCE']),
    )
  })

  it('points the grammar at the daad-dsf scope', () => {
    const g = pkg.contributes.grammars[0]
    expect(g.language).toBe('daad-dsf')
    expect(g.scopeName).toBe('source.daad-dsf')
  })
})

describe('grammar patterns', () => {
  it('matches a section header that is not at line start', () => {
    const re = new RegExp(patternFor('section').match!)
    expect(re.test('/8 23 23 _ _ ZAPAT _ /PRO 0')).toBe(true)
  })

  it('matches section headers at line start', () => {
    const re = new RegExp(patternFor('section').match!)
    expect(re.test('/CON    ')).toBe(true)
  })

  it('string begins before comment via leftmost-match-wins, protecting semicolons inside quotes', () => {
    const line = '/0 "You wait; nothing happens."'
    const stringBegin = new RegExp(patternFor('string').begin!)
    const commentPattern = new RegExp(patternFor('comment').match!)

    const stringMatch = stringBegin.exec(line)
    const commentMatch = commentPattern.exec(line)

    // Both should match in this line
    expect(stringMatch).not.toBeNull()
    expect(commentMatch).not.toBeNull()

    // String quote at index 4 comes before semicolon at index 13
    // Leftmost-match-wins means the string scope starts, protecting the semicolon
    expect(stringMatch!.index).toBeLessThan(commentMatch!.index)
  })

  it('string region ends at closing quote or end-of-line', () => {
    const endPattern = new RegExp(patternFor('string').end!)

    // Should match closing quote
    expect(endPattern.test('"')).toBe(true)

    // Should match end-of-line with $ anchor
    expect(endPattern.test('')).toBe(true)
  })

  it('matches indirection on a condact argument', () => {
    const re = new RegExp(patternFor('indirection').match!)
    expect(re.test('  MES     @fPlayer')).toBe(true)
  })
})

describe('condact scopes', () => {
  it('splits conditions from actions into separate repository entries', () => {
    expect(grammar.repository.conditionCondact).toBeDefined()
    expect(grammar.repository.actionCondact).toBeDefined()
    expect(grammar.repository.condact).toBeUndefined()
  })

  it('scopes every condition condact and no action', () => {
    const re = new RegExp(grammar.repository.conditionCondact.match)
    expect(re.test('                AT      lHall')).toBe(true)
    expect(re.test('                NOTZERO fFlag')).toBe(true)
    expect(re.test('                GOTO    lHall')).toBe(false)
  })

  it('covers every condact in the table across the two alternations', () => {
    const both =
      grammar.repository.conditionCondact.match +
      grammar.repository.actionCondact.match
    for (const name of Object.keys(CONDACTS)) {
      expect(both, name).toContain(name)
    }
  })

  it('orders each alternation longest first so a short name cannot shadow', () => {
    // AT must not claim the head of ATGT, nor GT the tail of ATGT.
    for (const key of ['conditionCondact', 'actionCondact']) {
      // Greedy .* (not lazy .*?) so this strips up to the alternation
      // group's own paren, not the lookbehind's "(?<=^|\s)" paren that
      // precedes it in the generated match string.
      const names = grammar.repository[key].match
        .replace(/^.*\((.*)\)\\b$/, '$1')
        .split('|')
      const lengths = names.map((n: string) => n.length)
      expect(lengths, key).toEqual([...lengths].sort((a, b) => b - a))
    }
  })
})
