import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as path from 'node:path'
import type * as vscodeTypes from 'vscode'

const files = new Map<string, Uint8Array>()
const repoRoot = path.resolve(__dirname, '..', '..')

vi.mock('vscode', () => {
  class FakeWebview {
    html = ''
    cspSource = 'vscode-webview://fake'
    postMessage = vi.fn(async () => true)
    messageHandler: ((m: unknown) => void) | undefined

    asWebviewUri(uri: { fsPath: string }): { toString(): string } {
      return { toString: () => `vscode-webview://fake${uri.fsPath}` }
    }

    onDidReceiveMessage(cb: (m: unknown) => void): { dispose(): void } {
      this.messageHandler = cb
      return { dispose: () => {} }
    }
  }

  class FakePanel {
    webview = new FakeWebview()
    reveal = vi.fn()
    disposeHandler: (() => void) | undefined
    disposed = false
    // Real WebviewPanel#dispose() is safe to call more than once and only
    // fires onDidDispose the first time - MapPanel.dispose() itself calls
    // panel.dispose(), so without this guard a real onDidDispose callback
    // (as opposed to a direct programmatic dispose) recurses forever.
    dispose = vi.fn(() => {
      if (this.disposed) return
      this.disposed = true
      this.disposeHandler?.()
    })

    onDidDispose(cb: () => void): { dispose(): void } {
      this.disposeHandler = cb
      return { dispose: () => {} }
    }
  }

  const panels: FakePanel[] = []

  return {
    Uri: {
      file: (p: string) => ({ fsPath: p, toString: () => p }),
      joinPath: (base: { fsPath: string }, ...parts: string[]) => {
        const fsPath = path.join(base.fsPath, ...parts)
        return { fsPath, toString: () => fsPath }
      },
    },
    ViewColumn: { One: 1, Beside: 2 },
    Position: class {
      constructor(
        public line: number,
        public character: number,
      ) {}
    },
    Range: class {
      constructor(
        public start: unknown,
        public end: unknown,
      ) {}
    },
    Selection: class {
      constructor(
        public anchor: unknown,
        public active: unknown,
      ) {}
    },
    TextEditorRevealType: { InCenterIfOutsideViewport: 1 },
    window: {
      createWebviewPanel: vi.fn(() => {
        const p = new FakePanel()
        panels.push(p)
        return p
      }),
      showTextDocument: vi.fn(async () => ({
        revealRange: vi.fn(),
        selection: undefined,
      })),
      showInformationMessage: vi.fn(),
    },
    workspace: {
      getConfiguration: vi.fn(() => ({
        get: (_key: string, def?: unknown) => def,
      })),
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
    // Test-only escape hatch: exposes the FakePanel instances created by
    // createWebviewPanel so the test can drive their message handler and
    // read back what MapPanel wrote to the webview, without needing to
    // parse the real vscode.Mock typings.
    __panels: panels,
  }
})

const { MapPanel } = await import('../../src/extension/mapPanel')
const { DocumentStore } = await import('../../src/extension/documentStore')
const vscodeMock = (await import('vscode')) as unknown as {
  __panels: Array<{
    webview: {
      messageHandler?: (m: unknown) => void
      postMessage: { mock: { calls: unknown[][] } }
    }
    reveal: () => void
    dispose: () => void
  }>
}

const SRC = '/VOC\nN 2 noun\n/CON\n/0\nN 1\n/1'

function makeDoc(fsPath: string): vscodeTypes.TextDocument {
  return {
    uri: { fsPath, toString: () => `file://${fsPath}` },
    languageId: 'daad-dsf',
    getText: () => SRC,
  } as unknown as vscodeTypes.TextDocument
}

function makeContext(): vscodeTypes.ExtensionContext {
  return {
    extensionUri: { fsPath: repoRoot, toString: () => repoRoot },
    subscriptions: [],
  } as unknown as vscodeTypes.ExtensionContext
}

describe('MapPanel pending sidecar save', () => {
  beforeEach(() => {
    files.clear()
    vscodeMock.__panels.length = 0
    vi.useFakeTimers()
  })

  afterEach(() => {
    // MapPanel keeps its singleton in a module-level static field, so an
    // undisposed panel from one test would make the next test's show()
    // silently reuse it instead of creating a fresh one to observe.
    for (const p of vscodeMock.__panels) p.dispose()
    vi.useRealTimers()
  })

  it('flushes a pending drag for the old document when the panel is retargeted before the coalescing timer fires', async () => {
    const store = new DocumentStore()
    const context = makeContext()
    const docA = makeDoc('/g/a.dsf')
    const docB = makeDoc('/g/b.dsf')

    await MapPanel.show(context, store, docA)
    const panel = vscodeMock.__panels[0]
    expect(panel).toBeDefined()

    // Drag a node in A: schedules a coalesced write, not yet flushed.
    panel?.webview.messageHandler?.({
      type: 'pin',
      positions: { '3': { x: 1, y: 2, name: 'lHall' } },
    })
    expect(files.has('/g/a.dsf.daadmap.json')).toBe(false)

    // Retarget the same panel to B before the 500ms coalescing window
    // elapses. This is the scenario that used to lose A's drag: the timer
    // used to read this.doc/this.sidecar live, and by the time it fired
    // those pointed at B.
    await MapPanel.show(context, store, docB)
    expect(vscodeMock.__panels.length).toBe(1) // same panel instance reused

    // Let the coalescing timer fire.
    await vi.advanceTimersByTimeAsync(600)

    expect(files.has('/g/a.dsf.daadmap.json')).toBe(true)
    const written = JSON.parse(
      new TextDecoder().decode(files.get('/g/a.dsf.daadmap.json')),
    ) as { positions: Record<string, { x: number; y: number; name: string }> }
    expect(written.positions['3']).toEqual({ x: 1, y: 2, name: 'lHall' })

    // B must not have picked up A's drag.
    expect(files.has('/g/b.dsf.daadmap.json')).toBe(false)

    store.dispose()
  })

  it('still flushes a pending drag when the panel is closed immediately after', async () => {
    const store = new DocumentStore()
    const context = makeContext()
    const docA = makeDoc('/g/close.dsf')

    await MapPanel.show(context, store, docA)
    const panel = vscodeMock.__panels[0]

    panel?.webview.messageHandler?.({
      type: 'pin',
      positions: { '7': { x: 3, y: 4, name: 'lVault' } },
    })
    expect(files.has('/g/close.dsf.daadmap.json')).toBe(false)

    // Close the panel before the coalescing timer would have fired.
    panel?.dispose()

    // dispose()'s flush fires writeSidecar without awaiting it; let its
    // internal awaits (the mocked writeFile) settle before asserting.
    await Promise.resolve()
    await Promise.resolve()

    expect(files.has('/g/close.dsf.daadmap.json')).toBe(true)
    const written = JSON.parse(
      new TextDecoder().decode(files.get('/g/close.dsf.daadmap.json')),
    ) as { positions: Record<string, { x: number; y: number; name: string }> }
    expect(written.positions['7']).toEqual({ x: 3, y: 4, name: 'lVault' })

    store.dispose()
  })

  it('flushes the earlier document immediately when a save is scheduled for a different document inside the coalescing window', async () => {
    const store = new DocumentStore()
    const context = makeContext()
    const docA = makeDoc('/g/two-a.dsf')
    const docB = makeDoc('/g/two-b.dsf')

    await MapPanel.show(context, store, docA)
    const panel = vscodeMock.__panels[0]

    // Drag a node in A: schedules a coalesced write for A, not yet flushed.
    panel?.webview.messageHandler?.({
      type: 'pin',
      positions: { '1': { x: 5, y: 6, name: 'lCave' } },
    })
    expect(files.has('/g/two-a.dsf.daadmap.json')).toBe(false)

    // Retarget to B, then drag a node in B before A's timer fires. The
    // second scheduleSave() call is for a different path than the one
    // still pending, so it must flush A immediately rather than silently
    // discard it when pendingSave is overwritten for B.
    await MapPanel.show(context, store, docB)
    panel?.webview.messageHandler?.({
      type: 'pin',
      positions: { '2': { x: 7, y: 8, name: 'lGrove' } },
    })

    // Let the immediate flush's internal awaits settle - this happens
    // synchronously inside scheduleSave(), well before B's own timer.
    await Promise.resolve()
    await Promise.resolve()

    expect(files.has('/g/two-a.dsf.daadmap.json')).toBe(true)
    const writtenA = JSON.parse(
      new TextDecoder().decode(files.get('/g/two-a.dsf.daadmap.json')),
    ) as { positions: Record<string, { x: number; y: number; name: string }> }
    expect(writtenA.positions['1']).toEqual({ x: 5, y: 6, name: 'lCave' })

    // B's own write is still coalesced behind its own timer.
    expect(files.has('/g/two-b.dsf.daadmap.json')).toBe(false)
    await vi.advanceTimersByTimeAsync(600)

    expect(files.has('/g/two-b.dsf.daadmap.json')).toBe(true)
    const writtenB = JSON.parse(
      new TextDecoder().decode(files.get('/g/two-b.dsf.daadmap.json')),
    ) as { positions: Record<string, { x: number; y: number; name: string }> }
    expect(writtenB.positions['2']).toEqual({ x: 7, y: 8, name: 'lGrove' })

    store.dispose()
  })
})

describe('MapPanel last-good staleness flag', () => {
  beforeEach(() => {
    files.clear()
    vscodeMock.__panels.length = 0
  })

  afterEach(() => {
    for (const p of vscodeMock.__panels) p.dispose()
  })

  function makeMutableDoc(fsPath: string, initialText: string) {
    let text = initialText
    return {
      doc: {
        uri: { fsPath, toString: () => `file://${fsPath}` },
        languageId: 'daad-dsf',
        getText: () => text,
      } as unknown as vscodeTypes.TextDocument,
      setText: (t: string) => {
        text = t
      },
    }
  }

  const projectionMessages = (panel: (typeof vscodeMock)['__panels'][number]) =>
    panel.webview.postMessage.mock.calls
      .map(([m]) => m as { type: string; stale?: boolean })
      .filter((m) => m.type === 'projection')

  it('does not flag a clean parse as stale', async () => {
    const store = new DocumentStore()
    const context = makeContext()
    const { doc } = makeMutableDoc('/g/clean.dsf', SRC)

    await MapPanel.show(context, store, doc)
    const panel = vscodeMock.__panels[0]!
    const msgs = projectionMessages(panel)
    expect(msgs.at(-1)?.stale).toBe(false)

    store.dispose()
  })

  it('flags the projection stale when a broken parse falls back to the last-good model', async () => {
    const store = new DocumentStore()
    const context = makeContext()
    const { doc, setText } = makeMutableDoc('/g/breaks.dsf', SRC)

    await MapPanel.show(context, store, doc)
    const panel = vscodeMock.__panels[0]!
    expect(projectionMessages(panel).at(-1)?.stale).toBe(false)

    // An unbalanced #endif is a parse-integrity error (blocksModel), so the
    // parse is no longer clean and MapPanel must fall back to the
    // last-good model. A merely undefined symbol would not block it.
    setText('#endif\n/VOC\nN 2 noun\n/CON\n/0\nN lBroken')
    await MapPanel.refresh(doc)

    expect(projectionMessages(panel).at(-1)?.stale).toBe(true)

    store.dispose()
  })

  it('clears the stale flag once a subsequent parse is clean again', async () => {
    const store = new DocumentStore()
    const context = makeContext()
    const { doc, setText } = makeMutableDoc('/g/recovers.dsf', SRC)

    await MapPanel.show(context, store, doc)
    const panel = vscodeMock.__panels[0]!

    setText('#endif\n/VOC\nN 2 noun\n/CON\n/0\nN lBroken')
    await MapPanel.refresh(doc)
    expect(projectionMessages(panel).at(-1)?.stale).toBe(true)

    setText(SRC)
    await MapPanel.refresh(doc)
    expect(projectionMessages(panel).at(-1)?.stale).toBe(false)

    store.dispose()
  })
})
