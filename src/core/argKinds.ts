import type { SymbolKind } from './model'

/**
 * Symbol kind is inferred from use, never from naming convention. Prefix
 * conventions such as lRoom / oKey / fFlag are per-author and absent
 * entirely from decompiled sources, so they may inform display only.
 *
 * null marks a positional argument that carries no symbol kind, such as
 * the literal value in LET flag value.
 *
 * The table is transcribed from the Condacts array in DRC's own
 * src/UCondacts.pas, so the kinds match what the compiler itself enforces
 * in SemanticCheck. DRC's locno_ (a location argument that also accepts
 * the pseudo-locations 252-255) maps to 'location' here and is marked
 * below; see RESERVED_LOCATIONS in symbols.ts. Arguments DRC types as
 * vocabulary words are in WORD_ARGS instead.
 */
export const ARG_KINDS: Record<string, (SymbolKind | null)[]> = {
  AT: ['location'],
  NOTAT: ['location'],
  ATGT: ['location'],
  ATLT: ['location'],
  PRESENT: ['object'],
  ABSENT: ['object'],
  WORN: ['object'],
  NOTWORN: ['object'],
  CARRIED: ['object'],
  NOTCARR: ['object'],
  ZERO: ['flag'],
  NOTZERO: ['flag'],
  EQ: ['flag', null],
  GT: ['flag', null],
  LT: ['flag', null],
  DESC: ['location'],
  DPRINT: ['flag'],
  GOTO: ['location'],
  MESSAGE: ['message'],
  REMOVE: ['object'],
  GET: ['object'],
  DROP: ['object'],
  WEAR: ['object'],
  DESTROY: ['object'],
  CREATE: ['object'],
  SWAP: ['object', 'object'],
  PLACE: ['object', 'location'],  // accepts 252-255
  SET: ['flag'],
  CLEAR: ['flag'],
  PLUS: ['flag', null],
  MINUS: ['flag', null],
  LET: ['flag', null],
  PRINT: ['flag'],
  // /STX ids are a different namespace from /MTX, so SYSMESS gets its own
  // kind rather than borrowing 'message'.
  SYSMESS: ['sysmess'],
  ISAT: ['object', 'location'],  // accepts 252-255
  SETCO: ['object'],
  RAMLOAD: ['flag'],
  ADD: ['flag', 'flag'],
  SUB: ['flag', 'flag'],
  LISTAT: ['location'],  // accepts 252-255
  PROCESS: ['process'],
  SAME: ['flag', 'flag'],
  MES: ['message'],
  NOTEQ: ['flag', null],
  NOTSAME: ['flag', 'flag'],
  DOALL: ['location'],  // accepts 252-255
  ISNOTAT: ['object', 'location'],  // accepts 252-255
  WEIGH: ['object', 'flag'],
  PUTIN: ['object', 'location'],
  TAKEOUT: ['object', 'location'],
  WEIGHT: ['flag'],
  RANDOM: ['flag'],
  PUTO: ['location'],  // accepts 252-255
  AUTOP: ['location'],
  AUTOT: ['location'],
  MOVE: ['flag'],
  BIGGER: ['flag', 'flag'],
  SMALLER: ['flag', 'flag'],
  COPYOF: ['object', 'flag'],
  COPYOO: ['object', 'object'],
  COPYFO: ['flag', 'object'],
  COPYFF: ['flag', 'flag'],
  COPYBF: ['flag', 'flag'],
}

export function argKindFor(op: string, index: number): SymbolKind | null {
  const row = ARG_KINDS[op.toUpperCase()]
  if (row === undefined) return null
  return row[index] ?? null
}

/**
 * Arguments that are vocabulary words, not #define symbols. ADJECT1,
 * ADVERB, PREP, NOUN2 and ADJECT2 compare against the parsed sentence;
 * SYNONYM rewrites it. Flagging these as undefined symbols would be a
 * false positive on valid source. The set and the argument positions
 * match the vocabulary parameter types in DRC's Condacts array.
 */
export const WORD_ARGS: Record<string, number[]> = {
  ADJECT1: [0],
  ADVERB: [0],
  PREP: [0],
  NOUN2: [0],
  ADJECT2: [0],
  SYNONYM: [0, 1],
}

export function isWordArg(op: string, index: number): boolean {
  return WORD_ARGS[op.toUpperCase()]?.includes(index) ?? false
}
