import type { AdventureModel } from './model'
import type { SpanKind, SpanModifier } from './spans'

export const TOKEN_TYPES = [
  'daadLocation', 'daadObject', 'daadFlag',
  'daadMessage', 'daadSysMessage', 'daadProcess', 'daadWord',
] as const

export const TOKEN_MODIFIERS = [
  'verb', 'noun', 'adjective', 'adverb',
  'preposition', 'pronoun', 'conjugation',
  'system', 'reserved', 'declaration',
] as const

export interface SemanticToken {
  line: number
  start: number
  length: number
  typeIndex: number
  /** Bitmask over TOKEN_MODIFIERS, as VS Code's builder expects. */
  modifierBits: number
}

const TYPE_FOR: Record<SpanKind, number> = {
  location: TOKEN_TYPES.indexOf('daadLocation'),
  object: TOKEN_TYPES.indexOf('daadObject'),
  flag: TOKEN_TYPES.indexOf('daadFlag'),
  message: TOKEN_TYPES.indexOf('daadMessage'),
  sysmess: TOKEN_TYPES.indexOf('daadSysMessage'),
  process: TOKEN_TYPES.indexOf('daadProcess'),
  word: TOKEN_TYPES.indexOf('daadWord'),
}

function bitsFor(modifiers: SpanModifier[]): number {
  let bits = 0
  for (const m of modifiers) {
    const i = TOKEN_MODIFIERS.indexOf(m)
    if (i >= 0) bits |= 1 << i
  }
  return bits
}

/**
 * Walks the classified spans the parsers recorded. The previous
 * implementation searched each line for a symbol's name, which could not
 * type a bare number - a number has no name to search for - and could not
 * tell one argument slot from another. Spans carry both.
 */
export function computeSemanticTokens(model: AdventureModel): SemanticToken[] {
  return model.spans.map((s) => ({
    line: s.line,
    start: s.start,
    length: s.length,
    typeIndex: TYPE_FOR[s.kind],
    modifierBits: bitsFor(s.modifiers),
  }))
}
