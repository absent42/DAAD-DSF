import { splitLines } from './text'
import { preprocess } from './preprocess'
import { scanSections } from './sections'
import { parseVoc } from './voc'
import { parseCon } from './connections'
import { parseObj } from './obj'
import { parseTexts } from './texts'
import { parsePro } from './pro'
import { buildSymbols, resolverFor } from './symbols'
import type { AdventureModel, AnalyzeOptions } from './model'
import { emptyModel } from './model'
import { collectDiagnostics, MODEL_BLOCKING_CODES } from './diagnostics'
import { collectSpans } from './spans'

export function analyze(
  text: string,
  options: AnalyzeOptions = {},
): AdventureModel {
  const model = emptyModel()
  const target = options.target ?? null
  const language = options.language ?? null

  const pre = preprocess(text, target)
  model.targets = pre.targets
  // null is a target in its own right - no defines, the build DRC produces
  // by default - not a stand-in for the first one found.
  model.activeTarget = target
  model.hasIncludes = pre.hasIncludes
  model.problems.push(...pre.problems)

  // Every line is scanned, inactive ones included. The parsers skip
  // inactive lines themselves, except /CON, which turns entries excluded
  // by the build target into ghost locations for the map.
  const sections = scanSections(
    pre.lines.map((l) => ({ text: l.text, line: l.line, active: l.active })),
  )

  const voc = parseVoc(sections, language)
  model.vocabulary = voc.words
  model.problems.push(...voc.problems)

  model.processes = parsePro(sections)

  // Pass one: parse structure with no symbol resolution, so that symbol
  // kinds can be inferred from the use sites those structures contain.
  const pass1Locations = parseCon(sections, voc.words, () => null)
  const pass1Objects = parseObj(sections, () => null)

  model.symbols = buildSymbols({
    defines: pre.defines,
    processes: model.processes,
    locations: pass1Locations,
    objects: pass1Objects.objects,
  })

  // Pass two: reparse with a working resolver so destinations resolve.
  const resolve = resolverFor(model.symbols)
  model.locations = parseCon(sections, voc.words, resolve)
  const objects = parseObj(sections, resolve)
  model.objects = objects.objects
  model.problems.push(...objects.problems)

  model.messages = parseTexts(sections, 'MTX')
  model.sysMessages = parseTexts(sections, 'STX')
  model.objectTexts = parseTexts(sections, 'OTX')
  const locTexts = parseTexts(sections, 'LTX')

  // A location may have an /LTX entry, a /CON entry, or both.
  const byId = new Map(model.locations.map((l) => [l.id, l]))
  for (const t of locTexts) {
    const existing = byId.get(t.id)
    if (existing !== undefined) {
      existing.text = t.text
      existing.textRange = t.range
    } else {
      const loc = {
        id: t.id, exits: [], text: t.text, textRange: t.range,
        conRange: null, active: true,
      }
      byId.set(t.id, loc)
      model.locations.push(loc)
    }
  }
  model.locations.sort((a, b) => a.id - b.id)

  const objTextById = new Map(model.objectTexts.map((t) => [t.id, t.text]))
  for (const o of model.objects) o.text = objTextById.get(o.id) ?? ''

  // Spans must cover lines the active build target excludes, so that an
  // inactive #ifdef branch colours identically rather than half-dimming
  // (TextMate colour but no symbol colour). The parsers filter inactive
  // lines and fifteen call sites depend on that, so rather than changing
  // what they return, they are simply run again over a copy of the lines
  // with active forced true. Skipped entirely when nothing is inactive.
  const hasInactive = sections.some((l) => !l.active)
  const spanLines = hasInactive
    ? sections.map((l) => (l.active ? l : { ...l, active: true }))
    : sections
  model.spans = collectSpans(
    hasInactive
      ? {
          processes: parsePro(spanLines),
          objects: parseObj(spanLines, resolve).objects,
          locations: parseCon(spanLines, voc.words, resolve),
          vocabulary: parseVoc(spanLines, language).words,
        }
      : {
          processes: model.processes,
          objects: model.objects,
          locations: model.locations,
          vocabulary: model.vocabulary,
        },
    model,
  )

  model.problems.push(...collectDiagnostics(model, text))

  // Problems raised by preprocess and the section parsers bypass
  // collectDiagnostics, so mark them here too. Severity must also be
  // 'error': obj-columns is emitted at 'warning' for extra leading
  // columns, and that variant leaves the row fully usable.
  for (const p of model.problems) {
    if (p.severity === 'error' && MODEL_BLOCKING_CODES.includes(p.code)) p.blocksModel = true
  }

  return model
}

export { splitLines }
