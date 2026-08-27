import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { DIAGNOSTIC_CODES } from '../../src/core/diagnostics'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const props = pkg.contributes.configuration.properties as Record<string, unknown>

// DIAGNOSTIC_CODES is a flat list with no severity metadata attached. These
// are the codes that are emitted ONLY at 'error' severity, verified against
// src/core/diagnostics.ts, src/core/obj.ts, src/core/voc.ts and
// src/core/preprocess.ts. An error deliberately bypasses the per-rule
// settings filter (see refreshDiagnostics in src/extension/providers.ts),
// so these do not get a settings toggle. Everything else in DIAGNOSTIC_CODES
// is emitted at 'warning' severity at least some of the time and needs one -
// including 'obj-columns', which is emitted at both severities (too few
// columns is an error DRC rejects; too many leading columns is a warning),
// 'asymmetric-exit', which DIAGNOSTIC_CODES lists but which is only ever
// emitted by the map layer (src/core/map/project.ts), not by
// collectDiagnostics itself, and 'undefined-symbol', which is downgraded
// from 'error' to 'warning' for a file containing a #include (see
// collectDiagnostics), so it needs a toggle too even though it is an error
// in the common case.
const ERROR_ONLY_CODES = [
  'unknown-condact', 'condact-arity', 'cyclic-define',
  'voc-value-range', 'voc-duplicate', 'voc-bad-type',
  'unbalanced-endif', 'unbalanced-else', 'unclosed-ifdef',
]

const warningCodes = DIAGNOSTIC_CODES.filter((c) => !ERROR_ONLY_CODES.includes(c))

// src/core/map/project.ts emits its own MapWarning codes, filtered by the
// same daad.diagnostics.* namespace (see the filter in
// src/extension/mapPanel.ts). Some of its codes overlap with
// DIAGNOSTIC_CODES ('exit-to-unknown-location', 'one-way-exit',
// 'asymmetric-exit'); others ('no-exits', 'undrawable-movement',
// 'unmapped-direction') are map-only and are not, and never should be,
// members of DIAGNOSTIC_CODES - that list belongs to core and carries its
// own meaning. Rather than hand-freezing that map-only set here, scan the
// actual emission site for every `code: '...'` literal it produces, so a
// future warning added to the map layer is picked up automatically.
const projectSource = readFileSync('src/core/map/project.ts', 'utf8')
const mapWarningCodes = [...projectSource.matchAll(/code:\s*'([^']+)'/g)].map((m) => m[1]!)

const allWarningCodes = [...new Set([...warningCodes, ...mapWarningCodes])]

describe('settings', () => {
  it('declares the documented settings', () => {
    for (const key of [
      'daad.buildTarget',
      'daad.language',
      'daad.map.updateMode',
      'daad.map.showPotentialObjects',
      'daad.map.ghostInactiveTargets',
    ]) {
      expect(props[key], `${key} is missing`).toBeDefined()
    }
  })

  it('offers the three documented update modes', () => {
    const mode = props['daad.map.updateMode'] as { enum: string[]; default: string }
    expect(mode.enum).toEqual(['live', 'onSave', 'manual'])
    expect(mode.default).toBe('live')
  })

  it('declares a toggle for every warning-tier diagnostic code', () => {
    expect(allWarningCodes.length).toBeGreaterThan(0)
    for (const code of allWarningCodes) {
      expect(props[`daad.diagnostics.${code}`], `${code} has no toggle`).toBeDefined()
    }
  })

  it('covers the map-only warning codes emitted by the map layer', () => {
    // Guards against the scan above silently finding nothing, which would
    // make the previous test vacuous for map-only codes.
    expect(mapWarningCodes).toEqual(
      expect.arrayContaining(['no-exits', 'undrawable-movement', 'unmapped-direction']),
    )
  })

  it('does not declare a toggle for error-only diagnostic codes', () => {
    for (const code of ERROR_ONLY_CODES) {
      expect(props[`daad.diagnostics.${code}`], `${code} should not have a toggle`).toBeUndefined()
    }
  })

  // deprecated-condact and xpicture-target mirror DRC checks that only run
  // under the compiler's -replace-xcondacts flag (off by default in DRC
  // itself - see USintactic.pas and UConstants.pas). A default DRC compile
  // accepts XSAVE/XLOAD/XBEEP and an unguarded XPICTURE, so warning about
  // them out of the box would be a false positive against the default
  // toolchain; both toggles default to off here for that reason.
  //
  // duplicate-process is different: it is not gated behind any compiler
  // flag and fires in a default compile - it is DRC's one Warning rather
  // than a fatal error. It still defaults to off because splitting one
  // process table across two /PRO headers is a legitimate authoring
  // technique DRC explicitly supports by concatenating the entries, so
  // warning about it by default would flag intentional structure.
  const OFF_BY_DEFAULT_CODES = [
    'daad.diagnostics.deprecated-condact',
    'daad.diagnostics.xpicture-target',
    'daad.diagnostics.duplicate-process',
  ]

  it('defaults every diagnostic toggle to enabled, except the ones DRC itself gates behind a compiler flag', () => {
    for (const [key, value] of Object.entries(props)) {
      if (!key.startsWith('daad.diagnostics.')) continue
      // drcSeverity is not a per-code boolean toggle - it is the string
      // enum governing display severity for DRC_CODES - so it is exempt
      // from this boolean-default check. It has its own tests below.
      if (key === 'daad.diagnostics.drcSeverity') continue
      const expected = OFF_BY_DEFAULT_CODES.includes(key) ? false : true
      expect((value as { default: boolean }).default, key).toBe(expected)
    }
  })

  // A default DRC compile does not run -replace-xcondacts, so it accepts
  // XSAVE/XLOAD/XBEEP and an unguarded XPICTURE - see USintactic.pas
  // (both checks live inside `if (replace_xcondacts)`) and UConstants.pas
  // (`replace_xcondacts := false`). Pinned separately from the loop above
  // so a future edit that deletes OFF_BY_DEFAULT_CODES cannot silently
  // re-enable these by default without a test noticing.
  it('defaults deprecated-condact and xpicture-target to off, since a default DRC compile accepts both', () => {
    for (const key of OFF_BY_DEFAULT_CODES) {
      expect((props[key] as { default: boolean }).default, key).toBe(false)
    }
  })

  it('every setting has a description', () => {
    for (const [key, value] of Object.entries(props)) {
      expect((value as { description?: string }).description, `${key} lacks a description`)
        .toBeTruthy()
    }
  })
})

describe('daad.diagnostics.drcSeverity', () => {
  it('is declared with warning as the default', () => {
    const prop = props['daad.diagnostics.drcSeverity'] as { enum: string[]; default: string }
    expect(prop.enum).toEqual(['warning', 'error'])
    expect(prop.default).toBe('warning')
  })

  // Codes in ERROR_ONLY_CODES are deliberately excluded - see 'does not
  // declare a toggle for error-only diagnostic codes' above. DIAGNOSTIC_CODES
  // itself has no severity metadata, so warningCodes (defined above) is the
  // list this check needs.
  it('declares a toggle for every diagnostic code that is not error-only', () => {
    const missing = warningCodes.filter(
      (c) => props[`daad.diagnostics.${c}`] === undefined,
    )
    expect(missing).toEqual([])
  })
})
