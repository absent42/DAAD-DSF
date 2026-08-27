import { ViewState } from './state'
import { renderSvg } from './render'
import { attachInteraction } from './interaction'
import { renderLegend } from './legend'
import type { MapProjection } from '../core/map/project'

declare function acquireVsCodeApi(): {
  postMessage(msg: unknown): void
  getState(): unknown
  setState(state: unknown): void
}

const vscode = acquireVsCodeApi()
const CELL = 110

let state = new ViewState()
let showPotentialObjects = false
let selectedObject: number | null = null
let filter = ''
// True when the current projection is a last-good fallback (the live
// parse is broken and the map is showing older, still-clean geometry
// instead) - see the `stale` flag MapPanel.update() sends alongside the
// projection.
let lastGoodStale = false
// Set when a document first arrives, so draw() fits the map once.
let fitPending = true

const canvas = document.getElementById('canvas') as HTMLElement
const staleLabel = document.getElementById('stale') as HTMLElement
const warningsButton = document.getElementById('warnings') as HTMLButtonElement
const warningsPanel = document.getElementById('warningspanel') as HTMLElement
const targetSelect = document.getElementById('target') as HTMLSelectElement
const potentialBox = document.getElementById('potential') as HTMLInputElement
const freezeBox = document.getElementById('freeze') as HTMLInputElement
const relayoutButton = document.getElementById('relayout') as HTMLButtonElement
const resetViewButton = document.getElementById('resetview') as HTMLButtonElement
const legendButton = document.getElementById('legend') as HTMLButtonElement
const legendPanel = document.getElementById('legendpanel') as HTMLElement
const filterInput = document.getElementById('filter') as HTMLInputElement

function draw(): void {
  canvas.innerHTML = renderSvg(state, {
    cell: CELL,
    showPotentialObjects,
    selectedObject,
    filter,
  })
  // canvas.innerHTML replaces the whole subtree, including the <svg> the
  // pan/zoom transform was applied to. Without this, the viewport silently
  // resets to origin on every redraw (e.g. every live-typing update).
  interaction.reapply()

  // The <svg> is sized naturally now, so scale 1 shows a large map's
  // top-left corner rather than the whole thing. Fit once, when a document
  // first arrives - refitting on later updates would throw away the pan
  // and zoom the reader set while typing.
  if (fitPending) {
    fitPending = false
    interaction.resetView()
  }

  // Frozen-pending (an explicit user pause) and last-good fallback (a
  // broken parse) are independent reasons the map can be showing something
  // other than the latest source - both are surfaced together, in the text
  // label and as a visual tint on the canvas itself (spec 7.7: retained
  // geometry must be tinted as stale, not just labelled).
  const staleReasons: string[] = []
  if (state.isStale()) staleReasons.push('frozen')
  if (lastGoodStale) staleReasons.push('showing last good')
  staleLabel.textContent = staleReasons.length > 0 ? `stale (${staleReasons.join(', ')})` : ''
  canvas.classList.toggle('canvas-stale', lastGoodStale)

  drawWarnings()
}

/**
 * The count chip and the list behind it.
 *
 * Finding problems is what the author opened the map for, so the count is
 * the one element on the panel allowed to carry colour, and it is hidden
 * outright when there are none - the chip appearing is the signal, and a
 * clean map spends no space saying so. The messages themselves are rows in
 * a panel rather than a title attribute: as a tooltip they were reachable
 * only by hovering a few pixels of text, and by keyboard not at all.
 */
function drawWarnings(): void {
  const warnings = state.projection()?.warnings ?? []
  warningsButton.hidden = warnings.length === 0
  warningsButton.textContent =
    warnings.length === 1 ? '1 warning' : `${warnings.length} warnings`

  warningsPanel.replaceChildren(
    // textContent, not innerHTML: a warning message quotes symbols taken
    // from the source, so building this as markup would let a location
    // name inject into the panel.
    ...warnings.map((w) => {
      const row = document.createElement('button')
      row.className = 'warning-row'
      row.type = 'button'
      const line = document.createElement('span')
      line.className = 'warning-line'
      line.textContent = String(w.line + 1)
      const text = document.createElement('span')
      text.textContent = w.message
      row.append(line, text)
      row.addEventListener('click', () => {
        vscode.postMessage({ type: 'reveal', line: w.line })
      })
      return row
    }),
  )

  // A map can go clean while its list is open - fix a bad exit and the last
  // warning disappears - which would otherwise leave an empty panel floating
  // over the map with no control left to close it.
  if (warnings.length === 0) showWarnings(false)
}

function syncToolbar(): void {
  const projection = state.projection()
  if (projection === null) return
  targetSelect.innerHTML = ''
  // The build with no target defined is what DRC produces when given no
  // defines, so it is the game that ships and it has to be selectable.
  // Without this entry a source whose only #ifdef is "DEBUG" could be
  // viewed only as its debug build. The empty value round-trips to null.
  const base = document.createElement('option')
  base.value = ''
  base.textContent = '(none)'
  base.title = 'No target defined: the build DRC produces by default'
  base.selected = projection.activeTarget === null
  targetSelect.appendChild(base)

  for (const target of projection.targets) {
    const option = document.createElement('option')
    option.value = target
    option.textContent = target
    option.selected = target === projection.activeTarget
    targetSelect.appendChild(option)
  }
  targetSelect.disabled = projection.targets.length === 0
}

targetSelect.addEventListener('change', () => {
  // '' is the "(none)" entry; null is how no-target-defined is carried
  // everywhere else, so normalise here rather than letting an empty string
  // travel through the model as if it were a target name.
  const value = targetSelect.value
  vscode.postMessage({ type: 'setTarget', target: value === '' ? null : value })
})
potentialBox.addEventListener('change', () => {
  showPotentialObjects = potentialBox.checked
  draw()
})
freezeBox.addEventListener('change', () => {
  state.setFrozen(freezeBox.checked)
  draw()
})
relayoutButton.addEventListener('click', () => {
  // In manual update mode this is also the only path to fresh data.
  vscode.postMessage({ type: 'refresh' })
  state.relayout()
  draw()
})
filterInput.addEventListener('input', () => {
  filter = filterInput.value
  draw()
})

const interaction = attachInteraction(
  canvas,
  {
    onReveal: (line) => vscode.postMessage({ type: 'reveal', line }),
    onPin: (id, x, y) => {
      state.pin(id, x, y)
      vscode.postMessage({ type: 'pin', positions: state.pinnedRecord() })
    },
    onSelectObject: (id) => {
      selectedObject = id
      draw()
    },
  },
  CELL,
)

resetViewButton.addEventListener('click', () => {
  interaction.resetView()
})

// Filled once: the key is static, so there is nothing to keep in step with
// the projection.
legendPanel.innerHTML = renderLegend()

// Both panels occupy the same corner of the stage, so opening one closes
// the other rather than stacking a second sheet on top of the first.
const showLegend = (show: boolean) => {
  legendPanel.hidden = !show
  legendButton.setAttribute('aria-expanded', String(show))
  if (show) showWarnings(false)
}

const showWarnings = (show: boolean) => {
  warningsPanel.hidden = !show
  warningsButton.setAttribute('aria-expanded', String(show))
  if (show) showLegend(false)
}

legendButton.addEventListener('click', () => {
  showLegend(legendPanel.hidden)
})
warningsButton.addEventListener('click', () => {
  showWarnings(warningsPanel.hidden)
})

// Escape closes them, as it would any transient panel. Clicking the map does
// too: a panel covers part of what the reader is trying to look at, so
// reaching for the map is a clear enough signal to put it away.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    showLegend(false)
    showWarnings(false)
  }
})
canvas.addEventListener('pointerdown', () => {
  showLegend(false)
  showWarnings(false)
})

window.addEventListener('message', (event: MessageEvent) => {
  const msg = event.data as
    | {
        type: 'projection'
        projection: MapProjection
        stale?: boolean
        pins?: Record<string, { x: number; y: number; name: string }>
      }
    | { type: 'options'; showPotentialObjects: boolean }

  if (msg.type === 'projection') {
    // pins accompany only the first projection for a document, so an
    // ordinary update never resets the sticky view state, and the map is
    // only fitted when a document arrives rather than on every keystroke.
    if (msg.pins !== undefined) {
      state = new ViewState(msg.pins)
      fitPending = true
    }
    state.applyProjection(msg.projection)
    lastGoodStale = msg.stale ?? false
    syncToolbar()
  } else if (msg.type === 'options') {
    showPotentialObjects = msg.showPotentialObjects
    potentialBox.checked = msg.showPotentialObjects
  }
  draw()
})

vscode.postMessage({ type: 'ready' })
