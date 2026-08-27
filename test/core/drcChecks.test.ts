import { describe, it, expect } from 'vitest'
import { analyze } from '../../src/core/analyze'
import { countsFor, tableIsCheckable } from '../../src/core/drcChecks'

describe('table counts', () => {
  it('counts only locations active for the selected target', () => {
    const src = '/LTX\n/0 "a"\n#ifdef "x"\n/1 "b"\n#endif'
    expect(countsFor(analyze(src, { target: null })).locations).toBe(1)
    expect(countsFor(analyze(src, { target: 'x' })).locations).toBe(2)
  })

  it('counts messages, system messages and objects', () => {
    const src = '/MTX\n/0 "m"\n/STX\n/0 "s"\n/1 "s"\n/OBJ\n/0 _ 1 _ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ KEY _'
    const c = countsFor(analyze(src))
    expect(c.messages).toBe(1)
    expect(c.sysMessages).toBe(2)
    expect(c.objects).toBe(1)
  })
})

describe('tableIsCheckable', () => {
  // An empty table means "not present in this file", not "no id is legal".
  it('refuses to check against an empty table', () => {
    expect(tableIsCheckable(analyze('/CON\n/0'), 0)).toBe(false)
  })

  it('checks against a populated table', () => {
    expect(tableIsCheckable(analyze('/CON\n/0'), 3)).toBe(true)
  })

  // A symbol or a whole table may live in an unanalysed included file.
  it('refuses to check anything when the file has an #include', () => {
    expect(tableIsCheckable(analyze('#include "x.dsh"\n/CON\n/0'), 3)).toBe(false)
  })
})

const codes = (src: string) => analyze(src).problems.map((p) => p.code)

// Two locations, two objects, two messages, two system messages, so an id
// of 2 or above is out of range and 0 or 1 is not.
const BASE = [
  '/VOC', 'N 2 verb', 'KEY 20 noun',
  '/MTX', '/0 "m0"', '/1 "m1"',
  '/STX', '/0 "s0"', '/1 "s1"',
  '/LTX', '/0 "Hall."', '/1 "Room."',
  '/OBJ',
  '/0 _ 1 _ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ KEY _',
  '/1 _ 1 _ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ KEY _',
  '/CON', '/0', 'N 1', '/1',
].join('\n')

const pro = (body: string) => `${BASE}\n/PRO 0\n${body}`

describe('semantic range checks', () => {
  it('reports a location id above the /LTX count', () => {
    expect(codes(pro('> _ _ AT 9'))).toContain('location-out-of-range')
  })

  it('accepts a location id inside the table', () => {
    expect(codes(pro('> _ _ AT 1'))).not.toContain('location-out-of-range')
  })

  it('accepts the pseudo-locations where DRC does', () => {
    // locno_ positions admit 252-255. PLACE's second argument is one.
    expect(codes(pro('> _ _ PLACE 0 254'))).not.toContain('location-out-of-range')
  })

  // The pseudo-location exemption is 252-255 only. A location argument of
  // 256 or more is a genuine out-of-range value, not a pseudo-location,
  // and must still be reported - previously the exemption had no upper
  // bound, so GOTO 300 against a 2-location file produced no diagnostic
  // at all (rangeChecks declined via the unbounded exemption, and
  // valueChecks' alreadyCovered wrongly believed rangeChecks had already
  // handled it). See the alreadyCovered fix in valueChecks.
  it('reports a location argument above the pseudo-location range', () => {
    expect(codes(pro('> _ _ GOTO 300'))).toContain('location-out-of-range')
  })

  it('still accepts pseudo-location 254 (CARRIED)', () => {
    expect(codes(pro('> _ _ GOTO 254'))).not.toContain('location-out-of-range')
    expect(codes(pro('> _ _ GOTO 254'))).not.toContain('param-value-out-of-range')
  })

  it('still accepts pseudo-location 255 (HERE)', () => {
    expect(codes(pro('> _ _ GOTO 255'))).not.toContain('location-out-of-range')
    expect(codes(pro('> _ _ GOTO 255'))).not.toContain('param-value-out-of-range')
  })

  it('reports an object id above the /OBJ count', () => {
    expect(codes(pro('> _ _ PRESENT 9'))).toContain('object-out-of-range')
  })

  it('reports a message id above the /MTX count', () => {
    expect(codes(pro('> _ _ MESSAGE 9'))).toContain('message-out-of-range')
  })

  it('reports a system message id above the /STX count', () => {
    expect(codes(pro('> _ _ SYSMESS 9'))).toContain('sysmess-out-of-range')
  })

  it('does not confuse the /STX and /MTX namespaces', () => {
    // Message 1 exists and system message 1 exists; neither is reported.
    const all = codes(pro('> _ _ MESSAGE 1\n      SYSMESS 1'))
    expect(all).not.toContain('message-out-of-range')
    expect(all).not.toContain('sysmess-out-of-range')
  })

  it('resolves a symbolic id before checking it', () => {
    expect(codes(`#define lFar 9\n${pro('> _ _ AT lFar')}`))
      .toContain('location-out-of-range')
  })

  it('never checks an indirected argument', () => {
    expect(codes(`#define f 9\n${pro('> _ _ AT @f')}`))
      .not.toContain('location-out-of-range')
  })

  it('says what the limit is', () => {
    const p = analyze(pro('> _ _ AT 9')).problems
      .find((x) => x.code === 'location-out-of-range')
    expect(p!.message).toBe('Location 9 does not exist. The file defines 2 (0-1).')
    expect(p!.severity).toBe('warning')
  })

  it('stays silent when the table is empty', () => {
    expect(codes('/PRO 0\n> _ _ MESSAGE 9')).not.toContain('message-out-of-range')
  })

  it('stays silent when the file has an #include', () => {
    expect(codes(`#include "x.dsh"\n${pro('> _ _ AT 9')}`))
      .not.toContain('location-out-of-range')
  })
})

describe('literal value ranges', () => {
  // These need no table, so they apply even to a file with an #include.
  it('reports CHANCE 0', () => {
    expect(codes('/PRO 0\n> _ _ CHANCE 0')).toContain('chance-out-of-range')
  })

  it('reports CHANCE 100', () => {
    expect(codes('/PRO 0\n> _ _ CHANCE 100')).toContain('chance-out-of-range')
  })

  it('accepts CHANCE 1 and CHANCE 99', () => {
    const all = codes('/PRO 0\n> _ _ CHANCE 1\n      CHANCE 99')
    expect(all).not.toContain('chance-out-of-range')
  })

  it('reports WINDOW 8', () => {
    expect(codes('/PRO 0\n> _ _ WINDOW 8')).toContain('window-out-of-range')
  })

  it('accepts WINDOW 0 and WINDOW 7', () => {
    const all = codes('/PRO 0\n> _ _ WINDOW 0\n      WINDOW 7')
    expect(all).not.toContain('window-out-of-range')
  })

  it('reports an argument above 255', () => {
    expect(codes('/PRO 0\n> _ _ LET 1 300')).toContain('param-value-out-of-range')
  })

  it('reports a negative argument', () => {
    expect(codes('/PRO 0\n> _ _ LET 1 -5')).toContain('param-value-out-of-range')
  })

  // isOutOfRange (like DRC's own type check) is solely an upper bound: a
  // negative value is "not out of range" by that rule, so rangeChecks
  // never reports it. alreadyCovered previously suppressed the generic
  // byte check anyway, on the weaker test of "could the typed check run"
  // rather than "did it report" - so MESSAGE -1 against a populated /MTX
  // produced no diagnostic at all, unlike the untyped LET -5 case above.
  it('reports a negative typed argument (MESSAGE) even though the typed range check is an upper bound only', () => {
    const all = codes('/MTX\n/0 "m"\n/1 "m"\n/PRO 0\n> _ _ MESSAGE -1')
    expect(all).toContain('param-value-out-of-range')
    expect(all).not.toContain('message-out-of-range')
  })

  it('accepts an in-range typed argument (MESSAGE) with the same table', () => {
    const all = codes('/MTX\n/0 "m"\n/1 "m"\n/PRO 0\n> _ _ MESSAGE 1')
    expect(all).not.toContain('message-out-of-range')
    expect(all).not.toContain('param-value-out-of-range')
  })

  it('accepts 0 and 255', () => {
    const all = codes('/PRO 0\n> _ _ LET 0 255')
    expect(all).not.toContain('param-value-out-of-range')
  })

  it('does not double-report an out-of-range id as a bad parameter value', () => {
    // 300 is both above 255 and above the message count; one finding is
    // enough, and the range check is the more specific of the two.
    const all = codes('/MTX\n/0 "m"\n/PRO 0\n> _ _ MESSAGE 300')
    expect(all).toContain('message-out-of-range')
    expect(all).not.toContain('param-value-out-of-range')
  })

  it('still reports a bad parameter value when the table is too empty to check', () => {
    // With no /MTX at all, tableIsCheckable is false (count is 0), so
    // Task 4's message-out-of-range cannot run - alreadyCovered must see
    // that and let the generic byte check speak instead.
    const all = codes('/PRO 0\n> _ _ MESSAGE 300')
    expect(all).not.toContain('message-out-of-range')
    expect(all).toContain('param-value-out-of-range')
  })

  it('still reports a bad parameter value when an #include makes the table unsound', () => {
    // tableIsCheckable is false here for the other reason: hasIncludes.
    // A populated /MTX makes the point that it is not the count at fault.
    const all = codes('#include "x.dsh"\n/MTX\n/0 "m"\n/PRO 0\n> _ _ MESSAGE 300')
    expect(all).not.toContain('message-out-of-range')
    expect(all).toContain('param-value-out-of-range')
  })

  it('never checks an indirected argument', () => {
    expect(codes('#define f 300\n/PRO 0\n> _ _ CHANCE @f'))
      .not.toContain('chance-out-of-range')
  })

  it('accepts a negative SKIP offset: DRC wraps it into a byte', () => {
    // DRC's USintactic.pas: negative SKIP values are normalised to
    // 256 + value before the range check, so -2 becomes 254.
    expect(codes('/PRO 0\n> _ _ SKIP -2')).not.toContain('param-value-out-of-range')
  })

  it('still rejects a SKIP offset the byte wrap cannot fix', () => {
    // 256 + -300 is -44, still negative, so this stays out of range.
    expect(codes('/PRO 0\n> _ _ SKIP -300')).toContain('param-value-out-of-range')
  })

  it('leaves an ordinary positive SKIP offset alone', () => {
    expect(codes('/PRO 0\n> _ _ SKIP 200')).not.toContain('param-value-out-of-range')
  })

  it('accepts XMESSAGE above 255: it has no upper bound', () => {
    expect(codes('/PRO 0\n> _ _ XMESSAGE 300')).not.toContain('param-value-out-of-range')
  })

  it('rejects a negative XMESSAGE value', () => {
    expect(codes('/PRO 0\n> _ _ XMESSAGE -1')).toContain('param-value-out-of-range')
  })

  it('accepts XMES above 255: it shares the XMESSAGE exemption', () => {
    expect(codes('/PRO 0\n> _ _ XMES 300')).not.toContain('param-value-out-of-range')
  })

  it('rejects a negative XMES value', () => {
    expect(codes('/PRO 0\n> _ _ XMES -1')).toContain('param-value-out-of-range')
  })

  it('still reports a non-exempt condact above 255, so the exemptions are narrow', () => {
    expect(codes('/PRO 0\n> _ _ LET 1 300')).toContain('param-value-out-of-range')
  })
})

describe('process entry vocabulary', () => {
  const VOC = '/VOC\nGET 20 verb\nKEY 30 noun\nVILLAGERS 40 noun'

  it('reports a verb absent from the vocabulary', () => {
    expect(codes(`${VOC}\n/PRO 0\n> NOPE _ DONE`)).toContain('entry-word-unknown')
  })

  it('reports a noun absent from the vocabulary', () => {
    expect(codes(`${VOC}\n/PRO 0\n> GET NOPE DONE`)).toContain('entry-word-unknown')
  })

  it('accepts a verb and noun that are present', () => {
    expect(codes(`${VOC}\n/PRO 0\n> GET KEY DONE`)).not.toContain('entry-word-unknown')
  })

  // DRC compares only the first five characters, upper-cased. Without this
  // every word longer than five letters is a false positive - 110 of them
  // on rabenstein.dsf alone.
  it('compares only the first five characters', () => {
    expect(codes(`${VOC}\n/PRO 0\n> GET VILLAGERS DONE`))
      .not.toContain('entry-word-unknown')
  })

  it('is case insensitive', () => {
    expect(codes(`${VOC}\n/PRO 0\n> get key DONE`)).not.toContain('entry-word-unknown')
  })

  it('ignores the blank placeholder in either column', () => {
    const all = codes(`${VOC}\n/PRO 0\n> _ _ DONE\n> * * DONE`)
    expect(all).not.toContain('entry-word-unknown')
  })

  it('reports the wrong word type', () => {
    // VILLAGERS is a noun with id 40, above DRC's MAX_CONVERTIBLE_NAME (39),
    // so it cannot stand in the verb column.
    expect(codes(`${VOC}\n/PRO 0\n> VILLAGERS _ DONE`)).toContain('entry-word-unknown')
  })

  it('names the word and the column', () => {
    const p = analyze(`${VOC}\n/PRO 0\n> NOPE _ DONE`).problems
      .find((x) => x.code === 'entry-word-unknown')
    expect(p!.message).toBe('"NOPE" is not a verb in /VOC.')
  })

  it('stays silent when there is no vocabulary to check against', () => {
    expect(codes('/PRO 0\n> NOPE _ DONE')).not.toContain('entry-word-unknown')
  })

  it('stays silent when the file has an #include', () => {
    expect(codes(`#include "x.dsh"\n${VOC}\n/PRO 0\n> NOPE _ DONE`))
      .not.toContain('entry-word-unknown')
  })

  describe('convertible noun in the verb column', () => {
    // DRC's USintactic.pas: a VOC_NOUN whose vocabulary value is at most
    // MAX_CONVERTIBLE_NAME (39, UConstants.pas) is accepted as a verb.
    // KEY sits mid-range (id 30) below the boundary the next two tests pin.
    it('accepts a mid-range convertible noun', () => {
      expect(codes(`${VOC}\n/PRO 0\n> KEY _ DONE`)).not.toContain('entry-word-unknown')
    })

    const BOUNDARY_VOC = '/VOC\nLOW39 39 noun\nHIGH40 40 noun'

    it('accepts a noun at id 39, the boundary', () => {
      expect(codes(`${BOUNDARY_VOC}\n/PRO 0\n> LOW39 _ DONE`))
        .not.toContain('entry-word-unknown')
    })

    it('reports a noun at id 40, one past the boundary', () => {
      expect(codes(`${BOUNDARY_VOC}\n/PRO 0\n> HIGH40 _ DONE`))
        .toContain('entry-word-unknown')
    })
  })
})

describe('condact and object vocabulary', () => {
  const VOC = '/VOC\nGET 20 verb\nKEY 30 noun\nRED 40 adjective\nIN 50 preposition\nFAST 60 adverb'
  const ROW = '_ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _'

  it('reports an unknown adjective argument', () => {
    expect(codes(`${VOC}\n/PRO 0\n> _ _ ADJECT1 NOPE`)).toContain('condact-word-unknown')
  })

  it('accepts a known adjective argument', () => {
    expect(codes(`${VOC}\n/PRO 0\n> _ _ ADJECT1 RED`)).not.toContain('condact-word-unknown')
  })

  it('checks each argument of SYNONYM', () => {
    expect(codes(`${VOC}\n/PRO 0\n> _ _ SYNONYM GET NOPE`)).toContain('condact-word-unknown')
  })

  it('accepts a verb or a noun as SYNONYM\'s first argument', () => {
    const all = codes(`${VOC}\n/PRO 0\n> _ _ SYNONYM KEY GET`)
    expect(all).not.toContain('condact-word-unknown')
  })

  it('checks the word type, not just presence', () => {
    // KEY is a noun, so it cannot be an ADJECT1.
    expect(codes(`${VOC}\n/PRO 0\n> _ _ ADJECT1 KEY`)).toContain('condact-word-unknown')
  })

  it('reports an unknown object noun', () => {
    expect(codes(`${VOC}\n/OBJ\n/0 _ 1 ${ROW} NOPE _`)).toContain('obj-word-unknown')
  })

  it('reports an unknown object adjective', () => {
    expect(codes(`${VOC}\n/OBJ\n/0 _ 1 ${ROW} KEY NOPE`)).toContain('obj-word-unknown')
  })

  it('accepts a known noun and adjective', () => {
    expect(codes(`${VOC}\n/OBJ\n/0 _ 1 ${ROW} KEY RED`)).not.toContain('obj-word-unknown')
  })

  it('ignores the blank placeholder in the adjective column', () => {
    expect(codes(`${VOC}\n/OBJ\n/0 _ 1 ${ROW} KEY _`)).not.toContain('obj-word-unknown')
  })

  it('stays silent when the file has an #include', () => {
    expect(codes(`#include "x.dsh"\n${VOC}\n/OBJ\n/0 _ 1 ${ROW} NOPE _`))
      .not.toContain('obj-word-unknown')
  })
})

describe('condact-word-unknown message for a numeric argument', () => {
  // Decompiled .SCE sources sometimes carry a vocabulary id where DSF
  // expects a word, e.g. "SYNONYM 14 29". DRC looks the raw text up in
  // /VOC and rejects it exactly like an unknown word - it is real data,
  // not a check defect - so only the message differs, saying what is
  // actually wrong instead of implying the tool mistook a number for text.
  const VOC = '/VOC\nGET 20 verb\nKEY 30 noun\nRED 40 adjective'

  it('names the id and explains the lookup for a numeric argument', () => {
    const p = analyze(`${VOC}\n/PRO 0\n> _ _ ADJECT1 14`).problems
      .find((x) => x.code === 'condact-word-unknown')
    expect(p!.message).toBe(
      'ADJECT1 takes a vocabulary word here, not the id 14. ' +
      'DRC resolves this argument by looking the word up in /VOC, so a number never matches.'
    )
  })

  it('keeps the existing wording for a word argument', () => {
    const p = analyze(`${VOC}\n/PRO 0\n> _ _ ADJECT1 NOPE`).problems
      .find((x) => x.code === 'condact-word-unknown')
    expect(p!.message).toBe('"NOPE" is not an adjective in /VOC.')
  })

  it('reports one finding per bad argument regardless of message form', () => {
    const found = codes(`${VOC}\n/PRO 0\n> _ _ SYNONYM 14 NOPE`)
      .filter((c) => c === 'condact-word-unknown')
    expect(found).toHaveLength(2)
  })
})

describe('misfires replaced by named checks', () => {
  // These two currently surface as undefined-symbol and
  // condact-args-missing, which look like coverage and are not.
  it('reports indirection outside the first argument', () => {
    expect(codes('#define f 1\n/PRO 0\n> _ _ PLACE 1 @f'))
      .toContain('indirection-not-allowed')
  })

  it('accepts indirection on the first argument', () => {
    expect(codes('#define f 1\n/PRO 0\n> _ _ MES @f'))
      .not.toContain('indirection-not-allowed')
  })

  it('names the deprecated condact, its replacement, and the gating flag', () => {
    const p = analyze('/PRO 0\n> _ _ XSAVE').problems
      .find((x) => x.code === 'deprecated-condact')
    expect(p!.message).toBe(
      'XSAVE is deprecated. Use SAVE instead. '
      + 'DRC rejects this only when compiling with -replace-xcondacts.'
    )
  })

  it('reports each deprecated condact', () => {
    for (const [old] of [['XSAVE'], ['XLOAD'], ['XBEEP']]) {
      expect(codes(`/PRO 0\n> _ _ ${old}`), old).toContain('deprecated-condact')
    }
  })

  it('reports XPICTURE on a target that cannot use it', () => {
    expect(analyze('#ifdef "amiga"\n#endif\n/PRO 0\n> _ _ XPICTURE 1', { target: 'amiga' })
      .problems.map((p) => p.code)).toContain('xpicture-target')
  })

  it('names the target, the supported list, and the gating flag', () => {
    const p = analyze('#ifdef "amiga"\n#endif\n/PRO 0\n> _ _ XPICTURE 1', { target: 'amiga' })
      .problems.find((x) => x.code === 'xpicture-target')
    expect(p!.message).toBe(
      'XPICTURE is not available on the "amiga" target. '
      + 'DRC accepts it only for CP4, C64, CPC, MSX. '
      + 'DRC rejects this only when compiling with -replace-xcondacts.'
    )
  })

  it('accepts XPICTURE on a target that can', () => {
    expect(analyze('#ifdef "c64"\n#endif\n/PRO 0\n> _ _ XPICTURE 1', { target: 'c64' })
      .problems.map((p) => p.code)).not.toContain('xpicture-target')
  })

  it('does not guess when no target is selected', () => {
    expect(codes('/PRO 0\n> _ _ XPICTURE 1')).not.toContain('xpicture-target')
  })
})

describe('object row values', () => {
  const ROW = '_ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _'
  const V = '/VOC\nKEY 30 noun'
  const L = '/LTX\n/0 "a"\n/1 "b"'

  it('reports a start location above the location count', () => {
    expect(codes(`${V}\n${L}\n/OBJ\n/0 9 1 ${ROW} KEY _`)).toContain('obj-start-invalid')
  })

  it('accepts a start location inside the table', () => {
    expect(codes(`${V}\n${L}\n/OBJ\n/0 1 1 ${ROW} KEY _`)).not.toContain('obj-start-invalid')
  })

  it('accepts the three pseudo-locations and the blank placeholder', () => {
    for (const start of ['252', '253', '254', 'NOTCREATED', 'WORN', 'CARRIED', '_']) {
      expect(codes(`${V}\n${L}\n/OBJ\n/0 ${start} 1 ${ROW} KEY _`), start)
        .not.toContain('obj-start-invalid')
    }
  })

  it('reports a weight above 63', () => {
    expect(codes(`${V}\n${L}\n/OBJ\n/0 0 64 ${ROW} KEY _`))
      .toContain('obj-weight-out-of-range')
  })

  it('accepts a weight of 63', () => {
    expect(codes(`${V}\n${L}\n/OBJ\n/0 0 63 ${ROW} KEY _`))
      .not.toContain('obj-weight-out-of-range')
  })

  it('says what the limit is', () => {
    const p = analyze(`${V}\n${L}\n/OBJ\n/0 0 64 ${ROW} KEY _`).problems
      .find((x) => x.code === 'obj-weight-out-of-range')
    expect(p!.message).toBe('Object weight 64 is above the maximum of 63.')
  })

  it('stays silent about the start location when there are no locations', () => {
    expect(codes(`${V}\n/OBJ\n/0 9 1 ${ROW} KEY _`)).not.toContain('obj-start-invalid')
  })

  // Fix round 1: an earlier version of objRowChecks additionally required
  // `obj.start < PSEUDO_LOCATION_MIN` (252), on the mistaken belief that a
  // numeric start could still be a raw 252/253/254 at this point. It never
  // can - parseObj's START_MARKERS converts those three values (see the
  // '252'/'253'/'254' cases below) to string markers before the ObjectDef
  // is built, so that extra clause only ever exempted genuinely
  // out-of-range values from 252 upward. These two cases are the ones that
  // clause let through silently; both must be reported.
  it('reports a numeric start of 255, which is not exempt for objects', () => {
    expect(codes(`${V}\n${L}\n/OBJ\n/0 255 1 ${ROW} KEY _`)).toContain('obj-start-invalid')
  })

  it('reports a numeric start far above the pseudo-location range', () => {
    expect(codes(`${V}\n${L}\n/OBJ\n/0 9999 1 ${ROW} KEY _`)).toContain('obj-start-invalid')
  })
})

describe('table numbering', () => {
  it('reports a gap in /MTX', () => {
    expect(codes('/MTX\n/0 "a"\n/2 "c"')).toContain('entries-not-consecutive')
  })

  it('reports a table that does not start at zero', () => {
    expect(codes('/MTX\n/1 "a"\n/2 "b"')).toContain('entries-not-consecutive')
  })

  it('accepts a table numbered 0..n-1', () => {
    expect(codes('/MTX\n/0 "a"\n/1 "b"\n/2 "c"')).not.toContain('entries-not-consecutive')
  })

  it('reports a repeated id', () => {
    expect(codes('/MTX\n/0 "a"\n/1 "b"\n/1 "c"')).toContain('entry-duplicated')
  })

  it('names the table and the missing id', () => {
    const p = analyze('/MTX\n/0 "a"\n/2 "c"').problems
      .find((x) => x.code === 'entries-not-consecutive')
    expect(p!.message).toBe('/MTX skips entry 1. DRC requires entries numbered 0 upwards with no gaps.')
  })

  it('checks /STX, /OTX and /LTX the same way', () => {
    expect(codes('/STX\n/0 "a"\n/2 "c"')).toContain('entries-not-consecutive')
    expect(codes('/OTX\n/0 "a"\n/2 "c"')).toContain('entries-not-consecutive')
    expect(codes('/LTX\n/0 "a"\n/2 "c"')).toContain('entries-not-consecutive')
  })

  // The same id defined once per #ifdef branch yields exactly one active
  // entry, so this must not look like a duplicate.
  it('does not report an entry defined once per build target', () => {
    const src = '/MTX\n/0 "a"\n#ifdef "x"\n/1 "x"\n#endif\n#ifdef "y"\n/1 "y"\n#endif'
    expect(analyze(src, { target: 'x' }).problems.map((p) => p.code))
      .not.toContain('entry-duplicated')
  })

  it('stays silent on an empty table', () => {
    expect(codes('/CON\n/0')).not.toContain('entries-not-consecutive')
  })

  it('stays silent when the file has an #include', () => {
    expect(codes('#include "x.dsh"\n/MTX\n/0 "a"\n/2 "c"'))
      .not.toContain('entries-not-consecutive')
  })
})

describe('table and entry limits', () => {
  it('reports a message numbered 255 or above', () => {
    expect(codes('/MTX\n/0 "a"\n/1 "b"\n/255 "c"')).toContain('table-overflow')
  })

  it('accepts every message numbered below 255', () => {
    expect(codes('/MTX\n/0 "a"\n/1 "b"\n/254 "c"')).not.toContain('table-overflow')
  })

  it('checks /STX, /OTX and /LTX entry numbers the same way', () => {
    expect(codes('/STX\n/0 "a"\n/255 "c"')).toContain('table-overflow')
    expect(codes('/OTX\n/0 "a"\n/255 "c"')).toContain('table-overflow')
    expect(codes('/LTX\n/0 "a"\n/255 "c"')).toContain('table-overflow')
  })

  // A sparse table (few entries, one numbered very high) is exactly what
  // a naive entries.length > 255 count would miss - DRC's real check is
  // against the entry's own number, not the table's size.
  it('reports a high entry number even in a small table', () => {
    expect(codes('/MTX\n/0 "a"\n/1000 "b"')).toContain('table-overflow')
  })

  it('names the table, the offending entry, and the maximum', () => {
    const p = analyze('/MTX\n/0 "a"\n/255 "c"').problems
      .find((x) => x.code === 'table-overflow')
    expect(p!.message).toBe("/MTX entry 255 is numbered too high. DRC's maximum message number is 254.")
  })

  it('reports an /OBJ table above 256 objects', () => {
    const rows = Array.from({ length: 257 }, (_, i) =>
      `/${i} _ 1 _ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ KEY _`).join('\n')
    expect(codes(`/VOC\nKEY 30 noun\n/OBJ\n${rows}`)).toContain('table-overflow')
  })

  it('accepts an /OBJ table of exactly 256 objects', () => {
    const rows = Array.from({ length: 256 }, (_, i) =>
      `/${i} _ 1 _ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ KEY _`).join('\n')
    expect(codes(`/VOC\nKEY 30 noun\n/OBJ\n${rows}`)).not.toContain('table-overflow')
  })
})

describe('message length', () => {
  const pro = (body: string) => `/PRO 0\n> _ _ ${body}`

  it('reports an inline XMES message over 511 characters', () => {
    expect(codes(pro(`XMES "${'x'.repeat(512)}"`))).toContain('message-too-long')
  })

  it('accepts an inline XMES message of exactly 511 characters', () => {
    expect(codes(pro(`XMES "${'x'.repeat(511)}"`))).not.toContain('message-too-long')
  })

  it('checks XMESSAGE the same way', () => {
    expect(codes(pro(`XMESSAGE "${'x'.repeat(512)}"`))).toContain('message-too-long')
  })

  it('does not check a bare message-number argument', () => {
    expect(codes(pro('XMES 14'))).not.toContain('message-too-long')
  })

  it('does not check a /MTX table entry, however long', () => {
    expect(codes(`/MTX\n/0 "${'x'.repeat(600)}"`)).not.toContain('message-too-long')
  })

  it('does not check MESSAGE, only XMES and XMESSAGE', () => {
    expect(codes(pro(`MESSAGE "${'x'.repeat(512)}"`))).not.toContain('message-too-long')
  })

  it('counts the string with its surrounding quotes removed', () => {
    const p = analyze(pro(`XMES "${'x'.repeat(512)}"`)).problems
      .find((x) => x.code === 'message-too-long')
    expect(p!.message).toBe(
      "XMES's message is 512 characters long. DRC allows an extended message up to 511 characters."
    )
  })
})

describe('connections', () => {
  it('reports the same direction listed twice from one location', () => {
    expect(codes('/VOC\nN 2 verb\n/LTX\n/0 "a"\n/1 "b"\n/CON\n/0\nN 1\nN 1\n/1'))
      .toContain('connection-duplicate')
  })

  it('accepts two different directions from one location', () => {
    expect(codes('/VOC\nN 2 verb\nS 3 verb\n/LTX\n/0 "a"\n/1 "b"\n/CON\n/0\nN 1\nS 1\n/1'))
      .not.toContain('connection-duplicate')
  })

  it('reports a direction word that is not a verb or noun', () => {
    expect(codes('/VOC\nN 2 adverb\n/LTX\n/0 "a"\n/1 "b"\n/CON\n/0\nN 1\n/1'))
      .toContain('connection-word-type')
  })

  it('accepts a direction word that is a verb', () => {
    expect(codes('/VOC\nN 2 verb\n/LTX\n/0 "a"\n/1 "b"\n/CON\n/0\nN 1\n/1'))
      .not.toContain('connection-word-type')
  })

  // DAAD direction words are commonly declared as nouns, so nouns must be
  // accepted, not just verbs.
  it('accepts a direction word that is a noun', () => {
    expect(codes('/VOC\nN 2 noun\n/LTX\n/0 "a"\n/1 "b"\n/CON\n/0\nN 1\n/1'))
      .not.toContain('connection-word-type')
  })
})

describe('SKIP labels', () => {
  it('reports a jump to a label that does not exist', () => {
    expect(codes('/PRO 0\n> _ _ SKIP $nope')).toContain('label-undefined')
  })

  it('accepts a jump to a label in the same process', () => {
    expect(codes('/PRO 0\n$here\n> _ _ DONE\n> _ _ SKIP $here'))
      .not.toContain('label-undefined')
  })

  it('reports a jump to a label in another process', () => {
    expect(codes('/PRO 0\n$here\n> _ _ DONE\n/PRO 1\n> _ _ SKIP $here'))
      .toContain('label-wrong-process')
  })

  it('reports the same label declared twice in one process', () => {
    expect(codes('/PRO 0\n$a\n> _ _ DONE\n$a\n> _ _ DONE')).toContain('label-duplicate')
  })

  it('accepts the same label name in two different processes', () => {
    expect(codes('/PRO 0\n$a\n> _ _ DONE\n/PRO 1\n$a\n> _ _ DONE'))
      .not.toContain('label-duplicate')
  })

  // Not a boundary test: 131 entries forward is nowhere near either
  // asymmetric threshold, so it cannot tell the asymmetric formula apart
  // from the brief's original symmetric Math.abs(distance) > 128 - both
  // flag a jump this large. Kept as a coarse sanity check; see the four
  // boundary tests below for the cases that actually distinguish the two.
  it('reports a forward jump much further than 128 entries', () => {
    const filler = Array.from({ length: 130 }, () => '> _ _ DONE').join('\n')
    expect(codes(`/PRO 0\n> _ _ SKIP $far\n${filler}\n$far\n> _ _ DONE`))
      .toContain('label-too-far')
  })

  // Backward jump, label declared before the SKIP: distance = target - skip - 1.
  // Label at entry 0; 126 filler entries occupy indices 1-126; SKIP sits in
  // the entry at index 127. distance = 0 - 127 - 1 = -128, and DRC's own
  // check is `< -128`, so -128 itself is NOT too far.
  it('accepts a backward jump of exactly 128 entries', () => {
    const filler = Array.from({ length: 126 }, () => '> _ _ DONE').join('\n')
    expect(codes(`/PRO 0\n$near\n> _ _ DONE\n${filler}\n> _ _ SKIP $near`))
      .not.toContain('label-too-far')
  })

  // Same shape, one entry further: 127 filler entries put the SKIP at
  // index 128. distance = 0 - 128 - 1 = -129, which is < -128, so DRC
  // rejects it. This is the only backward-direction test in the suite.
  it('reports a backward jump of 129 entries', () => {
    const filler = Array.from({ length: 127 }, () => '> _ _ DONE').join('\n')
    expect(codes(`/PRO 0\n$near\n> _ _ DONE\n${filler}\n> _ _ SKIP $near`))
      .toContain('label-too-far')
  })

  // Forward jump, label not yet declared when SKIP is parsed: distance =
  // target - skip (no -1). SKIP is entry 0; 127 filler entries occupy
  // indices 1-127; the labelled entry lands at index 128.
  // distance = 128 - 0 = 128, and DRC's check is `> 128`, so 128 itself is
  // NOT too far.
  it('accepts a forward jump of exactly 128 entries', () => {
    const filler = Array.from({ length: 127 }, () => '> _ _ DONE').join('\n')
    expect(codes(`/PRO 0\n> _ _ SKIP $far\n${filler}\n$far\n> _ _ DONE`))
      .not.toContain('label-too-far')
  })

  // Same shape, one entry further: 128 filler entries put the labelled
  // entry at index 129. distance = 129 - 0 = 129, which is > 128, so DRC
  // rejects it.
  it('reports a forward jump of 129 entries', () => {
    const filler = Array.from({ length: 128 }, () => '> _ _ DONE').join('\n')
    expect(codes(`/PRO 0\n> _ _ SKIP $far\n${filler}\n$far\n> _ _ DONE`))
      .toContain('label-too-far')
  })

  it('reports two process tables sharing a number', () => {
    expect(codes('/PRO 0\n> _ _ DONE\n/PRO 0\n> _ _ DONE')).toContain('duplicate-process')
  })
})
