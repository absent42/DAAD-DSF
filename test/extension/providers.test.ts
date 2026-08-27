import { describe, it, expect, vi, beforeEach } from 'vitest'
import type * as vscodeTypes from 'vscode'

// A minimal vscode surface - just enough for refreshDiagnostics
// (registerProviders itself is not exercised here, but providers.ts
// registers every provider at module scope on import, so the mock needs
// stub registration functions too).
const configValues: Record<string, unknown> = {}

vi.mock('vscode', () => {
  class Position {
    constructor(
      public line: number,
      public character: number,
    ) {}
  }
  class Range {
    constructor(
      public startLine: number,
      public startChar: number,
      public endLine: number,
      public endChar: number,
    ) {}
  }
  class Diagnostic {
    code: unknown
    source: unknown
    constructor(
      public range: unknown,
      public message: string,
      public severity: unknown,
    ) {}
  }
  const noopRegister = () => ({ dispose: () => {} })

  return {
    Position,
    Range,
    Diagnostic,
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    SemanticTokensLegend: class {},
    languages: {
      createDiagnosticCollection: vi.fn(() => ({ set: vi.fn(), delete: vi.fn() })),
      registerHoverProvider: noopRegister,
      registerDefinitionProvider: noopRegister,
      registerReferenceProvider: noopRegister,
      registerDocumentSymbolProvider: noopRegister,
      registerDocumentSemanticTokensProvider: noopRegister,
    },
    workspace: {
      getConfiguration: (section: string) => ({
        get: (key: string, def?: unknown) => configValues[`${section}.${key}`] ?? def,
      }),
    },
  }
})

const { refreshDiagnostics } = await import('../../src/extension/providers')
const { DocumentStore } = await import('../../src/extension/documentStore')

// WINDOW takes a window number 0-7; DRC rejects anything outside that
// range, and window-out-of-range (a DRC_CODES member) reports it as a
// 'warning' by default.
const SRC = '/PRO 0\n> _ _ WINDOW 255'

function makeDoc(text: string): vscodeTypes.TextDocument {
  return {
    uri: { toString: () => 'file:///g/a.dsf' },
    languageId: 'daad-dsf',
    getText: () => text,
  } as unknown as vscodeTypes.TextDocument
}

describe('refreshDiagnostics: daad.diagnostics.drcSeverity', () => {
  beforeEach(() => {
    for (const key of Object.keys(configValues)) delete configValues[key]
  })

  it('leaves a parity finding at warning severity by default', async () => {
    const store = new DocumentStore()
    const collection = { set: vi.fn(), delete: vi.fn() } as unknown as vscodeTypes.DiagnosticCollection
    await refreshDiagnostics(store, collection, makeDoc(SRC))

    const items = (collection.set as ReturnType<typeof vi.fn>).mock.calls[0]![1] as vscodeTypes.Diagnostic[]
    const found = items.find((d) => d.code === 'window-out-of-range')
    expect(found?.severity).toBe(1) // DiagnosticSeverity.Warning
  })

  it('raises a parity finding to error when drcSeverity is set to error', async () => {
    configValues['daad.diagnostics.drcSeverity'] = 'error'
    const store = new DocumentStore()
    const collection = { set: vi.fn(), delete: vi.fn() } as unknown as vscodeTypes.DiagnosticCollection
    await refreshDiagnostics(store, collection, makeDoc(SRC))

    const items = (collection.set as ReturnType<typeof vi.fn>).mock.calls[0]![1] as vscodeTypes.Diagnostic[]
    const found = items.find((d) => d.code === 'window-out-of-range')
    expect(found?.severity).toBe(0) // DiagnosticSeverity.Error
  })

  it('still respects its own per-code toggle when raised to error', async () => {
    configValues['daad.diagnostics.drcSeverity'] = 'error'
    configValues['daad.diagnostics.window-out-of-range'] = false
    const store = new DocumentStore()
    const collection = { set: vi.fn(), delete: vi.fn() } as unknown as vscodeTypes.DiagnosticCollection
    await refreshDiagnostics(store, collection, makeDoc(SRC))

    const items = (collection.set as ReturnType<typeof vi.fn>).mock.calls[0]![1] as vscodeTypes.Diagnostic[]
    expect(items.find((d) => d.code === 'window-out-of-range')).toBeUndefined()
  })
})
