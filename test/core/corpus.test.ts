import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { analyze } from '../../src/core/analyze'
import { decodeWindows1252 } from '../../src/core/text'

// test-dsf/ is gitignored (.gitignore) - it holds decompiled commercial
// sources this project cannot redistribute. A fresh checkout (including
// every CI run) does not have it, so this whole suite must skip cleanly
// rather than throw ENOENT out of a bare readdirSync at collection time.
// The warning below is the only signal that these baselines were not run,
// so it is deliberately loud rather than a quiet skip.
const CORPUS_DIR = 'test-dsf'
const corpusPresent = existsSync(CORPUS_DIR)
if (!corpusPresent) {
  console.warn(
    `\nSKIPPED corpus baselines: '${CORPUS_DIR}/' not found. ` +
    'This directory is gitignored (see .gitignore) and is not part of the ' +
    'repository - test/core/corpus.test.ts only runs where it has been ' +
    'populated locally.\n',
  )
}

/**
 * The corpus is twelve shipped commercial adventures (decompiled 1989-1992
 * SCE sources, two files per game), rabenstein.dsf (a complete modern
 * adventure) and test.DSF (a complete, hand-written modern adventure). A
 * check that fires on them is wrong until proven otherwise, so the totals
 * are pinned here. Changing a number in this file means either a check
 * improved or a check regressed - say which in the commit message, and
 * never edit a number to make the suite green.
 *
 * Most of these are real defects in decades-old decompiled source, not
 * false positives:
 *
 * - location-out-of-range / object-out-of-range / message-out-of-range
 *   (30 + 6 + 6 = 42): real gaps and repeats in the location, object and
 *   message tables across the eight 1990-92 decompiled files.
 * - window-out-of-range (1): `WINDOW 255` in 1991-TEMPLOS1.SCE.
 * - condact-word-unknown (627): all on SYNONYM with numeric arguments
 *   across ten decompiled files - the decompiler emits vocabulary ids
 *   where DSF wants words, which DRC rejects.
 * - deprecated-condact (2): XSAVE/XLOAD in rabenstein.dsf.
 * - entries-not-consecutive (2): rabenstein.dsf, only when no build
 *   target is selected, since those entries are each defined once per
 *   #ifdef branch.
 * - voc-bad-type (22): ten decompiled files use the literal word
 *   "conjunction" as a /VOC word type. DRC's actual DSF keyword for that
 *   type is "conjugation" (see rabenstein.dsf's own comment on the same
 *   quirk: "Conjunctions (improperly called conjugations in DAAD)");
 *   "conjunction" is rejected. Real, and DRC would reject it too.
 * - unknown-condact (3): "dumb" (1990-ESPACIAL1.SCE and
 *   1990-ESPACIAL2.SCE) and an "INVEN" used in condact position rather
 *   than as an entry header (1990-ESPACIAL2.SCE) - decompiler artifacts
 *   from bytecode it could not translate, not real condacts.
 * - undefined-symbol (5): "picToLoad" is used but never #defined in
 *   rabenstein.dsf - a genuine omission in that file.
 * - condact-args-missing (282): DESC/SAVE/LOAD/PARSE called with 0
 *   arguments across the 1989-90 decompiled files, which predate the
 *   argument conventions the check expects.
 * - one-way-exit (180) / unreachable-location (1): real one-way
 *   connections and an unreachable room in the corpus's own maps.
 *
 * None of these codes were added by this plan's Tasks 4-13 (see
 * DRC_CODES in src/core/diagnostics.ts) except the five DRC-parity ones
 * called out above; the rest predate this work entirely.
 */
const EXPECTED: Record<string, number> = {
  'location-out-of-range': 30,
  'object-out-of-range': 6,
  'message-out-of-range': 6,
  'window-out-of-range': 1,
  'condact-word-unknown': 627,
  'deprecated-condact': 2,
  'entries-not-consecutive': 2,
  'voc-bad-type': 22,
  'unknown-condact': 3,
  'undefined-symbol': 5,
  'condact-args-missing': 282,
  'one-way-exit': 180,
  'unreachable-location': 1,
}

describe.skipIf(!corpusPresent)('corpus baselines', () => {
  // Guarded even though the whole suite is skipped when absent: vitest
  // still executes a describe body during collection to discover its
  // child tests, so a bare readdirSync here would throw regardless of
  // skipIf - see the individual it()s below, whose callbacks are not.
  const files = corpusPresent
    ? readdirSync(CORPUS_DIR).filter((f) => /\.(dsf|sce)$/i.test(f))
    : []

  it('has a corpus to measure', () => {
    expect(files.length).toBe(14)
  })

  // test.DSF is the one corpus file that is complete, hand-written and
  // known to compile cleanly, so it is the one file this suite requires
  // to be free of error-severity problems outright. The other thirteen
  // files are decompiled commercial sources (or, for rabenstein.dsf, a
  // third-party file) with real, pre-existing defects - see the codes
  // documented above - so their errors are pinned as counts instead.
  it('reports no errors on test.DSF', () => {
    const m = analyze(decodeWindows1252(new Uint8Array(readFileSync('test-dsf/test.DSF'))))
    const errors = m.problems.filter((p) => p.severity === 'error')
    expect(errors.map((e) => e.message)).toEqual([])
  })

  it('matches the pinned totals per code across the corpus', () => {
    const totals: Record<string, number> = {}
    for (const f of files) {
      const m = analyze(decodeWindows1252(new Uint8Array(readFileSync(`test-dsf/${f}`))))
      for (const p of m.problems) totals[p.code] = (totals[p.code] ?? 0) + 1
    }
    expect(totals).toEqual(EXPECTED)
  })
})
