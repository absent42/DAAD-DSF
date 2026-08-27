import type { RawDefine } from './preprocess'
import { evaluateDefines } from './expr'
import { argKindFor, isWordArg } from './argKinds'
import type {
  DefineSymbol, Location, ObjectDef, ProcessTable, Range, SymbolKind,
} from './model'
import { range } from './model'

export interface SymbolInput {
  defines: RawDefine[]
  processes: ProcessTable[]
  locations: Location[]
  objects: ObjectDef[]
}

const RE_SYMBOL = /^@?([A-Za-z_]\w*)$/

/**
 * Symbols DRC defines automatically per target. Their values depend on the
 * target or on compiler output, so they resolve to null here, but they
 * must never be reported as undefined. rabenstein.dsf relies on COLS.
 */
/**
 * DAAD's reserved pseudo-location words. These are literal location values,
 * not symbols: NOT_CREATED is 252, WORN 253, CARRIED 254 and HERE 255. They
 * are legal wherever a location number is expected - `LISTAT CARRIED` lists
 * what the player is holding - so they must never be reported as undefined
 * and must never be recorded as a reference to a same-named define.
 */
export const RESERVED_LOCATIONS: readonly string[] = [
  'NOTCREATED', 'NOT_CREATED', 'WORN', 'CARRIED', 'HERE',
]

/**
 * Flags 0-63 are DAAD's system flags; 64 upwards are the author's own.
 * Many of the system ones hold a value belonging to another kind, so using
 * the same name as both a flag and a location, object or message is
 * ordinary DAAD rather than a clash of two meanings. Flag 38 is the
 * player's current location, 51 the currently referenced object, 54 that
 * object's location, 27 the second object's location, 25 and 50 object
 * numbers, and 42 a message number.
 */
export const SYSTEM_FLAG_MAX = 63

export function isSystemFlag(value: number | null): boolean {
  return value !== null && value >= 0 && value <= SYSTEM_FLAG_MAX
}

export const DRC_AUTO_DEFINED: readonly string[] = [
  'ZX', 'C64', 'MSX', 'MSX2', 'PC', 'AMIGA', 'ST', 'CPC', 'PCW',
  'bit8', 'bit16', 'COLS', 'ROWS',
  'LAST_OBJECT', 'LAST_LOCATION', 'NUM_OBJECTS', 'NUM_LOCATIONS',
]

/**
 * Kind is the union of kinds inferred across all use sites. A symbol used
 * as both a location and a flag yields two kinds, which the diagnostics
 * pass reports as a conflict.
 */
export function buildSymbols(input: SymbolInput): DefineSymbol[] {
  const { values, cycles } = evaluateDefines(input.defines)

  const byName = new Map<string, DefineSymbol>()
  for (const d of input.defines) {
    byName.set(d.name, {
      name: d.name,
      rawValue: d.rawValue,
      value: values[d.name] ?? null,
      cyclic: cycles.includes(d.name),
      kinds: [],
      defRange: range(d.line, d.start, d.end),
      refs: [],
    })
  }

  const noteUse = (raw: string, kind: SymbolKind | null, r: Range) => {
    const m = RE_SYMBOL.exec(raw)
    if (m === null) return
    if (RESERVED_LOCATIONS.includes(m[1]!.toUpperCase())) return
    const sym = byName.get(m[1]!)
    if (sym === undefined) return
    sym.refs.push(r)
    // An indirected argument names the flag that holds the value, not the
    // thing the condact expects: MES @fThugs prints the message numbered
    // by flag fThugs, so fThugs is a flag there and never a message.
    const actual = raw.startsWith('@') ? 'flag' : kind
    if (actual !== null && !sym.kinds.includes(actual)) sym.kinds.push(actual)
  }

  for (const table of input.processes) {
    for (const entry of table.entries) {
      for (const condact of entry.condacts) {
        condact.args.forEach((arg, i) => {
          // Vocabulary-word arguments are not symbol references.
          if (isWordArg(condact.op, i)) return
          noteUse(arg, argKindFor(condact.op, i), condact.range)
        })
      }
    }
  }

  for (const loc of input.locations) {
    for (const exit of loc.exits) noteUse(exit.destRaw, 'location', exit.range)
  }

  for (const obj of input.objects) {
    // start is a reserved marker (CARRIED, WORN, NOTCREATED) when startRaw
    // names that keyword rather than a location symbol. Only a resolved
    // numeric start or a still-unresolved symbolic start (null) should be
    // treated as a symbol reference; the markers must not reach noteUse,
    // since a user #define could legally share that keyword's name.
    if (obj.start === null || typeof obj.start === 'number') {
      noteUse(obj.startRaw, 'location', obj.range)
    }
  }

  const out = [...byName.values()]
  for (const sym of out) if (sym.kinds.length === 0) sym.kinds.push('constant')
  return out
}

export function resolverFor(
  symbols: DefineSymbol[],
): (name: string) => number | null {
  // #define labels are case sensitive, unlike vocabulary words.
  const index = new Map(symbols.map((s) => [s.name, s.value]))
  return (name) => index.get(name) ?? null
}
