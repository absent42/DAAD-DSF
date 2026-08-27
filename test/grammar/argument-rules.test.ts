import { describe, it, expect } from 'vitest'
import { scopesFor } from './tokenize'

const PRO = (...lines: string[]) => ['/PRO 0', '> _ _', ...lines].join('\n')

describe('vocabulary arguments', () => {
  it('scopes the argument of ADJECT1', async () => {
    // The reported defect.
    const scopes = await scopesFor(PRO('                ADJECT1 LARGE'), 'LARGE')
    expect(scopes).toContain('variable.language.vocabulary.daad-dsf')
  })

  it('scopes the argument of PREP', async () => {
    const scopes = await scopesFor(PRO('                PREP    IN'), 'IN')
    expect(scopes).toContain('variable.language.vocabulary.daad-dsf')
  })

  it('scopes the argument of NOUN2', async () => {
    const scopes = await scopesFor(PRO('                NOUN2   PANEL'), 'PANEL')
    expect(scopes).toContain('variable.language.vocabulary.daad-dsf')
  })

  it('scopes both arguments of SYNONYM', async () => {
    const src = PRO('                SYNONYM GET     TAKE')
    expect(await scopesFor(src, 'GET')).toContain(
      'variable.language.vocabulary.daad-dsf',
    )
    expect(await scopesFor(src, 'TAKE')).toContain(
      'variable.language.vocabulary.daad-dsf',
    )
  })

  it('still scopes the condact itself', async () => {
    const scopes = await scopesFor(PRO('                ADJECT1 LARGE'), 'ADJECT1')
    expect(scopes).toContain('keyword.control.condition.daad-dsf')
  })
})

describe('typed argument slots', () => {
  it('does not let the condact alternation claim CARRIED in a location slot', async () => {
    // Previously scoped keyword.other.condact, which reads as though a
    // second condact began mid-line.
    const scopes = await scopesFor(
      PRO('                PLACE   oTrap   CARRIED'), 'CARRIED',
    )
    expect(scopes).toContain('constant.language.reserved.daad-dsf')
    expect(scopes).not.toContain('keyword.other.action.daad-dsf')
    expect(scopes).not.toContain('keyword.control.condition.daad-dsf')
  })

  it('types a numeric location argument', async () => {
    const scopes = await scopesFor(PRO('                AT      5'), '5')
    expect(scopes).toContain('constant.numeric.location.daad-dsf')
  })

  it('types a numeric message argument', async () => {
    const scopes = await scopesFor(PRO('                MESSAGE 12'), '12')
    expect(scopes).toContain('constant.numeric.message.daad-dsf')
  })

  it('types the flag slot but not the value slot of LET', async () => {
    const src = PRO('                LET     33      100')
    expect(await scopesFor(src, '33')).toContain('constant.numeric.flag.daad-dsf')
    const value = await scopesFor(src, '100')
    expect(value).not.toContain('constant.numeric.flag.daad-dsf')
  })

  it('types both slots of a two-kind signature', async () => {
    const src = PRO('                WEIGH   4       33')
    expect(await scopesFor(src, '4')).toContain('constant.numeric.object.daad-dsf')
    expect(await scopesFor(src, '33')).toContain('constant.numeric.flag.daad-dsf')
  })

  it('leaves a condact with no ARG_KINDS row uncoloured in its arguments', async () => {
    // WINAT takes line and column. Typing them would be a lie.
    const scopes = await scopesFor(PRO('                WINAT   2       10'), '2')
    expect(scopes).not.toContain('constant.numeric.location.daad-dsf')
  })
})

describe('argument colour restored, not merely typed', () => {
  // ARG_KINDS marks a plain value slot (LET's second argument, EQ/GT/LT's
  // second argument, and so on) null because it is not any particular
  // symbol kind - but it is still a number, and the base grammar coloured
  // it as one before this task's argument rules started consuming the
  // whole line and shadowing the plain #number rule.
  it('still colours a plain value slot as a number, just not as a flag', async () => {
    const scopes = await scopesFor(PRO('                LET     33      100'), '100')
    expect(scopes).toContain('constant.numeric.daad-dsf')
    expect(scopes).not.toContain('constant.numeric.flag.daad-dsf')
  })

  it('colours a modern indirection argument', async () => {
    const scopes = await scopesFor(PRO('                PLACE   oTrap   @5'), '@5')
    expect(scopes).toContain('variable.other.indirection.daad-dsf')
  })

  it('colours a classic bracket indirection argument', async () => {
    const scopes = await scopesFor(PRO('                AT      [200]'), '[200]')
    expect(scopes).toContain('variable.other.indirection.daad-dsf')
  })
})

describe('argument slot pattern ordering', () => {
  // These pin the ordering invariant slotCaptures and WORD_SLOT document:
  // every specific pattern must precede the unnamed (or vocabulary) catch-
  // all, or the catch-all's guaranteed match at position zero wins the tie
  // and a specific pattern that can only match later in the span - a
  // trailing digit, a trailing reserved word - never gets tried. Silently
  // reordering that list, or reintroducing a leading `^`, would make these
  // fail without ever failing the positive tests above.
  it('does not scope a symbol that merely ends in a digit as a number', async () => {
    // PLACE is ['object', 'location'], so oTrap2 sits in an object-kind
    // slot; the only numeric misscope this slot could ever produce is
    // constant.numeric.object.daad-dsf, not the location or generic
    // scope - assert against the one it can actually produce. Query the
    // trailing "2" itself, not the word "oTrap2": scopesFor resolves to
    // the token covering the START of the searched text, and if the
    // catch-all ever regressed, "oTrap2" would split into an unscoped
    // "oTrap" token followed by a separately-scoped "2" token - querying
    // "oTrap2" would keep landing on the harmless first token and the
    // assertion would stay vacuously green.
    const src = PRO('                PLACE   oTrap2  CARRIED')
    const scopes = await scopesFor(src, '2')
    expect(scopes).not.toContain('constant.numeric.object.daad-dsf')
    expect(scopes).toEqual(['source.daad-dsf'])
  })

  it('does not scope a symbol carrying a reserved word as a suffix', async () => {
    // constant.language.reserved.daad-dsf is a fixed name independent of
    // slot kind, so unlike the digit case there is only one wrong scope
    // this could ever produce - but the same query-target trap applies:
    // if the reserved check ever regressed, "XCARRIED" would split into
    // an unscoped "X" token followed by a wrongly-scoped "CARRIED"
    // token, and querying "XCARRIED" would keep landing on the harmless
    // "X" token. Query "CARRIED" itself.
    const src = PRO('                AT      XCARRIED')
    const scopes = await scopesFor(src, 'CARRIED')
    expect(scopes).not.toContain('constant.language.reserved.daad-dsf')
    expect(scopes).toEqual(['source.daad-dsf'])
  })

  it('lets the wildcard placeholder win the position-zero tie against the catch-all', async () => {
    // PRO's own entry line ("> _ _") also contains bare underscores, so
    // this builds its source directly rather than colliding with them.
    const src = ['/PRO 0', '                PLACE   oTrap   _'].join('\n')
    const scopes = await scopesFor(src, '_')
    expect(scopes).toContain('constant.language.reserved.daad-dsf')
  })
})
