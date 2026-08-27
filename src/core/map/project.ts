import type { AdventureModel } from '../model'
import type { Direction } from '../directions'
import { OPPOSITE, VECTORS } from '../directions'
import type { MapEdge, MapObjectRef } from './graph'
import { buildGraph } from './graph'

const TITLE_MAX = 120

export interface MapNode {
  id: number
  name: string
  title: string
  line: number
  objects: MapObjectRef[]
  stubs: { dir: Direction; to: number | null }[]
  active: boolean
}

export interface MapWarning {
  code: string
  message: string
  at: number | null
  line: number
}

export interface MapProjection {
  nodes: MapNode[]
  edges: MapEdge[]
  tray: MapObjectRef[]
  warnings: MapWarning[]
  targets: string[]
  activeTarget: string | null
  unmappedDirs: string[]
}

export function project(
  model: AdventureModel,
  overrides: Record<string, Direction> = {},
): MapProjection {
  const graph = buildGraph(model, overrides)
  const warnings: MapWarning[] = []

  const nameFor = (id: number) =>
    model.symbols.find((s) => s.value === id && s.kinds.includes('location'))?.name ?? ''

  const nodes: MapNode[] = model.locations.map((loc) => ({
    id: loc.id,
    name: nameFor(loc.id),
    title:
      loc.text.length > TITLE_MAX
        ? `${loc.text.slice(0, TITLE_MAX - 1)}…`
        : loc.text,
    line: (loc.conRange ?? loc.textRange)?.start.line ?? 0,
    objects: graph.objects[loc.id] ?? [],
    stubs: [],
    active: loc.active,
  }))

  const byId = new Map(nodes.map((n) => [n.id, n]))

  for (const e of graph.edges) {
    if (e.dir === null || VECTORS[e.dir] !== null) continue
    if (e.from === null) continue
    byId.get(e.from)?.stubs.push({ dir: e.dir, to: e.to })
  }

  // --- warnings ---

  // A ghost edge (an exit row excluded by the active build target, or one
  // leading into a ghost location - see MapEdge.ghost) is excluded from
  // every connectivity warning below: it is not a real connection in this
  // build, so treating it as one would be exactly the false-positive this
  // project exists to avoid.
  const staticEdges = graph.edges.filter((e) => e.kind === 'static' && !e.ghost)

  for (const e of staticEdges) {
    if (e.to !== null && !byId.has(e.to)) {
      warnings.push({
        code: 'exit-to-unknown-location',
        message: `Exit ${e.dirWord} from ${e.from} leads to ${e.to}, which has no /CON or /LTX entry.`,
        at: e.from,
        line: e.line,
      })
      continue
    }
    if (e.to === null || e.from === null) continue

    const back = staticEdges.filter((o) => o.from === e.to && o.to === e.from)
    if (back.length === 0) {
      warnings.push({
        code: 'one-way-exit',
        message: `${e.from} exits ${e.dirWord} to ${e.to}, but ${e.to} has no exit back.`,
        at: e.from,
        line: e.line,
      })
      continue
    }
    if (e.dir !== null && !back.some((o) => o.dir === OPPOSITE[e.dir!])) {
      warnings.push({
        code: 'asymmetric-exit',
        message: `${e.from} exits ${e.dir} to ${e.to}, but the return exit is not ${OPPOSITE[e.dir]}.`,
        at: e.from,
        line: e.line,
      })
    }
  }

  for (const n of nodes) {
    if (!n.active) continue
    const has = graph.edges.some((e) => !e.ghost && (e.from === n.id || e.to === n.id))
    if (!has) {
      warnings.push({
        code: 'no-exits',
        message: `Location ${n.id} has no exits in either direction.`,
        at: n.id,
        line: n.line,
      })
    }
  }

  for (const u of graph.undrawable) {
    warnings.push({
      code: 'undrawable-movement',
      message: u.reason,
      at: u.at,
      line: u.line,
    })
  }

  for (const word of graph.unmappedDirs) {
    warnings.push({
      code: 'unmapped-direction',
      message: `"${word}" is used as a direction but is not in the direction lexicon. Assign it a compass direction to place it on the map.`,
      at: null,
      line: 0,
    })
  }

  return {
    nodes,
    edges: graph.edges,
    tray: graph.tray,
    warnings,
    targets: model.targets,
    activeTarget: model.activeTarget,
    unmappedDirs: graph.unmappedDirs,
  }
}
