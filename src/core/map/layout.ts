import type { MapEdge } from './graph'
import { VECTORS } from '../directions'

export interface Placement {
  id: number
  x: number
  y: number
  /** True when the intended cell was taken and placement had to extend. */
  displaced: boolean
  component: number
}

export interface LayoutInput {
  ids: number[]
  edges: MapEdge[]
  pinned: Record<number, { x: number; y: number }>
}

const key = (x: number, y: number) => `${x},${y}`

export function layout(input: LayoutInput): Placement[] {
  const ids = [...input.ids].sort((a, b) => a - b)
  const placements = new Map<number, Placement>()
  const occupied = new Map<string, number>()

  // Pinned positions are authoritative and claimed before anything else.
  for (const [raw, at] of Object.entries(input.pinned)) {
    const id = Number(raw)
    if (!ids.includes(id)) continue
    placements.set(id, { id, x: at.x, y: at.y, displaced: false, component: 0 })
    occupied.set(key(at.x, at.y), id)
  }

  // Only planar edges drive placement. UP, DOWN, IN and OUT render as stubs.
  // A ghost edge (a cross-target /CON exit, see MapEdge.ghost) is excluded
  // too, so a connection that only exists on another build target cannot
  // move a room around in the active build.
  const planar = input.edges.filter(
    (e) =>
      e.from !== null && e.to !== null && e.dir !== null && VECTORS[e.dir] !== null && !e.ghost,
  )

  const adjacency = new Map<number, MapEdge[]>()
  for (const e of planar) {
    const list = adjacency.get(e.from!) ?? []
    list.push(e)
    adjacency.set(e.from!, list)
  }

  const degree = (id: number) => adjacency.get(id)?.length ?? 0

  const claim = (x: number, y: number, dx: number, dy: number, id: number) => {
    let cx = x
    let cy = y
    let displaced = false
    // Extend along the intended vector so the edge still points the right way.
    while (occupied.has(key(cx, cy))) {
      cx += dx
      cy += dy
      displaced = true
      if (Math.abs(cx) > 4096 || Math.abs(cy) > 4096) break
    }
    occupied.set(key(cx, cy), id)
    return { x: cx, y: cy, displaced }
  }

  const walk = (queue: number[], component: number) => {
    while (queue.length > 0) {
      const from = queue.shift()!
      const base = placements.get(from)!
      const outgoing = [...(adjacency.get(from) ?? [])].sort(
        (a, b) => (a.to! - b.to!) || a.line - b.line,
      )
      for (const e of outgoing) {
        const to = e.to!
        if (placements.has(to)) continue
        if (!ids.includes(to)) continue
        const v = VECTORS[e.dir!]!
        const spot = claim(base.x + v.dx, base.y + v.dy, v.dx, v.dy, to)
        placements.set(to, { id: to, ...spot, component })
        queue.push(to)
      }
    }
  }

  // Pinned and pre-placed locations expand first, so a location added to
  // the source later lands beside its neighbour rather than in a new lane.
  walk([...placements.keys()], 0)

  // The pinned/pre-placed set above always uses component 0, so a fresh
  // component discovered below must start numbering past that to stay
  // distinct - unless nothing was pinned, in which case 0 is free.
  let component = placements.size > 0 ? 1 : 0
  let laneBottom = 0
  for (const p of placements.values()) laneBottom = Math.max(laneBottom, p.y)

  const remaining = () => ids.filter((id) => !placements.has(id))

  while (remaining().length > 0) {
    const pool = remaining()
    const root = [...pool].sort((a, b) => degree(b) - degree(a) || a - b)[0]!

    // The lane offset comes from what is actually already placed - including
    // any pins - not from whether the counter happens to read zero.
    const originY = placements.size > 0 ? laneBottom + 2 : 0
    const spot = claim(0, originY, 0, 1, root)
    placements.set(root, { id: root, ...spot, component })

    walk([root], component)

    for (const p of placements.values()) {
      if (p.component === component) laneBottom = Math.max(laneBottom, p.y)
    }
    component++
  }

  return ids.map((id) => placements.get(id)!)
}
