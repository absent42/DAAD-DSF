import { describe, it, expect } from 'vitest'
import { emptyModel } from '../../src/core/model'

describe('emptyModel', () => {
  it('returns a model with all collections empty', () => {
    const m = emptyModel()
    expect(m.locations).toEqual([])
    expect(m.objects).toEqual([])
    expect(m.vocabulary).toEqual([])
    expect(m.symbols).toEqual([])
    expect(m.processes).toEqual([])
    expect(m.problems).toEqual([])
    expect(m.targets).toEqual([])
    expect(m.activeTarget).toBeNull()
  })

  it('is JSON round-trippable, carrying no Map, Set, or class instance', () => {
    const m = emptyModel()
    expect(JSON.parse(JSON.stringify(m))).toEqual(m)
  })
})
