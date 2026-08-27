/**
 * A token and where it sits on its line. The parsers previously used
 * text.split(/\s+/), which discards position, so semantic tokens had to
 * find a token by searching the line for its name. That cannot type a
 * bare number, which has no name to search for, and cannot tell argument
 * 0 from argument 1.
 */
export interface TokenSpan {
  text: string
  start: number
  end: number
}

/**
 * Splits on whitespace but keeps a quoted string as a single token, so a
 * DRC inline message such as MESSAGE "It tastes good!" is one argument.
 * The pattern is constructed per call: a module-level /g regex would
 * carry lastIndex between calls.
 */
export function splitSpans(text: string): TokenSpan[] {
  const re = /"[^"]*"?|\S+/g
  const out: TokenSpan[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    out.push({ text: m[0], start: m.index, end: m.index + m[0].length })
  }
  return out
}

import type { AdventureModel, ObjectDef, Location, VocWord } from './model'
import type { ProcessTable } from './model'
import { argKindFor, isWordArg } from './argKinds'
import { lookupWord } from './voc'
import { isSystemFlag } from './symbols'

/**
 * Mirrors SymbolKind minus 'constant', plus 'word' for vocabulary.
 * 'sysmess' is separate from 'message' because /STX ids live in a
 * different namespace from /MTX - see the note on SYSMESS in argKinds.ts.
 */
export type SpanKind =
  | 'location' | 'object' | 'flag' | 'message' | 'sysmess' | 'process' | 'word'

export type SpanModifier =
  | 'verb' | 'noun' | 'adjective' | 'adverb'
  | 'preposition' | 'pronoun' | 'conjugation'
  | 'system' | 'reserved' | 'declaration'

export interface HighlightSpan {
  line: number
  start: number
  length: number
  kind: SpanKind
  modifiers: SpanModifier[]
}

export interface SpanInput {
  processes: ProcessTable[]
  objects: ObjectDef[]
  locations: Location[]
  vocabulary: VocWord[]
}

/**
 * Location values that are not locations: the pseudo-locations DRC accepts
 * wherever the manual writes locno+, plus the null word. See
 * RESERVED_LOCATIONS in symbols.ts and START_MARKERS in obj.ts.
 */
const RESERVED = new Set([
  'CARRIED', 'WORN', 'HERE', 'NOTCREATED', 'NOT_CREATED', '_', '*',
  '252', '253', '254', '255',
])

function isReserved(text: string): boolean {
  return RESERVED.has(text.toUpperCase())
}

/** Strips an @ indirection prefix, which is not part of the name. */
function bare(text: string): string {
  return text.startsWith('@') ? text.slice(1) : text
}

function wordModifier(
  vocabulary: VocWord[],
  text: string,
): SpanModifier[] {
  const word = lookupWord(vocabulary, bare(text))
  return word === undefined ? [] : [word.type]
}

/**
 * Resolves an argument to a number when it can: a literal, or a symbol
 * with a known value. Used only to decide the system-flag modifier.
 */
function numericValue(model: AdventureModel, text: string): number | null {
  const name = bare(text)
  if (/^\d+$/.test(name)) return Number(name)
  const sym = model.symbols.find((s) => s.name === name)
  return sym?.value ?? null
}

function modifiersFor(
  kind: SpanKind,
  text: string,
  model: AdventureModel,
  vocabulary: VocWord[],
): SpanModifier[] {
  if (kind === 'word') return wordModifier(vocabulary, text)
  if (kind === 'location' && isReserved(text)) return ['reserved']
  if (kind === 'flag') {
    // isSystemFlag, not SYSTEM_FLAGS presence: the latter is a sparse
    // documentation table (flags 4-22, 39, 40 and others have no entry),
    // so it would colour two adjacent system flags differently.
    if (isSystemFlag(numericValue(model, text))) return ['system']
  }
  return []
}

export function collectSpans(
  input: SpanInput,
  model: AdventureModel,
): HighlightSpan[] {
  const out: HighlightSpan[] = []

  const push = (
    r: { start: { line: number; character: number }; end: { character: number } },
    text: string,
    kind: SpanKind,
    modifiers?: SpanModifier[],
  ) => {
    const length = r.end.character - r.start.character
    if (length <= 0) return
    out.push({
      line: r.start.line,
      start: r.start.character,
      length,
      kind,
      modifiers: modifiers ?? modifiersFor(kind, text, model, input.vocabulary),
    })
  }

  // #define sites. A symbol with conflicting kinds is still declared once,
  // and the declaration takes the first inferred kind.
  for (const sym of model.symbols) {
    const kind = sym.kinds[0]
    if (kind === undefined || kind === 'constant') continue
    push(sym.defRange, sym.name, kind, [
      ...modifiersFor(kind, sym.name, model, input.vocabulary),
      'declaration',
    ])
  }

  for (const table of input.processes) {
    for (const entry of table.entries) {
      push(entry.verbRange, entry.verb, 'word')
      push(entry.nounRange, entry.noun, 'word')
      for (const c of entry.condacts) {
        for (const [i, r] of c.argRanges.entries()) {
          const text = c.args[i]!
          // An inline quoted literal (MESSAGE "It tastes good!") is a
          // string, not an id in whatever namespace the slot names -
          // typing it would be the same lie the plain-number value slot
          // below already refuses to tell.
          if (text.startsWith('"')) continue
          if (isWordArg(c.op, i)) {
            // Vocabulary-word slots (ADJECT1, PREP, ...) match the parsed
            // sentence directly; DAAD has no notion of indirecting a word
            // match through a flag, so unlike the branch below, a leading
            // @ here is not stripped of meaning - it is passed through to
            // wordModifier, which will simply fail the /VOC lookup and
            // yield a classless word span, the same as any other unknown
            // word. This mirrors symbols.ts, which never treats a
            // WORD_ARGS argument as a symbol reference at all.
            push(r, text, 'word')
            continue
          }
          const declared = argKindFor(c.op, i)
          // An indirected argument names the flag holding the value, not
          // the thing the condact expects: MES @dual prints the message
          // numbered by flag dual, so dual is a flag reference here even
          // though MES's declared kind is 'message'. Mirrors noteUse in
          // symbols.ts, including overriding a null (plain value) kind.
          const kind = text.startsWith('@') ? 'flag' : declared
          if (kind === null || kind === 'constant') continue
          push(r, text, kind)
        }
      }
    }
  }

  for (const o of input.objects) {
    push(o.startRange, o.startRaw, 'location')
    push(o.nounRange, o.noun, 'word')
    push(o.adjectiveRange, o.adjective, 'word')
  }

  for (const loc of input.locations) {
    for (const e of loc.exits) {
      push(e.dirRange, e.dirWord, 'word')
      push(e.destRange, e.destRaw, 'location')
    }
  }

  for (const w of input.vocabulary) {
    push(w.range, w.word, 'word', [w.type])
  }

  out.sort((a, b) => a.line - b.line || a.start - b.start)
  return out.filter(
    (s, i, a) => i === 0 || s.line !== a[i - 1]!.line || s.start !== a[i - 1]!.start,
  )
}
