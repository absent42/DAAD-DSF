import type { AdventureModel, Problem, TextEntry, WordType } from './model'
import { ARG_KINDS, WORD_ARGS } from './argKinds'
import { RESERVED_LOCATIONS } from './symbols'
import { lookupWord } from './voc'

const RE_SYMBOL = /^@?([A-Za-z_]\w*)$/

/** The lowest pseudo-location. 252 NOT_CREATED, 253 WORN, 254 CARRIED, 255 HERE. */
const PSEUDO_LOCATION_MIN = 252

/** MAX_PARAMETER_RANGE in DRC's UConstants.pas. */
const MAX_PARAMETER_VALUE = 255

/** Condacts whose single argument DRC types as percent or window. */
const PERCENT_CONDACTS = ['CHANCE']
const WINDOW_CONDACTS = ['WINDOW']

/**
 * DRC's USintactic.pas, immediately before its own range check:
 *
 *   IF (Opcode=SKIP_OPCODE) AND (Value<0) THEN Value := 256 + Value;
 *   IF (Opcode in [XMES_OPCODE, XMESSAGE_OPCODE]) THEN
 *     IF (Value<0) THEN SyntaxError(...)
 *   ELSE IF (Value<0) OR (Value>MAX_PARAMETER_RANGE) THEN SyntaxError(...)
 *
 * Two condacts get bespoke treatment ahead of the generic byte check below,
 * so they are carved out here rather than folded into MAX_PARAMETER_VALUE.
 */

/** SKIP's argument is a signed relative jump squeezed into one byte: DRC
 * wraps a negative offset into its byte representation before checking it,
 * so -2 becomes 254 (legal) while -300 becomes -44 (still rejected). */
const SKIP_CONDACT = 'SKIP'

/** XMES/XMESSAGE carry a MALUVA extended message number that can exceed a
 * byte, so DRC only rejects a negative value for them - there is no upper
 * bound. */
const EXTENDED_MESSAGE_CONDACTS = ['XMES', 'XMESSAGE']

interface Limit {
  code: string
  noun: string
  count: number
  /** True where DRC's type is locno_, which also admits 252-255. */
  allowsPseudo: boolean
}

/** One Limit per typed ARG_KINDS kind, keyed the same way. */
function buildLimits(counts: TableCounts): Record<string, Limit> {
  return {
    location: { code: 'location-out-of-range', noun: 'Location', count: counts.locations, allowsPseudo: true },
    object: { code: 'object-out-of-range', noun: 'Object', count: counts.objects, allowsPseudo: false },
    message: { code: 'message-out-of-range', noun: 'Message', count: counts.messages, allowsPseudo: false },
    sysmess: { code: 'sysmess-out-of-range', noun: 'System message', count: counts.sysMessages, allowsPseudo: false },
  }
}

/**
 * Whether a value is out of range against this limit, by DRC's own rule:
 * at or above the table's count, and not one of the four pseudo-locations
 * (252-255) when this limit's type admits them. This is the one place
 * that decides it, so rangeChecks (which reports it) and alreadyCovered
 * (which must know whether rangeChecks reported it) cannot drift apart -
 * see the defect that comment on alreadyCovered describes.
 *
 * Deliberately does NOT special-case a negative value: DRC's own type
 * check is solely an upper bound (`>= count`), so a negative value is
 * "not out of range" by this rule too, same as DRC's. The generic byte
 * check elsewhere in valueChecks is what catches a negative argument.
 */
function isOutOfRange(limit: Limit, value: number): boolean {
  if (value < limit.count) return false
  if (limit.allowsPseudo && value >= PSEUDO_LOCATION_MIN && value <= MAX_PARAMETER_VALUE) return false
  return true
}

/**
 * Resolves a raw condact argument to a static numeric value, or null when
 * it has none: an @-indirected argument, an unresolved symbol, or neither
 * a bare integer nor a bare name.
 *
 * Shared with Task 5, which needs the same resolution with a different
 * numeric regex - the RESERVED_LOCATIONS skip is deliberately NOT here;
 * see the call site in rangeChecks.
 */
function resolveNumber(values: Map<string, number | null>, raw: string): number | null {
  if (raw.startsWith('@')) return null
  const m = /^(-?\d+)$/.exec(raw)
  if (m !== null) return Number(m[1])
  const sym = RE_SYMBOL.exec(raw)
  if (sym === null) return null
  return values.get(sym[1]!) ?? null
}

/**
 * Checks mirroring DRC's own, so an author sees in the Problems panel what
 * the compiler would otherwise reject at build time. See
 * docs/specs/2026-08-25-drc-diagnostic-parity.md.
 *
 * Every check here is a warning. DRC is fatal for 100 of its 101
 * diagnostics, but mirroring that would freeze the map on a file that
 * parses perfectly well - severity here is a presentation choice, and
 * Problem.blocksModel carries the real distinction.
 *
 * A build-target-inactive entry (inside an #ifdef branch the selected
 * target does not take) never reaches any check below: parsePro and
 * parseObj already drop those from model.processes and model.objects
 * before this module ever sees them - so no check here needs, or should
 * add, its own active gate for a process entry or an object. Locations
 * are the one exception: model.locations keeps every entry with an
 * `active` flag instead, which is why textTables filters on it explicitly
 * for /LTX.
 */

export interface TableCounts {
  locations: number
  objects: number
  messages: number
  sysMessages: number
}

export function countsFor(model: AdventureModel): TableCounts {
  return {
    locations: model.locations.filter((l) => l.active).length,
    objects: model.objects.length,
    messages: model.messages.length,
    sysMessages: model.sysMessages.length,
  }
}

/**
 * Whether an id may be range-checked against this table.
 *
 * A count of zero means the table was not present or not parsed, never
 * that every id is out of range - reporting against it would produce
 * thousands of findings on a file that is merely partial. An #include
 * makes every count unsound, since the table may be continued in a file
 * this analysis never sees.
 */
export function tableIsCheckable(model: AdventureModel, count: number): boolean {
  if (model.hasIncludes) return false
  return count > 0
}

export function drcChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []
  out.push(...rangeChecks(model))
  out.push(...valueChecks(model))
  out.push(...entryWordChecks(model))
  out.push(...condactWordChecks(model))
  out.push(...objWordChecks(model))
  out.push(...condactFormChecks(model))
  out.push(...objRowChecks(model))
  out.push(...numberingChecks(model))
  out.push(...limitChecks(model))
  out.push(...messageLengthChecks(model))
  out.push(...connectionChecks(model))
  out.push(...labelChecks(model))
  out.push(...processChecks(model))
  return out
}

/**
 * The four tables DRC numbers and range-checks the same way: /MTX, /STX,
 * /OTX and /LTX. /LTX has no field of its own on the model - it is
 * remapped here from Location to the shared TextEntry shape, and only
 * active locations with a text row count as an entry at all. Shared by
 * numberingChecks and limitChecks so that non-obvious filter-and-map
 * cannot drift between the two.
 */
function textTables(model: AdventureModel): Array<[string, TextEntry[]]> {
  return [
    ['/MTX', model.messages],
    ['/STX', model.sysMessages],
    ['/OTX', model.objectTexts],
    ['/LTX', model.locations
      .filter((l) => l.active && l.textRange !== null)
      .map((l) => ({ id: l.id, text: l.text, range: l.textRange! }))],
  ]
}

/** MAX_MESSAGES_PER_TABLE and MAX_OBJECTS in DRC's UConstants.pas. */
const MAX_MESSAGES_PER_TABLE = 255
const MAX_OBJECTS = 256
/** DRC's limit on an inline XMES/XMESSAGE string, in USintactic.pas. */
const MAX_MESSAGE_LENGTH = 511

/**
 * DRC's USintactic.pas, in its message-table entry parsing:
 *
 *   IF (Value>=MAX_MESSAGES_PER_TABLE) THEN
 *     SyntaxError('Message number too high. Maximum message number is '
 *       + IntToStr(MAX_MESSAGES_PER_TABLE-1));
 *
 * This is a per-entry ceiling on the number itself, not a count of how
 * many entries a table holds, and it applies the same way to /MTX, /STX,
 * /OTX and /LTX. It does not depend on seeing a table in full, so unlike
 * numberingChecks it still runs when the file has an #include - an entry
 * numbered 255 or above is wrong regardless of what else the file defines.
 *
 * DRC's other 'too many' error is unrelated and fires only from /OBJ:
 *
 *   IF (OTXCount > MAX_OBJECTS) THEN
 *     SyntaxError('Too many objects, maximum allowed is ' + IntToStr(MAX_OBJECTS));
 */
function limitChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []

  for (const [name, entries] of textTables(model)) {
    for (const e of entries) {
      if (e.id >= MAX_MESSAGES_PER_TABLE) {
        out.push({
          code: 'table-overflow',
          severity: 'warning',
          message:
            `${name} entry ${e.id} is numbered too high. ` +
            `DRC's maximum message number is ${MAX_MESSAGES_PER_TABLE - 1}.`,
          range: e.range,
        })
      }
    }
  }

  if (model.objects.length > MAX_OBJECTS) {
    out.push({
      code: 'table-overflow',
      severity: 'warning',
      message: `/OBJ defines ${model.objects.length} objects. DRC allows at most ${MAX_OBJECTS}.`,
      range: model.objects[MAX_OBJECTS]!.range,
    })
  }
  return out
}

/**
 * DRC's USintactic.pas, inside the inline-quoted-string branch of condact
 * argument parsing, guarded by opcode:
 *
 *   IF (Opcode IN [XMES_OPCODE, XMESSAGE_OPCODE]) AND (NOT ForceNormalMessages) THEN
 *   BEGIN
 *     IF (length(CurrentText)>511) THEN
 *       SyntaxError('Extended messages can be only up to 511 characters long. ' +
 *         'Your message is ' + IntToStr(length(CurrentText)) + ' long.');
 *
 * This fires only for an inline quoted string given directly to XMES or
 * XMESSAGE - never for a /MTX, /STX, /OTX or /LTX table entry (rabenstein
 * .dsf's intro message is a legal ~1900-character /MTX entry), and never
 * for a plain message-number argument to either condact. DRC measures the
 * text with its surrounding quotes already stripped
 * (`CurrentText := Copy(CurrentText, 2, Length(CurrentText)-2)`), so this
 * strips them the same way before counting. splitTokens in pro.ts keeps a
 * quoted argument as one token including its quotes, so a bare "starts
 * and ends with a quote" test is enough to recognise one here.
 */
function messageLengthChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []

  for (const table of model.processes) {
    for (const entry of table.entries) {
      for (const c of entry.condacts) {
        const op = c.op.toUpperCase()
        if (!EXTENDED_MESSAGE_CONDACTS.includes(op)) continue

        const arg = c.args[0]
        if (arg === undefined || arg.length < 2 || !arg.startsWith('"') || !arg.endsWith('"')) continue

        const text = arg.slice(1, -1)
        if (text.length > MAX_MESSAGE_LENGTH) {
          out.push({
            code: 'message-too-long',
            severity: 'warning',
            message:
              `${op}'s message is ${text.length} characters long. ` +
              `DRC allows an extended message up to ${MAX_MESSAGE_LENGTH} characters.`,
            range: c.range,
          })
        }
      }
    }
  }
  return out
}

/**
 * DRC's USintactic.pas, on a /CON direction column:
 *
 *   IF (NOT (AuxVocabularyTree^.VocType IN [VOC_VERB,VOC_NOUN])) THEN
 *     SyntaxError('Invalid connection word');
 *
 * DAAD direction words are conventionally declared as nouns, so both a
 * verb and a noun are accepted; anything else (adjective, adverb,
 * preposition, pronoun, conjugation) is not. A missing word is already
 * reported separately as unknown-direction, so only the type is checked
 * here.
 *
 * connection-duplicate has no DRC source cited here: it reports a
 * location whose /CON lists the same direction more than once, which is
 * always a mistake regardless of what DRC itself does with it.
 */
function connectionChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []

  for (const loc of model.locations) {
    if (!loc.active) continue
    const seen = new Set<string>()
    for (const exit of loc.exits) {
      if (!exit.active) continue
      const key = exit.dirWord.toUpperCase()
      if (seen.has(key)) {
        out.push({
          code: 'connection-duplicate',
          severity: 'warning',
          message: `Location ${loc.id} already has an exit ${key}.`,
          range: exit.range,
        })
      }
      seen.add(key)

      if (vocabularyIsCheckable(model)) {
        const word = lookupWord(model.vocabulary, exit.dirWord)
        if (word !== undefined && word.type !== 'verb' && word.type !== 'noun') {
          out.push({
            code: 'connection-word-type',
            severity: 'warning',
            message:
              `"${key}" is ${article(word.type)} ${word.type} in /VOC. ` +
              'A direction must be a verb or a noun.',
            range: exit.range,
          })
        }
      }
    }
  }
  return out
}

/**
 * DRC requires every table to be numbered 0 upwards with no gaps and no
 * repeats, and stops at the first violation. Only the first gap and the
 * first repeat per table are reported here: a single missing entry
 * otherwise produces one finding for every entry after it.
 *
 * This covers only the four text tables (see textTables), not /CON or
 * /OBJ, though DRC's own spec section 6.4 numbers all six the same way.
 * That narrowing is deliberate, not an oversight: Location.id and
 * ObjectDef.id are already used as array indices elsewhere in this
 * codebase, so a gap in either table surfaces on its own, under a
 * different code (location-missing-from-con), the moment something tries
 * to index into it. Adding entries-not-consecutive / entry-duplicated
 * coverage for /CON or /OBJ would only double-report the same defect.
 */
function numberingChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []
  if (model.hasIncludes) return out

  for (const [name, entries] of textTables(model)) {
    if (entries.length === 0) continue
    const sorted = [...entries].sort((a, b) => a.id - b.id)

    const dupe = sorted.find((e, i) => i > 0 && e.id === sorted[i - 1]!.id)
    if (dupe !== undefined) {
      out.push({
        code: 'entry-duplicated',
        severity: 'warning',
        message: `${name} defines entry ${dupe.id} more than once.`,
        range: dupe.range,
      })
    }

    const missing = firstMissing(sorted.map((e) => e.id))
    if (missing !== null) {
      out.push({
        code: 'entries-not-consecutive',
        severity: 'warning',
        message:
          `${name} skips entry ${missing}. ` +
          'DRC requires entries numbered 0 upwards with no gaps.',
        range: (sorted.find((e) => e.id > missing) ?? sorted[0]!).range,
      })
    }
  }
  return out
}

/** The lowest id absent from a sorted, possibly repeating, id list. */
function firstMissing(ids: number[]): number | null {
  let expected = 0
  for (const id of ids) {
    if (id < expected) continue
    if (id > expected) return expected
    expected++
  }
  return null
}

/** MAX_WEIGHT in DRC's UConstants.pas. */
const MAX_WEIGHT = 63

/**
 * DRC's USintactic.pas object parsing, after resolving the start column:
 *
 *   IF (InitialyAt >= LTXCount) AND (InitialyAt <> LOC_NOT_CREATED)
 *     AND (InitialyAt <> LOC_WORN) AND (InitialyAt <> LOC_CARRIED) THEN
 *     SyntaxError('Invalid initial location' + ...)
 *
 * That exemption list is 252-254 only - 255 is NOT exempt here, unlike a
 * condact's locno_ argument. But by the time obj.start reaches this
 * function it can never BE 252-254 as a number: parseObj's START_MARKERS
 * already converts those three raw values (and NOTCREATED/WORN/CARRIED,
 * and the _/* blank) to string markers before building the ObjectDef. So
 * `typeof obj.start === 'number'` alone is enough to know this is not a
 * pseudo-location; no upper bound is needed, and adding one (as an earlier
 * version of this check did, checking `< PSEUDO_LOCATION_MIN`) silently
 * exempted every real out-of-range value from 252 upward instead.
 *
 * Weight: `IF (Weight > MAX_WEIGHT) THEN SyntaxError('Invalid weight :' + ...)`.
 * Neither check is gated behind a compiler flag.
 */
function objRowChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []
  const counts = countsFor(model)

  for (const obj of model.objects) {
    if (typeof obj.start === 'number'
      && tableIsCheckable(model, counts.locations)
      && obj.start >= counts.locations) {
      out.push({
        code: 'obj-start-invalid',
        severity: 'warning',
        message:
          `Object ${obj.id} starts at location ${obj.start}, which does not exist. ` +
          `The file defines ${counts.locations} (0-${counts.locations - 1}).`,
        range: obj.range,
      })
    }

    if (obj.weight !== null && obj.weight > MAX_WEIGHT) {
      out.push({
        code: 'obj-weight-out-of-range',
        severity: 'warning',
        message: `Object weight ${obj.weight} is above the maximum of ${MAX_WEIGHT}.`,
        range: obj.range,
      })
    }
  }
  return out
}

/** MAX_PARAM_ACCEPTING_INDIRECTION in DRC's UConstants.pas. */
const MAX_INDIRECT_ARG_INDEX = 0

const DEPRECATED: Record<string, string> = {
  XSAVE: 'SAVE',
  XLOAD: 'LOAD',
  XBEEP: 'BEEP',
}

/** The only targets whose interpreter implements XPICTURE. */
const XPICTURE_TARGETS = ['CP4', 'C64', 'CPC', 'MSX']

/**
 * Both deprecated-condact and xpicture-target mirror checks that, in DRC's
 * USintactic.pas, run only `if (replace_xcondacts)` - a flag that
 * UConstants.pas initialises to false and that is set only by the compiler's
 * `-replace-xcondacts` command-line switch. A default compile runs neither
 * check, which is why rabenstein.dsf ships XSAVE/XLOAD and an unguarded
 * XPICTURE and still compiles clean. Both settings therefore default to
 * false in package.json, and both messages say so.
 */

function condactFormChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []
  const target = model.activeTarget

  for (const table of model.processes) {
    for (const entry of table.entries) {
      for (const c of entry.condacts) {
        const op = c.op.toUpperCase()

        c.args.forEach((arg, i) => {
          if (!arg.startsWith('@')) return
          if (i <= MAX_INDIRECT_ARG_INDEX) return
          out.push({
            code: 'indirection-not-allowed',
            severity: 'warning',
            message:
              `${op} cannot take an indirected argument in position ${i + 1}. ` +
              'DAAD allows indirection only on the first argument.',
            range: c.range,
          })
        })

        const replacement = DEPRECATED[op]
        if (replacement !== undefined) {
          out.push({
            code: 'deprecated-condact',
            severity: 'warning',
            message: `${op} is deprecated. Use ${replacement} instead. `
              + 'DRC rejects this only when compiling with -replace-xcondacts.',
            range: c.range,
          })
        }

        // Only meaningful once a target is chosen; with none selected there
        // is nothing to compare against and guessing would be noise.
        if (op === 'XPICTURE' && target !== null
          && !XPICTURE_TARGETS.includes(target.toUpperCase())) {
          out.push({
            code: 'xpicture-target',
            severity: 'warning',
            message:
              `XPICTURE is not available on the "${target}" target. ` +
              `DRC accepts it only for ${XPICTURE_TARGETS.join(', ')}. ` +
              'DRC rejects this only when compiling with -replace-xcondacts.',
            range: c.range,
          })
        }
      }
    }
  }
  return out
}

const BLANK = ['_', '*']

/**
 * Resolution goes through lookupWord, which applies DRC's rule: compare
 * the first five characters, upper-cased. Comparing raw strings reports
 * every word longer than five letters as missing - 110 on rabenstein.dsf.
 */
function wordIsKnown(
  model: AdventureModel,
  word: string,
  types: WordType[],
): boolean {
  const found = lookupWord(model.vocabulary, word)
  return found !== undefined && types.includes(found.type)
}

function vocabularyIsCheckable(model: AdventureModel): boolean {
  return !model.hasIncludes && model.vocabulary.length > 0
}

/**
 * DRC's UConstants.pas: MAX_CONVERTIBLE_NAME = 39. USintactic.pas checks a
 * process entry's verb column against it directly:
 *
 *   IF (AuxVocabularyTree^.VocType=VOC_VERB) THEN ValidVerb := true
 *   ELSE IF (AuxVocabularyTree^.VocType=VOC_NOUN)
 *     AND (AuxVocabularyTree^.Value<=MAX_CONVERTIBLE_NAME) THEN ValidVerb := true
 *
 * So a VOC_NOUN with id <= 39 is accepted as a verb (movement words such as
 * N/S/E/W conventionally live in this range), but a VOC_NOUN above it is
 * not - there is no such leniency for the noun column.
 */
const MAX_CONVERTIBLE_NOUN_ID = 39

function verbColumnIsKnown(model: AdventureModel, word: string): boolean {
  if (wordIsKnown(model, word, ['verb'])) return true
  const found = lookupWord(model.vocabulary, word)
  return found !== undefined && found.type === 'noun' && found.id <= MAX_CONVERTIBLE_NOUN_ID
}

function entryWordChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []
  if (!vocabularyIsCheckable(model)) return out

  for (const table of model.processes) {
    for (const entry of table.entries) {
      if (entry.verb !== '' && !BLANK.includes(entry.verb) && !verbColumnIsKnown(model, entry.verb)) {
        out.push({
          code: 'entry-word-unknown',
          severity: 'warning',
          message: `"${entry.verb.toUpperCase()}" is not a verb in /VOC.`,
          range: entry.range,
        })
      }
      if (entry.noun !== '' && !BLANK.includes(entry.noun) && !wordIsKnown(model, entry.noun, ['noun'])) {
        out.push({
          code: 'entry-word-unknown',
          severity: 'warning',
          message: `"${entry.noun.toUpperCase()}" is not a noun in /VOC.`,
          range: entry.range,
        })
      }
    }
  }
  return out
}

/**
 * The vocabulary type DRC expects at each word argument, from the
 * Condacts table. SYNONYM's two arguments may each be a verb or a noun,
 * checked in that order - with no id cutoff on the noun, per DRC's own
 * source comment on this condact. This is deliberately not the same rule
 * as MAX_CONVERTIBLE_NOUN_ID below: that 39-id cutoff applies only to a
 * process entry's verb column, not to SYNONYM's arguments.
 */
const WORD_ARG_TYPES: Record<string, WordType[][]> = {
  ADJECT1: [['adjective']],
  ADJECT2: [['adjective']],
  ADVERB: [['adverb']],
  PREP: [['preposition']],
  NOUN2: [['noun']],
  SYNONYM: [['verb', 'noun'], ['verb', 'noun']],
}

function condactWordChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []
  if (!vocabularyIsCheckable(model)) return out

  for (const table of model.processes) {
    for (const entry of table.entries) {
      for (const c of entry.condacts) {
        const op = c.op.toUpperCase()
        const positions = WORD_ARGS[op]
        if (positions === undefined) continue
        const types = WORD_ARG_TYPES[op]
        if (types === undefined) continue

        positions.forEach((index, nth) => {
          const word = c.args[index]
          if (word === undefined || word === '' || BLANK.includes(word)) return
          const expected = types[nth] ?? types[0]!
          if (wordIsKnown(model, word, expected)) return
          out.push({
            code: 'condact-word-unknown',
            severity: 'warning',
            message: wordArgMessage(op, word, expected),
            range: c.range,
          })
        })
      }
    }
  }
  return out
}

function objWordChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []
  if (!vocabularyIsCheckable(model)) return out

  for (const obj of model.objects) {
    const columns: Array<[string, WordType[], string]> = [
      [obj.noun, ['noun'], 'noun'],
      [obj.adjective, ['adjective'], 'adjective'],
    ]
    for (const [word, types, label] of columns) {
      if (word === '' || BLANK.includes(word)) continue
      if (wordIsKnown(model, word, types)) continue
      out.push({
        code: 'obj-word-unknown',
        severity: 'warning',
        message: `"${word.toUpperCase()}" is not ${article(label)} ${label} in /VOC.`,
        range: obj.range,
      })
    }
  }
  return out
}

const article = (word: string): string => ('aeiou'.includes(word[0]!.toLowerCase()) ? 'an' : 'a')

/**
 * DRC's GetWordParamValue resolves a word-typed condact argument by
 * looking the raw text up in the vocabulary tree, not by parsing it as a
 * number - "SYNONYM 14 29" fails exactly like "SYNONYM NOPE FOO" would,
 * because "14" is not spelled as any word in /VOC. This is real source
 * from pre-DRC releases (decompiled .SCE), not a check defect: DRC itself
 * rejects it. The wording only changes to say what actually went wrong,
 * since '"14" is not a verb in /VOC' reads as a bug in this tool at the
 * volume this pattern appears in the corpus (627 occurrences, all SYNONYM).
 */
const RE_BARE_INTEGER = /^-?\d+$/

function wordArgMessage(op: string, word: string, expected: WordType[]): string {
  if (RE_BARE_INTEGER.test(word)) {
    return (
      `${op} takes a vocabulary word here, not the id ${word}. ` +
      'DRC resolves this argument by looking the word up in /VOC, so a number never matches.'
    )
  }
  return `"${word.toUpperCase()}" is not ${article(expected[0]!)} ${expected.join(' or ')} in /VOC.`
}

function rangeChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []
  const counts = countsFor(model)
  const values = new Map(model.symbols.map((s) => [s.name, s.value]))

  // DRC applies locno_ leniency to whichever argument carries that type.
  // ARG_KINDS does not distinguish locno from locno_, so the
  // pseudo-locations are admitted wherever a location is expected;
  // narrowing that would need the distinction carried through.
  const limits = buildLimits(counts)

  for (const table of model.processes) {
    for (const entry of table.entries) {
      for (const c of entry.condacts) {
        const row = ARG_KINDS[c.op.toUpperCase()]
        if (row === undefined) continue
        for (const [i, kind] of row.entries()) {
          if (kind === null) continue
          const limit = limits[kind]
          if (limit === undefined) continue
          if (!tableIsCheckable(model, limit.count)) continue

          const arg = c.args[i]
          if (arg === undefined) continue

          const sym = RE_SYMBOL.exec(arg)
          if (sym !== null && RESERVED_LOCATIONS.includes(sym[1]!.toUpperCase())) continue

          const value = resolveNumber(values, arg)
          if (value === null) continue
          if (!isOutOfRange(limit, value)) continue

          out.push({
            code: limit.code,
            severity: 'warning',
            message:
              `${limit.noun} ${value} does not exist. ` +
              `The file defines ${limit.count} (0-${limit.count - 1}).`,
            range: c.range,
          })
        }
      }
    }
  }
  return out
}

function valueChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []
  const values = new Map(model.symbols.map((s) => [s.name, s.value]))
  const counts = countsFor(model)

  // An id already reported as out of range is not reported again as a bad
  // parameter value: one finding per defect, and the specific message is
  // more use than the general one.
  //
  // alreadyCovered guarantees only that rangeChecks WOULD have reported
  // this exact value against this exact table - not merely that the typed
  // check could run against it. Those are different things: rangeChecks
  // can run and still decline to report, either because the table is not
  // checkable (see tableIsCheckable) or because isOutOfRange says this
  // particular value is in range by DRC's rule. Suppressing on the weaker
  // "could run" test previously dropped two argument classes entirely -
  // an unbounded pseudo-location exemption (fixed separately, in
  // isOutOfRange) and any negative typed value, since isOutOfRange (like
  // DRC's own type check) only tests an upper bound and never flags a
  // negative number as out of range on its own. A negative argument is
  // still caught here, by the generic byte check below alreadyCovered
  // guards - it must run for a value isOutOfRange does not cover.
  const limits = buildLimits(counts)
  const alreadyCovered = (op: string, index: number, value: number): boolean => {
    const kind = ARG_KINDS[op.toUpperCase()]?.[index] ?? null
    if (kind === null) return false
    const limit = limits[kind]
    if (limit === undefined) return false
    if (!tableIsCheckable(model, limit.count)) return false
    return isOutOfRange(limit, value)
  }

  for (const table of model.processes) {
    for (const entry of table.entries) {
      for (const c of entry.condacts) {
        const op = c.op.toUpperCase()
        c.args.forEach((arg, i) => {
          const value = resolveNumber(values, arg)
          if (value === null) return

          if (PERCENT_CONDACTS.includes(op) && i === 0) {
            if (value < 1 || value > 99) {
              out.push({
                code: 'chance-out-of-range',
                severity: 'warning',
                message: `${op} takes a percentage in the range 1-99, not ${value}.`,
                range: c.range,
              })
            }
            return
          }

          if (WINDOW_CONDACTS.includes(op) && i === 0) {
            if (value < 0 || value > 7) {
              out.push({
                code: 'window-out-of-range',
                severity: 'warning',
                message: `${op} takes a window number in the range 0-7, not ${value}.`,
                range: c.range,
              })
            }
            return
          }

          if (EXTENDED_MESSAGE_CONDACTS.includes(op)) {
            if (value < 0) {
              out.push({
                code: 'param-value-out-of-range',
                severity: 'warning',
                message: `Argument ${i + 1} of ${op} is ${value}. A condact argument cannot be negative.`,
                range: c.range,
              })
            }
            return
          }

          // DRC wraps a negative SKIP offset into a byte before its range
          // check, since it is a signed jump distance, not a plain count.
          const rangeValue = (op === SKIP_CONDACT && value < 0) ? 256 + value : value

          if (rangeValue >= 0 && rangeValue <= MAX_PARAMETER_VALUE) return
          if (alreadyCovered(op, i, value)) return
          out.push({
            code: 'param-value-out-of-range',
            severity: 'warning',
            message:
              `Argument ${i + 1} of ${op} is ${value}. ` +
              `A condact argument must be in the range 0-${MAX_PARAMETER_VALUE}.`,
            range: c.range,
          })
        })
      }
    }
  }
  return out
}

/** DRC's SKIP offset is a signed byte, so 128 entries either way. */
const MAX_SKIP_DISTANCE = 128

/**
 * DRC resolves a SKIP target in one of two places, and the two paths apply
 * different arithmetic (src/USintactic.pas):
 *
 * Backward jump - the label was already declared when SKIP is parsed:
 *   IF (LabelData.Entry - CurrentEntry - 1 < -128) THEN SyntaxError(...)
 *   CurrentIntVal := LabelData.Entry - CurrentEntry - 1;
 *
 * Forward jump - the label has not been declared yet, resolved once the
 * whole process has been read:
 *   IF (LabelData.Entry - EntryNo > 128) THEN SyntaxError(...)
 *
 * Note the forward path has no "- 1": the two directions are genuinely
 * asymmetric, not a single symmetric distance check.
 */
function labelChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []

  // Label name to the process and entry index that declares it.
  const declared = new Map<string, { process: number; index: number }>()
  for (const table of model.processes) {
    const inThisProcess = new Set<string>()
    table.entries.forEach((entry, index) => {
      if (entry.label === null) return
      if (inThisProcess.has(entry.label)) {
        out.push({
          code: 'label-duplicate',
          severity: 'warning',
          message: `Label ${entry.label} is already declared in process ${table.id}.`,
          range: entry.range,
        })
        return
      }
      inThisProcess.add(entry.label)
      declared.set(`${table.id}:${entry.label}`, { process: table.id, index })
    })
  }

  const anyProcessFor = (label: string): number | null => {
    for (const key of declared.keys()) {
      if (key.endsWith(`:${label}`)) return declared.get(key)!.process
    }
    return null
  }

  for (const table of model.processes) {
    table.entries.forEach((entry, index) => {
      for (const c of entry.condacts) {
        if (c.op.toUpperCase() !== 'SKIP') continue
        const arg = c.args[0]
        if (arg === undefined || !arg.startsWith('$')) continue

        const here = declared.get(`${table.id}:${arg}`)
        if (here === undefined) {
          const elsewhere = anyProcessFor(arg)
          out.push(elsewhere === null
            ? {
              code: 'label-undefined',
              severity: 'warning',
              message: `Label ${arg} is referenced but never declared.`,
              range: c.range,
            }
            : {
              code: 'label-wrong-process',
              severity: 'warning',
              message:
                `Label ${arg} is declared in process ${elsewhere}, not ${table.id}. ` +
                'SKIP cannot jump between processes.',
              range: c.range,
            })
          continue
        }

        // A label declared at or before the SKIP's own entry was already
        // known when DRC parsed the SKIP, so it resolves on the backward
        // path; a label declared later is still unseen and resolves on
        // the forward path once the process finishes. The two paths use
        // different arithmetic - see the block comment above.
        const backward = here.index <= index
        const distance = backward ? here.index - index - 1 : here.index - index
        const tooFar = backward ? distance < -MAX_SKIP_DISTANCE : distance > MAX_SKIP_DISTANCE
        if (tooFar) {
          out.push({
            code: 'label-too-far',
            severity: 'warning',
            message:
              `Label ${arg} is ${Math.abs(distance)} entries away. ` +
              `SKIP can jump at most ${MAX_SKIP_DISTANCE}.`,
            range: c.range,
          })
        }
      }
    })
  }
  return out
}

/**
 * Two /PRO headers sharing a number is DRC's one Warning rather than a
 * fatal error - it concatenates the entries into a single table. Some
 * authors use this deliberately to split a table across the file, so this
 * check defaults to off (see daad.diagnostics.duplicate-process).
 */
function processChecks(model: AdventureModel): Problem[] {
  const out: Problem[] = []
  const seen = new Set<number>()
  for (const table of model.processes) {
    if (seen.has(table.id)) {
      out.push({
        code: 'duplicate-process',
        severity: 'warning',
        message: `Process #${table.id} already defined, concatenating entries`,
        range: table.range,
      })
    }
    seen.add(table.id)
  }
  return out
}
