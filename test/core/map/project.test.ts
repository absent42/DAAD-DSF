import { describe, it, expect } from 'vitest'
import { analyze } from '../../../src/core/analyze'
import { project } from '../../../src/core/map/project'

const p = (src: string, target: string | null = null) => project(analyze(src, { target }))
const VOC = '/VOC\nN 2 noun\nS 3 noun\nUP 10 noun\n'

describe('nodes', () => {
  it('creates a node per location carrying its title', () => {
    const m = p(`${VOC}/LTX\n/0 "A red room."\n/CON\n/0`)
    expect(m.nodes[0]).toMatchObject({ id: 0, title: 'A red room.' })
  })

  it('uses the symbolic name where a #define resolves to that location', () => {
    // lHall must be referenced somewhere, or its kind stays 'constant' and
    // nameFor deliberately declines to label the node.
    const m = p(`${VOC}#define lHall 0\n/CON\n/0\nN lHall`)
    expect(m.nodes[0]!.name).toBe('lHall')
  })

  it('falls back to an empty name when no symbol matches', () => {
    expect(p(`${VOC}/CON\n/0`).nodes[0]!.name).toBe('')
  })

  it('truncates a long title to keep the projection small', () => {
    const long = 'x'.repeat(400)
    const m = p(`${VOC}/LTX\n/0 "${long}"\n/CON\n/0`)
    expect(m.nodes[0]!.title.length).toBeLessThanOrEqual(120)
  })

  it('records UP and DOWN as stubs rather than planar edges', () => {
    const m = p(`${VOC}/CON\n/0\nUP 1\n/1`)
    expect(m.nodes[0]!.stubs).toEqual([{ dir: 'UP', to: 1 }])
    expect(m.edges.some((e) => e.dir === 'UP')).toBe(true)
  })

  it('carries a ghost location from another build target as inactive', () => {
    const m = p('/CON\n/20\n#ifdef "a"\n#endif\n#ifdef "b"\n/21\n#endif')
    expect(m.nodes.find((n) => n.id === 21)!.active).toBe(false)
  })
})

describe('warnings', () => {
  const codes = (src: string) => p(src).warnings.map((w) => w.code)

  it('warns on an exit whose destination has no entry', () => {
    expect(codes(`${VOC}/CON\n/0\nN 99`)).toContain('exit-to-unknown-location')
  })

  it('warns when the reciprocal exit is missing', () => {
    expect(codes(`${VOC}/CON\n/0\nN 1\n/1`)).toContain('one-way-exit')
  })

  it('warns when the return exit is not the opposite direction', () => {
    expect(codes(`${VOC}/CON\n/0\nN 1\n/1\nN 0`)).toContain('asymmetric-exit')
  })

  it('stays quiet on a correct reciprocal pair', () => {
    const c = codes(`${VOC}/CON\n/0\nN 1\n/1\nS 0`)
    expect(c).not.toContain('one-way-exit')
    expect(c).not.toContain('asymmetric-exit')
  })

  it('warns about a location with no exits', () => {
    expect(codes(`${VOC}/CON\n/0\nN 1\n/1\nS 0\n/2`)).toContain('no-exits')
  })

  it('warns about movement the map cannot draw', () => {
    const src = `${VOC}#define f 1\n/PRO 5\n> N _ AT 0\n      GOTO @f`
    expect(codes(src)).toContain('undrawable-movement')
  })

  it('warns about a direction word the lexicon does not know', () => {
    expect(codes('/VOC\nTREPO 9 verb\n/CON\n/0\nTREPO 1\n/1')).toContain('unmapped-direction')
  })

  it('does not warn about a ghost location from another build target', () => {
    const src = `${VOC}/CON\n/0\nN 1\n/1\nS 0\n#ifdef "a"\n#endif\n#ifdef "b"\n/9\n#endif`
    expect(codes(src)).not.toContain('no-exits')
  })

  it('does not warn one-way-exit or asymmetric-exit for an exit row excluded by the active build target', () => {
    // N 21 is a two-way corridor on plus3 (21 exits back S 20), but that
    // return exit is only visible when reading the plus3 branch; on c64 the
    // whole corridor (both exit rows) is inactive.
    const src = [
      VOC, '/CON', '/20', '#ifdef "plus3"', 'N 21', '#endif',
      '/21', '#ifdef "plus3"', 'S 20', '#endif',
    ].join('\n')
    const c = p(src, 'c64').warnings.map((w) => w.code)
    expect(c).not.toContain('one-way-exit')
    expect(c).not.toContain('asymmetric-exit')
  })

  it('does not warn one-way-exit for an active exit into a ghost location', () => {
    const src = [
      VOC, '/CON', '/0', 'N 1', '#ifdef "a"', '#endif', '#ifdef "b"', '/1', '#endif',
    ].join('\n')
    expect(p(src, 'a').warnings.map((w) => w.code)).not.toContain('one-way-exit')
  })

  it('excludes a ghost edge from the map-layer edges the map draws, so it is present but distinguishable', () => {
    const src = [
      VOC, '/CON', '/20', '#ifdef "plus3"', 'N 21', '#endif', '/21',
    ].join('\n')
    const m = p(src, 'c64')
    const edge = m.edges.find((e) => e.from === 20 && e.dir === 'N')
    expect(edge).toMatchObject({ to: 21, ghost: true })
  })
})

describe('size and shape', () => {
  it('is JSON round-trippable', () => {
    const m = p(`${VOC}/CON\n/0\nN 1\n/1\nS 0`)
    expect(JSON.parse(JSON.stringify(m))).toEqual(m)
  })

  it('carries no condact source ranges or symbol table', () => {
    const m = p(`${VOC}#define lHall 0\n/CON\n/0`) as unknown as Record<string, unknown>
    expect(m['symbols']).toBeUndefined()
    expect(m['processes']).toBeUndefined()
  })

  it('reports the available build targets', () => {
    const m = p('#ifdef "next"\n#endif\n#ifdef "c64"\n#endif')
    expect(m.targets).toEqual(['next', 'c64'])
  })
})

describe('projection size', () => {
  // Synthesise a 100-location adventure shaped like a real one rather than
  // a worst case: every location carries a sentence or two of /LTX prose
  // (prose is most of what makes a real model large), and most process
  // entries use a real movement verb so they resolve to conditional edges -
  // a reference adventure measured during design has 72 GOTOs of which 51
  // are conditional, so this fixture uses that same 51/21 split between
  // movement-verb (conditional) and wildcard-verb (ambient) entries.
  const LOC_COUNT = 100
  const DIRS = ['N', 'S', 'E', 'W']
  const desc = (i: number) =>
    `You are standing in room ${i}, a small stone chamber with a flickering ` +
    'torch on the wall and a faint draft coming from somewhere further in.'

  const buildSrc = () => {
    const lines = ['/VOC', 'N 2 noun', 'S 3 noun', 'E 4 noun', 'W 5 noun', '/LTX']
    for (let i = 0; i < LOC_COUNT; i++) lines.push(`/${i} "${desc(i)}"`)

    lines.push('/CON')
    for (let i = 0; i < LOC_COUNT; i++) {
      lines.push(`/${i}`)
      if (i > 0) lines.push(`S ${i - 1}`)
      if (i < LOC_COUNT - 1) lines.push(`N ${i + 1}`)
    }

    lines.push('/PRO 0')
    for (let j = 0; j < 51; j++) {
      const verb = DIRS[j % DIRS.length]
      lines.push(`> ${verb} _ AT ${j % LOC_COUNT}`, `      GOTO ${(j + 1) % LOC_COUNT}`)
    }
    for (let j = 0; j < 21; j++) {
      const at = (j + 51) % LOC_COUNT
      lines.push(`> _ _ AT ${at}`, `      GOTO ${(at + 1) % LOC_COUNT}`)
    }
    return lines.join('\n')
  }

  const model = analyze(buildSrc())
  const proj = project(model)

  it('stays under a measured, realistic byte budget', () => {
    const modelBytes = JSON.stringify(model).length
    const projBytes = JSON.stringify(proj).length

    // Measured for this fixture: modelBytes 86830, projBytes 48772 (ratio
    // 0.56). The threshold below gives about a third more headroom than
    // that observed ratio, so it catches a real regression (e.g. a model
    // internal leaking back into the projection) without being brittle to
    // small prose or edge-count changes in the fixture.
    expect(proj.nodes.length).toBe(LOC_COUNT)
    expect(projBytes).toBeLessThan(modelBytes * 0.75)
  })

  it('carries no model internals, regardless of adventure size', () => {
    const raw = proj as unknown as Record<string, unknown>
    expect(raw['symbols']).toBeUndefined()
    expect(raw['processes']).toBeUndefined()
    // MapEdge/MapWarning/MapNode all carry a plain "line" number rather
    // than a condact's {start, end} Range, so no serialised object should
    // ever contain a "range" key.
    expect(JSON.stringify(proj)).not.toContain('"range"')
  })
})
