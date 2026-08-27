import type { SectionLine } from './sections'
import type { TextEntry } from './model'
import { range } from './model'

/** Id and quoted text on one line: /1 "Red Room" */
const RE_ONE_LINE = /^\s*\/(\d+)\s*"([\s\S]*)"\s*$/
/** Id alone, text on the lines that follow. */
const RE_ID_ALONE = /^\s*\/(\d+)\s*$/

/**
 * Three layouts occur in the wild and all three are read here.
 *
 *   /1 "Red Room"     id and quoted text on one line
 *   /15               id alone, quoted text on the next line
 *   "Turns: "
 *   /1                id alone, unquoted text on the next lines
 *   Te arrastras...
 *
 * The second is hand-written modern source; the third is what every
 * decompiler emits. Measured across the corpus, 5141 entries use one of
 * the split forms against 473 using the single-line form, so reading only
 * the first layout loses every text in a decompiled adventure.
 *
 * A split entry's text runs to the next entry line or section header.
 * Trailing blank lines are dropped, so an id followed by nothing is an
 * empty entry rather than one containing a newline.
 */
export function parseTexts(
  lines: SectionLine[],
  section: 'LTX' | 'MTX' | 'OTX' | 'STX',
): TextEntry[] {
  const out: TextEntry[] = []
  let open: { entry: TextEntry; parts: string[] } | null = null

  const close = () => {
    if (open === null) return
    while (open.parts.length > 0 && open.parts[open.parts.length - 1]!.trim() === '') {
      open.parts.pop()
    }
    open.entry.text = stripQuotes(open.parts.join('\n'))
    out.push(open.entry)
    open = null
  }

  for (const l of lines) {
    // A header for any section ends an open entry: the table is over.
    if (l.isHeader) {
      close()
      continue
    }
    if (l.section !== section || !l.active) continue

    const one = RE_ONE_LINE.exec(l.text)
    if (one !== null) {
      close()
      out.push({
        id: Number(one[1]),
        text: one[2]!,
        range: range(l.line, 0, l.text.length),
      })
      continue
    }

    const alone = RE_ID_ALONE.exec(l.text)
    if (alone !== null) {
      close()
      open = {
        entry: { id: Number(alone[1]), text: '', range: range(l.line, 0, l.text.length) },
        parts: [],
      }
      continue
    }

    if (open !== null) open.parts.push(l.text)
  }
  close()
  return out
}

/**
 * A continuation may be quoted, as rabenstein.dsf message 15 is. One
 * surrounding pair is removed; quotes inside the text are left alone.
 */
function stripQuotes(text: string): string {
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1)
  }
  return text
}
