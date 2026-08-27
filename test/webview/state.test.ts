import { describe, it, expect } from 'vitest'
import { ViewState } from '../../src/webview/state'
import type { MapProjection } from '../../src/core/map/project'
import type { MapEdge } from '../../src/core/map/graph'

const edge = (from: number, to: number, dir: MapEdge['dir']): MapEdge => ({
  from, to, dir, dirWord: String(dir), kind: 'static',
  guard: '', confidence: 'certain', line: 0, ghost: false,
})

const proj = (ids: number[], edges: MapEdge[] = []): MapProjection => ({
  nodes: ids.map((id) => ({
    id, name: `l${id}`, title: '', line: 0, objects: [], stubs: [], active: true,
  })),
  edges, tray: [], warnings: [], targets: [], activeTarget: null, unmappedDirs: [],
})

const at = (s: ViewState, id: number) => s.positions().find((p) => p.id === id)!

describe('ViewState', () => {
  it('lays out on the first projection', () => {
    const s = new ViewState()
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    expect(at(s, 1)).toMatchObject({ x: 0, y: -1 })
  })

  it('keeps existing positions when the projection changes', () => {
    const s = new ViewState()
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    const before = at(s, 1)
    // A third location appears; 0 and 1 must not move.
    s.applyProjection(proj([0, 1, 2], [edge(0, 1, 'N'), edge(0, 2, 'E')]))
    expect(at(s, 1)).toMatchObject({ x: before.x, y: before.y })
  })

  it('places a newly added location without disturbing the rest', () => {
    const s = new ViewState()
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    s.applyProjection(proj([0, 1, 2], [edge(0, 1, 'N'), edge(0, 2, 'E')]))
    expect(at(s, 2)).toBeDefined()
    expect(s.positions().length).toBe(3)
  })

  it('drops a removed location', () => {
    const s = new ViewState()
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    s.applyProjection(proj([0]))
    expect(s.positions().map((p) => p.id)).toEqual([0])
  })

  it('honours a manual pin across projections', () => {
    const s = new ViewState()
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    s.pin(1, 5, 5)
    s.applyProjection(proj([0, 1, 2], [edge(0, 1, 'N'), edge(0, 2, 'E')]))
    expect(at(s, 1)).toMatchObject({ x: 5, y: 5 })
  })

  it('recomputes everything on an explicit relayout but keeps pins', () => {
    const s = new ViewState()
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    s.pin(1, 5, 5)
    s.relayout()
    expect(at(s, 1)).toMatchObject({ x: 5, y: 5 })
  })

  it('ignores projections while frozen and reports staleness', () => {
    const s = new ViewState()
    s.applyProjection(proj([0]))
    s.setFrozen(true)
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    expect(s.positions().length).toBe(1)
    expect(s.isStale()).toBe(true)
  })

  it('applies the pending projection when unfrozen', () => {
    const s = new ViewState()
    s.applyProjection(proj([0]))
    s.setFrozen(true)
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    s.setFrozen(false)
    expect(s.positions().length).toBe(2)
    expect(s.isStale()).toBe(false)
  })

  it('exports pins in sidecar shape, carrying the symbolic name', () => {
    const s = new ViewState()
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    s.pin(1, 5, 5)
    expect(s.pinnedRecord()).toEqual({ '1': { x: 5, y: 5, name: 'l1' } })
  })

  it('accepts pins restored from a sidecar before the first projection', () => {
    const s = new ViewState({ '1': { x: 9, y: 9, name: 'l1' } })
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    expect(at(s, 1)).toMatchObject({ x: 9, y: 9 })
  })

  // The next three tests use a fixture where a fresh layout genuinely
  // disagrees with the frozen incremental one: the edge from 0 to 1 flips
  // from N to S between projections, so a from-scratch computation would
  // place node 1 south of node 0 instead of north.

  it('keeps the old coordinate under an incremental update even though the new edge direction would place node 1 elsewhere', () => {
    const s = new ViewState()
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    s.applyProjection(proj([0, 1], [edge(0, 1, 'S')]))
    expect(at(s, 1)).toMatchObject({ x: 0, y: -1 })
  })

  it('recomputes an unpinned node relative to a fresh pin on relayout, not the stale frozen position', () => {
    const s = new ViewState()
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    s.applyProjection(proj([0, 1], [edge(0, 1, 'S')]))
    // Node 1 is still frozen at (0, -1) here (see the test above). Pinning
    // node 0 elsewhere, then relaying out, can only produce (7, 8) for node
    // 1 by recomputing from the new pin and the S edge - not by folding the
    // stale (0, -1) placement, which a broken relayout would instead keep.
    s.pin(0, 7, 7)
    s.relayout()
    expect(at(s, 1)).toMatchObject({ x: 7, y: 8 })
  })

  it('genuinely moves an unpinned node on relayout, catching a no-op relayout directly', () => {
    const s = new ViewState()
    s.applyProjection(proj([0, 1], [edge(0, 1, 'N')]))
    s.applyProjection(proj([0, 1], [edge(0, 1, 'S')]))
    const before = at(s, 1)
    s.relayout()
    const after = at(s, 1)
    expect(after).not.toEqual(before)
  })
})
