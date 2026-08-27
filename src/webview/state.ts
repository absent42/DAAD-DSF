import type { MapProjection } from '../core/map/project'
import type { Placement } from '../core/map/layout'
import { layout } from '../core/map/layout'

type PinRecord = Record<string, { x: number; y: number; name: string }>

/**
 * Positions are owned by the view, not recomputed on every parse. Each
 * projection is diffed against the previous one: surviving locations keep
 * their coordinates, new ones are placed, removed ones disappear. A full
 * relayout is an explicit user action.
 */
export class ViewState {
  private pins: PinRecord
  private placements = new Map<number, Placement>()
  private current: MapProjection | null = null
  private pending: MapProjection | null = null
  private frozen = false

  constructor(pins: PinRecord = {}) {
    this.pins = { ...pins }
  }

  applyProjection(p: MapProjection): void {
    if (this.frozen) {
      this.pending = p
      return
    }
    this.current = p
    this.recompute(false)
  }

  private recompute(full: boolean): void {
    if (this.current === null) return
    const ids = this.current.nodes.map((n) => n.id)

    // Everything already placed acts as a pin, so nothing shifts under the
    // author while they are editing. A full relayout keeps only real pins.
    const effective: Record<number, { x: number; y: number }> = {}
    for (const [key, value] of Object.entries(this.pins)) {
      effective[Number(key)] = { x: value.x, y: value.y }
    }
    if (!full) {
      for (const [id, p] of this.placements) {
        if (ids.includes(id) && effective[id] === undefined) {
          effective[id] = { x: p.x, y: p.y }
        }
      }
    }

    const next = layout({ ids, edges: this.current.edges, pinned: effective })
    this.placements = new Map(next.map((p) => [p.id, p]))
  }

  positions(): Placement[] {
    return [...this.placements.values()].map((p) => ({ ...p }))
  }

  nodes() {
    return this.current?.nodes ?? []
  }

  projection(): MapProjection | null {
    return this.current
  }

  pin(id: number, x: number, y: number): void {
    const name = this.current?.nodes.find((n) => n.id === id)?.name ?? ''
    this.pins[String(id)] = { x, y, name }
    const existing = this.placements.get(id)
    if (existing !== undefined) this.placements.set(id, { ...existing, x, y })
  }

  unpin(id: number): void {
    delete this.pins[String(id)]
  }

  relayout(): void {
    this.recompute(true)
  }

  setFrozen(frozen: boolean): void {
    this.frozen = frozen
    if (!frozen && this.pending !== null) {
      const p = this.pending
      this.pending = null
      this.applyProjection(p)
    }
  }

  isStale(): boolean {
    return this.pending !== null
  }

  pinnedRecord(): PinRecord {
    const out: PinRecord = {}
    for (const [key, value] of Object.entries(this.pins)) {
      out[key] = { ...value }
    }
    return out
  }
}
