import type { SectionLine } from './sections'
import type { Condact, ProcessEntry, ProcessTable } from './model'
import { range } from './model'
import { splitSpans, type TokenSpan } from './spans'

const RE_MARKER = /^\s*>/
const RE_CONDACT_OP = /^[A-Z][A-Z0-9_]{1,9}$/
const RE_COMMENT = /;\s*(.*?)\s*$/

/**
 * Separates the entry marker from the tokens that follow it, keeping the
 * offsets of both. The marker is one character, so a line written ">DIAL"
 * with no space still yields a marker and a verb rather than one token.
 */
function entrySpans(text: string): { marker: TokenSpan | null; rest: TokenSpan[] } {
  const spans = splitSpans(text)
  const first = spans[0]
  if (first === undefined || !first.text.startsWith('>')) {
    return { marker: null, rest: spans }
  }
  const marker: TokenSpan = { text: '>', start: first.start, end: first.start + 1 }
  const rest = spans.slice(1)
  if (first.text.length > 1) {
    rest.unshift({ text: first.text.slice(1), start: first.start + 1, end: first.end })
  }
  return { marker, rest }
}

/**
 * Three entry formats exist:
 *   1. "> VERB NOUN CONDACT args"  - marker prefixes the entry line
 *   2. ">" alone, VERB NOUN on the next line at column 0
 *   3. no marker at all, VERB NOUN at column 0, condacts indented
 *
 * Dialect is detected by whether any '>' appears inside /PRO.
 */
export function parsePro(lines: SectionLine[]): ProcessTable[] {
  const proLines = lines.filter((l) => l.section === 'PRO' && l.active)
  const hasMarker = proLines.some((l) => !l.isHeader && RE_MARKER.test(l.text))

  const tables: ProcessTable[] = []
  let table: ProcessTable | null = null
  let entry: ProcessEntry | null = null
  let expectEntry = false
  let pendingLabel: string | null = null

  const pushCondact = (
    opSpan: TokenSpan,
    argSpans: TokenSpan[],
    line: number,
    text: string,
  ) => {
    if (entry === null) return
    const first = argSpans[0]
    const condact: Condact = {
      op: opSpan.text.toUpperCase(),
      args: argSpans.map((s) => s.text),
      indirect: first !== undefined && first.text.startsWith('@'),
      range: range(line, 0, text.length),
      opRange: range(line, opSpan.start, opSpan.end),
      argRanges: argSpans.map((s) => range(line, s.start, s.end)),
    }
    entry.condacts.push(condact)
  }

  /** Returns true when the spans began an entry. */
  const startEntry = (spans: TokenSpan[], line: number, text: string): boolean => {
    const verb = spans[0]
    const noun = spans[1]
    if (verb === undefined || noun === undefined || table === null) return false
    entry = {
      verb: verb.text,
      noun: noun.text,
      verbRange: range(line, verb.start, verb.end),
      nounRange: range(line, noun.start, noun.end),
      label: pendingLabel,
      condacts: [],
      range: range(line, 0, text.length),
    }
    pendingLabel = null
    table.entries.push(entry)

    // Any remaining tokens on the entry line form the first condact.
    const rest = spans.slice(2)
    const op = rest[0]
    if (op !== undefined && RE_CONDACT_OP.test(op.text.toUpperCase())) {
      pushCondact(op, rest.slice(1), line, text)
    }
    return true
  }

  for (const l of proLines) {
    if (l.isHeader) {
      // The scanner strips comments from text, so the comment is read
      // from the raw line.
      const comment = RE_COMMENT.exec(l.raw)
      table = {
        id: l.procId ?? -1,
        comment: comment?.[1] ?? '',
        entries: [],
        range: range(l.line, 0, l.text.length),
      }
      tables.push(table)
      entry = null
      expectEntry = false
      pendingLabel = null
      continue
    }

    if (!l.text.trim() || table === null) continue

    const labelOnly = /^\s*(\$[A-Za-z0-9_]+)\s*$/.exec(l.text)
    if (labelOnly !== null) {
      pendingLabel = labelOnly[1]!
      continue
    }

    if (hasMarker) {
      const { marker, rest } = entrySpans(l.text)
      if (marker !== null) {
        if (rest.length > 0) startEntry(rest, l.line, l.text)
        else expectEntry = true
        continue
      }
      if (expectEntry) {
        if (startEntry(splitSpans(l.text), l.line, l.text)) expectEntry = false
        continue
      }
    } else if (!/^[ \t]/.test(l.text)) {
      startEntry(splitSpans(l.text), l.line, l.text)
      continue
    }

    const spans = splitSpans(l.text)
    const op = spans[0]
    if (op !== undefined && RE_CONDACT_OP.test(op.text.toUpperCase())) {
      pushCondact(op, spans.slice(1), l.line, l.text)
    }
  }

  return tables
}
