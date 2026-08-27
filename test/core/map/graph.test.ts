import { describe, it, expect } from 'vitest'
import { analyze } from '../../../src/core/analyze'
import { buildGraph } from '../../../src/core/map/graph'

const graph = (src: string) => buildGraph(analyze(src))

const BASE = ['/VOC', 'N 2 noun', 'S 3 noun', 'W 5 noun'].join('\n')

describe('static edges', () => {
  const g = graph(`${BASE}\n/CON\n/0\nN 1\n/1\nS 0`)

  it('creates one edge per /CON exit', () => {
    expect(g.edges.filter((e) => e.kind === 'static').length).toBe(2)
  })

  it('resolves the compass direction', () => {
    expect(g.edges[0]).toMatchObject({ from: 0, to: 1, dir: 'N', confidence: 'certain' })
  })

  it('records a direction word the lexicon does not know', () => {
    const g2 = graph('/VOC\nTREPO 9 verb\n/CON\n/0\nTREPO 1\n/1')
    expect(g2.unmappedDirs).toContain('TREPO')
    expect(g2.edges[0]!.dir).toBeNull()
  })
})

describe('conditional edges', () => {
  const src = [
    BASE,
    '#define lHall 3',
    '#define lStreet 7',
    '#define fSolidDoor 10',
    '/CON',
    '/3',
    '/7',
    '/PRO 12',
    '> W     _       AT      lHall',
    '                NOTZERO fSolidDoor',
    '                GOTO    lStreet',
    '                RESTART',
  ].join('\n')
  const g = graph(src)

  it('extracts a verb + AT + GOTO entry as a conditional edge', () => {
    const e = g.edges.find((x) => x.kind === 'conditional')
    expect(e).toMatchObject({ from: 3, to: 7, dir: 'W', kind: 'conditional' })
  })

  it('carries the remaining conditions as guard text', () => {
    const e = g.edges.find((x) => x.kind === 'conditional')!
    expect(e.guard).toContain('NOTZERO')
  })

  it('reports the source line of the GOTO', () => {
    const e = g.edges.find((x) => x.kind === 'conditional')!
    expect(src.split('\n')[e.line]).toContain('GOTO')
  })
})

describe('guard text', () => {
  it('excludes action condacts, keeping only the real precondition', () => {
    const src = [
      BASE,
      '#define lHall 3',
      '#define lStreet 7',
      '#define fSolidDoor 10',
      '/CON',
      '/3',
      '/7',
      '/PRO 12',
      '> W     _       AT      lHall',
      '                NOTZERO fSolidDoor',
      '                GOTO    lStreet',
      '                RESTART',
    ].join('\n')
    const e = graph(src).edges.find((x) => x.kind === 'conditional')!
    expect(e.guard).toBe('NOTZERO fSolidDoor')
    expect(e.guard).not.toContain('RESTART')
  })

  it('names neither GOTO when an entry has two of them', () => {
    const src = [
      BASE,
      '#define lHall 3',
      '#define lA 7',
      '#define lB 9',
      '#define fFlag 10',
      '/CON',
      '/3',
      '/7',
      '/9',
      '/PRO 12',
      '> W     _       AT      lHall',
      '                NOTZERO fFlag',
      '                GOTO    lA',
      '                GOTO    lB',
    ].join('\n')
    const conditionalEdges = graph(src).edges.filter((x) => x.kind === 'conditional')
    expect(conditionalEdges.length).toBe(2)
    for (const e of conditionalEdges) {
      expect(e.guard).not.toContain('GOTO')
      expect(e.guard).toBe('NOTZERO fFlag')
    }
  })

  it('retains a range condition alongside AT as a genuine precondition', () => {
    const src = [
      BASE,
      '#define lHall 3',
      '#define lStreet 7',
      '#define lForbidden 9',
      '/CON',
      '/3',
      '/7',
      '/9',
      '/PRO 12',
      '> W     _       AT      lHall',
      '                NOTAT   lForbidden',
      '                GOTO    lStreet',
    ].join('\n')
    const e = graph(src).edges.find((x) => x.kind === 'conditional')!
    expect(e.guard).toContain('NOTAT')
  })

  it('yields an empty guard when the entry has no real preconditions', () => {
    const src = [
      BASE,
      '#define lHall 3',
      '#define lStreet 7',
      '/CON',
      '/3',
      '/7',
      '/PRO 12',
      '> W     _       AT      lHall',
      '                GOTO    lStreet',
      '                RESTART',
    ].join('\n')
    const e = graph(src).edges.find((x) => x.kind === 'conditional')!
    expect(e.guard).toBe('')
  })

  it('drops an unrecognised condact from the guard without throwing', () => {
    const src = [
      BASE,
      '#define lHall 3',
      '#define lStreet 7',
      '/CON',
      '/3',
      '/7',
      '/PRO 12',
      '> W     _       AT      lHall',
      '                ZORKMID 5',
      '                GOTO    lStreet',
    ].join('\n')
    expect(() => graph(src)).not.toThrow()
    const e = graph(src).edges.find((x) => x.kind === 'conditional')!
    expect(e.guard).not.toContain('ZORKMID')
  })
})

describe('ambient edges', () => {
  it('treats a GOTO with no AT as ambient', () => {
    const src = `${BASE}\n#define lHall 3\n/CON\n/3\n/PRO 5\n> W _ GOTO lHall`
    const e = graph(src).edges.find((x) => x.kind === 'ambient')
    expect(e).toMatchObject({ from: null, to: 3 })
  })

  it('treats a GOTO with a wildcard verb as ambient rather than conditional', () => {
    const src = `${BASE}\n#define lHall 3\n/CON\n/3\n/PRO 5\n> _ _ AT 1\n      GOTO lHall`
    expect(graph(src).edges.some((x) => x.kind === 'ambient')).toBe(true)
  })
})

describe('undrawable movement', () => {
  it('records an indirected GOTO instead of guessing a target', () => {
    const src = `${BASE}\n#define fWhere 20\n/PRO 5\n> W _ AT 1\n      GOTO @fWhere`
    const g = graph(src)
    expect(g.edges.some((e) => e.kind === 'conditional')).toBe(false)
    expect(g.undrawable[0]!.reason).toContain('indirection')
  })

  it('records a range condition rather than inventing a single source', () => {
    const src = `${BASE}\n#define lHall 3\n/PRO 5\n> W _ ATGT 1\n      GOTO lHall`
    expect(graph(src).undrawable[0]!.reason).toContain('ATGT')
  })

  it('records an undrawable entry for a GOTO whose plain-symbol target does not resolve, instead of a null-endpoint edge', () => {
    const src = `${BASE}\n/PRO 5\n> W _ AT 1\n      GOTO lNowhere`
    const g = graph(src)
    expect(g.edges.some((e) => e.kind === 'conditional' || e.kind === 'ambient')).toBe(false)
    expect(g.undrawable).toHaveLength(1)
    expect(g.undrawable[0]!.reason).toContain('lNowhere')
  })

  it('records an undrawable entry for an AT whose target does not resolve, instead of a from:null edge', () => {
    const src = `${BASE}\n#define lHall 3\n/PRO 5\n> W _ AT lNowhere\n      GOTO lHall`
    const g = graph(src)
    expect(g.edges.some((e) => e.kind === 'conditional')).toBe(false)
    expect(g.undrawable).toHaveLength(1)
    expect(g.undrawable[0]!.reason).toContain('lNowhere')
  })

  it('does not crash and records only one undrawable entry when both AT and GOTO fail to resolve', () => {
    const src = `${BASE}\n/PRO 5\n> W _ AT lMissingFrom\n      GOTO lMissingTo`
    expect(() => graph(src)).not.toThrow()
    const g = graph(src)
    expect(g.edges).toHaveLength(0)
    expect(g.undrawable).toHaveLength(1)
  })
})

describe('ghost edges from /CON exits excluded by the build target', () => {
  // The exit row itself is guarded: N 21 only exists on plus3.
  const guardedExit = [
    BASE, '/CON', '/20', '#ifdef "plus3"', 'N 21', '#endif', '/21',
  ].join('\n')

  it('marks an exit row excluded by the active target as a ghost edge, not a dropped one', () => {
    const g = buildGraph(analyze(guardedExit, { target: 'c64' }))
    const edge = g.edges.find((e) => e.from === 20 && e.dir === 'N')
    // Retained, not dropped: this is the whole point of the fix.
    expect(edge).toMatchObject({ to: 21, ghost: true })
  })

  it('does not mark the edge a ghost on the target where the exit row is active', () => {
    const g = buildGraph(analyze(guardedExit, { target: 'plus3' }))
    const edge = g.edges.find((e) => e.from === 20 && e.dir === 'N')!
    expect(edge.ghost).toBe(false)
  })

  // The exit row itself is unconditional; only the destination location is
  // exclusive to one target. This is the "exit pointing into a ghost
  // location" case the finding says the fix must subsume.
  const ghostDestination = [
    BASE, '/CON', '/20', 'N 21', '#ifdef "a"', '#endif', '#ifdef "b"', '/21', '#endif',
  ].join('\n')

  it('marks an edge into a ghost location as a ghost edge, even though the exit row itself is active', () => {
    const g = buildGraph(analyze(ghostDestination, { target: 'a' }))
    const edge = g.edges.find((e) => e.from === 20 && e.dir === 'N')!
    expect(edge.ghost).toBe(true)
  })

  it('does not mark the edge a ghost on the target where the destination is active too', () => {
    const g = buildGraph(analyze(ghostDestination, { target: 'b' }))
    const edge = g.edges.find((e) => e.from === 20 && e.dir === 'N')!
    expect(edge.ghost).toBe(false)
  })
})

describe('objects', () => {
  const OBJROW = '_ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _'

  it('places an object at its starting location', () => {
    const src = `/OTX\n/0 "a key"\n/CON\n/5\n/OBJ\n/0 5 1 ${OBJROW} KEY _`
    const g = graph(src)
    expect(g.objects[5]![0]).toMatchObject({ id: 0, noun: 'KEY', potential: false })
  })

  it('puts a NOTCREATED object with no placement into the tray', () => {
    const src = `/OBJ\n/0 252 1 ${OBJROW} KEY _`
    expect(graph(src).tray.map((o) => o.noun)).toEqual(['KEY'])
  })

  it('harvests a potential placement from a PLACE condact', () => {
    const src = [
      '#define oKey 0', '#define lVault 9',
      '/CON', '/9',
      `/OBJ`, `/0 252 1 ${OBJROW} KEY _`,
      '/PRO 5', '> _ _ PLACE oKey lVault',
    ].join('\n')
    const g = graph(src)
    expect(g.objects[9]![0]).toMatchObject({ id: 0, potential: true })
  })

  it('removes an object from the tray once a potential placement exists', () => {
    const src = [
      '#define oKey 0', '#define lVault 9',
      '/CON', '/9',
      `/OBJ`, `/0 252 1 ${OBJROW} KEY _`,
      '/PRO 5', '> _ _ PLACE oKey lVault',
    ].join('\n')
    expect(graph(src).tray).toEqual([])
  })

  it('harvests both sides of a SWAP at the other object\'s starting location', () => {
    // Distinct, non-NOTCREATED starts (4 and 6) so a static /OBJ placement
    // can never coincide with, and masquerade as, the harvested one: AAA's
    // static home is 4, so its harvested appearance at 6 is only explained
    // by the SWAP; likewise BBB's static home is 6, so its harvested
    // appearance at 4 is only explained by the SWAP.
    const src = [
      '#define oA 0', '#define oB 1',
      '/CON', '/4', '/6',
      `/OBJ`, `/0 4 1 ${OBJROW} AAA _`, `/1 6 1 ${OBJROW} BBB _`,
      '/PRO 5', '> _ _ SWAP oA oB',
    ].join('\n')
    const g = graph(src)
    expect(g.objects[6]).toContainEqual(
      expect.objectContaining({ id: 0, noun: 'AAA', potential: true }),
    )
    expect(g.objects[4]).toContainEqual(
      expect.objectContaining({ id: 1, noun: 'BBB', potential: true }),
    )
  })
})
