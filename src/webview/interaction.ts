export interface InteractionHandlers {
  onReveal(line: number): void
  onPin(id: number, x: number, y: number): void
  onSelectObject(id: number | null): void
}

export interface InteractionHandle {
  /**
   * Re-applies the current pan/zoom transform to whatever <svg> is now in
   * `root`. `draw()` replaces `root`'s markup wholesale on every projection
   * update, which destroys the transformed <svg> and creates an untransformed
   * one; the caller must invoke this right after that replacement or the
   * viewport silently snaps back to origin. The transform is deliberately
   * not stored on the DOM element itself, since that element is exactly what
   * gets thrown away.
   */
  reapply(): void
  /**
   * Returns the viewport to the fitted view. The rendered <svg> carries a
   * viewBox sized to the whole map at width/height 100%, so scale 1 with no
   * translation already frames every location; there is nothing to compute.
   * This exists because zooming and panning can put the map wholly outside
   * the panel, and without it there is no way back.
   */
  resetView(): void
}

/**
 * A 95-location map fitted into a panel draws each 84x46 node at a few tens
 * of pixels, so a 4x ceiling still left them too small to read. The ceiling
 * is generous rather than tuned: overshooting costs nothing, since the wheel
 * stops there, while undershooting makes the map useless on exactly the
 * large adventures that most need one.
 */
const MIN_SCALE = 0.1
const MAX_SCALE = 16

interface Viewport {
  scale: number
  tx: number
  ty: number
}

export function attachInteraction(
  root: HTMLElement,
  handlers: InteractionHandlers,
  cell: number,
): InteractionHandle {
  const view: Viewport = { scale: 1, tx: 0, ty: 0 }
  let panning = false
  let dragNode: SVGGElement | null = null
  let last = { x: 0, y: 0 }
  // Fixed at pointerdown. The click/drag decision compares total
  // displacement against this origin, not the per-move `last`, so a slow
  // pan made of many sub-threshold steps (a trackpad, a precise pointer)
  // still accumulates past the threshold instead of resetting every move.
  let origin = { x: 0, y: 0 }
  let moved = false
  // The real hit-test target at pointerdown, before setPointerCapture takes
  // effect. Per the Pointer Events spec, once capture is set every later
  // event for that pointer - including pointerup - dispatches at the
  // capture element (`root`) rather than the element under the pointer, so
  // `pointerup`'s own e.target is useless for hit-testing. A click's down
  // and up targets coincide by definition (real movement means `moved` is
  // true and this is a drag, not a click), so remembering the pointerdown
  // target and reusing it at pointerup recovers the same answer.
  // (The alternative, document.elementFromPoint(e.clientX, e.clientY) at
  // pointerup, was not used: it depends on real layout, which the
  // DOM-without-layout test environment (jsdom) cannot provide, making the
  // click/select behaviour untestable - exactly the gap this fix exists to
  // close.)
  let downTarget: Element | null = null

  const apply = () => {
    const svg = root.querySelector('svg')
    if (svg === null) return
    svg.style.transform = `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`
    svg.style.transformOrigin = '0 0'
  }

  root.addEventListener('wheel', (e) => {
    e.preventDefault()
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor))
    // Anchor the zoom on the pointer. transformOrigin is 0 0, so scaling
    // alone moves every point away from the <svg>'s top-left corner - the
    // map slides right as it grows and left as it shrinks, and enough of
    // either walks it off the panel entirely. Holding the point under the
    // cursor still means solving for the translation that maps it back to
    // the same screen position at the new scale.
    const rect = root.getBoundingClientRect()
    const px = e.clientX - rect.left
    const py = e.clientY - rect.top
    const wx = (px - view.tx) / view.scale
    const wy = (py - view.ty) / view.scale
    view.scale = next
    view.tx = px - wx * next
    view.ty = py - wy * next
    apply()
  }, { passive: false })

  root.addEventListener('pointerdown', (e) => {
    const target = e.target as Element
    const group = target.closest('g.node') as SVGGElement | null
    downTarget = target
    last = { x: e.clientX, y: e.clientY }
    origin = { x: e.clientX, y: e.clientY }
    moved = false
    if (group !== null && e.shiftKey) {
      dragNode = group
    } else {
      panning = true
    }
    root.setPointerCapture(e.pointerId)
  })

  root.addEventListener('pointermove', (e) => {
    const dx = e.clientX - last.x
    const dy = e.clientY - last.y
    const totalDx = e.clientX - origin.x
    const totalDy = e.clientY - origin.y
    if (Math.abs(totalDx) > 2 || Math.abs(totalDy) > 2) moved = true

    if (panning) {
      view.tx += dx
      view.ty += dy
      last = { x: e.clientX, y: e.clientY }
      apply()
      return
    }
    if (dragNode !== null) {
      const id = Number(dragNode.dataset['nodeId'])
      const current = dragNode.getAttribute('transform') ?? 'translate(0,0)'
      const m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(current)
      const nx = Number(m?.[1] ?? 0) + dx / view.scale
      const ny = Number(m?.[2] ?? 0) + dy / view.scale
      dragNode.setAttribute('transform', `translate(${nx},${ny})`)
      last = { x: e.clientX, y: e.clientY }
      handlers.onPin(id, Math.round(nx / cell), Math.round(ny / cell))
    }
  })

  root.addEventListener('pointerup', (e) => {
    root.releasePointerCapture(e.pointerId)
    const wasDragging = dragNode !== null
    panning = false
    dragNode = null
    const target = downTarget
    downTarget = null

    if (moved || wasDragging) return

    const object = target?.closest('[data-object-id]') ?? null
    if (object !== null) {
      handlers.onSelectObject(Number((object as HTMLElement).dataset['objectId']))
      return
    }
    const withLine = (target?.closest('[data-line]') as HTMLElement | null) ?? null
    if (withLine !== null) {
      handlers.onReveal(Number(withLine.dataset['line']))
      return
    }
    handlers.onSelectObject(null)
  })

  // An OS-level gesture (e.g. a trackpad interpreting the drag as something
  // else) can interrupt a pan or node-drag with pointercancel instead of
  // pointerup. Without this, panning/dragNode stay stale until the next
  // pointerdown, and this must never fire a click action.
  root.addEventListener('pointercancel', (e) => {
    root.releasePointerCapture(e.pointerId)
    panning = false
    dragNode = null
    downTarget = null
  })

  /**
   * Fits the whole map in the panel and centres it. The <svg> carries its
   * natural size, so this is the only thing that ever fits it; at scale 1
   * a large map would otherwise show only its top-left corner.
   */
  const resetView = () => {
    const svg = root.querySelector('svg')
    const w = Number(svg?.getAttribute('width') ?? 0)
    const h = Number(svg?.getAttribute('height') ?? 0)
    const cw = root.clientWidth
    const ch = root.clientHeight
    if (w <= 0 || h <= 0 || cw <= 0 || ch <= 0) {
      view.scale = 1
      view.tx = 0
      view.ty = 0
      apply()
      return
    }
    // Never enlarge past 1:1 on reset: a two-room map blown up to fill the
    // panel looks broken rather than helpful.
    view.scale = Math.max(MIN_SCALE, Math.min(1, Math.min(cw / w, ch / h)))
    view.tx = (cw - w * view.scale) / 2
    view.ty = (ch - h * view.scale) / 2
    apply()
  }

  // Hold the centre of the view still while the panel is resized. Without
  // this the map is anchored at its top-left corner, so growing the panel
  // slides whatever the reader was looking at away from the middle.
  let size = { w: root.clientWidth, h: root.clientHeight }
  const onResize = () => {
    const w = root.clientWidth
    const h = root.clientHeight
    if (w === size.w && h === size.h) return
    view.tx += (w - size.w) / 2
    view.ty += (h - size.h) / 2
    size = { w, h }
    apply()
  }
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(onResize).observe(root)
  } else {
    window.addEventListener('resize', onResize)
  }

  // Double-clicking empty canvas resets too. The toolbar button is the
  // discoverable route; this is the one reached for when the map has
  // already been lost off-screen and there is nothing left to aim at.
  root.addEventListener('dblclick', (e) => {
    if ((e.target as Element).closest('g.node') !== null) return
    resetView()
  })

  return { reapply: apply, resetView }
}
