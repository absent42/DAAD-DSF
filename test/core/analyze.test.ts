import { describe, it, expect } from 'vitest'
import { analyze } from '../../src/core/analyze'

const SRC = [
  '#define lHall 3',
  '#define lRoom 1',
  '/VOC',
  'N 2 noun',
  'S 3 noun',
  '/LTX',
  '/1 "A red room."',
  '/3 "The hall."',
  '/CON',
  '/1',
  'N lHall',
  '/3',
  'S lRoom',
  '/OBJ',
  '/0 lRoom 1 _ Y  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ KEY _',
  '/PRO 0 ; main',
  '> _ _ AT lHall',
  '      GOTO lRoom',
].join('\n')

describe('analyze', () => {
  it('returns a JSON round-trippable model', () => {
    const m = analyze(SRC)
    expect(JSON.parse(JSON.stringify(m))).toEqual(m)
  })

  it('resolves symbolic connection destinations', () => {
    const m = analyze(SRC)
    expect(m.locations.find((l) => l.id === 1)!.exits[0]!.dest).toBe(3)
  })

  it('attaches location text to locations', () => {
    const m = analyze(SRC)
    expect(m.locations.find((l) => l.id === 3)!.text).toBe('The hall.')
  })

  it('resolves the object start location symbolically', () => {
    expect(analyze(SRC).objects[0]!.start).toBe(1)
  })

  it('infers symbol kinds', () => {
    const m = analyze(SRC)
    expect(m.symbols.find((s) => s.name === 'lHall')!.kinds).toEqual(['location'])
  })

  it('parses process tables', () => {
    const m = analyze(SRC)
    expect(m.processes[0]!.entries[0]!.condacts.map((c) => c.op)).toEqual(['AT', 'GOTO'])
  })

  it('reports the available build targets', () => {
    const m = analyze('#ifdef "next"\n#endif\n#ifdef "c64"\n#endif')
    expect(m.targets).toEqual(['next', 'c64'])
    // Not 'next': with no target given none is defined, which is the build
    // DRC produces by default and the one that ships.
    expect(m.activeTarget).toBeNull()
  })

  it('honours an explicitly selected target and ghosts the other branch', () => {
    const src = '/CON\n/20\n#ifdef "plus3"\n/21\n#endif'
    const plus3 = analyze(src, { target: 'plus3' })
    expect(plus3.locations.map((l) => [l.id, l.active])).toEqual([[20, true], [21, true]])
    const c64 = analyze(src, { target: 'c64' })
    expect(c64.locations.map((l) => [l.id, l.active])).toEqual([[20, true], [21, false]])
  })

  it('returns a model rather than throwing on malformed input', () => {
    expect(() => analyze('/CON\n/notanumber\n@@@@')).not.toThrow()
    expect(analyze('').locations).toEqual([])
  })

  it('collects problems from every parsing stage', () => {
    const m = analyze('/VOC\nBAD 255 noun\n#endif')
    const codes = m.problems.map((p) => p.code)
    expect(codes).toContain('voc-value-range')
    expect(codes).toContain('unbalanced-endif')
  })
})
