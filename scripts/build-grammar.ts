// Regenerates syntaxes/daad-dsf.tmLanguage.json.
//
// Everything the grammar knows is derived from the tables in src/core, so
// the highlighter and the analyser cannot drift apart. This file was
// previously a .mjs that scraped condacts.ts with a regex over its source
// text; that could not see CondactMeta.kind and could not reach ARG_KINDS
// at all, which left conditions and actions indistinguishable and every
// condact argument uncoloured.
//
// Run with: npm run build:grammar

import { writeFileSync } from 'node:fs'
import { CONDACTS } from '../src/core/condacts'
import { ARG_KINDS, WORD_ARGS } from '../src/core/argKinds'
import type { SymbolKind } from '../src/core/model'

const SECTIONS = 'CTL|TOK|VOC|STX|MTX|OTX|LTX|CON|OBJ|PRO|END'
const DIRECTIVES = [
  'define', 'ifdef', 'ifndef', 'if', 'else', 'endif', 'echo', 'userptr',
  'int', 'sfx', 'hex', 'debug', 'defb', 'defw', 'db', 'dw', 'extern',
  'incbin', 'classic', 'include',
].join('|')

/**
 * Longest first so a shorter name never shadows one it prefixes: AT must
 * not claim the head of ATGT, nor GT the tail of ATGT.
 */
function alternation(names: string[]): string {
  return [...names]
    .sort((a, b) => b.length - a.length || a.localeCompare(b))
    .join('|')
}

const conditions = Object.values(CONDACTS)
  .filter((c) => c.kind === 'condition')
  .map((c) => c.name)
const actions = Object.values(CONDACTS)
  .filter((c) => c.kind === 'action')
  .map((c) => c.name)

/**
 * A value that fills an argument slot: a symbol, a number, a reserved
 * word such as CARRIED, the null word, or an indirection in either the
 * modern @flag or the classic [flag] form.
 */
const VALUE = String.raw`(?:@?[A-Za-z_][A-Za-z0-9_]*|\[[^\]]*\]|@?\d+|_|\*)`

const RESERVED = 'NOTCREATED|NOT_CREATED|CARRIED|WORN|HERE'

/**
 * Captures for one argument slot. A slot is scoped several ways depending
 * on what fills it: a reserved word, an indirection in either the modern
 * @flag or classic [flag] form, a bare number typed by the slot (or, for
 * a slot ARG_KINDS marks null, a bare number typed only as a number, not
 * as any particular symbol kind - LET's value slot is still a number even
 * though it is not a flag), or anything else left to the semantic layer,
 * which alone can tell a location symbol from an object symbol.
 *
 * oniguruma anchors a bare `^` to the true start of the *line*, not to the
 * start of the captured span being re-tokenized here, so `^word$` never
 * matches a slot that isn't the first thing on the line - which a
 * condact's argument never is. `$` does bind to the end of the captured
 * span, so each specific pattern keeps a trailing `$` and drops the
 * leading `^`; the trailing catch-all pattern (no name, matches from the
 * start of the span) then plays the missing anchor's role. Because
 * leftmost-position wins over pattern order, the catch-all can only lose
 * a tie to a specific pattern that *also* starts at position zero, which
 * is exactly the case where the whole span is a match, not a symbol that
 * merely ends in a digit (oTrap2) or contains a reserved word as a
 * substring (CARRIEDX). This invariant - every specific pattern before
 * the catch-all - is why the indirection and numeric patterns below sit
 * where they do, and it is covered by test/grammar/argument-rules.test.ts.
 */
function slotCaptures(kind: SymbolKind | null): object {
  if (kind === 'constant') return {}
  const numeric = kind === null ? 'constant.numeric.daad-dsf' : `constant.numeric.${kind}.daad-dsf`
  return {
    patterns: [
      { match: String.raw`(?:${RESERVED})$`, name: 'constant.language.reserved.daad-dsf' },
      { match: String.raw`@[A-Za-z_0-9][A-Za-z0-9_]*$`, name: 'variable.other.indirection.daad-dsf' },
      { match: String.raw`\[[^\]]*\]$`, name: 'variable.other.indirection.daad-dsf' },
      { match: String.raw`\d+$`, name: numeric },
      { match: String.raw`[_*]$`, name: 'constant.language.reserved.daad-dsf' },
      { match: '.+' },
    ],
  }
}

// Mirrors slotCaptures' ordering invariant: every specific pattern must
// precede the named catch-all, or the catch-all's unconditional match at
// position zero wins the tie and the specific pattern never gets tried.
const WORD_SLOT = {
  patterns: [
    { match: String.raw`[_*]$`, name: 'constant.language.reserved.daad-dsf' },
    { match: String.raw`@[A-Za-z_0-9][A-Za-z0-9_]*$`, name: 'variable.other.indirection.daad-dsf' },
    { match: String.raw`\[[^\]]*\]$`, name: 'variable.other.indirection.daad-dsf' },
    { match: String.raw`\d+$`, name: 'constant.numeric.daad-dsf' },
    { match: '.+', name: 'variable.language.vocabulary.daad-dsf' },
  ],
}

/**
 * An argument rule consumes the condact name as well as its arguments, so
 * the condition and action alternations never get a chance to fire on
 * that line. Capture 1 must therefore carry the kind itself, which means
 * a signature group holding both conditions and actions has to be split
 * before it is emitted.
 */
function byKind(ops: string[]): { scope: string; ops: string[] }[] {
  const conditions = ops.filter((o) => CONDACTS[o]?.kind === 'condition')
  const actions = ops.filter((o) => CONDACTS[o]?.kind !== 'condition')
  const out: { scope: string; ops: string[] }[] = []
  if (conditions.length > 0) {
    out.push({ scope: 'keyword.control.condition.daad-dsf', ops: conditions })
  }
  if (actions.length > 0) {
    out.push({ scope: 'keyword.other.action.daad-dsf', ops: actions })
  }
  return out
}

function groupBySignature<T>(table: Record<string, T>): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const [op, row] of Object.entries(table)) {
    const key = JSON.stringify(row)
    out.set(key, [...(out.get(key) ?? []), op])
  }
  return out
}

/**
 * One rule per distinct argument signature, split by condact kind. The
 * twelve ARG_KINDS signatures cover 63 condacts and the two WORD_ARGS
 * signatures cover a further 6; the split by kind raises the emitted
 * count somewhat above thirteen, which is expected.
 */
function argumentRules(): Record<string, object> {
  const rules: Record<string, object> = {}
  let n = 0

  for (const [key, allOps] of groupBySignature(ARG_KINDS)) {
    const row = JSON.parse(key) as (SymbolKind | null)[]
    const slots = row.map(() => String.raw`(?:\s+(${VALUE}))?`).join('')
    for (const { scope, ops } of byKind(allOps)) {
      const captures: Record<string, object> = { 1: { name: scope } }
      for (const [i, kind] of row.entries()) {
        const c = slotCaptures(kind)
        if (Object.keys(c).length > 0) captures[String(i + 2)] = c
      }
      rules[`argRule${n++}`] = {
        match: String.raw`(?<=^|\s)(${alternation(ops)})\b${slots}`,
        captures,
      }
    }
  }

  for (const [key, allOps] of groupBySignature(WORD_ARGS)) {
    const indexes = JSON.parse(key) as number[]
    const slots = indexes.map(() => String.raw`(?:\s+(${VALUE}))?`).join('')
    for (const { scope, ops } of byKind(allOps)) {
      const captures: Record<string, object> = { 1: { name: scope } }
      for (const i of indexes.keys()) captures[String(i + 2)] = WORD_SLOT
      rules[`argRule${n++}`] = {
        match: String.raw`(?<=^|\s)(${alternation(ops)})\b${slots}`,
        captures,
      }
    }
  }

  return rules
}

const ARG_RULES = argumentRules()

const grammar = {
  $schema:
    'https://raw.githubusercontent.com/martinring/tmlanguage/master/tmlanguage.json',
  name: 'DAAD DSF',
  scopeName: 'source.daad-dsf',
  patterns: [
    { include: '#comment' },
    { include: '#preprocessor' },
    { include: '#processSection' },
    { include: '#tokSection' },
    { include: '#vocSection' },
    { include: '#conSection' },
    { include: '#objSection' },
    { include: '#textSection' },
    { include: '#ctlSection' },
    { include: '#section' },
    { include: '#string' },
    { include: '#entryMarker' },
    { include: '#indirection' },
    { include: '#label' },
    { include: '#number' },
  ],
  repository: {
    // /5 is one unit. Split, the slash was uncoloured and the number was
    // indistinguishable from a weight, a message number or a raw value.
    entryId: {
      match: String.raw`^\s*(/\d+)\b`,
      captures: { 1: { name: 'constant.numeric.entry.daad-dsf' } },
    },

    ctlSection: {
      begin: String.raw`(?:^|\s)(/CTL)\b`,
      beginCaptures: { 1: { name: 'storage.type.section.daad-dsf' } },
      end: String.raw`(?=(?:^|\s)/(?:${SECTIONS})\b)`,
      patterns: [
        { include: '#comment' },
        { include: '#preprocessor' },
        { match: String.raw`^\s*(\S)\s*$`, captures: { 1: { name: 'constant.language.nullword.daad-dsf' } } },
      ],
    },

    // Token rows are fixed-width raw data, not source text, and can read
    // as anything at all. sections.ts consumes them by count for the same
    // reason. No rules run here on purpose.
    tokSection: {
      begin: String.raw`(?:^|\s)(/TOK)\b`,
      beginCaptures: { 1: { name: 'storage.type.section.daad-dsf' } },
      end: String.raw`(?=(?:^|\s)/(?:${SECTIONS})\b)`,
      contentName: 'meta.token-table.daad-dsf',
      patterns: [],
    },

    vocSection: {
      begin: String.raw`(?:^|\s)(/VOC)\b`,
      beginCaptures: { 1: { name: 'storage.type.section.daad-dsf' } },
      end: String.raw`(?=(?:^|\s)/(?:${SECTIONS})\b)`,
      patterns: [
        { include: '#comment' },
        { include: '#preprocessor' },
        {
          match: String.raw`^\s*(\S+)\s+(\d+)\s+(?i:(verb|noun|adjective|adverb|preposition|pronoun|conjugation))(?:\s+([A-Za-z]))?`,
          captures: {
            1: { name: 'variable.language.vocabulary.daad-dsf' },
            2: { name: 'constant.numeric.word-id.daad-dsf' },
            3: { name: 'storage.type.word-class.daad-dsf' },
            4: { name: 'entity.name.tag.language.daad-dsf' },
          },
        },
      ],
    },

    // A numeric destination sits in the same slot as an indirection or a
    // reserved word, so capture 2 is a nested-pattern slot like slotCaptures
    // above - but unlike a /PRO argument slot, this span never begins at
    // offset 0 of the line, so the leading-^ trap applies just the same:
    // an anchored `^\d+$` would only ever fire when the destination begins
    // column 0. Drop the `^`, keep the trailing `$`, end with the unscoped
    // catch-all.
    conSection: {
      begin: String.raw`(?:^|\s)(/CON)\b`,
      beginCaptures: { 1: { name: 'storage.type.section.daad-dsf' } },
      end: String.raw`(?=(?:^|\s)/(?:${SECTIONS})\b)`,
      patterns: [
        { include: '#comment' },
        { include: '#preprocessor' },
        { include: '#entryId' },
        {
          match: String.raw`^\s*(\S+)\s+(${VALUE})`,
          captures: {
            1: { name: 'variable.language.vocabulary.direction.daad-dsf' },
            2: {
              patterns: [
                { match: String.raw`\d+$`, name: 'constant.numeric.location.daad-dsf' },
                { match: '.+' },
              ],
            },
          },
        },
      ],
    },

    // The canonical 22-column row: id, start, weight, container, wearable,
    // 16 attribute bits, noun, adjective. Captures 2, 3 and 4 are nested-
    // pattern slots subject to the same leading-^ trap as slotCaptures
    // above: each drops the `^`, keeps the trailing `$`, and ends with an
    // unscoped catch-all so a specific pattern can only win by matching
    // the whole span, exactly like an anchor would.
    objSection: {
      begin: String.raw`(?:^|\s)(/OBJ)\b`,
      beginCaptures: { 1: { name: 'storage.type.section.daad-dsf' } },
      end: String.raw`(?=(?:^|\s)/(?:${SECTIONS})\b)`,
      patterns: [
        { include: '#comment' },
        { include: '#preprocessor' },
        {
          match:
            String.raw`^\s*(/\d+)\s+(${VALUE})\s+(\d+)\s+([Y_*])\s+([Y_*])\s+((?:[Y_*]\s+){15}[Y_*])\s+(\S+)\s+(\S+)`,
          captures: {
            1: { name: 'constant.numeric.entry.daad-dsf' },
            2: {
              patterns: [
                { match: String.raw`(?:${RESERVED})$`, name: 'constant.language.reserved.daad-dsf' },
                { match: String.raw`[_*]$`, name: 'constant.language.reserved.daad-dsf' },
                { match: String.raw`\d+$`, name: 'constant.numeric.location.daad-dsf' },
                { match: '.+' },
              ],
            },
            3: { name: 'constant.numeric.weight.daad-dsf' },
            4: { name: 'constant.language.attribute.daad-dsf' },
            5: { name: 'constant.language.attribute.daad-dsf' },
            6: {
              // No anchors here: Y and [_*] are meant to match repeatedly
              // within this multi-token span, not once against the whole
              // of it.
              patterns: [
                { match: 'Y', name: 'constant.language.attribute.set.daad-dsf' },
                { match: String.raw`[_*]`, name: 'constant.language.attribute.clear.daad-dsf' },
              ],
            },
            7: { name: 'variable.language.vocabulary.daad-dsf' },
            8: { name: 'variable.language.vocabulary.daad-dsf' },
          },
        },
        // Decompiled rows vary their leading column count and cannot be
        // matched left to right. Colour the id and stop.
        { include: '#entryId' },
      ],
    },

    textSection: {
      begin: String.raw`(?:^|\s)(/(?:STX|MTX|OTX|LTX))\b`,
      beginCaptures: { 1: { name: 'storage.type.section.daad-dsf' } },
      end: String.raw`(?=(?:^|\s)/(?:${SECTIONS})\b)`,
      patterns: [
        { include: '#preprocessor' },
        { include: '#entryId' },
        { include: '#string' },
        // SCE continues the text on following lines, unquoted. A single
        // `match` rule cannot carry nested scopes - the whole span is one
        // token - so this has to be begin/end: the block keeps the overall
        // unquoted-text scope while #escape scopes runs inside it. Both
        // begin and end are confined to one line (begin requires at least
        // one more character after it via the lookahead, end is `$`), so
        // this cannot swallow a following entry id, preprocessor line or
        // section header the way an unanchored end could.
        {
          begin: String.raw`^(?![\s]*[/#])(?=.)`,
          end: '$',
          name: 'string.unquoted.text.daad-dsf',
          patterns: [{ include: '#escape' }],
        },
        // The block above declines any line starting with / or # (that
        // column belongs to entryId/preprocessor/section), so a bare hash
        // escape sitting at column 0 - "#nRest of line" - would otherwise
        // go completely uncoloured. This still colours the escape itself;
        // it does not and cannot recover a whole-line scope there, because
        // that column was never claimed by unquoted-text in the first
        // place - the exclusion predates this rule and exists to keep
        // preprocessor directives unambiguous.
        { include: '#escape' },
      ],
    },

    comment: { match: ';.*$', name: 'comment.line.semicolon.daad-dsf' },

    string: {
      begin: '"',
      end: '"|$',
      name: 'string.quoted.double.daad-dsf',
      patterns: [{ include: '#escape' }],
    },

    // Two dialects. The 1991 manual defines the backslash family; modern
    // DRC sources use the hash form. Both appear in the corpus.
    escape: {
      match: String.raw`#[nkbgt]|\\[sfbkgt\\]|\\[A-P]`,
      name: 'constant.character.escape.daad-dsf',
    },

    preprocessor: {
      match: String.raw`^\s*#(${DIRECTIVES})\b`,
      name: 'keyword.control.preprocessor.daad-dsf',
    },

    // storage.type rather than entity.name.section: themes style the
    // standard scopes and no others, and entity.name has no generic rule
    // in the built-in themes - only .tag, .type and .function do.
    section: {
      match: String.raw`(?:^|\s)/(${SECTIONS})\b`,
      name: 'storage.type.section.daad-dsf',
    },

    // A condact is only a condact inside a process table. Everywhere else
    // the same spellings are ordinary vocabulary - GET, DROP, WEAR, QUIT
    // and LOAD are each both a condact and a verb an author defines in
    // /VOC, and test.DSF has twelve such collisions.
    processSection: {
      begin: String.raw`(?:^|\s)(/PRO)\b`,
      beginCaptures: { 1: { name: 'storage.type.section.daad-dsf' } },
      end: String.raw`(?=(?:^|\s)/(?:${SECTIONS})\b)`,
      patterns: [
        { include: '#string' },
        { include: '#comment' },
        { include: '#preprocessor' },
        { include: '#entryLine' },
        { include: '#entryLineBare' },
        { include: '#entryMarker' },
        ...Object.keys(ARG_RULES).map((k) => ({ include: `#${k}` })),
        { include: '#indirection' },
        { include: '#label' },
        { include: '#conditionCondact' },
        { include: '#actionCondact' },
        { include: '#number' },
      ],
    },

    entryLine: {
      match: String.raw`^(\s*)(>)(\s+)(\S+)(\s+)(\S+)`,
      captures: {
        2: { name: 'keyword.operator.entry.daad-dsf' },
        4: { name: 'variable.language.vocabulary.daad-dsf' },
        6: { name: 'variable.language.vocabulary.daad-dsf' },
      },
    },

    // Manual 5.1 PRO note (d): anything in column 1 starts an entry. The
    // marker-prefixed form is entryLine; this is the bare form.
    //
    // That reading only holds for the non-marker dialect, where entries
    // truly sit at column 0. Once a file uses the marker form at all
    // (pro.ts's hasMarker), column position stops distinguishing an entry
    // from an unindented condact - rabenstein.dsf writes condacts flush
    // left throughout. The negative lookahead over every condact name
    // stops this rule from claiming those lines as vocabulary; a verb
    // spelled like a condact (GET, DROP, WEAR, QUIT, LOAD, SAVE, REMOVE -
    // twelve such collisions in the corpus) loses its TextMate word
    // colour here, but parsePro records verbRange/nounRange for exactly
    // those tokens and the semantic layer emits daadWord over them, and
    // semantic wins (spec 5.1). See spec 6.4 for the residue this leaves
    // deliberately unclaimed.
    entryLineBare: {
      match: String.raw`^(?![\s;#/])(?!(?:${alternation(Object.keys(CONDACTS))})\b)(\S+)(\s+)(\S+)`,
      captures: {
        1: { name: 'variable.language.vocabulary.daad-dsf' },
        3: { name: 'variable.language.vocabulary.daad-dsf' },
      },
    },

    entryMarker: {
      match: String.raw`^\s*>`,
      name: 'keyword.operator.entry.daad-dsf',
    },

    indirection: {
      match: String.raw`@[A-Za-z_0-9][A-Za-z0-9_]*|\[[^\]]*\]`,
      name: 'variable.other.indirection.daad-dsf',
    },

    // SKIP jump targets, lexed by DRC as T_LABEL.
    label: {
      match: String.raw`\$[A-Za-z0-9_]+`,
      name: 'entity.name.label.daad-dsf',
    },

    ...ARG_RULES,

    conditionCondact: {
      match: String.raw`(?<=^|\s)(${alternation(conditions)})\b`,
      name: 'keyword.control.condition.daad-dsf',
    },

    actionCondact: {
      match: String.raw`(?<=^|\s)(${alternation(actions)})\b`,
      name: 'keyword.other.action.daad-dsf',
    },

    number: { match: String.raw`\b\d+\b`, name: 'constant.numeric.daad-dsf' },
  },
}

writeFileSync(
  'syntaxes/daad-dsf.tmLanguage.json',
  JSON.stringify(grammar, null, 2) + '\n',
)
process.stdout.write(
  `grammar written with ${conditions.length} conditions and ${actions.length} actions\n`,
)
