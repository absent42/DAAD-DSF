import { describe, it, expect } from 'vitest'
import { preprocess } from '../../src/core/preprocess'

const active = (src: string, target: string | null) =>
  preprocess(src, target).lines.filter((l) => l.active).map((l) => l.text.trim())

describe('preprocess', () => {
  it('includes a matching ifdef branch', () => {
    expect(active('#ifdef "plus3"\n/21\n#endif', 'plus3')).toEqual(['/21'])
  })

  it('excludes a non-matching ifdef branch but keeps the line', () => {
    const r = preprocess('#ifdef "plus3"\n/21\n#endif', 'c64')
    expect(r.lines.filter((l) => l.active).map((l) => l.text.trim())).toEqual([])
    expect(r.lines.some((l) => l.text.trim() === '/21' && !l.active)).toBe(true)
  })

  it('inverts ifndef', () => {
    expect(active('#ifndef "c64"\nX\n#endif', 'plus3')).toEqual(['X'])
    expect(active('#ifndef "c64"\nX\n#endif', 'c64')).toEqual([])
  })

  it('handles else', () => {
    const src = '#ifdef "plus3"\nA\n#else\nB\n#endif'
    expect(active(src, 'plus3')).toEqual(['A'])
    expect(active(src, 'c64')).toEqual(['B'])
  })

  it('handles nesting, keeping an inner branch inactive inside an inactive outer', () => {
    const src = '#ifdef "c64"\n#ifdef "plus3"\nX\n#endif\n#endif'
    expect(active(src, 'plus3')).toEqual([])
  })

  it('collects every target symbol seen', () => {
    const r = preprocess('#ifdef "next"\n#endif\n#ifndef "c64"\n#endif', null)
    expect(r.targets).toEqual(['next', 'c64'])
  })

  // No target given means no target defined, which is what DRC compiles
  // with no defines on its command line. It used to mean "the first target
  // found", which made the shipped build of a source whose only #ifdef is
  // "DEBUG" impossible to see. Reported from real use.
  it('takes no branch when no target is given, as DRC does with no defines', () => {
    const src = '#ifdef "next"\nA\n#endif\n#ifdef "c64"\nB\n#endif'
    expect(active(src, null)).toEqual([])
  })

  it('still lists every target it saw, so they can be offered for selection', () => {
    const src = '#ifdef "next"\nA\n#endif\n#ifdef "c64"\nB\n#endif'
    expect(preprocess(src, null).targets).toEqual(['next', 'c64'])
  })

  it('takes an #ifndef branch when no target is defined', () => {
    // The other half of the same rule: the default build is exactly the
    // one where nothing is defined, so #ifndef guards are live there.
    expect(active('#ifndef "DEBUG"\nA\n#endif', null)).toEqual(['A'])
  })

  it('collects defines with their source positions', () => {
    const r = preprocess('#define lHall 3', null)
    expect(r.defines).toEqual([
      { name: 'lHall', rawValue: '3', line: 0, start: 8, end: 13 },
    ])
  })

  it('collects a quoted expression define verbatim', () => {
    const r = preprocess('#define Turns_TAB "COLS-13"', null)
    expect(r.defines[0]!.rawValue).toBe('COLS-13')
  })

  it('reports an unbalanced endif', () => {
    const r = preprocess('#endif', null)
    expect(r.problems.map((p) => p.code)).toContain('unbalanced-endif')
  })

  it('reports an unclosed ifdef', () => {
    const r = preprocess('#ifdef "next"\nA', null)
    expect(r.problems.map((p) => p.code)).toContain('unclosed-ifdef')
  })

  it('drops directive lines from output but keeps ordinary lines', () => {
    const r = preprocess('#extern "MLV.BIN"\nA', null)
    expect(r.lines.map((l) => l.text)).toEqual(['A'])
  })

  it('drops every other DRC directive, such as #classic or #echo', () => {
    const r = preprocess('#classic\n#echo "hi"\n#gfx\nA', null)
    expect(r.lines.map((l) => l.text)).toEqual(['A'])
  })

  it('strips comments from define values', () => {
    const r = preprocess('#define lHall 3 ; the main hall', null)
    expect(r.defines[0]!.rawValue).toBe('3')
  })

  it('preserves quoted values when stripping define comments', () => {
    const r = preprocess('#define Turns_TAB "COLS-13" ; note', null)
    expect(r.defines[0]!.rawValue).toBe('COLS-13')
  })

  it('ignores comments in ifdef directives', () => {
    expect(active('#ifdef "next" ; comment\nA\n#endif', 'next')).toEqual(['A'])
  })

  it('retains comments in emitted PreLine text', () => {
    const r = preprocess('content here ; with comment', null)
    expect(r.lines[0]!.text).toBe('content here ; with comment')
  })

  it('reports an unbalanced else', () => {
    const r = preprocess('#else', null)
    expect(r.problems.map((p) => p.code)).toContain('unbalanced-else')
  })

  it('records hasIncludes when the source contains a #include', () => {
    expect(preprocess('#include "shared.dsh"\nA', null).hasIncludes).toBe(true)
  })

  it('leaves hasIncludes false when there is no #include', () => {
    expect(preprocess('#classic\nA', null).hasIncludes).toBe(false)
  })

  it('drops the #include line from output like any other directive', () => {
    const r = preprocess('#include "shared.dsh"\nA', null)
    expect(r.lines.map((l) => l.text)).toEqual(['A'])
  })
})

describe('directive diagnostics', () => {
  const codes = (src: string) => preprocess(src, null).problems.map((p) => p.code)

  it('reports the same #define name twice', () => {
    expect(codes('#define a 1\n#define a 2')).toContain('duplicate-define')
  })

  // The same name defined once per branch is how a per-target constant is
  // written, and only one branch is ever active.
  it('does not report a define repeated across #ifdef branches', () => {
    const src = '#ifdef "x"\n#define a 1\n#endif\n#ifdef "y"\n#define a 2\n#endif'
    expect(preprocess(src, 'x').problems.map((p) => p.code))
      .not.toContain('duplicate-define')
  })

  it('reports #userptr outside 0-9', () => {
    expect(codes('#userptr 12')).toContain('directive-value-out-of-range')
  })

  it('reports #db above 255', () => {
    expect(codes('#db 300')).toContain('directive-value-out-of-range')
  })

  it('reports #dw above 65535', () => {
    expect(codes('#dw 70000')).toContain('directive-value-out-of-range')
  })

  it('accepts values inside the range', () => {
    const all = codes('#userptr 9\n#db 255\n#dw 65535')
    expect(all).not.toContain('directive-value-out-of-range')
  })

  it('reports an odd-length #hex literal', () => {
    expect(codes('#hex "ABC"')).toContain('hex-odd-length')
  })

  it('accepts an even-length #hex literal', () => {
    expect(codes('#hex "ABCD"')).not.toContain('hex-odd-length')
  })

  it('reports an unquoted #ifdef label', () => {
    expect(codes('#ifdef next\n#endif')).toContain('ifdef-label-unquoted')
  })
})
