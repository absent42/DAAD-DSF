// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { attachInteraction } from '../../src/webview/interaction'

// jsdom does not implement pointer capture (setPointerCapture /
// releasePointerCapture are absent from Element.prototype - see
// github.com/jsdom/jsdom#2527), and interaction.ts calls both. A harmless
// no-op stand-in lets the rest of the pointer event machinery run for real.
beforeEach(() => {
  const proto = Element.prototype as unknown as {
    setPointerCapture?: (id: number) => void
    releasePointerCapture?: (id: number) => void
  }
  if (proto.setPointerCapture === undefined) proto.setPointerCapture = () => {}
  if (proto.releasePointerCapture === undefined) proto.releasePointerCapture = () => {}
})

function makeRoot(): HTMLElement {
  document.body.innerHTML = `
    <div id="canvas">
      <svg>
        <g class="node" data-node-id="3" data-line="12">
          <rect class="node-box"></rect>
          <text class="object-badge" data-object-id="5" data-line="20">KEY</text>
        </g>
      </svg>
    </div>
  `
  return document.getElementById('canvas') as HTMLElement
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

describe('attachInteraction: click-to-reveal and object selection (Critical 1)', () => {
  it('fires onReveal with the clicked node line, even though pointerup retargets to the capture element', () => {
    const root = makeRoot()
    const nodeBox = root.querySelector('.node-box')!
    const revealed: number[] = []

    attachInteraction(
      root,
      { onReveal: (line) => revealed.push(line), onPin: () => {}, onSelectObject: () => {} },
      110,
    )

    // The real hit-test target is the node box on pointerdown...
    fire(nodeBox, 'pointerdown')
    // ...but per the Pointer Events spec, once setPointerCapture is called
    // every later event for this pointer - including pointerup - dispatches
    // at the capture element (root/#canvas), not the element under the
    // pointer. This reproduces that exactly: the up event's own target is
    // root, not nodeBox.
    fire(root, 'pointerup')

    expect(revealed).toEqual([12])
  })

  it('fires onSelectObject with the clicked object badge id', () => {
    const root = makeRoot()
    const badge = root.querySelector('.object-badge')!
    const selected: Array<number | null> = []

    attachInteraction(
      root,
      { onReveal: () => {}, onPin: () => {}, onSelectObject: (id) => selected.push(id) },
      110,
    )

    fire(badge, 'pointerdown')
    fire(root, 'pointerup')

    expect(selected).toEqual([5])
  })

  it('selects null and does not reveal when the click lands on empty canvas', () => {
    const root = makeRoot()
    const revealed: number[] = []
    const selected: Array<number | null> = []

    attachInteraction(
      root,
      { onReveal: (l) => revealed.push(l), onPin: () => {}, onSelectObject: (id) => selected.push(id) },
      110,
    )

    fire(root, 'pointerdown')
    fire(root, 'pointerup')

    expect(revealed).toEqual([])
    expect(selected).toEqual([null])
  })

  it('does not fire a click action when the pointer actually moved (a pan, not a click)', () => {
    const root = makeRoot()
    const nodeBox = root.querySelector('.node-box')!
    const revealed: number[] = []

    attachInteraction(
      root,
      { onReveal: (l) => revealed.push(l), onPin: () => {}, onSelectObject: () => {} },
      110,
    )

    fire(nodeBox, 'pointerdown', { clientX: 0, clientY: 0 })
    fire(root, 'pointermove', { clientX: 30, clientY: 0 })
    fire(root, 'pointerup', { clientX: 30, clientY: 0 })

    expect(revealed).toEqual([])
  })
})

describe('attachInteraction: viewport survives a redraw (Critical 2)', () => {
  it('returns a handle whose reapply() re-applies the pan transform after root.innerHTML is replaced', () => {
    document.body.innerHTML = `<div id="canvas"><svg></svg></div>`
    const root = document.getElementById('canvas') as HTMLElement

    const handle = attachInteraction(
      root,
      { onReveal: () => {}, onPin: () => {}, onSelectObject: () => {} },
      110,
    )

    fire(root, 'pointerdown', { clientX: 0, clientY: 0 })
    fire(root, 'pointermove', { clientX: 20, clientY: 30 })
    fire(root, 'pointerup', { clientX: 20, clientY: 30 })

    const svgBefore = root.querySelector('svg')!
    expect(svgBefore.style.transform).toBe('translate(20px, 30px) scale(1)')

    // Simulate draw() replacing the whole subtree, as canvas.innerHTML =
    // renderSvg(...) does on every projection update.
    root.innerHTML = '<svg></svg>'
    const svgAfter = root.querySelector('svg')!
    expect(svgAfter).not.toBe(svgBefore)
    expect(svgAfter.style.transform).toBe('')

    handle.reapply()

    expect(svgAfter.style.transform).toBe('translate(20px, 30px) scale(1)')
  })
})

function wheel(el: Element, deltaY: number, at: { x: number; y: number }): void {
  el.dispatchEvent(
    new WheelEvent('wheel', {
      bubbles: true, cancelable: true, deltaY,
      clientX: at.x, clientY: at.y,
    }),
  )
}

// Numbers may arrive in exponent form: undoing a zoom leaves a residue like
// -5.68e-14 rather than a clean 0.
const NUM = String.raw`-?[\d.]+(?:e[-+]?\d+)?`

function transformOf(root: HTMLElement): { tx: number; ty: number; scale: number } {
  const t = root.querySelector('svg')!.style.transform
  // Before any wheel or pointer event the handler has not written a
  // transform at all, which is the identity view.
  if (t === '') return { tx: 0, ty: 0, scale: 1 }
  const m = new RegExp(`translate\\((${NUM})px, (${NUM})px\\) scale\\((${NUM})\\)`).exec(t)
  if (m === null) throw new Error(`unparsable transform ${JSON.stringify(t)}`)
  return { tx: Number(m[1]), ty: Number(m[2]), scale: Number(m[3]) }
}

function attach(root: HTMLElement) {
  return attachInteraction(
    root,
    { onReveal: () => {}, onPin: () => {}, onSelectObject: () => {} },
    110,
  )
}

describe('zoom anchoring', () => {
  // transformOrigin is 0 0, so scaling alone slides the map right as it
  // grows and left as it shrinks, far enough to leave the panel entirely.
  // Reported from real use.
  it('holds the point under the pointer still while zooming in', () => {
    const root = makeRoot()
    attach(root)

    const at = { x: 300, y: 200 }
    // jsdom reports a zero-origin bounding rect, so client coords are the
    // element-local coords the handler works in.
    const before = transformOf(root)
    const worldBefore = {
      x: (at.x - before.tx) / before.scale,
      y: (at.y - before.ty) / before.scale,
    }

    for (let i = 0; i < 8; i++) wheel(root, -1, at)

    const after = transformOf(root)
    expect(after.scale).toBeGreaterThan(before.scale)
    // The same world point must still land under the pointer.
    expect(worldBefore.x * after.scale + after.tx).toBeCloseTo(at.x, 6)
    expect(worldBefore.y * after.scale + after.ty).toBeCloseTo(at.y, 6)
  })

  it('holds the point under the pointer still while zooming out', () => {
    const root = makeRoot()
    attach(root)

    const at = { x: 120, y: 90 }
    for (let i = 0; i < 8; i++) wheel(root, 1, at)

    const after = transformOf(root)
    expect(after.scale).toBeLessThan(1)
    expect(at.x * after.scale + after.tx).toBeCloseTo(at.x, 6)
    expect(at.y * after.scale + after.ty).toBeCloseTo(at.y, 6)
  })

  it('returns to where it started when a zoom in is undone by a zoom out', () => {
    const root = makeRoot()
    attach(root)

    const at = { x: 250, y: 175 }
    for (let i = 0; i < 12; i++) wheel(root, -1, at)
    for (let i = 0; i < 12; i++) wheel(root, 1, at)

    const after = transformOf(root)
    expect(after.scale).toBeCloseTo(1, 6)
    expect(after.tx).toBeCloseTo(0, 6)
    expect(after.ty).toBeCloseTo(0, 6)
  })
})

describe('zoom range', () => {
  it('zooms in far enough to read a node on a large map', () => {
    const root = makeRoot()
    attach(root)
    for (let i = 0; i < 200; i++) wheel(root, -1, { x: 0, y: 0 })
    expect(transformOf(root).scale).toBe(16)
  })

  it('clamps zooming out rather than inverting or vanishing', () => {
    const root = makeRoot()
    attach(root)
    for (let i = 0; i < 200; i++) wheel(root, 1, { x: 0, y: 0 })
    expect(transformOf(root).scale).toBeCloseTo(0.1, 6)
  })
})

// jsdom performs no layout, so clientWidth/clientHeight are always 0 and
// the fitting path in resetView would never run. Declaring a panel size
// lets it be tested for real rather than only through its zero-size
// fallback.
function sizeRoot(root: HTMLElement, w: number, h: number): void {
  Object.defineProperty(root, 'clientWidth', { value: w, configurable: true })
  Object.defineProperty(root, 'clientHeight', { value: h, configurable: true })
}

function sizeSvg(root: HTMLElement, w: number, h: number): void {
  const svg = root.querySelector('svg')!
  svg.setAttribute('width', String(w))
  svg.setAttribute('height', String(h))
}

describe('recovering a lost map', () => {
  it('resetView fits a map larger than the panel and centres it', () => {
    const root = makeRoot()
    sizeRoot(root, 400, 300)
    sizeSvg(root, 800, 300)
    const handle = attach(root)

    for (let i = 0; i < 10; i++) wheel(root, -1, { x: 400, y: 300 })
    fire(root, 'pointerdown', { clientX: 0, clientY: 0 })
    fire(root, 'pointermove', { clientX: 900, clientY: 700 })
    fire(root, 'pointerup', { clientX: 900, clientY: 700 })

    handle.resetView()

    const after = transformOf(root)
    // Width is the binding constraint: 400/800 = 0.5.
    expect(after.scale).toBeCloseTo(0.5, 6)
    // Centred: the scaled map is 400x150 in a 400x300 panel.
    expect(after.tx).toBeCloseTo(0, 6)
    expect(after.ty).toBeCloseTo(75, 6)
  })

  it('does not blow a small map up to fill the panel', () => {
    const root = makeRoot()
    sizeRoot(root, 800, 600)
    sizeSvg(root, 200, 100)
    const handle = attach(root)

    handle.resetView()

    const after = transformOf(root)
    expect(after.scale).toBe(1)
    expect(after.tx).toBeCloseTo(300, 6)
    expect(after.ty).toBeCloseTo(250, 6)
  })

  it('falls back to the identity view when nothing has a size yet', () => {
    const root = makeRoot()
    const handle = attach(root)
    for (let i = 0; i < 6; i++) wheel(root, -1, { x: 400, y: 300 })

    handle.resetView()

    expect(transformOf(root)).toEqual({ tx: 0, ty: 0, scale: 1 })
  })

  it('double-clicking empty canvas resets the view', () => {
    const root = makeRoot()
    attach(root)
    for (let i = 0; i < 6; i++) wheel(root, -1, { x: 400, y: 300 })

    root.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))

    expect(transformOf(root)).toEqual({ tx: 0, ty: 0, scale: 1 })
  })

  it('does not reset when the double-click lands on a node', () => {
    const root = makeRoot()
    attach(root)
    for (let i = 0; i < 6; i++) wheel(root, -1, { x: 400, y: 300 })
    const before = transformOf(root)

    root.querySelector('.node-box')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))

    expect(transformOf(root)).toEqual(before)
  })
})

describe('resizing the panel', () => {
  // Resizing rescaled the map vertically and re-centred it horizontally,
  // because the <svg> was sized at 100% and the browser refitted its
  // viewBox on every size change. That is fixed in render.ts by giving the
  // <svg> its natural size; what remains here is holding the middle of the
  // view still, since the transform is anchored at the top-left corner.
  // Reported from real use.
  //
  // jsdom has no ResizeObserver, so interaction.ts falls back to a window
  // resize listener - which is the path exercised here.
  const resizeTo = (root: HTMLElement, w: number, h: number) => {
    sizeRoot(root, w, h)
    window.dispatchEvent(new Event('resize'))
  }

  it('keeps the point at the centre of the view still when the panel widens', () => {
    const root = makeRoot()
    sizeRoot(root, 400, 300)
    sizeSvg(root, 800, 600)
    attach(root)

    const before = transformOf(root)
    const centreWorld = {
      x: (200 - before.tx) / before.scale,
      y: (150 - before.ty) / before.scale,
    }

    resizeTo(root, 700, 300)

    const after = transformOf(root)
    expect(after.scale).toBe(before.scale)
    // The same world point sits at the new centre, 350 across.
    expect(centreWorld.x * after.scale + after.tx).toBeCloseTo(350, 6)
    expect(centreWorld.y * after.scale + after.ty).toBeCloseTo(150, 6)
  })

  it('keeps it still when the panel gets taller, without changing zoom', () => {
    const root = makeRoot()
    sizeRoot(root, 400, 300)
    sizeSvg(root, 800, 600)
    attach(root)

    const before = transformOf(root)
    const centreWorld = {
      x: (200 - before.tx) / before.scale,
      y: (150 - before.ty) / before.scale,
    }

    resizeTo(root, 400, 900)

    const after = transformOf(root)
    // A taller panel must reveal more map, never rescale it.
    expect(after.scale).toBe(before.scale)
    expect(centreWorld.x * after.scale + after.tx).toBeCloseTo(200, 6)
    expect(centreWorld.y * after.scale + after.ty).toBeCloseTo(450, 6)
  })

  it('ignores a resize event that did not change the size', () => {
    const root = makeRoot()
    sizeRoot(root, 400, 300)
    attach(root)
    fire(root, 'pointerdown', { clientX: 0, clientY: 0 })
    fire(root, 'pointermove', { clientX: 30, clientY: 20 })
    fire(root, 'pointerup', { clientX: 30, clientY: 20 })
    const before = transformOf(root)

    window.dispatchEvent(new Event('resize'))

    expect(transformOf(root)).toEqual(before)
  })
})
