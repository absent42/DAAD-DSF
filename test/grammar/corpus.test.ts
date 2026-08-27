import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { tokenize, type Token } from './tokenize'
import { findLeaks } from './leakage'
import { decodeWindows1252 } from '../../src/core/text'
import { analyze } from '../../src/core/analyze'
import type { Range } from '../../src/core/model'

// test-dsf/ is gitignored - it holds decompiled commercial sources this
// project cannot redistribute. A fresh checkout (including every CI run)
// does not have it, so this suite must skip cleanly rather than throw
// ENOENT out of a bare readdirSync at collection time. The warning is the
// only signal these checks did not run, so it is deliberately loud.
// Mirrors the guard in test/core/corpus.test.ts.
const CORPUS_DIR = 'test-dsf'
const corpusPresent = existsSync(CORPUS_DIR)
if (!corpusPresent) {
  console.warn(
    `\nSKIPPED grammar corpus sweep: '${CORPUS_DIR}/' not found. ` +
    'This directory is gitignored (see .gitignore) and is not part of the ' +
    'repository - test/grammar/corpus.test.ts only runs where it has been ' +
    'populated locally.\n',
  )
}

const FILES = corpusPresent
  ? readdirSync(CORPUS_DIR)
      .filter((f) => /\.(dsf|sce)$/i.test(f))
      .map((f) => `${CORPUS_DIR}/${f}`)
  : []

/**
 * The unscoped-token ratio per file. This is a ratchet, not a target: it
 * exists so a later change cannot quietly re-grey a section. Lower these
 * numbers when the grammar improves; never raise them to make a build
 * pass.
 */
const BUDGET = 0.14

describe.skipIf(!corpusPresent)('corpus', () => {
  it('finds all fourteen corpus files', () => {
    expect(FILES).toHaveLength(14)
  })

  it.each(FILES)('%s stays within the unscoped-token budget', async (file) => {
    const lines = await tokenize(decodeWindows1252(readFileSync(file)))
    let total = 0
    let bare = 0
    for (const tokens of lines) {
      for (const t of tokens) {
        if (t.text.trim() === '') continue
        total++
        if (t.scopes.length === 1) bare++
      }
    }
    expect(bare / total, `${bare}/${total} unscoped`).toBeLessThan(BUDGET)
  })

  it.each(FILES)('%s never leaks a section scope across a boundary', async (file) => {
    // findLeaks is the same function test/grammar/leakage.test.ts proves
    // can fire on synthetic content - see that file for evidence this
    // check is not vacuous.
    const source = decodeWindows1252(readFileSync(file))
    const lines = await tokenize(source)
    const leaks = findLeaks(source, lines)
    expect(leaks, leaks.map((l) => `${file}:${l.line} carries ${l.scope}`).join('\n')).toEqual([])
  })

  // The cross-layer invariant: what the analyser calls a condact's
  // operator must never be scoped as vocabulary by the grammar. Unlike
  // the two checks above, which each look at only one layer, this one
  // compares the TextMate layer against the project's own analyser -
  // real teeth, because a grammar rule that misclassifies a condact as
  // an entry verb (Finding 1: entryLineBare, before it excluded condact
  // names) shows up here even in files where nothing else notices. See
  // scripts/build-grammar.ts's entryLineBare and spec 6.4.
  it.each(FILES)('%s scopes every analysed condact as a keyword, never as vocabulary', async (file) => {
    const source = decodeWindows1252(readFileSync(file))
    const model = analyze(source, {})
    const lines = await tokenize(source)

    const scopesFor = (r: Range): string[] => {
      const tokens: Token[] | undefined = lines[r.start.line]
      if (tokens === undefined) return []
      const scopes: string[] = []
      let col = 0
      for (const t of tokens) {
        const start = col
        const end = col + t.text.length
        if (start < r.end.character && end > r.start.character) scopes.push(...t.scopes)
        col = end
      }
      return scopes
    }

    const violations: string[] = []
    for (const table of model.processes) {
      for (const entry of table.entries) {
        for (const condact of entry.condacts) {
          const scopes = scopesFor(condact.opRange)
          if (scopes.some((s) => s.includes('variable.language.vocabulary.daad-dsf'))) {
            violations.push(
              `${file}:${condact.opRange.start.line} ${condact.op} scoped as vocabulary`,
            )
          }
        }
      }
    }
    expect(violations, violations.join('\n')).toEqual([])
  })
})
