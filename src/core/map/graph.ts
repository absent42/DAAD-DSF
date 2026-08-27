import type { AdventureModel, Condact, ProcessEntry } from '../model'
import type { Direction } from '../directions'
import { resolveDirection } from '../directions'
import { lookupCondact } from '../condacts'

export type EdgeKind = 'static' | 'conditional' | 'ambient'
export type Confidence = 'certain' | 'likely' | 'unknown'

export interface MapEdge {
  from: number | null
  to: number | null
  dir: Direction | null
  dirWord: string
  kind: EdgeKind
  guard: string
  confidence: Confidence
  line: number
  /**
   * True when this edge belongs to an inactive build target - either the
   * /CON exit row itself was excluded by the active #ifdef target, or it
   * leads into a location that is (a ghost of another target). Ghost edges
   * are excluded from every connectivity warning and from layout placement,
   * and rendered in a visibly distinct style rather than hidden.
   */
  ghost: boolean
}

export interface MapObjectRef {
  id: number
  noun: string
  text: string
  /** True when harvested from a process table rather than /OBJ. */
  potential: boolean
  line: number
}

export interface UndrawableMovement {
  at: number | null
  reason: string
  line: number
}

export interface MapGraph {
  edges: MapEdge[]
  objects: Record<number, MapObjectRef[]>
  tray: MapObjectRef[]
  undrawable: UndrawableMovement[]
  unmappedDirs: string[]
}

const RANGE_CONDITIONS = ['ATGT', 'ATLT', 'NOTAT']
// CREATE places at the player's current location, which is not statically
// knowable, so only PLACE and SWAP are harvested.
const PLACEMENT_OPS = ['PLACE', 'SWAP']

const numeric = (raw: string | undefined, resolve: (n: string) => number | null) => {
  if (raw === undefined) return null
  if (/^\d+$/.test(raw)) return Number(raw)
  return resolve(raw)
}

export function buildGraph(
  model: AdventureModel,
  overrides: Record<string, Direction> = {},
): MapGraph {
  const edges: MapEdge[] = []
  const objects: Record<number, MapObjectRef[]> = {}
  const undrawable: UndrawableMovement[] = []
  const unmapped = new Set<string>()

  const symbolValue = (name: string): number | null =>
    model.symbols.find((s) => s.name === name)?.value ?? null

  const locationActive = new Map(model.locations.map((l) => [l.id, l.active]))

  // --- static edges from /CON ---
  for (const loc of model.locations) {
    for (const exit of loc.exits) {
      const dir = resolveDirection(exit.dirWord, overrides) ?? null
      if (dir === null) unmapped.add(exit.dirWord.toUpperCase())
      // Ghost when the exit row itself is excluded by the active build
      // target, or when it leads into a location that is (a ghost location
      // of another target) - both cases are cross-target connections that
      // are not real in this build.
      const ghost =
        !exit.active || (exit.dest !== null && locationActive.get(exit.dest) === false)
      edges.push({
        from: loc.id,
        to: exit.dest,
        dir,
        dirWord: exit.dirWord,
        kind: 'static',
        guard: '',
        confidence: 'certain',
        line: exit.range.start.line,
        ghost,
      })
    }
  }

  // --- movement and placement from process tables ---
  // Guard text is shown on hover to tell an author when a connection is
  // available, so it must only carry preconditions. Actions (GOTO, RESTART,
  // MES, ...) are excluded via the condact table's kind, not an enumerated
  // list, so the guard stays correct as the table grows. A condact absent
  // from the table (unknown op) is dropped rather than assumed to be a
  // condition: guessing it belongs in the guard risks reintroducing exactly
  // the misleading-precondition failure this fix exists to prevent.
  const describeGuard = (entry: ProcessEntry, exclude: Condact[]) =>
    entry.condacts
      .filter((c) => !exclude.includes(c) && lookupCondact(c.op)?.kind === 'condition')
      .map((c) => [c.op, ...c.args].join(' '))
      .join('; ')

  for (const table of model.processes) {
    for (const entry of table.entries) {
      const at = entry.condacts.find((c) => c.op === 'AT')
      const rangeCond = entry.condacts.find((c) => RANGE_CONDITIONS.includes(c.op))
      const gotos = entry.condacts.filter((c) => c.op === 'GOTO')
      const dir = resolveDirection(entry.verb, overrides) ?? null
      const isMovementVerb = entry.verb !== '_' && dir !== null

      for (const goto of gotos) {
        if (goto.indirect) {
          undrawable.push({
            at: at === undefined ? null : numeric(at.args[0], symbolValue),
            reason: `GOTO uses indirection (${goto.args[0]}) and cannot be resolved statically.`,
            line: goto.range.start.line,
          })
          continue
        }

        const to = numeric(goto.args[0], symbolValue)

        if (at === undefined && rangeCond !== undefined) {
          undrawable.push({
            at: null,
            reason: `Movement is conditioned on ${rangeCond.op}, a location range rather than a single location.`,
            line: goto.range.start.line,
          })
          continue
        }

        // A GOTO whose target is a plain symbol or number that simply does
        // not resolve (as opposed to @-indirection, handled above) must not
        // be dropped silently - that produces an edge nothing downstream
        // can draw, and the renderer discards edges with a null endpoint
        // without leaving any marker behind.
        if (to === null) {
          undrawable.push({
            at: at === undefined ? null : numeric(at.args[0], symbolValue),
            reason: `GOTO target "${goto.args[0]}" does not resolve to a known location.`,
            line: goto.range.start.line,
          })
          continue
        }

        if (at !== undefined && isMovementVerb) {
          const from = numeric(at.args[0], symbolValue)
          // Same reasoning as the GOTO target above: an AT that does not
          // resolve must not silently produce a from:null conditional edge,
          // which the ambient badge never picks up either.
          if (from === null) {
            undrawable.push({
              at: null,
              reason: `AT target "${at.args[0]}" does not resolve to a known location.`,
              line: goto.range.start.line,
            })
            continue
          }
          edges.push({
            from, to, dir, dirWord: entry.verb,
            kind: 'conditional',
            guard: describeGuard(entry, [at, goto]),
            confidence: 'likely',
            line: goto.range.start.line,
            ghost: false,
          })
          continue
        }

        edges.push({
          from: null, to, dir, dirWord: entry.verb,
          kind: 'ambient',
          guard: describeGuard(entry, [goto]),
          confidence: 'unknown',
          line: goto.range.start.line,
          ghost: false,
        })
      }

      for (const c of entry.condacts) {
        if (!PLACEMENT_OPS.includes(c.op)) continue
        if (c.op === 'SWAP') {
          const a = numeric(c.args[0], symbolValue)
          const b = numeric(c.args[1], symbolValue)
          for (const id of [a, b]) {
            if (id === null) continue
            const other = id === a ? b : a
            const loc = other === null ? null : startLocationOf(model, other)
            if (loc !== null) addObject(objects, loc, refFor(model, id, true, c.range.start.line))
          }
          continue
        }
        const objId = numeric(c.args[0], symbolValue)
        const locId = numeric(c.args[1], symbolValue)
        if (objId === null || locId === null) continue
        addObject(objects, locId, refFor(model, objId, true, c.range.start.line))
      }
    }
  }

  // --- initial object placement from /OBJ ---
  const placedPotentially = new Set(
    Object.values(objects).flat().map((o) => o.id),
  )
  const tray: MapObjectRef[] = []

  for (const obj of model.objects) {
    const ref: MapObjectRef = {
      id: obj.id, noun: obj.noun, text: obj.text,
      potential: false, line: obj.range.start.line,
    }
    if (typeof obj.start === 'number') {
      addObject(objects, obj.start, ref)
    } else if (!placedPotentially.has(obj.id)) {
      tray.push(ref)
    }
  }

  return {
    edges, objects, tray, undrawable,
    unmappedDirs: [...unmapped],
  }
}

function startLocationOf(model: AdventureModel, objId: number): number | null {
  const obj = model.objects.find((o) => o.id === objId)
  return obj !== undefined && typeof obj.start === 'number' ? obj.start : null
}

function refFor(
  model: AdventureModel,
  id: number,
  potential: boolean,
  line: number,
): MapObjectRef {
  const obj = model.objects.find((o) => o.id === id)
  return {
    id,
    noun: obj?.noun ?? String(id),
    text: obj?.text ?? '',
    potential,
    line,
  }
}

function addObject(
  objects: Record<number, MapObjectRef[]>,
  loc: number,
  ref: MapObjectRef,
): void {
  const list = objects[loc] ?? (objects[loc] = [])
  if (!list.some((o) => o.id === ref.id && o.potential === ref.potential)) {
    list.push(ref)
  }
}
