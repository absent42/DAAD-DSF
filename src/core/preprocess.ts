import { splitLines, stripComment } from './text'
import type { Problem } from './model'
import { range } from './model'

export interface PreLine {
  text: string
  line: number
  /** False when excluded by the active build target. */
  active: boolean
}

export interface RawDefine {
  name: string
  rawValue: string
  line: number
  start: number
  end: number
}

export interface PreprocessResult {
  lines: PreLine[]
  targets: string[]
  defines: RawDefine[]
  problems: Problem[]
  /** True when the source contains a #include directive. See analyze.ts. */
  hasIncludes: boolean
}

const RE_IFDEF = /^\s*#ifdef\s+"?([\w-]+)"?/
const RE_IFNDEF = /^\s*#ifndef\s+"?([\w-]+)"?/
const RE_ELSE = /^\s*#else\b/
const RE_ENDIF = /^\s*#endif\b/
const RE_DEFINE = /^\s*#define\s+(\w+)\s+(.+?)\s*$/
// #include is a documented DRC directive. Multi-file analysis is out of
// scope, but a symbol defined only in the included file must not be
// reported as undefined - see hasIncludes below and collectDiagnostics.
const RE_INCLUDE = /^\s*#include\b/
// Catch-all for the remaining DRC directives: #extern, #int, #sfx, #gfx,
// #incbin, #hex, #dw, #db, #classic, #debug, #echo and any future addition.
// It is tested after the specific directives above (including #include,
// which still matches this pattern too), and every match is dropped from
// the line stream.
const RE_OTHER_DIRECTIVE = /^\s*#[A-Za-z]\w*\b/

const RE_USERPTR = /^\s*#userptr\s+(-?\d+)/i
const RE_DB = /^\s*#(?:db|defb)\s+(-?\d+)/i
const RE_DW = /^\s*#(?:dw|defw)\s+(-?\d+)/i
const RE_HEX = /^\s*#hex\s+"([^"]*)"/i
const RE_IFDEF_BARE = /^\s*#(?:ifdef|ifndef)\s+([A-Za-z_]\w*)\s*$/

/**
 * Conditional compilation changes the map itself. In rabenstein.dsf,
 * location 21 exists only on the plus3 and esxdos builds. DRC receives
 * these defines on its command line, so the file alone cannot determine
 * the active target; it is supplied by the caller.
 */
export function preprocess(
  text: string,
  target: string | null,
): PreprocessResult {
  const lines: PreLine[] = []
  const targets: string[] = []
  const defines: RawDefine[] = []
  const problems: Problem[] = []
  let hasIncludes = false

  /** Stack of enclosing active states. */
  const stack: boolean[] = []
  /** Whether the current branch has already been taken, for #else. */
  const taken: boolean[] = []
  let active = true
  // Names #define'd on an active line. A per-target constant is written by
  // defining the same name once in each #ifdef branch, and only one branch
  // is ever active, so only active lines are counted here - see
  // rabenstein.dsf's "nographics", defined once under plus3 and once under
  // esxdos.
  const definedNames = new Set<string>()

  const seen = (name: string) => {
    if (!targets.includes(name)) targets.push(name)
  }
  // null means no target is defined, which is what DRC does when it is
  // given no defines on its command line - the shipped build. It used to
  // mean "the first target found in the file", which made that build
  // unreachable: a source whose only #ifdef is "DEBUG" could be viewed
  // only as the debug build, never as the game that ships.
  const effective = (): string | null => target

  const raw = splitLines(text)
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i]!
    let m: RegExpExecArray | null

    if ((m = RE_IFDEF.exec(line)) !== null) {
      seen(m[1]!)
      if (active) {
        const bare = RE_IFDEF_BARE.exec(line)
        if (bare !== null) {
          problems.push({
            code: 'ifdef-label-unquoted',
            severity: 'warning',
            message: `#ifdef and #ifndef need the label in quotes: "${bare[1]}".`,
            range: range(i, 0, line.length),
          })
        }
      }
      const hit: boolean = active && m[1] === effective()
      stack.push(active)
      taken.push(hit)
      active = hit
      continue
    }

    if ((m = RE_IFNDEF.exec(line)) !== null) {
      seen(m[1]!)
      if (active) {
        const bare = RE_IFDEF_BARE.exec(line)
        if (bare !== null) {
          problems.push({
            code: 'ifdef-label-unquoted',
            severity: 'warning',
            message: `#ifdef and #ifndef need the label in quotes: "${bare[1]}".`,
            range: range(i, 0, line.length),
          })
        }
      }
      const hit: boolean = active && m[1] !== effective()
      stack.push(active)
      taken.push(hit)
      active = hit
      continue
    }

    if (RE_ELSE.test(line)) {
      if (stack.length === 0) {
        problems.push({
          code: 'unbalanced-else',
          severity: 'error',
          message: '#else without a matching #ifdef',
          range: range(i, 0, line.length),
        })
        continue
      }
      const outer = stack[stack.length - 1]!
      const already = taken[taken.length - 1]!
      active = outer && !already
      taken[taken.length - 1] = already || active
      continue
    }

    if (RE_ENDIF.test(line)) {
      if (stack.length === 0) {
        problems.push({
          code: 'unbalanced-endif',
          severity: 'error',
          message: '#endif without a matching #ifdef or #ifndef',
          range: range(i, 0, line.length),
        })
        continue
      }
      active = stack.pop()!
      taken.pop()
      continue
    }

    if ((m = RE_DEFINE.exec(stripComment(line))) !== null) {
      if (active) {
        const name = m[1]!
        const start = line.indexOf(name)
        defines.push({
          name,
          rawValue: m[2]!.replace(/^"(.*)"$/, '$1'),
          line: i,
          start,
          end: start + name.length,
        })
        if (definedNames.has(name)) {
          problems.push({
            code: 'duplicate-define',
            severity: 'warning',
            message: `"${name}" is already defined.`,
            range: range(i, 0, line.length),
          })
        }
        definedNames.add(name)
      }
      continue
    }

    // Range checks on inline data. Values are literal in every corpus file;
    // a symbolic one is left alone rather than guessed at.
    if (active) {
      const ranged: Array<[RegExpExecArray | null, string, number, number]> = [
        [RE_USERPTR.exec(line), '#userptr', 0, 9],
        [RE_DB.exec(line), '#db', 0, 255],
        [RE_DW.exec(line), '#dw', 0, 65535],
      ]
      for (const [m2, name, lo, hi] of ranged) {
        if (m2 === null) continue
        const value = Number(m2[1])
        if (value >= lo && value <= hi) continue
        problems.push({
          code: 'directive-value-out-of-range',
          severity: 'warning',
          message: `${name} takes a value in the range ${lo}-${hi}, not ${value}.`,
          range: range(i, 0, line.length),
        })
      }

      const hex = RE_HEX.exec(line)
      if (hex !== null && hex[1]!.length % 2 !== 0) {
        problems.push({
          code: 'hex-odd-length',
          severity: 'warning',
          message:
            `#hex needs an even number of digits; "${hex[1]}" has ${hex[1]!.length}.`,
          range: range(i, 0, line.length),
        })
      }
    }

    if (RE_INCLUDE.test(line)) hasIncludes = true

    if (RE_OTHER_DIRECTIVE.test(line)) continue

    lines.push({ text: line, line: i, active })
  }

  if (stack.length > 0) {
    problems.push({
      code: 'unclosed-ifdef',
      severity: 'error',
      message: `${stack.length} unclosed #ifdef or #ifndef block(s)`,
      range: range(raw.length - 1, 0, 0),
    })
  }

  return { lines, targets, defines, problems, hasIncludes }
}
