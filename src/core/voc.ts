import type { SectionLine } from './sections'
import type { Problem, VocWord, WordType } from './model'
import { range } from './model'

const WORD_TYPES: WordType[] = [
  'verb', 'noun', 'adjective', 'adverb',
  'preposition', 'pronoun', 'conjugation',
]

/**
 * The 1991 manual: only the first 5 characters of a vocabulary word are
 * significant, and words are converted to upper case. Symbol resolution is
 * the opposite - #define labels are case sensitive.
 */
export function vocKey(word: string): string {
  return word.toUpperCase().slice(0, 5)
}

export function parseVoc(
  lines: SectionLine[],
  language: string | null,
): { words: VocWord[]; problems: Problem[] } {
  const words: VocWord[] = []
  const problems: Problem[] = []
  const seen = new Map<string, number>()

  for (const l of lines) {
    if (l.section !== 'VOC' || l.isHeader || !l.active) continue
    const body = l.text.trim()
    if (!body) continue

    const parts = body.split(/\s+/)
    const word = parts[0]
    const idRaw = parts[1]
    const typeRaw = parts[2]

    if (word === undefined || idRaw === undefined || typeRaw === undefined) {
      const lineRange = range(l.line, 0, l.text.length)
      problems.push({
        code: 'voc-malformed',
        severity: 'warning',
        message: `Vocabulary entry is incomplete. Expected: word id type [language]. Got: ${body}`,
        range: lineRange,
      })
      continue
    }

    if (!/^\d+$/.test(idRaw)) {
      const start = l.text.indexOf(word)
      const r = range(l.line, start, start + word.length)
      problems.push({
        code: 'voc-malformed',
        severity: 'warning',
        message: `Vocabulary id "${idRaw}" is not numeric. Expected a number in range 0-254.`,
        range: r,
      })
      continue
    }

    const lang = parts[3] ?? null
    if (language !== null && lang !== null && lang.toUpperCase() !== language.toUpperCase()) {
      continue
    }

    const start = l.text.indexOf(word)
    const r = range(l.line, start, start + word.length)
    const id = Number(idRaw)
    const type = typeRaw.toLowerCase() as WordType

    if (!WORD_TYPES.includes(type)) {
      problems.push({
        code: 'voc-bad-type',
        severity: 'error',
        message: `Unknown word type "${typeRaw}". Expected one of ${WORD_TYPES.join(', ')}.`,
        range: r,
      })
      continue
    }

    if (id > 254) {
      problems.push({
        code: 'voc-value-range',
        severity: 'error',
        message: `Vocabulary value ${id} is outside the permitted range 0-254 (255 is the reserved null word).`,
        range: r,
      })
    }

    const key = vocKey(word)
    const dupKey = `${key}:${type}`
    const prior = seen.get(dupKey)
    if (prior !== undefined && prior !== id) {
      problems.push({
        code: 'voc-duplicate',
        severity: 'error',
        message: `"${word}" collides with an earlier ${type} at the five-character key "${key}".`,
        range: r,
      })
    } else {
      seen.set(dupKey, id)
    }

    words.push({ word, key, id, type, lang, range: r })
  }

  return { words, problems }
}

export function lookupWord(words: VocWord[], word: string): VocWord | undefined {
  const key = vocKey(word)
  return words.find((w) => w.key === key)
}
