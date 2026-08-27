import type { AdventureModel, Problem, Severity } from './model'
import { range } from './model'
import { lookupCondact } from './condacts'
import { ARG_KINDS, isWordArg } from './argKinds'
import { DRC_AUTO_DEFINED, RESERVED_LOCATIONS, isSystemFlag } from './symbols'
import { hasReplacementChar } from './text'
import { drcChecks } from './drcChecks'

export const DIAGNOSTIC_CODES = [
  // errors
  'unknown-condact', 'condact-arity', 'undefined-symbol', 'cyclic-define',
  'voc-value-range', 'voc-duplicate', 'voc-bad-type', 'obj-columns',
  'unbalanced-endif', 'unbalanced-else', 'unclosed-ifdef',
  // warnings. one-way-exit means no return exit exists at all; the
  // wrong-direction variant needs the direction lexicon and is emitted by
  // the map layer under the asymmetric-exit code, filtered by the same
  // settings toggles.
  'symbol-kind-conflict', 'exit-to-unknown-location', 'location-missing-from-con',
  'unreachable-location', 'asymmetric-exit', 'one-way-exit',
  'encoding-replacement-char', 'unknown-direction', 'unresolved-define',
  'condact-args-missing', 'voc-malformed',
  'location-out-of-range', 'object-out-of-range',
  'message-out-of-range', 'sysmess-out-of-range',
  'chance-out-of-range', 'window-out-of-range', 'param-value-out-of-range',
  'entry-word-unknown', 'condact-word-unknown', 'obj-word-unknown',
  'indirection-not-allowed', 'deprecated-condact', 'xpicture-target',
  'obj-start-invalid', 'obj-weight-out-of-range',
  'entries-not-consecutive', 'entry-duplicated',
  'table-overflow', 'message-too-long', 'connection-duplicate', 'connection-word-type',
  'label-undefined', 'label-wrong-process', 'label-too-far', 'label-duplicate',
  'duplicate-process',
  'duplicate-define', 'directive-value-out-of-range', 'hex-odd-length',
  'ifdef-label-unquoted',
] as const

/**
 * The errors that mean the file could not be understood. Everything else,
 * including every DRC parity check, leaves the model usable.
 *
 * Matching by code alone is not enough: obj-columns is emitted at both
 * 'error' (too few columns, the row is left unparsed) and 'warning' (extra
 * leading columns, the row is still fully built and usable). The governing
 * rule is that 'error' means "this file cannot be understood," so a
 * problem is only ever model-blocking when its code is in this list AND
 * its severity is 'error' - see the two call sites below and in
 * analyze.ts, both of which check both conditions.
 */
export const MODEL_BLOCKING_CODES: readonly string[] = [
  'unbalanced-endif', 'unbalanced-else', 'unclosed-ifdef',
  'cyclic-define', 'obj-columns',
]

/**
 * The codes governed by daad.diagnostics.drcSeverity: every code in
 * DIAGNOSTIC_CODES that mirrors a DRC compiler diagnostic, i.e. every
 * check added by Tasks 4 through 13 of the DRC parity plan. Codes that
 * predate that work are excluded even though DRC would also reject some
 * of them - things like unknown-condact, undefined-symbol, the voc-* and
 * unbalanced-* families, symbol-kind-conflict, one-way-exit and
 * asymmetric-exit - because they were not introduced as parity checks.
 * test/core/diagnostics.test.ts asserts every entry here is also in
 * DIAGNOSTIC_CODES, so the two lists cannot silently drift apart.
 */
export const DRC_CODES: readonly string[] = [
  'location-out-of-range', 'object-out-of-range', 'message-out-of-range',
  'sysmess-out-of-range', 'chance-out-of-range', 'window-out-of-range',
  'param-value-out-of-range', 'entry-word-unknown', 'condact-word-unknown',
  'obj-word-unknown', 'indirection-not-allowed', 'deprecated-condact',
  'xpicture-target', 'obj-start-invalid', 'obj-weight-out-of-range',
  'entries-not-consecutive', 'entry-duplicated', 'table-overflow',
  'message-too-long', 'connection-duplicate', 'connection-word-type',
  'label-undefined', 'label-wrong-process', 'label-too-far',
  'label-duplicate', 'duplicate-process', 'duplicate-define',
  'directive-value-out-of-range', 'hex-odd-length', 'ifdef-label-unquoted',
]

const RE_SYMBOL = /^@?([A-Za-z_]\w*)$/

export function collectDiagnostics(
  model: AdventureModel,
  sourceText: string,
): Problem[] {
  const out: Problem[] = []
  const known = new Set(model.symbols.map((s) => s.name))
  const isKnown = (name: string) =>
    known.has(name) ||
    DRC_AUTO_DEFINED.includes(name) ||
    RESERVED_LOCATIONS.includes(name.toUpperCase())

  // A #include pulls in symbols this analyser cannot see - multi-file
  // analysis is out of scope - so an apparently undefined symbol may simply
  // be defined in the included file. Reporting it as an 'error' would both
  // bypass every daad.diagnostics.* toggle (errors always show, see
  // refreshDiagnostics in src/extension/providers.ts) and permanently
  // disable the last-good-model fallback for this file, since
  // DocumentStore only treats an error-free parse as clean. Downgrading to
  // 'warning' keeps the signal - most undefined-symbol reports are still
  // real mistakes - without either of those two side effects.
  const undefinedSymbolSeverity: Severity = model.hasIncludes ? 'warning' : 'error'
  const undefinedSymbolMessage = (name: string) =>
    model.hasIncludes
      ? `"${name}" is not defined in this file. An #include is present and not analysed, so it may be defined there.`
      : `"${name}" is not defined.`

  // --- errors ---

  for (const table of model.processes) {
    for (const entry of table.entries) {
      for (const c of entry.condacts) {
        const meta = lookupCondact(c.op)
        if (meta === undefined) {
          out.push({
            code: 'unknown-condact',
            severity: 'error',
            message: `Unknown condact "${c.op}".`,
            range: c.range,
          })
          continue
        }
        if (c.args.length > meta.arity) {
          out.push({
            code: 'condact-arity',
            severity: 'error',
            message: `${meta.name} takes ${meta.arity} argument(s), got ${c.args.length}.`,
            range: c.range,
          })
        } else if (c.args.length < meta.arity) {
          // Older dialects omit optional arguments, so this is a warning.
          out.push({
            code: 'condact-args-missing',
            severity: 'warning',
            message: `${meta.name} usually takes ${meta.arity} argument(s), got ${c.args.length}.`,
            range: c.range,
          })
        }
        c.args.forEach((arg, i) => {
          if (arg === '_') return
          if (isWordArg(c.op, i)) return
          const m = RE_SYMBOL.exec(arg)
          if (m === null) return
          if (!isKnown(m[1]!)) {
            out.push({
              code: 'undefined-symbol',
              severity: undefinedSymbolSeverity,
              message: undefinedSymbolMessage(m[1]!),
              range: c.range,
            })
          }
        })
      }
    }
  }

  // DRC also rejects an unresolvable symbol in a /CON destination or an
  // /OBJ start column, and these are what the map depends on most.
  for (const loc of model.locations) {
    if (!loc.active) continue
    for (const e of loc.exits) {
      if (e.dest !== null) continue
      const m = RE_SYMBOL.exec(e.destRaw)
      if (m !== null && !isKnown(m[1]!)) {
        out.push({
          code: 'undefined-symbol',
          severity: undefinedSymbolSeverity,
          message: undefinedSymbolMessage(m[1]!),
          range: e.range,
        })
      }
    }
  }

  for (const o of model.objects) {
    if (!o.active || o.start !== null) continue
    const m = RE_SYMBOL.exec(o.startRaw)
    if (m !== null && !isKnown(m[1]!)) {
      out.push({
        code: 'undefined-symbol',
        severity: undefinedSymbolSeverity,
        message: undefinedSymbolMessage(m[1]!),
        range: o.range,
      })
    }
  }

  for (const s of model.symbols) {
    if (s.cyclic) {
      out.push({
        code: 'cyclic-define',
        severity: 'error',
        message: `"${s.name}" is part of a #define reference cycle.`,
        range: s.defRange,
      })
      continue
    }
    if (s.value === null) {
      const names = s.rawValue.match(/[A-Za-z_]\w*/g) ?? []
      const unknown = names.filter((n) => !isKnown(n))
      // A value resting only on DRC auto-defined symbols such as COLS is
      // fine; its number is simply not knowable statically.
      if (unknown.length > 0) {
        out.push({
          code: 'unresolved-define',
          severity: 'warning',
          message: `"${s.name}" references ${unknown.join(', ')}, which is not defined.`,
          range: s.defRange,
        })
      }
    }
  }

  // --- warnings ---

  for (const s of model.symbols) {
    if (s.kinds.length > 1) {
      // A name for one of DAAD's system flags is expected to be used as
      // more than one kind: flag 38 holds the player's location, so
      // reading it with AT and setting it with LET is how the engine is
      // meant to be driven, not two meanings for one name.
      if (s.kinds.includes('flag') && isSystemFlag(s.value)) continue
      out.push({
        code: 'symbol-kind-conflict',
        severity: 'warning',
        message: `"${s.name}" is used as ${s.kinds.join(' and ')}.`,
        range: s.defRange,
      })
    }
  }

  // Ghost locations from other build targets are excluded from the
  // connectivity checks, but they still count as existing destinations.
  const ids = new Set(model.locations.map((l) => l.id))
  const activeIds = new Set(model.locations.filter((l) => l.active).map((l) => l.id))
  // An exit row itself excluded by the active build target (e.active ===
  // false, see connections.ts) is dropped here too: it is not a real
  // connection in this build, and reporting it (or reciprocity built on it)
  // would be exactly the false-positive this project exists to avoid.
  const exits = model.locations
    .filter((l) => l.active)
    .flatMap((l) => l.exits.map((e) => ({ from: l.id, ...e })))
    .filter((e) => e.active)

  for (const e of exits) {
    if (e.dest !== null && !ids.has(e.dest)) {
      out.push({
        code: 'exit-to-unknown-location',
        severity: 'warning',
        message: `Exit leads to location ${e.dest}, which has no /CON or /LTX entry.`,
        range: e.range,
      })
    }
    if (e.dirId === null) {
      out.push({
        code: 'unknown-direction',
        severity: 'warning',
        message: `"${e.dirWord}" is not in the vocabulary.`,
        range: e.range,
      })
    }
  }

  // One-way: A has an exit to B, but B has no exit back to A at all.
  // Whether a return exit points the opposite direction needs the
  // direction lexicon and is reported by the map layer as asymmetric-exit.
  // An exit into a ghost location (a location that belongs to another
  // build target - see Location.active) is skipped too: the ghost's own
  // exits are excluded above, so it can never show a "return exit" of its
  // own in this build, and flagging that as one-way would be a false
  // positive rather than a real one-way exit.
  for (const e of exits) {
    if (e.dest === null || !ids.has(e.dest) || !activeIds.has(e.dest)) continue
    const back = exits.some((o) => o.from === e.dest && o.dest === e.from)
    if (!back) {
      out.push({
        code: 'one-way-exit',
        severity: 'warning',
        message: `Location ${e.from} exits ${e.dirWord} to ${e.dest}, but ${e.dest} has no exit back to ${e.from}.`,
        range: e.range,
      })
    }
  }

  // /CON is not the whole map: a location reachable only through a
  // conditional GOTO in a process table (e.g. a title screen with no exits
  // of its own) is not unreachable. GOTO's argument is flag 38, so only a
  // literal number or a symbolic name resolving through the define table
  // can be pinned to a location; an @-indirected argument cannot, and is
  // skipped rather than guessed.
  const symbolValues = new Map(model.symbols.map((s) => [s.name, s.value]))
  const resolveLocation = (arg: string | undefined): number | null => {
    if (arg === undefined || arg.startsWith('@')) return null
    if (/^\d+$/.test(arg)) return Number(arg)
    const m = RE_SYMBOL.exec(arg)
    if (m === null) return null
    return symbolValues.get(m[1]!) ?? null
  }

  // DAAD has no container object that holds things by itself. The idiom is
  // to spend a location as the inside of the box, PLACE objects into it and
  // LISTAT / AUTOP / AUTOT against it, so the location is named throughout
  // the process tables while nothing in /CON ever leads to it - and that is
  // by design, not an omission. A location any condact names, or that an
  // object starts in, is therefore in deliberate use and cannot honestly be
  // called unreachable.
  const gotoRoots = new Set<number>()
  const usedAsStore = new Set<number>()
  for (const o of model.objects) {
    if (typeof o.start === 'number') usedAsStore.add(o.start)
  }
  for (const table of model.processes) {
    for (const entry of table.entries) {
      for (const c of entry.condacts) {
        const row = ARG_KINDS[c.op.toUpperCase()]
        if (row === undefined) continue
        for (const [i, kind] of row.entries()) {
          if (kind !== 'location') continue
          const value = resolveLocation(c.args[i])
          if (value === null) continue
          // GOTO is the one that also seeds reachability: the player really
          // is moved there, so whatever it exits to is reachable in turn.
          if (c.op.toUpperCase() === 'GOTO') gotoRoots.add(value)
          else usedAsStore.add(value)
        }
      }
    }
  }

  if (exits.length > 0) {
    const start = model.locations.find((l) => l.active)?.id
    if (start !== undefined) {
      const seen = new Set<number>([start, ...gotoRoots])
      const queue = [...seen]
      while (queue.length > 0) {
        const id = queue.shift()!
        for (const e of exits) {
          if (e.from === id && e.dest !== null && !seen.has(e.dest)) {
            seen.add(e.dest)
            queue.push(e.dest)
          }
        }
      }
      // DAAD has no container object, so an author who wants a box to hold
      // things spends a spare location as the inside of the box and moves
      // objects there. That location is declared in /CON with no exits, and
      // the start screen is built the same way. Neither is walkable, so
      // "not reachable" says nothing about either. Only a location the
      // author gave a way out of is a room in the first place, and that is
      // where the real defect lives: a room you can leave but never enter.
      const hasExit = new Set(exits.map((e) => e.from))
      for (const l of model.locations) {
        if (!l.active) continue
        // A location with no /CON entry at all is reported by
        // location-missing-from-con instead, which describes it more
        // precisely; reporting both is duplicate noise for one mistake.
        if (l.conRange === null) continue
        if (!hasExit.has(l.id)) continue
        if (usedAsStore.has(l.id)) continue
        if (!seen.has(l.id)) {
          out.push({
            code: 'unreachable-location',
            severity: 'warning',
            message: `Location ${l.id} is not reachable from location ${start} through /CON exits.`,
            range: l.conRange ?? l.textRange ?? range(0, 0, 0),
          })
        }
      }
    }
  }

  // A location described in /LTX but absent from /CON compiles, but the
  // engine has no connection row for it, which is almost always an omission.
  for (const l of model.locations) {
    if (!l.active) continue
    if (l.conRange === null && l.textRange !== null) {
      out.push({
        code: 'location-missing-from-con',
        severity: 'warning',
        message: `Location ${l.id} has an /LTX description but no /CON entry.`,
        range: l.textRange,
      })
    }
  }

  if (hasReplacementChar(sourceText)) {
    out.push({
      code: 'encoding-replacement-char',
      severity: 'warning',
      message:
        'This file contains replacement characters. DSF sources are Windows-1252. Set files.encoding to windows1252 for this language.',
      range: range(0, 0, 0),
    })
  }

  out.push(...drcChecks(model))

  for (const p of out) {
    if (p.severity === 'error' && MODEL_BLOCKING_CODES.includes(p.code)) p.blocksModel = true
  }

  return out
}
