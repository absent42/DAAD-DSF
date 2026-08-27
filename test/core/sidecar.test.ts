import { describe, it, expect } from 'vitest'
import {
  emptySidecar, parseSidecar, serialiseSidecar, sidecarPathFor,
} from '../../src/core/sidecar'

describe('sidecarPathFor', () => {
  it('appends the sidecar suffix to the source name', () => {
    expect(sidecarPathFor('/games/test.DSF')).toBe('/games/test.DSF.daadmap.json')
  })

  it('handles a windows path', () => {
    expect(sidecarPathFor('d:\\games\\test.dsf')).toBe('d:\\games\\test.dsf.daadmap.json')
  })
})

describe('round trip', () => {
  it('preserves positions, directions and target', () => {
    const s = emptySidecar()
    s.buildTarget = 'plus3'
    s.directions['TREPO'] = 'UP'
    s.positions['3'] = { x: 2, y: -1, name: 'lHall' }
    expect(parseSidecar(serialiseSidecar(s))).toEqual(s)
  })

  it('writes readable indented json', () => {
    expect(serialiseSidecar(emptySidecar())).toContain('\n')
  })
})

describe('defensive parsing', () => {
  it('returns an empty sidecar for malformed json', () => {
    expect(parseSidecar('{not json')).toEqual(emptySidecar())
  })

  it('returns an empty sidecar for an unknown version', () => {
    expect(parseSidecar('{"version":99}')).toEqual(emptySidecar())
  })

  it('drops a position entry with non-numeric coordinates', () => {
    const s = parseSidecar('{"version":1,"positions":{"3":{"x":"a","y":1}}}')
    expect(s.positions).toEqual({})
  })

  it('drops a direction override that is not a valid direction', () => {
    const s = parseSidecar('{"version":1,"directions":{"X":"SIDEWAYS"}}')
    expect(s.directions).toEqual({})
  })

  it('keeps valid entries alongside dropped ones', () => {
    const json = '{"version":1,"directions":{"X":"SIDEWAYS","TREPO":"UP"}}'
    expect(parseSidecar(json).directions).toEqual({ TREPO: 'UP' })
  })

  it('rejects __proto__ in positions and preserves prototype', () => {
    const s = parseSidecar('{"version":1,"positions":{"__proto__":{"x":1,"y":2}}}')
    expect(Object.keys(s.positions)).not.toContain('__proto__')
    expect(Object.getPrototypeOf(s.positions)).toBe(Object.prototype)
  })

  it('rejects __proto__ in directions completely, not just as lowercase', () => {
    // Without the isSafeKey guard, __proto__ uppercases to __PROTO__ and stores harmlessly
    // but violates the "drop only invalid" invariant. The guard ensures it is dropped entirely.
    const s = parseSidecar('{"version":1,"directions":{"__proto__":"UP"}}')
    expect(Object.keys(s.directions)).toEqual([])
  })

  it('rejects constructor and prototype keys in positions', () => {
    const json = '{"version":1,"positions":{"constructor":{"x":1,"y":2},"prototype":{"x":3,"y":4}}}'
    const s = parseSidecar(json)
    expect(Object.keys(s.positions)).toEqual([])
  })

  it('rejects constructor and prototype keys in directions', () => {
    const json = '{"version":1,"directions":{"constructor":"UP","prototype":"DOWN"}}'
    const s = parseSidecar(json)
    expect(Object.keys(s.directions)).toEqual([])
  })

  it('rejects arrays in directions', () => {
    const s = parseSidecar('{"version":1,"directions":["UP","DOWN"]}')
    expect(s.directions).toEqual({})
  })

  it('rejects arrays in positions', () => {
    const s = parseSidecar('{"version":1,"positions":[{"x":1,"y":2}]}')
    expect(s.positions).toEqual({})
  })

  it('rejects non-finite x coordinate', () => {
    const s = parseSidecar('{"version":1,"positions":{"1":{"x":1e400,"y":2}}}')
    expect(s.positions).toEqual({})
  })

  it('rejects non-finite y coordinate', () => {
    const s = parseSidecar('{"version":1,"positions":{"1":{"x":1,"y":-1e400}}}')
    expect(s.positions).toEqual({})
  })

  it('rejects null coordinates', () => {
    // NaN is unreachable through JSON.parse (it cannot be expressed in JSON).
    // This test verifies that null is rejected by Number.isFinite.
    const s = parseSidecar('{"version":1,"positions":{"1":{"x":null,"y":2}}}')
    expect(s.positions).toEqual({})
  })

  it('serialiseSidecar normalizes direction keys to uppercase in output', () => {
    // Without key normalisation in serialiseSidecar, the JSON would contain lowercase keys.
    // parseSidecar uppercases on parse, so a round-trip test would pass regardless.
    // This test inspects the serialized text directly to verify the fix.
    const s = emptySidecar()
    s.directions['trepo'] = 'UP'
    const serialized = serialiseSidecar(s)
    const parsed = JSON.parse(serialized)
    expect(parsed.directions).toEqual({ TREPO: 'UP' })
  })

  it('full round-trip with mixed-case direction keys normalizes to uppercase', () => {
    const s = emptySidecar()
    s.directions['trepo'] = 'UP'
    expect(parseSidecar(serialiseSidecar(s)).directions).toEqual({ TREPO: 'UP' })
  })
})
