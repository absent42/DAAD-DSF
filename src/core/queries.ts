import type { AdventureModel, Pos, Range, SymbolKind } from './model'
import { range } from './model'
import { lookupCondact } from './condacts'
import { SYSTEM_FLAGS } from './systemFlags'
import { splitLines } from './text'

export interface Token {
  text: string
  range: Range
  kind: 'symbol' | 'condact' | 'word' | 'number'
}

export interface OutlineItem {
  label: string
  detail: string
  range: Range
  children: OutlineItem[]
}

const RE_WORD_CHAR = /[A-Za-z0-9_@]/

export function tokenAt(text: string, pos: Pos): Token | undefined {
  const line = splitLines(text)[pos.line]
  if (line === undefined) return undefined
  if (pos.character >= line.length) return undefined
  if (!RE_WORD_CHAR.test(line[pos.character] ?? '')) return undefined

  let start = pos.character
  while (start > 0 && RE_WORD_CHAR.test(line[start - 1]!)) start--
  let end = pos.character
  while (end < line.length && RE_WORD_CHAR.test(line[end]!)) end++

  const raw = line.slice(start, end)
  const stripped = raw.startsWith('@') ? raw.slice(1) : raw
  if (stripped === '') return undefined

  const kind: Token['kind'] = /^\d+$/.test(stripped)
    ? 'number'
    : lookupCondact(stripped) !== undefined
      ? 'condact'
      : 'symbol'

  return { text: stripped, range: range(pos.line, start, end), kind }
}

function kindLabel(kinds: SymbolKind[]): string {
  return kinds.length === 1 ? kinds[0]! : `${kinds.join(' and ')} (conflict)`
}

export function hoverFor(
  model: AdventureModel,
  token: Token,
): string | undefined {
  if (token.kind === 'condact') {
    const meta = lookupCondact(token.text)
    if (meta === undefined) return undefined
    return [
      `${meta.name} (${meta.kind}, ${meta.arity} argument${meta.arity === 1 ? '' : 's'})`,
      meta.description,
    ].join('\n\n')
  }

  const sym = model.symbols.find((s) => s.name === token.text)
  if (sym === undefined) {
    const word = model.vocabulary.find((w) => w.key === token.text.toUpperCase().slice(0, 5))
    if (word === undefined) return undefined
    const synonyms = model.vocabulary
      .filter((w) => w.id === word.id && w.type === word.type && w.word !== word.word)
      .map((w) => w.word)
    return [
      `${word.word} (${word.type}, id ${word.id})`,
      synonyms.length > 0 ? `Synonyms: ${synonyms.join(', ')}` : '',
    ].filter(Boolean).join('\n\n')
  }

  const lines: string[] = [
    `${sym.name} = ${sym.value ?? sym.rawValue} (${kindLabel(sym.kinds)})`,
  ]

  if (sym.kinds.includes('location') && sym.value !== null) {
    const loc = model.locations.find((l) => l.id === sym.value)
    if (loc !== undefined && loc.text) lines.push(loc.text)
  }

  if (sym.kinds.includes('object') && sym.value !== null) {
    const obj = model.objects.find((o) => o.id === sym.value)
    // /OTX can describe an object that has no /OBJ row yet.
    const text =
      obj?.text || model.objectTexts.find((t) => t.id === sym.value)?.text
    if (text) lines.push(text)
    if (obj !== undefined) {
      const traits = [
        `starts: ${obj.startRaw}`,
        obj.carriable ? 'carriable' : '',
        obj.wearable ? 'wearable' : '',
        obj.weight !== null ? `weight ${obj.weight}` : '',
      ].filter(Boolean)
      lines.push(traits.join(', '))
    }
  }

  if (sym.kinds.includes('flag') && sym.value !== null) {
    const doc = SYSTEM_FLAGS[sym.value]
    if (doc !== undefined) lines.push(`System flag ${sym.value}. ${doc}`)
  }

  if (sym.kinds.includes('message') && sym.value !== null) {
    const msg = model.messages.find((t) => t.id === sym.value)
    if (msg !== undefined) lines.push(msg.text)
  }

  return lines.join('\n\n')
}

export function definitionFor(
  model: AdventureModel,
  token: Token,
): Range | undefined {
  if (token.kind !== 'symbol') return undefined
  return model.symbols.find((s) => s.name === token.text)?.defRange
}

/**
 * DefineSymbol.refs entries are whole-line ranges (a recorded limitation of
 * an earlier task, not fixed here): a condact's range covers its entire
 * source line, so two symbols used on the same line share an identical
 * range. Find-all-references therefore highlights whole lines rather than
 * per-argument spans, and two references on one line will appear as
 * duplicate/overlapping entries rather than distinct columns.
 */
export function referencesFor(model: AdventureModel, token: Token): Range[] {
  if (token.kind !== 'symbol') return []
  const sym = model.symbols.find((s) => s.name === token.text)
  return sym === undefined ? [] : [sym.defRange, ...sym.refs]
}

export function outlineFor(model: AdventureModel): OutlineItem[] {
  const items: OutlineItem[] = []

  if (model.vocabulary.length > 0) {
    items.push({
      label: '/VOC', detail: `${model.vocabulary.length} words`,
      range: model.vocabulary[0]!.range, children: [],
    })
  }
  if (model.locations.length > 0) {
    items.push({
      label: '/CON', detail: `${model.locations.length} locations`,
      range: model.locations[0]!.conRange ?? model.locations[0]!.textRange ?? range(0, 0, 0),
      children: [],
    })
  }
  if (model.objects.length > 0) {
    items.push({
      label: '/OBJ', detail: `${model.objects.length} objects`,
      range: model.objects[0]!.range, children: [],
    })
  }

  for (const table of model.processes) {
    items.push({
      label: `/PRO ${table.id}`,
      detail: table.comment,
      range: table.range,
      children: table.entries.map((e) => ({
        label: `${e.verb} ${e.noun}`,
        detail: e.condacts[0]?.op ?? '',
        range: e.range,
        children: [],
      })),
    })
  }

  return items
}
