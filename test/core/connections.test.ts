import { describe, it, expect } from 'vitest'
import { parseCon } from '../../src/core/connections'
import { parseVoc } from '../../src/core/voc'
import { scanSections } from '../../src/core/sections'

const sections = (src: string) =>
  scanSections(src.split('\n').map((text, line) => ({ text, line })))

const VOC = '/VOC\nN 2 noun\nS 3 noun\nW 5 noun\nNORTE 13 noun\n'

function run(src: string, symbols: Record<string, number> = {}) {
  const s = sections(VOC + src)
  const { words } = parseVoc(s, null)
  return parseCon(s, words, (n) => symbols[n] ?? null)
}

describe('parseCon', () => {
  it('creates a location for every entry, including exitless ones', () => {
    const locs = run('/CON\n/0\n/1\nN 0')
    expect(locs.map((l) => l.id)).toEqual([0, 1])
    expect(locs[0]!.exits).toEqual([])
  })

  it('resolves a numeric destination', () => {
    const locs = run('/CON\n/0\nN 1')
    expect(locs[0]!.exits[0]).toMatchObject({ dirWord: 'N', dirId: 2, dest: 1 })
  })

  it('resolves a symbolic destination through the callback', () => {
    const locs = run('/CON\n/0\nN lHall', { lHall: 3 })
    expect(locs[0]!.exits[0]!.dest).toBe(3)
  })

  it('leaves an unresolvable destination null but keeps the raw text', () => {
    const locs = run('/CON\n/0\nN lMissing')
    expect(locs[0]!.exits[0]).toMatchObject({ dest: null, destRaw: 'lMissing' })
  })

  it('resolves a direction word case-insensitively', () => {
    const locs = run('/CON\n/0\nw 1')
    expect(locs[0]!.exits[0]!.dirId).toBe(5)
  })

  it('resolves a Spanish direction word', () => {
    const locs = run('/CON\n/0\nNORTE 4')
    expect(locs[0]!.exits[0]!.dirId).toBe(13)
  })

  it('leaves dirId null for a direction word absent from the vocabulary', () => {
    const locs = run('/CON\n/0\nZZZZZ 1')
    expect(locs[0]!.exits[0]!.dirId).toBeNull()
  })

  it('creates a ghost location from an entry line excluded by the target', () => {
    const s = sections(VOC + '/CON\n/0')
    const { words } = parseVoc(s, null)
    const ghost = {
      section: 'CON' as const, procId: null, text: '/21', raw: '/21',
      line: 9, isHeader: false, active: false,
    }
    const locs = parseCon([...s, ghost], words, () => null)
    expect(locs.find((l) => l.id === 21)).toMatchObject({ active: false })
  })

  it('merges a duplicate entry id, letting an active branch win', () => {
    const s = sections(VOC + '/CON\n/0')
    const { words } = parseVoc(s, null)
    const mk = (active: boolean) => ({
      section: 'CON' as const, procId: null, text: '/21', raw: '/21',
      line: 9, isHeader: false, active,
    })
    const locs = parseCon([...s, mk(false), mk(true)], words, () => null)
    expect(locs.filter((l) => l.id === 21)).toHaveLength(1)
    expect(locs.find((l) => l.id === 21)!.active).toBe(true)
  })

  it('marks an exit row excluded by the build target inactive rather than dropping it', () => {
    const s = sections(VOC + '/CON\n/0')
    const { words } = parseVoc(s, null)
    const inactiveExit = {
      section: 'CON' as const, procId: null, text: 'N 21', raw: 'N 21',
      line: 9, isHeader: false, active: false,
    }
    const locs = parseCon([...s, inactiveExit], words, () => null)
    expect(locs[0]!.exits).toHaveLength(1)
    expect(locs[0]!.exits[0]).toMatchObject({ dirWord: 'N', dest: 21, active: false })
  })

  it('marks an active exit row active', () => {
    const locs = run('/CON\n/0\nN 1')
    expect(locs[0]!.exits[0]!.active).toBe(true)
  })

  it('resets the current location on a second /CON header, so a stray exit row cannot attach to a stale location', () => {
    const s = sections(VOC + '/CON\n/0\nN 1')
    const { words } = parseVoc(s, null)
    const second = [
      { section: 'CON' as const, procId: null, text: '/CON', raw: '/CON', line: 10, isHeader: true, active: true },
      { section: 'CON' as const, procId: null, text: 'S 2', raw: 'S 2', line: 11, isHeader: false, active: true },
      { section: 'CON' as const, procId: null, text: '/5', raw: '/5', line: 12, isHeader: false, active: true },
    ]
    const locs = parseCon([...s, ...second], words, () => null)
    // The stray "S 2" row between the second header and the next /N entry
    // must not attach to location 0, the last location before the header.
    expect(locs[0]!.exits).toHaveLength(1)
    expect(locs.find((l) => l.id === 5)!.exits).toEqual([])
  })
})

describe('parseCon: column ranges', () => {
  // run() prepends the 5-line VOC block, so the exit row ends up on line 7,
  // not line 2 as it would if src were parsed on its own.
  const src = ['/CON', '/2', 'S       lRedRoom', 'D       lHall'].join('\n')

  it('records the direction word column', () => {
    const exit = run(src)[0]!.exits[0]!
    expect(exit.dirRange).toEqual({
      start: { line: 7, character: 0 }, end: { line: 7, character: 1 },
    })
  })

  it('records the destination column', () => {
    const exit = run(src)[0]!.exits[0]!
    expect(exit.destRange).toEqual({
      start: { line: 7, character: 8 }, end: { line: 7, character: 16 },
    })
  })

  it('records ranges for a numeric destination', () => {
    // The 1989-1992 SCE corpus uses numbers here, not symbols.
    const numeric = ['/CON', '/0', 'NORTH   5'].join('\n')
    const exit = run(numeric)[0]!.exits[0]!
    expect(exit.destRaw).toBe('5')
    expect(exit.destRange).toEqual({
      start: { line: 7, character: 8 }, end: { line: 7, character: 9 },
    })
  })
})
