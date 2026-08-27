import type { HighlightSpan } from './spans'

export interface Pos { line: number; character: number }
export interface Range { start: Pos; end: Pos }

export type SymbolKind =
  | 'location' | 'object' | 'flag' | 'message' | 'process' | 'constant'
  | 'sysmess'

export type WordType =
  | 'verb' | 'noun' | 'adjective' | 'adverb'
  | 'preposition' | 'pronoun' | 'conjugation'

export type Severity = 'error' | 'warning' | 'hint'

export interface Problem {
  code: string
  severity: Severity
  message: string
  range: Range
  /**
   * True when the problem means the file could not be understood, so the
   * map must fall back to the last model that parsed. Severity is not a
   * proxy for this: a DRC parity check reports something that stops the
   * compiler but parses here perfectly well, and freezing the map on it
   * would make the panel useless while editing.
   */
  blocksModel?: boolean
}

/** A #define. Values may be literal or an expression over other symbols. */
export interface DefineSymbol {
  name: string
  rawValue: string
  /** Evaluated value, or null when the expression could not be resolved. */
  value: number | null
  /** True when the define participates in a #define reference cycle. */
  cyclic: boolean
  /** All kinds inferred across use sites. More than one entry means a conflict. */
  kinds: SymbolKind[]
  defRange: Range
  refs: Range[]
}

export interface VocWord {
  word: string
  /** Uppercased, truncated to 5 characters. The resolution key. */
  key: string
  id: number
  type: WordType
  /** Optional one-letter compile-language tag. */
  lang: string | null
  range: Range
}

export interface Exit {
  dirWord: string
  /** Vocabulary id of the direction word, or null when unresolved. */
  dirId: number | null
  destRaw: string
  /** The direction word column alone, for highlighting. */
  dirRange: Range
  /** The destination column alone. */
  destRange: Range
  /** Resolved destination location number, or null when unresolved. */
  dest: number | null
  range: Range
  /** False when this exit row is excluded by the active build target. */
  active: boolean
}

export interface Location {
  id: number
  exits: Exit[]
  text: string
  textRange: Range | null
  conRange: Range | null
  /** False when excluded by the active build target. */
  active: boolean
}

export type ObjectStart = number | 'CARRIED' | 'WORN' | 'NOTCREATED' | null

export interface ObjectDef {
  id: number
  startRaw: string
  /** The start column alone, for highlighting. */
  startRange: Range
  /** The noun column alone. */
  nounRange: Range
  /** The adjective column alone. */
  adjectiveRange: Range
  start: ObjectStart
  weight: number | null
  carriable: boolean
  wearable: boolean
  /** 16 user attribute bits, in source column order. */
  attrs: boolean[]
  noun: string
  adjective: string
  text: string
  range: Range
  active: boolean
}

export interface Condact {
  op: string
  args: string[]
  /** True when the first argument carried an @ indirection prefix. */
  indirect: boolean
  range: Range
  /** The operator column alone, for highlighting. */
  opRange: Range
  /** One range per entry in args, same order and length. */
  argRanges: Range[]
}

export interface ProcessEntry {
  verb: string
  noun: string
  verbRange: Range
  nounRange: Range
  /** The $name declared immediately before this entry, or null. */
  label: string | null
  condacts: Condact[]
  range: Range
}

export interface ProcessTable {
  id: number
  comment: string
  entries: ProcessEntry[]
  range: Range
}

export interface TextEntry {
  id: number
  text: string
  range: Range
}

export interface AnalyzeOptions {
  /** Active #ifdef target. Null selects the first target seen. */
  target?: string | null
  /** Compile language for /VOC language tags. Null includes all words. */
  language?: string | null
}

export interface AdventureModel {
  locations: Location[]
  objects: ObjectDef[]
  vocabulary: VocWord[]
  symbols: DefineSymbol[]
  processes: ProcessTable[]
  messages: TextEntry[]
  sysMessages: TextEntry[]
  objectTexts: TextEntry[]
  /** Every symbol seen in an #ifdef or #ifndef, for the target picker. */
  targets: string[]
  activeTarget: string | null
  /**
   * True when the source contains a #include. Multi-file analysis is out of
   * scope, so a symbol defined only in the included file cannot be resolved
   * here; collectDiagnostics reads this to avoid flooding the file with
   * false-positive undefined-symbol errors for symbols that are genuinely
   * defined, just not in this file.
   */
  hasIncludes: boolean
  problems: Problem[]
  /**
   * Classified token positions for highlighting. Unlike the arrays above,
   * this covers lines excluded by the active build target too, so an
   * inactive #ifdef branch colours identically rather than half-dimming.
   */
  spans: HighlightSpan[]
}

export function emptyModel(): AdventureModel {
  return {
    locations: [],
    objects: [],
    vocabulary: [],
    symbols: [],
    processes: [],
    messages: [],
    sysMessages: [],
    objectTexts: [],
    targets: [],
    activeTarget: null,
    hasIncludes: false,
    problems: [],
    spans: [],
  }
}

export function pos(line: number, character: number): Pos {
  return { line, character }
}

export function range(line: number, start: number, end: number): Range {
  return { start: pos(line, start), end: pos(line, end) }
}
