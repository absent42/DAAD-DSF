/**
 * The map's key.
 *
 * Every swatch is drawn with the same CSS classes the map itself uses, so a
 * restyle cannot leave the key describing colours that are no longer there.
 * What a shared stylesheet cannot prevent is the key falling silent about a
 * newly added marking, so legend.test.ts checks the entries here against the
 * class selectors in style.css and fails on any that is undocumented.
 */

export type SwatchShape = 'line' | 'box' | 'text' | 'dot' | 'grid'

export interface LegendEntry {
  /** Classes applied to the swatch, and the ones this entry documents. */
  classes: string
  shape: SwatchShape
  label: string
  description: string
}

export const LEGEND: readonly LegendEntry[] = [
  {
    classes: 'grid-line',
    shape: 'grid',
    label: 'One cell, one step',
    description:
      'The map is laid out on a compass grid with north up, so a location one cell north of another is one move north of it.',
  },
  {
    classes: 'edge edge-static',
    shape: 'line',
    label: 'Exit',
    description:
      'A connection listed in /CON. The direction it is drawn is the direction you travel.',
  },
  {
    classes: 'edge edge-conditional',
    shape: 'line',
    label: 'Conditional exit',
    description:
      'A GOTO in a process table that only fires when a condition holds. Hover the line for the condition.',
  },
  {
    classes: 'edge edge-nonplanar',
    shape: 'line',
    label: 'Up, down, in or out',
    description:
      'A real connection the grid cannot place, so the path it takes across the map means nothing. Hover for the direction.',
  },
  {
    classes: 'edge edge-static edge-ghost',
    shape: 'line',
    label: 'Exit in another build target',
    description:
      'Behind an #ifdef for a target other than the one selected above. Shown faded rather than hidden.',
  },
  {
    classes: '',
    shape: 'box',
    label: 'Location',
    description:
      'Its number, then the name you gave it with #define. A location with no name - most of a decompiled SCE - shows its number on that line instead.',
  },
  {
    classes: 'node-displaced',
    shape: 'box',
    label: 'Approximate placement',
    description:
      'Drawn away from where its exit points, because that cell was already taken. This is about the drawing, not your source, so it is never in the Problems panel.',
  },
  {
    classes: 'node-ghost',
    shape: 'box',
    label: 'Location in another build target',
    description: 'Behind an #ifdef for a target other than the one selected above.',
  },
  {
    classes: 'node-dim',
    shape: 'box',
    label: 'Filtered out',
    description: 'Does not match what you typed in the filter box.',
  },
  {
    classes: 'object-badge',
    shape: 'text',
    label: 'Object here',
    description: 'Starts at this location in /OBJ. Click it to highlight it.',
  },
  {
    classes: 'object-badge object-potential',
    shape: 'text',
    label: 'Object possibly here',
    description:
      'Put here by a condact rather than starting here. Shown only while Potential objects is ticked.',
  },
  {
    classes: 'object-badge object-selected',
    shape: 'text',
    label: 'Selected object',
    description: 'The object you last clicked, marked everywhere it can be.',
  },
  {
    classes: 'stub',
    shape: 'text',
    label: 'Vertical exit',
    description:
      'A U, D, IN or OUT leaving this location, shown on the box as well as by its line.',
  },
  {
    classes: 'ambient-badge',
    shape: 'dot',
    label: 'Reachable from anywhere',
    description:
      'A GOTO here that is not guarded by an AT, so no one exit leads to it and no line can be drawn.',
  },
  {
    classes: 'node-box',
    shape: 'box',
    label: 'Stale map',
    description:
      'When the panel is outlined and faded, the file no longer parses and this is the last map that did.',
  },
]

function swatch(entry: LegendEntry): string {
  switch (entry.shape) {
    case 'line':
      return (
        `<svg class="swatch" width="36" height="12" aria-hidden="true">` +
        `<line class="${entry.classes}" x1="1" y1="6" x2="35" y2="6"/></svg>`
      )
    case 'box':
      return (
        `<svg class="swatch" width="36" height="20" aria-hidden="true">` +
        `<g class="${entry.classes}">` +
        `<rect class="node-box" x="1" y="1" width="34" height="18" rx="3"/>` +
        `</g></svg>`
      )
    case 'text':
      return (
        `<svg class="swatch" width="36" height="14" aria-hidden="true">` +
        `<text class="${entry.classes}" x="1" y="10">KEY</text></svg>`
      )
    case 'dot':
      return (
        `<svg class="swatch" width="36" height="12" aria-hidden="true">` +
        `<circle class="${entry.classes}" cx="18" cy="6" r="4"/></svg>`
      )
    case 'grid':
      // Two crossings rather than one, so the swatch reads as a repeating
      // field instead of a corner.
      return (
        `<svg class="swatch" width="36" height="20" aria-hidden="true">` +
        `<path class="${entry.classes}" d="M12 0V20M24 0V20M0 10H36"/></svg>`
      )
  }
}

/** All content here is authored, not user data, so there is nothing to escape. */
export function renderLegend(): string {
  return LEGEND.map(
    (e) =>
      `<div class="legend-row">${swatch(e)}` +
      `<div class="legend-text"><b>${e.label}</b><span>${e.description}</span></div>` +
      `</div>`,
  ).join('')
}
