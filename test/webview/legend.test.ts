import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { LEGEND, renderLegend } from '../../src/webview/legend'

const css = readFileSync('src/webview/style.css', 'utf8')

/**
 * Class selectors in style.css that describe the panel's furniture rather
 * than a marking on the map. Each is listed with its reason so that adding
 * something here is a deliberate act, not a way to silence the check.
 */
const NOT_MAP_MARKINGS: Record<string, string> = {
  'canvas-stale': 'the stale state is documented by the Stale map entry',
  'node-num': 'part of a location box, documented by the Location entry',
  'node-name': 'part of a location box, documented by the Location entry',
  'node-rule': 'divides the bands inside a location box, documented by the Location entry',
  'legend-row': 'the key panel itself',
  'legend-text': 'the key panel itself',
  swatch: 'the key panel itself',
  // Toolbar and stage furniture. None of it is drawn on the map, so the
  // key would be describing controls rather than markings.
  group: 'toolbar furniture: one group of related controls',
  divider: 'toolbar furniture: the rule between control groups',
  status: 'toolbar furniture: the stale and warning-count end of the bar',
  field: 'toolbar furniture: a named control',
  toggle: 'toolbar furniture: a checkbox drawn as a chip',
  chip: 'toolbar furniture: the warning count',
  cardinals: 'stage furniture: the compass letters, which label themselves',
  'c-n': 'stage furniture: the compass letters, which label themselves',
  'c-e': 'stage furniture: the compass letters, which label themselves',
  'c-s': 'stage furniture: the compass letters, which label themselves',
  'c-w': 'stage furniture: the compass letters, which label themselves',
  'warning-row': 'the warnings panel itself',
  'warning-line': 'the warnings panel itself',
}

function classSelectorsInStylesheet(): string[] {
  const found = new Set<string>()
  for (const m of css.matchAll(/\.([a-zA-Z][\w-]*)/g)) found.add(m[1]!)
  return [...found]
}

describe('the map key covers what the map draws', () => {
  // A shared stylesheet keeps the swatches looking like the map, but it
  // cannot stop the key falling silent about a marking added later. This
  // is the part that can: style a new thing and forget to describe it, and
  // this fails.
  it('documents every class the stylesheet styles', () => {
    const documented = new Set(
      LEGEND.flatMap((e) => e.classes.split(/\s+/).filter(Boolean)),
    )
    const undocumented = classSelectorsInStylesheet().filter(
      (c) => !documented.has(c) && !(c in NOT_MAP_MARKINGS),
    )
    expect(undocumented).toEqual([])
  })

  it('does not describe a class the map no longer puts on anything', () => {
    // Checked against the renderer as well as the stylesheet: edge-static
    // is a marker the renderer emits and the stylesheet never styles, and
    // it is still a real thing the key has to name.
    const render = readFileSync('src/webview/render.ts', 'utf8')
    const known = new Set(classSelectorsInStylesheet())
    // render.ts builds the kind classes as `edge-${e.kind}`, so they appear
    // nowhere literally. Read the kinds from the type that defines them.
    const graph = readFileSync('src/core/map/graph.ts', 'utf8')
    const kinds = /export type EdgeKind = ([^\n]+)/.exec(graph)![1]!
    for (const m of kinds.matchAll(/'(\w+)'/g)) known.add(`edge-${m[1]!}`)

    const stale = LEGEND.flatMap((e) => e.classes.split(/\s+/).filter(Boolean))
      .filter((c) => !known.has(c) && !render.includes(c))
    expect([...new Set(stale)]).toEqual([])
  })

  it('gives every entry a label and a description', () => {
    for (const e of LEGEND) {
      expect(e.label.length, JSON.stringify(e)).toBeGreaterThan(0)
      expect(e.description.length, e.label).toBeGreaterThan(0)
    }
  })

  it('keeps the exemption list honest by requiring a reason for each', () => {
    for (const [name, reason] of Object.entries(NOT_MAP_MARKINGS)) {
      expect(reason.length, name).toBeGreaterThan(0)
    }
  })
})

describe('renderLegend', () => {
  it('renders a row per entry', () => {
    const html = renderLegend()
    expect((html.match(/class="legend-row"/g) ?? []).length).toBe(LEGEND.length)
  })

  it('draws each swatch with the very classes it documents', () => {
    const html = renderLegend()
    for (const e of LEGEND) {
      if (e.classes === '') continue
      expect(html, e.label).toContain(`class="${e.classes}"`)
    }
  })

  it('uses the shape that can actually carry the styling', () => {
    const html = renderLegend()
    // A dashed stroke needs a line, a fill needs a filled shape: a swatch
    // of the wrong shape would show nothing at all.
    expect(html).toMatch(/<line class="edge edge-nonplanar"/)
    expect(html).toMatch(/<circle class="ambient-badge"/)
    expect(html).toMatch(/<text class="object-badge"/)
  })

  it('shows every label', () => {
    const html = renderLegend()
    for (const e of LEGEND) expect(html).toContain(e.label)
  })
})
