import type { SectionLine } from './sections'
import type { Exit, Location, VocWord } from './model'
import { range } from './model'
import { lookupWord } from './voc'
import { splitSpans } from './spans'

const RE_ENTRY = /^\s*\/(\d+)\b/

/**
 * /CON holds only static exits. Movement also lives in process tables as
 * conditional GOTO, extracted separately in Task 14.
 *
 * Entry lines excluded by the active build target still create locations,
 * marked inactive, so the map can ghost them. Exit rows excluded by the
 * target are likewise retained and marked inactive (Exit.active), rather
 * than dropped, so the map can render them as ghost edges instead of
 * silently losing a connection that is real on another target.
 */
export function parseCon(
  lines: SectionLine[],
  words: VocWord[],
  resolve: (name: string) => number | null,
): Location[] {
  const locations: Location[] = []
  let current: Location | null = null

  for (const l of lines) {
    if (l.section !== 'CON') continue

    if (l.isHeader) {
      // A second /CON header resets `current` to null, so an exit row
      // appearing before that block's first /N entry cannot silently
      // attach to a stale location left over from an earlier /CON block.
      current = null
      continue
    }

    const body = l.text.trim()
    if (!body) continue

    const entry = RE_ENTRY.exec(body)
    if (entry !== null) {
      const id = Number(entry[1])
      const existing = locations.find((x) => x.id === id)
      if (existing !== undefined) {
        // The same id can appear once per build target branch.
        if (l.active && !existing.active) existing.active = true
        current = existing
        continue
      }
      current = {
        id,
        exits: [],
        text: '',
        textRange: null,
        conRange: range(l.line, 0, l.text.length),
        active: l.active,
      }
      locations.push(current)
      continue
    }

    if (current === null) continue

    const spans = splitSpans(l.text)
    const dirSpan = spans[0]
    const destSpan = spans[1]
    if (dirSpan === undefined || destSpan === undefined) continue

    const dirWord = dirSpan.text
    const destRaw = destSpan.text
    const word = lookupWord(words, dirWord)
    const dest = /^\d+$/.test(destRaw) ? Number(destRaw) : resolve(destRaw)

    // The exit row is retained even when excluded by the active build
    // target (l.active === false), marked inactive rather than dropped, so
    // a cross-target exit can be ghosted on the map instead of silently
    // vanishing - see MapEdge.ghost in src/core/map/graph.ts.
    const exit: Exit = {
      dirWord,
      dirId: word?.id ?? null,
      destRaw,
      dirRange: range(l.line, dirSpan.start, dirSpan.end),
      destRange: range(l.line, destSpan.start, destSpan.end),
      dest,
      range: range(l.line, 0, l.text.length),
      active: l.active,
    }
    current.exits.push(exit)
  }

  return locations
}
