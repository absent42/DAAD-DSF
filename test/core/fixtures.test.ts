import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { analyze } from '../../src/core/analyze'
import { decodeWindows1252 } from '../../src/core/text'

const DIR = 'test/fixtures'
const load = (name: string) =>
  decodeWindows1252(new Uint8Array(readFileSync(join(DIR, name))))

describe('fixture: midline-header.dsf', () => {
  const m = analyze(load('midline-header.dsf'))

  it('finds the /PRO section appended to an /OBJ row', () => {
    expect(m.processes.map((p) => p.id)).toEqual([0])
  })

  it('still parses both object rows', () => {
    expect(m.objects.map((o) => o.noun)).toEqual(['TORCH', 'ZAPAT'])
  })

  it('parses the process entry that follows', () => {
    expect(m.processes[0]!.entries[0]!.condacts.map((c) => c.op)).toEqual(['AT', 'GOTO'])
  })
})

describe('fixture: decompiled-obj.sce', () => {
  const m = analyze(load('decompiled-obj.sce'))

  it('reads two-numeric-column rows', () => {
    expect(m.objects[0]).toMatchObject({ start: 'NOTCREATED', weight: 12, noun: 'LINTE' })
    expect(m.objects[1]).toMatchObject({ start: 28, weight: 28, noun: 'BOTEL' })
  })
})

describe('fixture: spanish-dirs.sce', () => {
  const m = analyze(load('spanish-dirs.sce'))

  it('resolves every direction word against the vocabulary', () => {
    const exits = m.locations.flatMap((l) => l.exits)
    expect(exits.length).toBeGreaterThan(0)
    expect(exits.every((e) => e.dirId !== null)).toBe(true)
  })

  it('accepts a direction defined as a verb as readily as a noun', () => {
    const subo = m.locations.flatMap((l) => l.exits).find((e) => e.dirWord === 'SUBO')
    expect(subo!.dirId).toBe(9)
  })
})

describe('fixture: ifdef-location.dsf', () => {
  it('includes location 21 as active for plus3', () => {
    const m = analyze(load('ifdef-location.dsf'), { target: 'plus3' })
    expect(m.locations.map((l) => [l.id, l.active])).toEqual([[20, true], [21, true]])
  })

  it('keeps location 21 as a single ghost for c64', () => {
    const m = analyze(load('ifdef-location.dsf'), { target: 'c64' })
    expect(m.locations.filter((l) => l.id === 21)).toHaveLength(1)
    expect(m.locations.find((l) => l.id === 21)!.active).toBe(false)
  })

  it('offers both targets for selection', () => {
    expect(analyze(load('ifdef-location.dsf')).targets).toEqual(['plus3', 'esxdos'])
  })
})

describe('fixture: tok-section.sce', () => {
  const m = analyze(load('tok-section.sce'))

  it('does not create locations from token table content', () => {
    const ids = m.locations.map((l) => l.id)
    expect(ids).toEqual([0, 1])
    expect(ids).not.toContain(9)
  })
})

describe('fixture: tricky-text.dsf', () => {
  const m = analyze(load('tricky-text.dsf'))

  it('does not truncate a description at an embedded semicolon', () => {
    expect(m.locations.find((l) => l.id === 0)!.text).toBe('You wait; nothing happens.')
  })

  it('does not treat a section name inside prose as a header', () => {
    expect(m.locations.find((l) => l.id === 1)!.text).toContain('50/CON')
  })

  it('preserves escape sequences and empty descriptions', () => {
    expect(m.locations.find((l) => l.id === 3)!.text).toBe('Line one#nLine two')
    expect(m.locations.find((l) => l.id === 2)!.text).toBe('')
  })
})

describe('fixture: entry-formats.dsf', () => {
  const m = analyze(load('entry-formats.dsf'))

  it('parses the marker-prefixed entry with its inline condact', () => {
    const e = m.processes.find((p) => p.id === 12)!.entries[0]!
    expect(e.verb).toBe('W')
    expect(e.condacts.map((c) => c.op)).toEqual(['AT', 'NOTZERO', 'GOTO', 'RESTART'])
  })

  it('parses the lone-marker entry', () => {
    const e = m.processes.find((p) => p.id === 13)!.entries[0]!
    expect(e.verb).toBe('HELP')
    expect(e.condacts.map((c) => c.op)).toEqual(['PROCESS', 'WINDOW'])
  })
})

describe('every fixture', () => {
  const names = readdirSync(DIR).filter((f) => /\.(dsf|sce)$/i.test(f))

  it('has at least seven fixtures', () => {
    expect(names.length).toBeGreaterThanOrEqual(7)
  })

  for (const name of names) {
    it(`${name} produces a JSON round-trippable model without throwing`, () => {
      const m = analyze(load(name))
      expect(JSON.parse(JSON.stringify(m))).toEqual(m)
    })
  }
})
