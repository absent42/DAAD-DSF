// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import type { MapProjection } from '../../src/core/map/project'

// Integration-level check for Critical 2: main.ts is the module that wires
// attachInteraction's reapply handle into draw(), so this exercises the
// actual webview entry point end to end (a real 'projection' postMessage,
// a real pan, a real redraw) rather than just interaction.ts's own unit
// (covered separately in interaction.test.ts).

/**
 * Builds the DOM from the shipped markup rather than a hand-written stub.
 *
 * A stub is exactly what hid the last id mismatch: main.ts casts every
 * getElementById result to a non-null element, so an id the toolbar does
 * not carry is a null dereference at webview startup, and a stub that
 * happens to carry it passes anyway. Reading media/toolbar.html means
 * these tests fail the same way the real panel would.
 */
function setupDom(): void {
  const html = readFileSync('media/toolbar.html', 'utf8')
  const body = /<body>([\s\S]*)<\/body>/.exec(html)![1]!
  // The module script is the thing under test; the tests import it
  // themselves, and letting jsdom fetch __SCRIPT__ would only 404.
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, '')
}

function fire(el: Element, type: string, opts: Partial<PointerEventInit> = {}): void {
  el.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
      ...opts,
    }),
  )
}

function projection(): MapProjection {
  return {
    nodes: [
      { id: 0, name: 'lHall', title: '', line: 0, objects: [], stubs: [], active: true },
      { id: 1, name: 'lRoom', title: '', line: 1, objects: [], stubs: [], active: true },
    ],
    edges: [
      {
        from: 0, to: 1, dir: 'N', dirWord: 'N', kind: 'static',
        guard: '', confidence: 'certain', line: 0, ghost: false,
      },
    ],
    tray: [], warnings: [], targets: [], activeTarget: null, unmappedDirs: [],
  }
}

function post(data: unknown): void {
  window.dispatchEvent(new MessageEvent('message', { data }))
}

beforeEach(() => {
  vi.resetModules()
  setupDom()
  const proto = Element.prototype as unknown as {
    setPointerCapture?: (id: number) => void
    releasePointerCapture?: (id: number) => void
  }
  if (proto.setPointerCapture === undefined) proto.setPointerCapture = () => {}
  if (proto.releasePointerCapture === undefined) proto.releasePointerCapture = () => {}
  ;(globalThis as unknown as { acquireVsCodeApi: () => unknown }).acquireVsCodeApi = () => ({
    postMessage: vi.fn(),
    getState: () => undefined,
    setState: () => {},
  })
})

describe('webview main: pan/zoom survives a live-update redraw (Critical 2)', () => {
  it('keeps the pan transform on the <svg> after a second projection message replaces the markup', async () => {
    await import('../../src/webview/main')

    const canvas = document.getElementById('canvas') as HTMLElement

    post({ type: 'projection', projection: projection(), pins: {} })
    const svg1 = canvas.querySelector('svg')
    expect(svg1).not.toBeNull()

    fire(canvas, 'pointerdown', { clientX: 0, clientY: 0 })
    fire(canvas, 'pointermove', { clientX: 40, clientY: 25 })
    fire(canvas, 'pointerup', { clientX: 40, clientY: 25 })

    expect(canvas.querySelector('svg')!.style.transform).toBe('translate(40px, 25px) scale(1)')

    // A second projection - e.g. a live-typing update - redraws the map
    // from scratch via canvas.innerHTML = renderSvg(...).
    post({ type: 'projection', projection: projection() })

    const svg2 = canvas.querySelector('svg')!
    expect(svg2).not.toBe(svg1) // the markup really was replaced
    expect(svg2.style.transform).toBe('translate(40px, 25px) scale(1)')
  })
})

describe('the toolbar markup and main.ts agree on element ids', () => {
  // main.ts casts every getElementById result to a non-null element type,
  // so an id it looks up but toolbar.html does not carry is a null
  // dereference at webview startup, not a type error. The tests above now
  // build their DOM from media/toolbar.html for the same reason; this
  // states the requirement directly, so a missing id names itself instead
  // of surfacing as a null dereference in an unrelated test.
  it('media/toolbar.html carries every id main.ts looks up', () => {
    const main = readFileSync('src/webview/main.ts', 'utf8')
    const toolbar = readFileSync('media/toolbar.html', 'utf8')

    const wanted = [...main.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]!)
    expect(wanted.length).toBeGreaterThan(0)

    const present = new Set(
      [...toolbar.matchAll(/id="([^"]+)"/g)].map((m) => m[1]!),
    )
    // The canvas lives outside #toolbar but in the same document.
    expect(wanted.filter((id) => !present.has(id))).toEqual([])
  })
})
