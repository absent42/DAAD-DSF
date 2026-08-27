import { describe, it, expect } from 'vitest'
import { layout } from '../../../src/core/map/layout'
import type { MapEdge } from '../../../src/core/map/graph'

const edge = (from: number, to: number, dir: MapEdge['dir']): MapEdge => ({
  from, to, dir, dirWord: dir ?? '', kind: 'static',
  guard: '', confidence: 'certain', line: 0, ghost: false,
})

const run = (ids: number[], edges: MapEdge[], pinned = {}) =>
  layout({ ids, edges, pinned })

const at = (p: ReturnType<typeof run>, id: number) => p.find((x) => x.id === id)!

describe('layout', () => {
  it('places the root at the origin', () => {
    expect(at(run([0], []), 0)).toMatchObject({ x: 0, y: 0 })
  })

  it('places a north neighbour above the parent', () => {
    const p = run([0, 1], [edge(0, 1, 'N')])
    expect(at(p, 1)).toMatchObject({ x: 0, y: -1 })
  })

  it('places east, south and west correctly', () => {
    const p = run([0, 1, 2, 3], [edge(0, 1, 'E'), edge(0, 2, 'S'), edge(0, 3, 'W')])
    expect(at(p, 1)).toMatchObject({ x: 1, y: 0 })
    expect(at(p, 2)).toMatchObject({ x: 0, y: 1 })
    expect(at(p, 3)).toMatchObject({ x: -1, y: 0 })
  })

  it('places a diagonal neighbour', () => {
    const p = run([0, 1], [edge(0, 1, 'NE')])
    expect(at(p, 1)).toMatchObject({ x: 1, y: -1 })
  })

  it('gives every location a unique cell', () => {
    const p = run([0, 1, 2], [edge(0, 1, 'N'), edge(0, 2, 'N')])
    const cells = p.map((x) => `${x.x},${x.y}`)
    expect(new Set(cells).size).toBe(cells.length)
  })

  it('extends along the intended vector on collision and marks displacement', () => {
    const p = run([0, 1, 2], [edge(0, 1, 'N'), edge(0, 2, 'N')])
    expect(at(p, 1)).toMatchObject({ x: 0, y: -1, displaced: false })
    expect(at(p, 2)).toMatchObject({ x: 0, y: -2, displaced: true })
  })

  it('ignores UP and DOWN for placement, since they have no planar vector', () => {
    const p = run([0, 1], [edge(0, 1, 'UP')])
    // 1 is not reachable planarly, so it becomes its own component.
    expect(at(p, 1).component).not.toBe(at(p, 0).component)
  })

  it('lays out disconnected components in separate lanes below the first', () => {
    const p = run([0, 1, 2], [edge(0, 1, 'N')])
    expect(at(p, 2).component).toBe(1)
    expect(at(p, 2).y).toBeGreaterThan(Math.max(at(p, 0).y, at(p, 1).y))
  })

  it('honours a pinned position exactly', () => {
    const p = run([0, 1], [edge(0, 1, 'N')], { 1: { x: 7, y: 9 } })
    expect(at(p, 1)).toMatchObject({ x: 7, y: 9 })
  })

  it('does not place another location on top of a pinned one', () => {
    const p = run([0, 1, 2], [edge(0, 1, 'N'), edge(0, 2, 'E')], { 2: { x: 0, y: -1 } })
    expect(at(p, 1)).not.toMatchObject({ x: 0, y: -1 })
  })

  it('places a location added beside an already-pinned neighbour', () => {
    const p = run([0, 1], [edge(0, 1, 'E')], { 0: { x: 3, y: 3 } })
    expect(at(p, 1)).toMatchObject({ x: 4, y: 3 })
  })

  it('gives a pin and an unrelated disconnected node different components', () => {
    const p = run([0, 1], [], { 0: { x: 0, y: 0 } })
    expect(at(p, 1).component).not.toBe(at(p, 0).component)
    // Placed clear of the pin's lane, not just nudged to an adjacent cell.
    expect(at(p, 1).y).toBeGreaterThan(at(p, 0).y)
  })

  it('places a separate connected component below the pinned area', () => {
    const p = run([0, 1, 2], [edge(1, 2, 'N')], { 0: { x: 0, y: 5 } })
    expect(at(p, 0).component).toBe(0)
    expect(at(p, 1).component).not.toBe(at(p, 0).component)
    expect(at(p, 1).y).toBeGreaterThan(at(p, 0).y)
    expect(at(p, 2).y).toBeGreaterThan(at(p, 0).y)
  })

  it('is deterministic regardless of array order', () => {
    const edges = [edge(0, 1, 'N'), edge(1, 2, 'E'), edge(0, 3, 'S')]
    const forward = run([0, 1, 2, 3], edges)
    const shuffled = run([3, 2, 1, 0], [...edges].reverse())
    expect(shuffled).toEqual(forward)
  })

  it('roots at the highest-degree location when the first has no exits', () => {
    const p = run([9, 0, 1], [edge(0, 1, 'N'), edge(1, 0, 'S')])
    // 0 and 1 form the connected pair; 9 is isolated and lands in a later lane.
    expect(at(p, 9).component).toBeGreaterThan(0)
  })

  it('places every id exactly once', () => {
    const p = run([0, 1, 2, 3, 4], [edge(0, 1, 'N')])
    expect(p.map((x) => x.id).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4])
  })

  it('ignores a ghost edge for placement, so a cross-target exit cannot move a room in the active build', () => {
    const ghostEdge: MapEdge = { ...edge(0, 1, 'N'), ghost: true }
    const p = run([0, 1], [ghostEdge])
    // 1 is not planarly reachable through the ghost edge, so it becomes its
    // own component instead of landing north of 0.
    expect(at(p, 1).component).not.toBe(at(p, 0).component)
  })
})
