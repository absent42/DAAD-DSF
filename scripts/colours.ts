/**
 * The single source of truth for how DSF tokens acquire colour.
 *
 * Build-time only. `scripts/build-colours.ts` renders the exports below
 * into package.json's `contributes` block; nothing here is bundled into
 * the extension. Editing those blocks in package.json by hand will be
 * caught by test/colours.test.ts, which regenerates and compares.
 *
 * The extension ships no palette. Two bespoke palettes were built and both
 * read worse than the theme the user already chose: plain numeric
 * arguments (GFX 0 17, CHANCE 40) shared a grey with comments, and condact
 * names were near-white greys barely apart from string text. The grammar
 * therefore emits conventional TextMate scopes - keyword.control for
 * conditions, keyword for actions, constant.numeric, string, comment -
 * and every theme colours them the way it colours every other language.
 *
 * The semantic layer still knows what a bare argument means - AT 5 is a
 * location, SET 5 a flag, MES 5 a message - and its custom token types
 * reach the theme through SEMANTIC_TOKEN_SCOPES below: each type falls
 * back to a standard scope that themes already style, chosen so that no
 * two types resolve through the same rule.
 */

/**
 * Standard scopes each custom token type resolves through. No theme knows
 * the daad* types, so every theme takes this route. The first entry is
 * the specific form a user can target in their own settings; the last is
 * the standard scope that gives the type its colour. One primary scope
 * per type, so no two types can resolve through the same theme rule.
 */
export const SEMANTIC_TOKEN_SCOPES: Record<string, string[]> = {
  daadLocation: ['entity.name.type.daad-dsf', 'entity.name.type'],
  'daadLocation.reserved': ['constant.language.daad-dsf', 'constant.language'],
  daadObject: ['variable.other.constant.daad-dsf', 'variable.other.constant'],
  daadFlag: ['variable.parameter.daad-dsf', 'variable.parameter'],
  'daadFlag.system': ['support.variable.daad-dsf', 'support.variable'],
  daadMessage: ['string.other.daad-dsf', 'string'],
  daadSysMessage: ['string.regexp.daad-dsf', 'string.regexp'],
  daadProcess: ['entity.name.function.daad-dsf', 'entity.name.function'],
  daadWord: ['variable.language.daad-dsf', 'variable.language'],
  'daadWord.verb': ['entity.name.tag.daad-dsf', 'entity.name.tag'],
}

export const SEMANTIC_TOKEN_TYPES = [
  { id: 'daadLocation', description: 'A location: a room number, name or reserved word.' },
  { id: 'daadObject', description: 'An object number or name.' },
  { id: 'daadFlag', description: 'A flag number or name.' },
  { id: 'daadMessage', description: 'A message number or name.' },
  { id: 'daadSysMessage', description: 'A system message number or name.' },
  { id: 'daadProcess', description: 'A process table number or name.' },
  { id: 'daadWord', description: 'A vocabulary word.' },
]

export const SEMANTIC_TOKEN_MODIFIERS = [
  { id: 'verb', description: 'A vocabulary word declared as a verb.' },
  { id: 'noun', description: 'A vocabulary word declared as a noun.' },
  { id: 'adjective', description: 'A vocabulary word declared as an adjective.' },
  { id: 'adverb', description: 'A vocabulary word declared as an adverb.' },
  { id: 'preposition', description: 'A vocabulary word declared as a preposition.' },
  { id: 'pronoun', description: 'A vocabulary word declared as a pronoun.' },
  { id: 'conjugation', description: 'A vocabulary word declared as a conjugation.' },
  { id: 'system', description: 'A flag in the system range, 0 to 63.' },
  { id: 'reserved', description: 'A reserved location word, such as CARRIED or WORN.' },
  { id: 'declaration', description: 'The #define site of a symbol, rather than a use.' },
]

/**
 * The `contributes.configurationDefaults` block. Deliberately free of
 * `editor.tokenColorCustomizations` and
 * `editor.semanticTokenColorCustomizations`: neither setting is
 * language-overridable, both apply per exact theme name with no
 * light/dark wildcard, and a shipped value overrides the user's theme on
 * every theme it names and falls back wrong on every theme it does not.
 * Colour belongs to the theme; test/colours.test.ts pins this absence.
 */
export function configurationDefaults(): Record<string, unknown> {
  return {
    '[daad-dsf]': { 'files.encoding': 'windows1252' },
  }
}
