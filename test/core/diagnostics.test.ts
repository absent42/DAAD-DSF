import { describe, it, expect } from 'vitest'
import { analyze } from '../../src/core/analyze'
import { DIAGNOSTIC_CODES, DRC_CODES } from '../../src/core/diagnostics'

const codes = (src: string) => analyze(src).problems.map((p) => p.code)
const sev = (src: string, code: string) =>
  analyze(src).problems.find((p) => p.code === code)?.severity

const OBJROW = '_ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _'

describe('errors', () => {
  it('reports an unknown condact', () => {
    expect(codes('/PRO 0\n> _ _ NOTAREALOP 1')).toContain('unknown-condact')
    expect(sev('/PRO 0\n> _ _ NOTAREALOP 1', 'unknown-condact')).toBe('error')
  })

  it('reports too many condact arguments', () => {
    expect(codes('/PRO 0\n> _ _ AT 1 2 3')).toContain('condact-arity')
  })

  it('reports an undefined symbol in a condact argument', () => {
    expect(codes('/PRO 0\n> _ _ AT lNowhere')).toContain('undefined-symbol')
  })

  it('reports an unresolvable symbolic /CON destination', () => {
    expect(codes('/CON\n/0\nN lNowhere')).toContain('undefined-symbol')
  })

  it('reports an unresolvable symbolic /OBJ start location', () => {
    expect(codes(`/OBJ\n/0 lNowhere 1 ${OBJROW} KEY _`)).toContain('undefined-symbol')
  })

  it('reports a define cycle', () => {
    expect(codes('#define a b\n#define b a')).toContain('cyclic-define')
  })
})

describe('warnings', () => {
  it('reports a symbol used as two kinds', () => {
    // 100 is an author flag. A value of 0-63 would be a DAAD system flag,
    // which is expected to carry another kind's value - see below.
    const src = '#define x 100\n/PRO 0\n> _ _ AT x\n      SET x'
    expect(codes(src)).toContain('symbol-kind-conflict')
    expect(sev(src, 'symbol-kind-conflict')).toBe('warning')
  })

  it('reports a define referencing an unknown symbol as a warning', () => {
    const src = '#define a MISSING'
    expect(codes(src)).toContain('unresolved-define')
    expect(sev(src, 'unresolved-define')).toBe('warning')
  })

  it('reports too few condact arguments as a warning, not an error', () => {
    const src = '/PRO 0\n> _ _ AT'
    expect(codes(src)).toContain('condact-args-missing')
    expect(sev(src, 'condact-args-missing')).toBe('warning')
  })

  it('reports an exit to a location that does not exist', () => {
    expect(codes('/VOC\nN 2 noun\n/CON\n/0\nN 99')).toContain('exit-to-unknown-location')
  })

  it('reports a one-way exit', () => {
    const src = '/VOC\nN 2 noun\nS 3 noun\n/CON\n/0\nN 1\n/1'
    expect(codes(src)).toContain('one-way-exit')
  })

  it('does not report a reciprocal pair', () => {
    const src = '/VOC\nN 2 noun\nS 3 noun\n/CON\n/0\nN 1\n/1\nS 0'
    expect(codes(src)).not.toContain('one-way-exit')
  })

  it('reports a location unreachable from the start', () => {
    const src = '/VOC\nN 2 noun\n/CON\n/0\n/1\n/2\nN 1'
    expect(codes(src)).toContain('unreachable-location')
  })

  it('reports a mis-decoded document', () => {
    expect(codes('/LTX\n/0 "ARBOL �"')).toContain('encoding-replacement-char')
  })

  it('reports a location with an /LTX entry but no /CON entry', () => {
    const src = '/VOC\nN 2 noun\n/LTX\n/0 "A room."\n/1 "Orphan."\n/CON\n/0\nN 0'
    expect(codes(src)).toContain('location-missing-from-con')
  })

  it('does not report a location that has a /CON entry', () => {
    const src = '/VOC\nN 2 noun\n/LTX\n/0 "A room."\n/CON\n/0\nN 0'
    expect(codes(src)).not.toContain('location-missing-from-con')
  })

  it('does not report an unreachable location when nothing is connected at all', () => {
    // A source with no exits anywhere is not yet a map, so stay quiet.
    expect(codes('/CON\n/0\n/1')).not.toContain('unreachable-location')
  })

  it('does not report a component reached only through a process GOTO', () => {
    // Location 0, the start, has no /CON exits of its own - it is left
    // through a GOTO in a process table, as a title screen typically is.
    const src = [
      '/VOC', 'N 2 noun', 'S 3 noun',
      '/CON', '/0', '/1', 'N 2', '/2', 'S 1',
      '/PRO 0', '> _ _ GOTO 1',
    ].join('\n')
    expect(codes(src)).not.toContain('unreachable-location')
  })

  it('still reports a location that no exit and no GOTO reaches', () => {
    const src = [
      '/VOC', 'N 2 noun', 'S 3 noun',
      // Location 3 is given a way out, so it is a room the author built and
      // never connected - not an exitless container, which is by design.
      '/CON', '/0', '/1', 'N 2', '/2', 'S 1', '/3', 'N 0',
      '/PRO 0', '> _ _ GOTO 1',
    ].join('\n')
    expect(codes(src)).toContain('unreachable-location')
  })

  it('does not crash or seed a location for an indirected GOTO', () => {
    const src = [
      '/VOC', 'N 2 noun', 'S 3 noun',
      '/CON', '/0', 'N 1', '/1', 'S 0', '/2', 'N 0',
      '/PRO 0', '> _ _ GOTO @f',
    ].join('\n')
    expect(() => codes(src)).not.toThrow()
    expect(codes(src)).toContain('unreachable-location')
  })

  it('does not double-report an LTX-only orphan as unreachable', () => {
    const src = '/VOC\nN 2 noun\nS 3 noun\n/LTX\n/0 "A room."\n/1 "Orphan."\n/CON\n/0\nN 0'
    const all = codes(src)
    expect(all).toContain('location-missing-from-con')
    expect(all).not.toContain('unreachable-location')
  })
})

describe('conservatism', () => {
  it('does not report a lowercase direction word, which DRC folds to upper case', () => {
    const src = '/VOC\nW 5 noun\n/CON\n/0\nw 1\n/1'
    const all = codes(src)
    expect(all).not.toContain('unknown-direction')
    expect(all).not.toContain('undefined-symbol')
  })

  it('does not report indirection as an unresolved symbol', () => {
    expect(codes('#define f 1\n/PRO 0\n> _ _ MES @f')).not.toContain('undefined-symbol')
  })

  it('does not report DRC auto-defined symbols', () => {
    const all = codes('#define Turns_TAB "COLS-13"\n/PRO 0\n> _ _ EQ 100 LAST_OBJECT')
    expect(all).not.toContain('undefined-symbol')
    expect(all).not.toContain('cyclic-define')
    expect(all).not.toContain('unresolved-define')
  })

  it('does not report a vocabulary-word condact argument as a symbol', () => {
    expect(codes('/PRO 0\n> _ _ SYNONYM CLIMB UP')).not.toContain('undefined-symbol')
  })

  it('accepts a quoted inline message as one argument', () => {
    const all = codes('/PRO 0\n> _ _ MESSAGE "It tastes good!"')
    expect(all).not.toContain('condact-arity')
    expect(all).not.toContain('undefined-symbol')
  })

  it('skips connectivity warnings for ghost locations', () => {
    const src = [
      '/VOC', 'N 2 noun', 'S 3 noun', '/CON', '/0', 'N 1', '/1', 'S 0',
      '#ifdef "a"', '#endif', '#ifdef "b"', '/9', '#endif',
    ].join('\n')
    expect(codes(src)).not.toContain('unreachable-location')
  })

  it('does not report one-way-exit for an exit row excluded by the active build target', () => {
    const src = [
      '/VOC', 'N 2 noun', 'S 3 noun',
      '/CON', '/20', '#ifdef "plus3"', 'N 21', '#endif',
      '/21', '#ifdef "plus3"', 'S 20', '#endif',
    ].join('\n')
    expect(analyze(src, { target: 'c64' }).problems.map((p) => p.code))
      .not.toContain('one-way-exit')
  })

  it('does not report one-way-exit for an active exit into a ghost location', () => {
    const src = [
      '/VOC', 'N 2 noun', 'S 3 noun',
      '/CON', '/0', 'N 1', '#ifdef "a"', '#endif', '#ifdef "b"', '/1', '#endif',
    ].join('\n')
    expect(analyze(src, { target: 'a' }).problems.map((p) => p.code))
      .not.toContain('one-way-exit')
  })

  it('downgrades undefined-symbol from an error to a warning when the file has an #include', () => {
    const src = '#include "shared.dsh"\n/PRO 0\n> _ _ AT lFromHeader'
    const problems = analyze(src).problems
    const p = problems.find((x) => x.code === 'undefined-symbol')
    expect(p?.severity).toBe('warning')
  })

  it('keeps undefined-symbol an error when the file has no #include', () => {
    const src = '/PRO 0\n> _ _ AT lNowhere'
    const p = analyze(src).problems.find((x) => x.code === 'undefined-symbol')
    expect(p?.severity).toBe('error')
  })

  it('does not disable the last-good fallback for a file with #include and an otherwise-undefined symbol', () => {
    const src = '#include "shared.dsh"\n/PRO 0\n> _ _ AT lFromHeader'
    const model = analyze(src)
    expect(model.problems.some((p) => p.severity === 'error')).toBe(false)
  })

  it('exposes every emitted code in DIAGNOSTIC_CODES for settings generation', () => {
    const src = [
      '/VOC', 'BAD 255 noun', '/PRO 0', '> _ _ NOTAREALOP 1',
    ].join('\n')
    for (const c of codes(src)) expect(DIAGNOSTIC_CODES).toContain(c)
  })
})

describe('DAAD reserved pseudo-locations', () => {
  // LISTAT CARRIED / LISTAT WORN are ordinary DAAD - CARRIED is location 254
  // and WORN is 253. Reported from real use on test.DSF line 1368.
  it('does not report LISTAT CARRIED or LISTAT WORN as undefined', () => {
    const src = '/PRO 5\n> I _ SYSMESS 9\n      LISTAT CARRIED\n      LISTAT WORN\n      DONE'
    const codes = analyze(src).problems.map((p) => p.code)
    expect(codes).not.toContain('undefined-symbol')
  })

  it('accepts every reserved pseudo-location wherever a location is expected', () => {
    for (const word of ['CARRIED', 'WORN', 'NOTCREATED', 'NOT_CREATED', 'HERE']) {
      const codes = analyze(`/PRO 5\n> _ _ LISTAT ${word}`).problems.map((p) => p.code)
      expect(codes, `${word} must not be undefined`).not.toContain('undefined-symbol')
    }
  })

  it('still reports a genuinely undefined symbol in the same position', () => {
    const codes = analyze('/PRO 5\n> _ _ LISTAT lNowhere').problems.map((p) => p.code)
    expect(codes).toContain('undefined-symbol')
  })
})

describe('locations that are not rooms', () => {
  const codes2 = (src: string) => analyze(src).problems.map((p) => p.code)

  // DAAD has no container object. The idiom is to spend a spare location as
  // the inside of the box and start objects there, declaring it in /CON with
  // no exits. Reported from real use on test.DSF, locations 4 and 94.
  it('does not report an exitless container location as unreachable', () => {
    const src = ['/VOC', 'N 2 noun', 'S 3 noun',
      '/OBJ', '/4 _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ "a coin"',
      '/CON', '/0', 'N 1', '/1', 'S 0', '/4'].join('\n')
    expect(codes2(src)).not.toContain('unreachable-location')
  })

  // The start screen is built the same way - declared with no exits and
  // left by a GOTO - so it is never itself the thing reported, even when
  // the rest of the map really is orphaned.
  it('never names the exitless start screen as unreachable', () => {
    const src = ['/VOC', 'N 2 noun', 'S 3 noun',
      '/CON', '/0', '/1', 'N 2', '/2', 'S 1'].join('\n')
    const messages = analyze(src).problems.map((p) => p.message)
    expect(messages.some((m) => m.startsWith('Location 0 is not reachable'))).toBe(false)
  })

  // The fridge in test.DSF: a container location that its author also gave
  // a way out of, so "has no exits" alone does not identify it. What marks
  // it as in use is that objects are PLACEd into it and it is LISTATed.
  it('does not report a container that also has a safety exit', () => {
    const src = ['/VOC', 'N 2 noun', 'S 3 noun',
      '/CON', '/0', 'N 1', '/1', 'S 0', '/4', 'N 0',
      '/PRO 0', '> _ _ PLACE 3 4', 'LISTAT 4'].join('\n')
    expect(codes2(src)).not.toContain('unreachable-location')
  })

  // The defect worth reporting survives: the same shape with nothing
  // referring to the location at all. That is test.DSF location 75, a
  // dead-end corridor built with a way out that nothing leads into.
  it('still reports a room you can leave but never enter', () => {
    const src = ['/VOC', 'N 2 noun', 'S 3 noun',
      '/CON', '/0', 'N 1', '/1', 'S 0', '/4', 'N 0'].join('\n')
    expect(codes2(src)).toContain('unreachable-location')
  })
})

describe('system flags carry another kind by design', () => {
  const codes3 = (src: string) => analyze(src).problems.map((p) => p.code)

  // Flag 38 is the player's current location, so reading it with AT and
  // setting it with LET is how the engine is driven, not a name used for
  // two different things. Reported from real use on test.DSF line 26.
  it('does not report a system flag used as both a location and a flag', () => {
    const src = '#define fPlayer 38\n/PRO 0\n> _ _ AT fPlayer\n      LET fPlayer 5'
    expect(codes3(src)).not.toContain('symbol-kind-conflict')
  })

  // Flag 51 is the currently referenced object number. test.DSF line 36.
  it('does not report a system flag used as both an object and a flag', () => {
    const src = '#define fRefObject 51\n/PRO 0\n> _ _ PRESENT fRefObject\n      LET fRefObject 2'
    expect(codes3(src)).not.toContain('symbol-kind-conflict')
  })

  it('accepts every system flag number but nothing above the range', () => {
    const conflicting = (n: number) =>
      `#define f ${n}\n/PRO 0\n> _ _ AT f\n      LET f 1`
    for (const n of [0, 25, 38, 51, 54, 63]) {
      expect(codes3(conflicting(n)), `flag ${n}`).not.toContain('symbol-kind-conflict')
    }
    for (const n of [64, 100, 255]) {
      expect(codes3(conflicting(n)), `flag ${n}`).toContain('symbol-kind-conflict')
    }
  })

  // MES @fThugs prints the message numbered by flag fThugs, so fThugs is
  // a flag at that use site and not a message. Without this, test.DSF's
  // fThugs and fCats - author flags holding a location - were reported as
  // used as both flag and message.
  it('counts an indirected argument as a flag, not the condact\'s own kind', () => {
    const src = '#define fThugs 117\n/PRO 0\n> _ _ MES @fThugs\n      LET fThugs 1'
    expect(codes3(src)).not.toContain('symbol-kind-conflict')
  })

  it('still reports the same symbol when the argument is not indirected', () => {
    const src = '#define fThugs 117\n/PRO 0\n> _ _ MES fThugs\n      LET fThugs 1'
    expect(codes3(src)).toContain('symbol-kind-conflict')
  })
})

describe('DRC_CODES', () => {
  it('is a subset of DIAGNOSTIC_CODES', () => {
    const missing = DRC_CODES.filter((c) => !(DIAGNOSTIC_CODES as readonly string[]).includes(c))
    expect(missing).toEqual([])
  })
})
