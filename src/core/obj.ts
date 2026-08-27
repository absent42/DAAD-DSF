import type { SectionLine } from './sections'
import type { ObjectDef, ObjectStart, Problem } from './model'
import { range } from './model'
import { splitSpans } from './spans'

const RE_ENTRY = /^\s*\/(\d+)\b\s*(.*)$/

/** Raw DDB markers for non-location starting places. */
const START_MARKERS: Record<string, ObjectStart> = {
  '252': 'NOTCREATED',
  '253': 'WORN',
  '254': 'CARRIED',
  NOTCREATED: 'NOTCREATED',
  NOT_CREATED: 'NOTCREATED',
  WORN: 'WORN',
  CARRIED: 'CARRIED',
  // DRC's lexer maps both _ and * to T_UNDERSCORE, and USintactic.pas
  // reads one in this column as LOC_NOT_CREATED. Without these the blank
  // placeholder was resolved as a symbol and reported as undefined - an
  // error, which bypasses every toggle and disables the last-good map.
  _: 'NOTCREATED',
  '*': 'NOTCREATED',
}

/**
 * Rows are parsed right-to-left: the last two tokens are noun and adjective,
 * the preceding eighteen are carriable, wearable and the 16 attribute bits,
 * and whatever numeric fields remain on the left are interpreted by count.
 * This handles both the hand-written and decompiled layouts without a flag.
 */
export function parseObj(
  lines: SectionLine[],
  resolve: (name: string) => number | null,
): { objects: ObjectDef[]; problems: Problem[] } {
  const objects: ObjectDef[] = []
  const problems: Problem[] = []

  for (const l of lines) {
    if (l.section !== 'OBJ' || l.isHeader || !l.active) continue
    const entry = RE_ENTRY.exec(l.text)
    if (entry === null) continue

    const id = Number(entry[1])
    const r = range(l.line, 0, l.text.length)

    // entry[2] is the row body. Its offset within the line is the line
    // length minus the body length, since the regex anchors at the start.
    const bodyOffset = l.text.length - entry[2]!.length
    const spans = splitSpans(entry[2]!).map((s) => ({
      text: s.text,
      start: s.start + bodyOffset,
      end: s.end + bodyOffset,
    }))
    const tokens = spans.map((s) => s.text)

    if (tokens.length < 22) {
      problems.push({
        code: 'obj-columns',
        severity: 'error',
        message: `Object ${id} has ${tokens.length} columns; 22 are required (start, weight, carriable, wearable, 16 attributes, noun, adjective).`,
        range: r,
      })
      continue
    }

    const adjectiveSpan = spans[spans.length - 1]!
    const nounSpan = spans[spans.length - 2]!
    const flags = tokens.slice(tokens.length - 20, tokens.length - 2)
    const nums = spans.slice(0, spans.length - 20)

    const adjective = adjectiveSpan.text
    const noun = nounSpan.text

    if (nums.length > 2) {
      problems.push({
        code: 'obj-columns',
        severity: 'warning',
        message: `Object ${id} has ${nums.length} leading columns; expected 2 (start, weight). Extra columns are ignored.`,
        range: r,
      })
    }

    const startSpan = nums[0]
    const startRaw = startSpan?.text ?? ''
    const marker = START_MARKERS[startRaw.toUpperCase()]
    const start: ObjectStart =
      marker !== undefined
        ? marker
        : /^\d+$/.test(startRaw)
          ? Number(startRaw)
          : resolve(startRaw)

    const weightRaw = nums[nums.length - 1]?.text
    const weight =
      nums.length >= 2 && weightRaw !== undefined && /^\d+$/.test(weightRaw)
        ? Number(weightRaw)
        : null

    objects.push({
      id,
      startRaw,
      startRange:
        startSpan === undefined
          ? range(l.line, 0, 0)
          : range(l.line, startSpan.start, startSpan.end),
      nounRange: range(l.line, nounSpan.start, nounSpan.end),
      adjectiveRange: range(l.line, adjectiveSpan.start, adjectiveSpan.end),
      start,
      weight,
      carriable: flags[0] === 'Y',
      wearable: flags[1] === 'Y',
      attrs: flags.slice(2).map((b) => b === 'Y'),
      noun,
      adjective,
      text: '',
      range: r,
      active: true,
    })
  }

  return { objects, problems }
}
