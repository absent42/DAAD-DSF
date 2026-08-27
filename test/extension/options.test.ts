import { describe, it, expect, vi } from 'vitest'

// options.ts imports vscode for resolveOptions; targetFrom itself touches
// nothing from it, but the module still has to load.
vi.mock('vscode', () => ({
  workspace: { getConfiguration: () => ({ get: () => undefined }) },
}))

import { targetFrom } from '../../src/extension/options'


describe('targetFrom: an explicit "no target" survives the setting', () => {
  // The sidecar distinguishes unchosen (undefined) from the reader having
  // chosen the default build (null). Collapsing the two with ?? let the
  // daad.buildTarget setting override an explicit choice of "(none)".
  it('uses the setting when the sidecar holds no choice', () => {
    expect(targetFrom(undefined, 'plus3')).toBe('plus3')
  })

  it('falls back to null when neither is set', () => {
    expect(targetFrom(undefined, undefined)).toBeNull()
  })

  it('keeps an explicit no-target choice even when the setting names one', () => {
    expect(targetFrom(null, 'plus3')).toBeNull()
  })

  it('prefers the sidecar target over the setting', () => {
    expect(targetFrom('c64', 'plus3')).toBe('c64')
  })
})
