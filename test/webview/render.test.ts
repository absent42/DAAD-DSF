import { describe, it, expect } from 'vitest'
import { ViewState } from '../../src/webview/state'
import { renderSvg } from '../../src/webview/render'
import type { MapProjection } from '../../src/core/map/project'
import type { MapEdge } from '../../src/core/map/graph'

const edge = (
  from: number | null, to: number, dir: MapEdge['dir'], kind: MapEdge['kind'] = 'static',
  ghost = false,
): MapEdge => ({
  from, to, dir, dirWord: String(dir), kind,
  guard: kind === 'conditional' ? 'NOTZERO fDoor' : '',
  confidence: kind === 'static' ? 'certain' : 'likely', line: 7, ghost,
})

const proj = (over: Partial<MapProjection> = {}): MapProjection => ({
  nodes: [
    { id: 0, name: 'lHall', title: 'The hall.', line: 3, objects: [], stubs: [], active: true },
    { id: 1, name: 'lRoom', title: 'A room.', line: 4, objects: [], stubs: [], active: true },
  ],
  edges: [edge(0, 1, 'N')],
  tray: [], warnings: [], targets: [], activeTarget: null, unmappedDirs: [],
  ...over,
})

const render = (p: MapProjection, opts = {}) => {
  const s = new ViewState()
  s.applyProjection(p)
  return renderSvg(s, {
    cell: 100, showPotentialObjects: false, selectedObject: null, filter: '',
    ...opts,
  })
}

describe('renderSvg', () => {
  it('emits an svg root', () => {
    expect(render(proj())).toMatch(/^<svg[\s>]/)
  })

  it('renders a group per node carrying its id', () => {
    const svg = render(proj())
    expect(svg).toContain('data-node-id="0"')
    expect(svg).toContain('data-node-id="1"')
  })

  it('shows the symbolic name and the location number', () => {
    const svg = render(proj())
    expect(svg).toContain('lHall')
    expect(svg).toContain('class="node-num" x="5" y="11">0<')
  })

  // Decompiled SCE sources #define almost nothing, so an empty name is the
  // common case there rather than an edge case. The name is the only
  // full-contrast line in the box, so it must never be the blank one.
  it('falls back to the number when a location has no symbolic name', () => {
    const p = proj()
    p.nodes[0]!.name = ''
    const svg = render(p)
    expect(svg).toContain('class="node-name" x="5" y="31">0<')
    // and does not then say the number twice
    expect(svg).not.toContain('class="node-num" x="5" y="11">0<')
  })

  it('carries the source line so a click can reveal it', () => {
    expect(render(proj())).toContain('data-line="3"')
  })

  it('draws a static edge solid and a conditional edge dashed', () => {
    const svg = render(proj({ edges: [edge(0, 1, 'N'), edge(0, 1, 'S', 'conditional')] }))
    expect(svg).toContain('class="edge edge-static"')
    expect(svg).toContain('class="edge edge-conditional"')
  })

  it('renders a ghost edge in a visibly distinct style', () => {
    const svg = render(proj({ edges: [edge(0, 1, 'N', 'static', true)] }))
    expect(svg).toContain('class="edge edge-static edge-ghost"')
  })

  it('does not mark an ordinary edge as a ghost', () => {
    const svg = render(proj({ edges: [edge(0, 1, 'N')] }))
    expect(svg).not.toContain('edge-ghost')
  })

  it('puts the guard text in a title element for hover', () => {
    const svg = render(proj({ edges: [edge(0, 1, 'N', 'conditional')] }))
    expect(svg).toContain('<title>NOTZERO fDoor</title>')
  })

  it('renders an ambient edge as a badge rather than an edge from every node', () => {
    const svg = render(proj({ edges: [edge(null, 1, 'N', 'ambient')] }))
    expect(svg).toContain('class="ambient-badge"')
    expect(svg).not.toContain('class="edge edge-ambient"')
  })

  it('ghosts an inactive node', () => {
    const p = proj()
    p.nodes[1]!.active = false
    expect(render(p)).toContain('node-ghost')
  })

  it('escapes text so a description cannot inject markup', () => {
    const p = proj()
    p.nodes[0]!.title = '<script>alert(1)</script>'
    const svg = render(p)
    expect(svg).not.toContain('<script>')
    expect(svg).toContain('&lt;script&gt;')
  })

  const PAYLOAD = '<script>alert(1)</script>'

  describe.each([
    {
      label: 'node name',
      build: (p: MapProjection) => {
        p.nodes[0]!.name = PAYLOAD
        return p
      },
    },
    {
      label: 'node title',
      build: (p: MapProjection) => {
        p.nodes[0]!.title = PAYLOAD
        return p
      },
    },
    {
      label: 'edge guard',
      build: (p: MapProjection) => {
        p.edges = [{ ...edge(0, 1, 'N', 'conditional'), guard: PAYLOAD }]
        return p
      },
    },
    {
      label: 'object noun',
      build: (p: MapProjection) => {
        p.nodes[0]!.objects = [
          { id: 1, noun: PAYLOAD, text: '', potential: false, line: 1 },
        ]
        return p
      },
    },
  ])('escapes markup in $label', ({ build }) => {
    it('does not leak the raw payload and does emit the escaped form', () => {
      const svg = render(build(proj()))
      expect(svg).not.toContain('<script>')
      expect(svg).toContain('&lt;script&gt;')
    })
  })

  it('renders object badges for a location', () => {
    const p = proj()
    p.nodes[0]!.objects = [{ id: 5, noun: 'KEY', text: 'a key', potential: false, line: 9 }]
    expect(render(p)).toContain('KEY')
  })

  it('hides potential objects unless enabled', () => {
    const p = proj()
    p.nodes[0]!.objects = [{ id: 5, noun: 'KEY', text: '', potential: true, line: 9 }]
    expect(render(p, { showPotentialObjects: false })).not.toContain('KEY')
    expect(render(p, { showPotentialObjects: true })).toContain('KEY')
  })

  it('renders stubs for UP and DOWN', () => {
    const p = proj()
    p.nodes[0]!.stubs = [{ dir: 'UP', to: 1 }]
    expect(render(p)).toContain('class="stub"')
  })

  it('renders an empty projection without throwing', () => {
    expect(() => render(proj({ nodes: [], edges: [] }))).not.toThrow()
  })

  it('never renders an UP edge as if it were a planar one', () => {
    // It is drawn - see "vertical and in/out connections are drawn" below -
    // but it must always carry edge-nonplanar, because its path across the
    // page is arbitrary in a way a planar edge's is not.
    const svg = render(proj({ edges: [edge(0, 1, 'UP')] }))
    expect(svg).not.toContain('class="edge edge-static"')
    expect(svg).toContain('class="edge edge-static edge-nonplanar"')
  })

  it('offsets multiple object badges so they do not overlap', () => {
    const p = proj()
    p.nodes[0]!.objects = [
      { id: 1, noun: 'AAA', text: '', potential: false, line: 1 },
      { id: 2, noun: 'BBB', text: '', potential: false, line: 2 },
    ]
    const svg = render(p)
    expect(svg).toContain('x="5" y="49"')
    expect(svg).toContain('x="31" y="49"')
  })

  it('dims nodes that do not match the filter', () => {
    const svg = render(proj(), { filter: 'hall' })
    expect((svg.match(/node-dim/g) ?? []).length).toBe(1)
  })
})

describe('a displaced node explains itself', () => {
  // Displacement means the layout could not put the node where its exit
  // direction pointed, because that cell was taken. It says nothing about
  // the source, so it is never in the Problems panel - which is exactly
  // why the marking has to explain itself on the map. Reported from real
  // use: test.DSF displaces locations 56, 71, 74, 81 and 88, and the
  // author went looking for problems that were never going to be listed.
  const crowded = proj({
    nodes: [
      { id: 0, name: 'lA', title: 'A.', line: 3, objects: [], stubs: [], active: true },
      { id: 1, name: 'lB', title: 'B.', line: 4, objects: [], stubs: [], active: true },
      { id: 2, name: 'lC', title: 'C.', line: 5, objects: [], stubs: [], active: true },
    ],
    // Both 1 and 2 want the cell north of 0, so one of them is displaced.
    edges: [edge(0, 1, 'N'), edge(0, 2, 'N')],
  })

  it('marks the node the layout had to move', () => {
    expect(render(crowded)).toContain('node-displaced')
  })

  it('says why in the hover title, not only through a colour', () => {
    const svg = render(crowded)
    expect(svg).toMatch(/that cell was already taken/)
  })

  it('leaves the title of an undisplaced node alone', () => {
    const svg = render(proj())
    expect(svg).toContain('<title>The hall.</title>')
    expect(svg).not.toContain('node-displaced')
  })
})

describe('map-only markings do not borrow the warning colour', () => {
  // editorWarning-foreground means "there is a problem with your code" in
  // every other VS Code surface. A layout artefact using it sends authors
  // to the Problems panel for an entry that does not exist.
  it('styles a displaced node without editorWarning-foreground', async () => {
    const { readFileSync } = await import('node:fs')
    const css = readFileSync('src/webview/style.css', 'utf8')
    const rule = /\.node-displaced[^}]*\{[^}]*\}/.exec(css)
    expect(rule).not.toBeNull()
    expect(rule![0]).not.toContain('editorWarning')
  })

  it('disables text selection on the canvas so a drag pans instead', async () => {
    const { readFileSync } = await import('node:fs')
    const css = readFileSync('src/webview/style.css', 'utf8')
    const rule = /#canvas\s*\{[^}]*\}/.exec(css)
    expect(rule).not.toBeNull()
    expect(rule![0]).toContain('user-select: none')
  })
})

describe('vertical and in/out connections are drawn', () => {
  // UP, DOWN, IN and OUT have no planar vector, so the layout cannot place
  // their two ends relative to each other and they used to render as a
  // stub letter only - leaving no way to see where the exit went. Reported
  // from real use: test.DSF location 2 goes D to location 3, and the two
  // were drawn apart with nothing joining them. The file has 24 such
  // edges out of 212.
  const vertical = (dir: MapEdge['dir']) =>
    proj({ edges: [edge(0, 1, dir)] })

  it('draws a line for each non-planar direction', () => {
    for (const dir of ['UP', 'DOWN', 'IN', 'OUT'] as const) {
      const svg = render(vertical(dir))
      expect(svg, dir).toContain('edge-nonplanar')
      expect((svg.match(/<line class="edge/g) ?? []).length, dir).toBe(1)
    }
  })

  it('marks it distinctly from a planar edge', () => {
    expect(render(proj())).not.toContain('edge-nonplanar')
  })

  it('names the direction on hover, since the line itself cannot show it', () => {
    expect(render(vertical('UP'))).toContain('<title>UP to 1</title>')
  })

  it('keeps a conditional vertical readable as both', () => {
    const svg = render(proj({ edges: [edge(0, 1, 'DOWN', 'conditional')] }))
    expect(svg).toContain('edge-conditional')
    expect(svg).toContain('edge-nonplanar')
    // The guard still reaches the tooltip alongside the direction.
    expect(svg).toContain('NOTZERO fDoor')
  })

  it('still draws planar edges as before', () => {
    const svg = render(proj())
    expect((svg.match(/<line class="edge/g) ?? []).length).toBe(1)
    expect(svg).toContain('edge-static')
  })
})

describe('the toolbar is not drawn over', () => {
  // The canvas was absolutely positioned with a hardcoded 34px top offset
  // standing in for the toolbar height. Adding a control, or a narrow
  // panel wrapping the toolbar onto a second row, makes any fixed offset
  // wrong and the map covers the controls. Reported from real use.
  it('lays the panel out as a column rather than offsetting by a fixed height', async () => {
    const { readFileSync } = await import('node:fs')
    const css = readFileSync('src/webview/style.css', 'utf8')
    const canvas = /#canvas\s*\{[^}]*\}/.exec(css)![0]
    expect(canvas).not.toMatch(/inset:[^;]*\d+px/)
    // The toolbar and the stage below it are the two rows of a flex column,
    // so the stage begins wherever the toolbar ends however tall it is.
    const body = /body\s*\{[^}]*\}/.exec(css)![0]
    expect(body).toContain('flex-direction: column')
    const stage = /#stage\s*\{[^}]*\}/.exec(css)![0]
    expect(stage).toContain('flex: 1 1 auto')
  })
})
