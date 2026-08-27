import { describe, it, expect } from 'vitest'
import { findLeaks } from './leakage'
import type { Token } from './tokenize'

/**
 * Proves findLeaks - the exact function test/grammar/corpus.test.ts runs
 * against real grammar output - actually detects a leak in each
 * direction, using hand-built tokens rather than a file under test-dsf/
 * (gitignored, so nothing placed there survives a fresh checkout). The
 * corpus sweep's own leakage test cannot fail this way on the current
 * corpus, since /VOC precedes every /PRO block in all fourteen files and
 * no section ahead of /VOC ever emits a condact scope; this fixture is
 * the only place a real leak in either direction is ever exercised.
 *
 * Real DSF is irrelevant here - findLeaks only reads section headers and
 * token scopes - so a five-line skeleton with hand-picked scopes is
 * enough. The three cases share one section layout so only the injected
 * scope differs between them.
 */
const SOURCE = ['/VOC', 'the 1 article', '/PRO 0', '> LOOK', 'DONE'].join('\n')

function line(text: string, scopes: string[]): Token[] {
  return [{ text, scopes: ['source.daad-dsf', ...scopes] }]
}

describe('findLeaks', () => {
  it('flags a condact scope leaking into /VOC', () => {
    const lines: Token[][] = [
      line('/VOC', ['storage.type.section.daad-dsf']),
      line('the 1 article', ['keyword.other.action.daad-dsf']), // the leak
      line('/PRO 0', ['storage.type.section.daad-dsf']),
      line('> LOOK', ['keyword.operator.entry.daad-dsf']),
      line('DONE', ['keyword.other.action.daad-dsf']),
    ]
    expect(findLeaks(SOURCE, lines)).toEqual([
      { line: 2, scope: 'keyword.other.action.daad-dsf' },
    ])
  })

  it('flags a word-class scope leaking into /PRO', () => {
    const lines: Token[][] = [
      line('/VOC', ['storage.type.section.daad-dsf']),
      line('the 1 article', ['variable.language.vocabulary.daad-dsf']),
      line('/PRO 0', ['storage.type.section.daad-dsf']),
      line('> LOOK', ['keyword.operator.entry.daad-dsf']),
      line('DONE', ['storage.type.word-class.daad-dsf']), // the leak
    ]
    expect(findLeaks(SOURCE, lines)).toEqual([
      { line: 5, scope: 'storage.type.word-class.daad-dsf' },
    ])
  })

  it('finds nothing when no scope crosses its section boundary', () => {
    const lines: Token[][] = [
      line('/VOC', ['storage.type.section.daad-dsf']),
      line('the 1 article', ['variable.language.vocabulary.daad-dsf']),
      line('/PRO 0', ['storage.type.section.daad-dsf']),
      line('> LOOK', ['keyword.operator.entry.daad-dsf']),
      line('DONE', ['keyword.other.action.daad-dsf']),
    ]
    expect(findLeaks(SOURCE, lines)).toEqual([])
  })
})
