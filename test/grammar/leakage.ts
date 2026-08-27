import type { Token } from './tokenize'

/**
 * Which section each line of `source` is inside, by line index, matching
 * the section header a line last saw (or null before the first one).
 * Shared between the corpus sweep and its synthetic proof so a bug in the
 * header regex itself would show up in both, not just whichever one
 * someone happens to run.
 */
export function sectionOf(source: string): (string | null)[] {
  const out: (string | null)[] = []
  let current: string | null = null
  for (const raw of source.split(/\r?\n/)) {
    const header = /(?:^|\s)\/(CTL|TOK|VOC|STX|MTX|OTX|LTX|CON|OBJ|PRO|END)\b/.exec(raw)
    if (header !== null) current = header[1]!
    out.push(current)
  }
  return out
}

/**
 * A scope that can only originate from a different section's own
 * begin/end block, keyed by the section it must never appear in. A /VOC
 * row carrying a condact scope, or a /PRO line carrying a word-class
 * scope, means a block ended in the wrong place - the principal risk in
 * one-block-per-section. keyword.other.action.daad-dsf only comes from
 * processSection; storage.type.word-class.daad-dsf only from vocSection.
 */
const FORBIDDEN: Record<string, string> = {
  VOC: 'keyword.other.action.daad-dsf',
  PRO: 'storage.type.word-class.daad-dsf',
}

export interface Leak {
  line: number
  scope: string
}

/**
 * Every token whose section forbids the scope it carries. Empty means no
 * leak. This is the whole check, factored out so the corpus sweep
 * (test/grammar/corpus.test.ts) and its synthetic proof
 * (test/grammar/leakage.test.ts) run the identical logic - a synthetic
 * test that re-implemented the check would prove nothing about the one
 * that runs against the real corpus.
 */
export function findLeaks(source: string, lines: Token[][]): Leak[] {
  const sections = sectionOf(source)
  const leaks: Leak[] = []
  for (const [i, tokens] of lines.entries()) {
    const section = sections[i]
    if (section === null || section === undefined) continue
    const forbidden = FORBIDDEN[section]
    if (forbidden === undefined) continue
    for (const t of tokens) {
      if (t.scopes.includes(forbidden)) leaks.push({ line: i + 1, scope: forbidden })
    }
  }
  return leaks
}
