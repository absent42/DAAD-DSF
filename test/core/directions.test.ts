import { describe, it, expect } from 'vitest'
import {
  resolveDirection, VECTORS, OPPOSITE,
} from '../../src/core/directions'

describe('resolveDirection', () => {
  it('resolves English forms', () => {
    expect(resolveDirection('N')).toBe('N')
    expect(resolveDirection('NORTH')).toBe('N')
    expect(resolveDirection('SE')).toBe('SE')
    expect(resolveDirection('UP')).toBe('UP')
    expect(resolveDirection('DOWN')).toBe('DOWN')
  })

  it('resolves Spanish forms', () => {
    expect(resolveDirection('NORTE')).toBe('N')
    expect(resolveDirection('SUR')).toBe('S')
    expect(resolveDirection('ESTE')).toBe('E')
    expect(resolveDirection('OESTE')).toBe('W')
  })

  it('resolves the five-character truncations the compiler produces', () => {
    expect(resolveDirection('NORES')).toBe('NE')
    expect(resolveDirection('NOROE')).toBe('NW')
    expect(resolveDirection('SURES')).toBe('SE')
    expect(resolveDirection('SUROE')).toBe('SW')
  })

  it('resolves Spanish vertical and in/out forms', () => {
    expect(resolveDirection('SUBO')).toBe('UP')
    expect(resolveDirection('BAJO')).toBe('DOWN')
    expect(resolveDirection('ENTRO')).toBe('IN')
    expect(resolveDirection('SALIR')).toBe('OUT')
  })

  it('resolves German forms', () => {
    expect(resolveDirection('NORD')).toBe('N')
    expect(resolveDirection('OST')).toBe('E')
    expect(resolveDirection('WEST')).toBe('W')
  })

  it('is case insensitive', () => {
    expect(resolveDirection('norte')).toBe('N')
    expect(resolveDirection('w')).toBe('W')
  })

  it('returns undefined for an unknown word', () => {
    expect(resolveDirection('TREPO')).toBeUndefined()
  })

  it('honours an override, including one that shadows the lexicon', () => {
    expect(resolveDirection('TREPO', { TREPO: 'UP' })).toBe('UP')
    expect(resolveDirection('NORTE', { NORTE: 'S' })).toBe('S')
  })

  it('resolves an override keyed in lowercase', () => {
    expect(resolveDirection('TREPO', { trepo: 'UP' })).toBe('UP')
    expect(resolveDirection('norte', { norte: 'S' })).toBe('S')
  })

  it('resolves an override keyed in mixed case', () => {
    expect(resolveDirection('TREPO', { TrEpO: 'UP' })).toBe('UP')
    expect(resolveDirection('norte', { NoRtE: 'S' })).toBe('S')
  })

  it('returns undefined for unknown word even with unrelated override present', () => {
    expect(resolveDirection('UNKNOWN', { OTHER: 'N' })).toBeUndefined()
  })
})

describe('VECTORS', () => {
  it('gives the eight planar directions a vector with north as negative y', () => {
    expect(VECTORS.N).toEqual({ dx: 0, dy: -1 })
    expect(VECTORS.E).toEqual({ dx: 1, dy: 0 })
    expect(VECTORS.SE).toEqual({ dx: 1, dy: 1 })
  })

  it('gives vertical and in/out no planar vector', () => {
    expect(VECTORS.UP).toBeNull()
    expect(VECTORS.DOWN).toBeNull()
    expect(VECTORS.IN).toBeNull()
    expect(VECTORS.OUT).toBeNull()
  })
})

describe('OPPOSITE', () => {
  it('pairs every direction with its inverse', () => {
    for (const [dir, opp] of Object.entries(OPPOSITE)) {
      expect(OPPOSITE[opp as keyof typeof OPPOSITE]).toBe(dir)
    }
  })
})
