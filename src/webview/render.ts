import type { ViewState } from './state'
import type { MapNode } from '../core/map/project'
import { VECTORS } from '../core/directions'

export interface RenderOptions {
  cell: number
  showPotentialObjects: boolean
  selectedObject: number | null
  /** Lowercased substring match against id, name and title. '' shows all. */
  filter: string
}

const NODE_W = 84
const NODE_H = 52
/**
 * Height of the box's top band, which carries the location number on the
 * left and the vertical-exit stubs on the right. Ruling it off is what
 * stops those two colliding: they used to be absolutely placed at the same
 * corner, so a three-digit location number ran into its own stub letters.
 */
const BAND_H = 15
/** Second rule, drawn only when the location holds something. */
const OBJ_BAND_Y = 39
const PAD = 5
/** Width reserved for the ambient dot when one is present. */
const AMBIENT_W = 11

const GRID_PATTERN_ID = 'daad-map-cell'

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * The squared field the locations are placed on.
 *
 * The layout is grid-based - one cell per step of movement, north up - but
 * nothing drew that grid, so the map was boxes floating in void: a pan had
 * nothing to move against, a displaced node had no visible cell it was
 * missing, and a map with no locations was a blank rectangle. The pattern
 * is anchored at the origin of the same coordinate space the nodes are
 * placed in, so a cell edge always falls exactly where a node's edge does.
 */
function grid(cell: number, x: number, y: number, w: number, h: number): string {
  return (
    `<defs><pattern id="${GRID_PATTERN_ID}" width="${cell}" height="${cell}" ` +
    `patternUnits="userSpaceOnUse">` +
    `<path class="grid-line" d="M${cell} 0 H0 V${cell}"/></pattern></defs>` +
    `<rect class="grid-field" x="${x}" y="${y}" width="${w}" height="${h}" ` +
    `fill="url(#${GRID_PATTERN_ID})"/>`
  )
}

export function renderSvg(state: ViewState, options: RenderOptions): string {
  const placements = state.positions()
  const projection = state.projection()
  if (projection === null || placements.length === 0) {
    // An empty map is still a sheet of squared paper rather than a blank
    // panel. It is also given real pixel dimensions: resetView() reads
    // width and height off this element, and the "100%" this used to emit
    // parsed as NaN, which slipped past its `w <= 0` guard and left the
    // viewport scaled by NaN.
    const side = options.cell * 4
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" class="map" ` +
      `viewBox="0 0 ${side} ${side}" width="${side}" height="${side}">` +
      grid(options.cell, 0, 0, side, side) +
      '</svg>'
    )
  }

  const byId = new Map(placements.map((p) => [p.id, p]))
  const nodesById = new Map(projection.nodes.map((n) => [n.id, n]))

  const cx = (id: number) => (byId.get(id)?.x ?? 0) * options.cell + NODE_W / 2
  const cy = (id: number) => (byId.get(id)?.y ?? 0) * options.cell + NODE_H / 2

  const xs = placements.map((p) => p.x * options.cell)
  const ys = placements.map((p) => p.y * options.cell)
  const minX = Math.min(...xs) - options.cell
  const minY = Math.min(...ys) - options.cell
  const width = Math.max(...xs) - minX + options.cell * 2
  const height = Math.max(...ys) - minY + options.cell * 2

  const parts: string[] = []

  for (const e of projection.edges) {
    if (e.to === null || !byId.has(e.to)) continue
    if (e.kind === 'ambient' || e.from === null) continue
    if (!byId.has(e.from)) continue
    // UP, DOWN, IN and OUT have no planar vector, so they cannot drive
    // placement: the grid puts their two ends wherever the planar exits
    // dictate, which may be anywhere relative to each other. The
    // connection is real all the same, and drawing only a stub letter
    // left no way to see where it went. So draw it, but dashed and
    // tinted, because the line's path across the page carries no
    // directional meaning the way a planar edge's does.
    const nonPlanar = e.dir !== null && VECTORS[e.dir] === null

    // A non-planar line needs to name its own direction; the stub letter
    // on the node cannot say which of several it belongs to.
    const tip = [nonPlanar ? `${e.dirWord} to ${e.to}` : '', e.guard]
      .filter(Boolean).join('\n')
    const title = tip ? `<title>${esc(tip)}</title>` : ''
    const classes = [
      'edge',
      `edge-${e.kind}`,
      nonPlanar ? 'edge-nonplanar' : '',
      e.ghost ? 'edge-ghost' : '',
    ].filter(Boolean).join(' ')
    parts.push(
      `<line class="${classes}" data-line="${e.line}" ` +
        `x1="${cx(e.from)}" y1="${cy(e.from)}" x2="${cx(e.to)}" y2="${cy(e.to)}">${title}</line>`,
    )
  }

  for (const p of placements) {
    const node = nodesById.get(p.id)
    if (node === undefined) continue
    const x = p.x * options.cell
    const y = p.y * options.cell

    const filter = options.filter.trim().toLowerCase()
    const matches =
      filter === '' ||
      `${node.id} ${node.name} ${node.title}`.toLowerCase().includes(filter)

    const classes = [
      'node',
      node.active ? '' : 'node-ghost',
      p.displaced ? 'node-displaced' : '',
      matches ? '' : 'node-dim',
    ].filter(Boolean).join(' ')

    parts.push(
      `<g class="${classes}" data-node-id="${node.id}" data-line="${node.line}" ` +
        `transform="translate(${x},${y})">`,
    )
    const objects = node.objects.filter(
      (o) => options.showPotentialObjects || !o.potential,
    )
    const ambient = projection.edges.some(
      (e) => e.kind === 'ambient' && e.to === node.id,
    )

    parts.push(`<rect class="node-box" width="${NODE_W}" height="${NODE_H}" rx="4"/>`)

    // Three tiers, ruled apart rather than merely sized apart. The number
    // and the stubs are metadata and share the top band; the name is the
    // only thing in the box set at full contrast, because it is the only
    // thing being scanned for; anything the location holds gets its own
    // band below. The second rule is drawn only when there is something to
    // rule off, so the presence of the line is itself information.
    parts.push(
      `<line class="node-rule" x1="0" y1="${BAND_H}" x2="${NODE_W}" y2="${BAND_H}"/>`,
    )
    if (objects.length > 0) {
      parts.push(
        `<line class="node-rule" x1="0" y1="${OBJ_BAND_Y}" x2="${NODE_W}" y2="${OBJ_BAND_Y}"/>`,
      )
    }

    // A decompiled source carries no #define for most of its locations, so
    // for roughly half of a real SCE the name is empty. The name tier is
    // the one full-contrast line in the box, and leaving it blank left
    // those boxes looking broken, so where there is no name the number
    // takes that line instead - it is the only identity the location has -
    // and the metadata band does not then repeat it.
    if (node.name === '') {
      parts.push(`<text class="node-name" x="${PAD}" y="31">${esc(String(node.id))}</text>`)
    } else {
      parts.push(`<text class="node-num" x="${PAD}" y="11">${esc(String(node.id))}</text>`)
      parts.push(`<text class="node-name" x="${PAD}" y="31">${esc(node.name)}</text>`)
    }
    // Displacement is a fact about the drawing, not about the adventure, so
    // say so on hover. Without this the dashed outline reads as a defect
    // the Problems panel has somehow failed to list.
    const note = p.displaced
      ? '\n(Drawn away from where its exit points: that cell was already taken.)'
      : ''
    parts.push(`<title>${esc(node.title + note)}</title>`)

    objects.slice(0, 3).forEach((o, i) => {
      const selected = options.selectedObject === o.id ? ' object-selected' : ''
      const potential = o.potential ? ' object-potential' : ''
      parts.push(
        `<text class="object-badge${potential}${selected}" data-object-id="${o.id}" ` +
          `data-line="${o.line}" x="${PAD + i * 26}" y="49">${esc(o.noun)}</text>`,
      )
    })

    // One right-anchored run rather than a stack: stacking them ran the
    // second stub down into the location name, and a location can have up
    // to four vertical exits. They yield the right-hand end of the band to
    // the ambient dot when there is one.
    if (node.stubs.length > 0) {
      const stubX = NODE_W - PAD - (ambient ? AMBIENT_W : 0)
      const dirs = node.stubs.map((s) => s.dir).join(' ')
      parts.push(
        `<text class="stub" x="${stubX}" y="11" text-anchor="end">${esc(dirs)}</text>`,
      )
    }

    if (ambient) {
      parts.push(`<circle class="ambient-badge" cx="${NODE_W - PAD - 3}" cy="8" r="3.5"/>`)
    }

    parts.push('</g>')
  }

  return (
    // The <svg> is given its natural size in pixels rather than 100%. At
    // 100% the browser fits the viewBox to the element itself, so resizing
    // the panel rescaled the map vertically and re-centred it horizontally
    // - the map appeared to zoom when the panel got taller and to scroll
    // when it got wider, on top of whatever pan and zoom the reader had
    // set. Sized naturally there is exactly one thing scaling the map, the
    // transform in interaction.ts, and a resize only reveals more or less
    // of it. Fitting is done there too, by resetView.
    `<svg xmlns="http://www.w3.org/2000/svg" class="map" ` +
    `viewBox="${minX} ${minY} ${width} ${height}" ` +
    `width="${width}" height="${height}">` +
    grid(options.cell, minX, minY, width, height) +
    parts.join('') +
    '</svg>'
  )
}

export type { MapNode }
