import type { Direction } from './directions'
import { OPPOSITE } from './directions'

const SUFFIX = '.daadmap.json'

export interface Sidecar {
  version: 1
  /**
   * undefined means the reader has not chosen, so the daad.buildTarget
   * setting applies. null is a choice in its own right - no target
   * defined, the build DRC produces with no defines - and must survive
   * the fall-through to that setting. JSON carries the distinction for
   * free: undefined is simply absent from the file.
   */
  buildTarget: string | null | undefined
  directions: Record<string, Direction>
  /** Keyed by location number as a string. name aids repair if ids shift. */
  positions: Record<string, { x: number; y: number; name: string }>
}

export function emptySidecar(): Sidecar {
  return { version: 1, buildTarget: undefined, directions: {}, positions: {} }
}

export function sidecarPathFor(sourcePath: string): string {
  return `${sourcePath}${SUFFIX}`
}

const isDirection = (v: unknown): v is Direction =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(OPPOSITE, v)

const isSafeKey = (k: string): boolean =>
  k !== '__proto__' && k !== 'constructor' && k !== 'prototype'

/** Never throws. A stale or hand-edited sidecar must not break the map. */
export function parseSidecar(json: string): Sidecar {
  const out = emptySidecar()
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return out
  }
  if (typeof raw !== 'object' || raw === null) return out
  const obj = raw as Record<string, unknown>
  if (obj['version'] !== 1) return out

  // An explicit null in the file is the "no target defined" choice; a
  // missing key means unchosen.
  if (typeof obj['buildTarget'] === 'string') out.buildTarget = obj['buildTarget']
  else if (obj['buildTarget'] === null && 'buildTarget' in obj) out.buildTarget = null

  const dirs = obj['directions']
  if (typeof dirs === 'object' && dirs !== null && !Array.isArray(dirs)) {
    for (const [k, v] of Object.entries(dirs)) {
      if (isSafeKey(k) && isDirection(v)) out.directions[k.toUpperCase()] = v
    }
  }

  const positions = obj['positions']
  if (typeof positions === 'object' && positions !== null && !Array.isArray(positions)) {
    for (const [k, v] of Object.entries(positions)) {
      if (!isSafeKey(k)) continue
      if (typeof v !== 'object' || v === null) continue
      const p = v as Record<string, unknown>
      if (!Number.isFinite(p['x']) || !Number.isFinite(p['y'])) continue
      out.positions[k] = {
        x: p['x'] as number,
        y: p['y'] as number,
        name: typeof p['name'] === 'string' ? p['name'] : '',
      }
    }
  }

  return out
}

export function serialiseSidecar(s: Sidecar): string {
  const normalised = {
    ...s,
    directions: Object.fromEntries(
      Object.entries(s.directions).map(([k, v]) => [k.toUpperCase(), v]),
    ),
  }
  return `${JSON.stringify(normalised, null, 2)}\n`
}
