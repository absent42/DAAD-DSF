import { stripComment } from './text'

export type SectionName =
  | 'CTL' | 'TOK' | 'VOC' | 'STX' | 'MTX'
  | 'OTX' | 'LTX' | 'CON' | 'OBJ' | 'PRO' | 'END'

export interface SectionLine {
  section: SectionName | null
  /** Process number when section is PRO and this is a header, else null. */
  procId: number | null
  /**
   * Comment-stripped text.
   * NOTE: On a row with isHeader=true, text is the whole comment-stripped source line,
   * not just the header token. Consumers must not parse this field on header rows.
   * Use raw to access a header's trailing content (e.g. comments after the header).
   */
  text: string
  /** The original line, for parsers that need trailing comments. */
  raw: string
  line: number
  isHeader: boolean
  /** False when the line is excluded by the active build target. */
  active: boolean
}

export interface RawLine {
  text: string
  line: number
  /** Defaults to true. */
  active?: boolean
}

/**
 * Section headers may appear anywhere on a line, not only at column 0.
 * 1989-AORIG1.SCE line 1075 appends "/PRO 0" to the end of an /OBJ data row.
 * Anchoring to line start misses it and mis-attributes 650 lines of process
 * code to /OBJ.
 *
 * The leading (^|\s) guard prevents matching a section name embedded in prose,
 * such as "50/CON" inside an /LTX description.
 */
const SECTION_RE =
  /(?:^|\s)\/(CTL|TOK|VOC|STX|MTX|OTX|LTX|CON|OBJ|PRO|END)\b[ \t]*(\d+)?/g

/**
 * Blanks the contents of quoted strings, preserving length, so a section
 * name inside /LTX prose such as "go to /CON now" is never taken for a
 * header. Indices into the masked string remain valid for the original.
 */
function maskStrings(line: string): string {
  let out = ''
  let inString = false
  for (const c of line) {
    if (c === '"') {
      inString = !inString
      out += c
    } else {
      out += inString ? 'x' : c
    }
  }
  return out
}

/**
 * The DDB format references a token by number 0-127, so the /TOK table
 * always holds exactly 128 entries. Token rows are fixed-width raw data,
 * not source text, and can coincidentally read as anything - including a
 * section header such as "/CON". They must be consumed by count, never by
 * scanning their content, or a coincidental match silently reassigns the
 * rest of the table (and whatever follows) to the wrong section.
 */
const TOKEN_TABLE_SIZE = 128

export function scanSections(lines: RawLine[]): SectionLine[] {
  const out: SectionLine[] = []
  let section: SectionName | null = null

  for (let i = 0; i < lines.length; i++) {
    const { text: raw, line, active = true } = lines[i]!
    const stripped = stripComment(raw)
    const masked = maskStrings(stripped)

    SECTION_RE.lastIndex = 0
    const matches: RegExpExecArray[] = []
    let m: RegExpExecArray | null
    while ((m = SECTION_RE.exec(masked)) !== null) {
      matches.push(m)
      SECTION_RE.lastIndex = m.index + 1
    }

    if (matches.length === 0) {
      out.push({ section, procId: null, text: stripped, raw, line, isHeader: false, active })
      continue
    }

    let cursor = 0
    for (const match of matches) {
      const before = stripped.slice(cursor, match.index)
      if (before.trim()) {
        out.push({ section, procId: null, text: before, raw, line, isHeader: false, active })
      }

      section = match[1] as SectionName
      const procId =
        section === 'PRO' && match[2] !== undefined ? Number(match[2]) : null
      out.push({ section, procId, text: stripped, raw, line, isHeader: true, active })

      cursor = match.index + match[0].length
    }

    const after = stripped.slice(cursor)
    if (after.trim()) {
      out.push({ section, procId: null, text: after, raw, line, isHeader: false, active })
    }

    if (section === 'TOK') {
      for (let n = 0; n < TOKEN_TABLE_SIZE && i + 1 < lines.length; n++) {
        i++
        const tok = lines[i]!
        const tokActive = tok.active ?? true
        out.push({
          section: 'TOK',
          procId: null,
          text: stripComment(tok.text),
          raw: tok.text,
          line: tok.line,
          isHeader: false,
          active: tokActive,
        })
      }
    }
  }

  return out
}
