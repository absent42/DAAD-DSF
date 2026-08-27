import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type * as vscodeTypes from 'vscode'

// activate.ts (Important 6) must apply daad.buildTarget/daad.language to
// every open document independent of whether its map panel has ever been
// opened, and must refresh everything when a daad.* setting changes. This
// needs a broader vscode surface than mapPanel.test.ts's mock (workspace
// document-lifecycle events, onDidChangeConfiguration, textDocuments, and
// the languages.* provider registrations providers.ts makes at module load
// time), so it gets its own, file-scoped vi.mock('vscode', ...).

function makeEmitter<T>() {
  const listeners: Array<(arg: T) => void> = []
  const event = (cb: (arg: T) => void) => {
    listeners.push(cb)
    return { dispose: () => {} }
  }
  const fire = (arg: T) => {
    for (const l of listeners) l(arg)
  }
  return { event, fire }
}

const emitters = {
  change: makeEmitter<{ document: unknown }>(),
  save: makeEmitter<unknown>(),
  open: makeEmitter<unknown>(),
  close: makeEmitter<unknown>(),
  configuration: makeEmitter<{ affectsConfiguration: (s: string) => boolean }>(),
}

const textDocuments: unknown[] = []
const configValues: Record<string, unknown> = {
  'daad.buildTarget': null,
  'daad.language': null,
  'daad.map.updateMode': 'live',
  'workbench.colorTheme': 'Test Theme',
}
const files = new Map<string, Uint8Array>()

// Backs context.globalState for the colour commands' enabled-state record
// (Item 2). This is extension storage, distinct from configValues (the
// user's settings) - apply writes the prior enabled value here, remove
// reads it back, never touching the user's settings file with it.
const globalStateValues: Record<string, unknown> = {}

// Captures every vscode.commands.registerCommand call by name, so the
// colour-command tests below (Findings 2-5) can invoke
// daad.applyRecommendedColours / daad.removeRecommendedColours directly,
// the same way a user triggering them from the command palette would.
const registeredCommands = new Map<string, (...args: unknown[]) => unknown>()

// Mutable so tests can flip between the light and dark palette the same
// way isLight() reads vscode.window.activeColorTheme.kind live.
const activeColorTheme = { kind: 2 } // ColorThemeKind.Dark

vi.mock('vscode', () => {
  class Position {
    constructor(
      public line: number,
      public character: number,
    ) {}
  }
  class Range {
    start: unknown
    end: unknown
    constructor(a: unknown, b: unknown, c?: unknown, d?: unknown) {
      if (c !== undefined) {
        this.start = { line: a, character: b }
        this.end = { line: c, character: d }
      } else {
        this.start = a
        this.end = b
      }
    }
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
  class SemanticTokensLegend {
    constructor(
      public tokenTypes: string[],
      public tokenModifiers: string[],
    ) {}
  }
  class SemanticTokensBuilder {
    push(): void {}
    build(): unknown {
      return {}
    }
  }

  const noopRegister = () => ({ dispose: () => {} })

  return {
    Uri: {
      file: (p: string) => ({ fsPath: p, toString: () => p }),
      joinPath: (base: { fsPath: string }, ...parts: string[]) => {
        const fsPath = [base.fsPath, ...parts].join('/')
        return { fsPath, toString: () => fsPath }
      },
    },
    Position,
    Range,
    Diagnostic,
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    SemanticTokensLegend,
    SemanticTokensBuilder,
    ViewColumn: { One: 1, Beside: 2 },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrastDark: 3, HighContrastLight: 4 },
    ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
    window: {
      createWebviewPanel: vi.fn(),
      showTextDocument: vi.fn(),
      showInformationMessage: vi.fn(),
      activeTextEditor: undefined,
      get activeColorTheme() {
        return activeColorTheme
      },
    },
    commands: {
      registerCommand: vi.fn((name: string, cb: (...args: unknown[]) => unknown) => {
        registeredCommands.set(name, cb)
        return { dispose: () => {} }
      }),
    },
    languages: {
      createDiagnosticCollection: vi.fn(() => ({
        set: vi.fn(),
        delete: vi.fn(),
      })),
      registerHoverProvider: noopRegister,
      registerDefinitionProvider: noopRegister,
      registerReferenceProvider: noopRegister,
      registerDocumentSymbolProvider: noopRegister,
      registerDocumentSemanticTokensProvider: noopRegister,
    },
    workspace: {
      get textDocuments() {
        return textDocuments
      },
      // activate.ts calls getConfiguration('daad.map'), getConfiguration('workbench')
      // and - for the colour commands - getConfiguration() with no section at
      // all, then .get/.update a fully-qualified key such as
      // 'editor.tokenColorCustomizations' directly. Section is folded into
      // the key up front so both forms share one lookup table, and update()
      // writes back into configValues so a test can apply, then remove, and
      // assert on the same store the remove command reads.
      getConfiguration: (section?: string) => ({
        get: (key: string, def?: unknown) => {
          const full = section ? `${section}.${key}` : key
          return configValues[full] ?? def
        },
        update: async (key: string, value: unknown) => {
          const full = section ? `${section}.${key}` : key
          configValues[full] = value
        },
      }),
      onDidChangeTextDocument: emitters.change.event,
      onDidSaveTextDocument: emitters.save.event,
      onDidOpenTextDocument: emitters.open.event,
      onDidCloseTextDocument: emitters.close.event,
      onDidChangeConfiguration: emitters.configuration.event,
      fs: {
        readFile: async (uri: { fsPath: string }) => {
          const data = files.get(uri.fsPath)
          if (data === undefined) throw new Error('ENOENT')
          return data
        },
        writeFile: async (uri: { fsPath: string }, data: Uint8Array) => {
          files.set(uri.fsPath, data)
        },
      },
    },
  }
})

const { activate } = await import('../../src/extension/activate')
const { DocumentStore } = await import('../../src/extension/documentStore')
const vscode = await import('vscode')

// vscode.window.showInformationMessage is overloaded (MessageItem variants
// included) purely for its real callers' benefit; that overload set makes
// `vi.mocked(vscode.window.showInformationMessage).mockResolvedValue('Apply')`
// fail to typecheck against the generic-MessageItem overload TS infers.
// The mock returned by the vi.mock factory above is a plain vi.fn() at
// runtime regardless, so it is cast to a simple callable shape once here
// rather than fighting the overloads at every call site below.
const showInformationMessage = vscode.window.showInformationMessage as unknown as (
  ...args: unknown[]
) => Promise<string | undefined>

const SRC = '/VOC\nN 2 noun\n/CON\n/0\nN 1\n/1'

function makeDoc(fsPath: string, text = SRC): vscodeTypes.TextDocument {
  return {
    uri: { fsPath, toString: () => `file://${fsPath}` },
    languageId: 'daad-dsf',
    getText: () => text,
  } as unknown as vscodeTypes.TextDocument
}

function makeContext(): vscodeTypes.ExtensionContext {
  return {
    subscriptions: [],
    globalState: {
      get: (key: string, def?: unknown) => globalStateValues[key] ?? def,
      update: async (key: string, value: unknown) => {
        globalStateValues[key] = value
      },
    },
  } as unknown as vscodeTypes.ExtensionContext
}

describe('activate: daad.* configuration applies without opening the map', () => {
  beforeEach(() => {
    files.clear()
    textDocuments.length = 0
    configValues['daad.buildTarget'] = null
    configValues['daad.language'] = null
    configValues['daad.map.updateMode'] = 'live'
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('applies daad.buildTarget/daad.language to a document on open, with no map ever shown', async () => {
    const setOptions = vi.spyOn(DocumentStore.prototype, 'setOptions')
    configValues['daad.buildTarget'] = 'plus3'
    const doc = makeDoc('/g/a.dsf')
    textDocuments.push(doc)

    activate(makeContext())
    await vi.advanceTimersByTimeAsync(400)

    expect(setOptions).toHaveBeenCalledWith(doc.uri.toString(), {
      target: 'plus3',
      language: null,
    })
  })

  it('re-applies configuration and refreshes every open document when a daad.* setting changes', async () => {
    const setOptions = vi.spyOn(DocumentStore.prototype, 'setOptions')
    const doc = makeDoc('/g/b.dsf')
    textDocuments.push(doc)

    activate(makeContext())
    await vi.advanceTimersByTimeAsync(400)
    setOptions.mockClear()

    configValues['daad.buildTarget'] = 'c64'
    emitters.configuration.fire({ affectsConfiguration: (s) => s === 'daad' })
    await vi.advanceTimersByTimeAsync(400)

    expect(setOptions).toHaveBeenCalledWith(doc.uri.toString(), {
      target: 'c64',
      language: null,
    })
  })

  it('ignores a configuration change outside the daad namespace', async () => {
    const setOptions = vi.spyOn(DocumentStore.prototype, 'setOptions')
    const doc = makeDoc('/g/c.dsf')
    textDocuments.push(doc)

    activate(makeContext())
    await vi.advanceTimersByTimeAsync(400)
    setOptions.mockClear()

    emitters.configuration.fire({ affectsConfiguration: (s) => s === 'editor' })
    await vi.advanceTimersByTimeAsync(400)

    expect(setOptions).not.toHaveBeenCalled()
  })

  it('lets a per-file sidecar buildTarget override the global configuration, the same as MapPanel would', async () => {
    const setOptions = vi.spyOn(DocumentStore.prototype, 'setOptions')
    configValues['daad.buildTarget'] = 'plus3'
    files.set(
      '/g/d.dsf.daadmap.json',
      new TextEncoder().encode(
        JSON.stringify({ version: 1, buildTarget: 'c64', directions: {}, positions: {} }),
      ),
    )
    const doc = makeDoc('/g/d.dsf')
    textDocuments.push(doc)

    activate(makeContext())
    await vi.advanceTimersByTimeAsync(400)

    expect(setOptions).toHaveBeenCalledWith(doc.uri.toString(), {
      target: 'c64',
      language: null,
    })
  })
})
