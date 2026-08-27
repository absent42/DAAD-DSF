import { describe, it, expect } from 'vitest'
import { CORE_VERSION } from '../../src/core/version'

describe('core', () => {
  it('exposes a version string', () => {
    expect(CORE_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })
})
