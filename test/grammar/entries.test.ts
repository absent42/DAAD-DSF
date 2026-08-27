import { describe, it, expect } from 'vitest'
import { scopesFor, tokenize } from './tokenize'

describe('entry lines', () => {
  it('scopes the marker and verb when the noun column is numeric', async () => {
    // test.DSF line 1521. Five occurrences in that file. Previously the
    // marker and the verb both fell through to no scope at all.
    const src = ['/PRO 5', '> DIAL  77722   AT      lPhoneBox'].join('\n')
    expect(await scopesFor(src, '>')).toContain('keyword.operator.entry.daad-dsf')
    expect(await scopesFor(src, 'DIAL')).toContain(
      'variable.language.vocabulary.daad-dsf',
    )
  })

  it('scopes a lone marker on its own line', async () => {
    const src = ['/PRO 5', '>', 'HELP    _       PROCESS 7'].join('\n')
    expect(await scopesFor(src, '>')).toContain('keyword.operator.entry.daad-dsf')
  })

  it('scopes a column-zero entry with no marker', async () => {
    // Manual 5.1 PRO note (d): anything in column 1 starts an entry.
    const src = ['/PRO 0', 'HELP    _       PROCESS 7'].join('\n')
    expect(await scopesFor(src, 'HELP')).toContain(
      'variable.language.vocabulary.daad-dsf',
    )
  })

  it('scopes a label', async () => {
    const src = ['/PRO 0', '$again', '> _ _'].join('\n')
    expect(await scopesFor(src, '$again')).toContain('entity.name.label.daad-dsf')
  })
})

describe('indirection', () => {
  it('scopes the modern @flag form', async () => {
    const src = ['/PRO 0', '> _ _', '                MES     @fMsg'].join('\n')
    expect(await scopesFor(src, '@fMsg')).toContain(
      'variable.other.indirection.daad-dsf',
    )
  })

  it('scopes the classic [flag] form', async () => {
    // Manual 5.1 PRO note (e). Used throughout the 1989-1992 SCE corpus.
    const src = ['/PRO 0', '> _ _', '                MES     [200]'].join('\n')
    expect(await scopesFor(src, '[200]')).toContain(
      'variable.other.indirection.daad-dsf',
    )
  })

  it('scopes a [flag] argument to a condact with no ARG_KINDS row', async () => {
    // MES has an ARG_KINDS row, so its argument reaches the scope through
    // slotCaptures's own indirection sub-pattern - that test proves nothing
    // about the top-level `indirection` repository rule. WINAT has no
    // ARG_KINDS or WORD_ARGS row at all, so no argument rule ever runs over
    // its arguments; only the top-level indirection rule (via processSection's
    // `{ include: '#indirection' }`, tried after the argument rules find no
    // match) can reach this position. Narrowing indirection back to the
    // @-only form makes this test fail - see task-11-report.md.
    const src = ['/PRO 0', '> _ _', '                WINAT   [5]     10'].join('\n')
    expect(await scopesFor(src, '[5]')).toContain(
      'variable.other.indirection.daad-dsf',
    )
  })
})

describe('escapes', () => {
  it('scopes the modern hash form', async () => {
    const src = ['/MTX', '/0 "Line one#nLine two"'].join('\n')
    expect(await scopesFor(src, '#n')).toContain(
      'constant.character.escape.daad-dsf',
    )
  })

  it('scopes the classic backslash forms', async () => {
    const src = ['/MTX', '/0 "Wait\\k\\bthen go"'].join('\n')
    expect(await scopesFor(src, '\\k')).toContain(
      'constant.character.escape.daad-dsf',
    )
  })

  it('scopes a language escape in the A to P range', async () => {
    const src = ['/MTX', '/0 "\\Aqui"'].join('\n')
    expect(await scopesFor(src, '\\A')).toContain(
      'constant.character.escape.daad-dsf',
    )
  })

  // textSection's unquoted-text rule is a begin/end block wrapping #escape,
  // not a flat `match`, precisely so an escape can nest inside the
  // surrounding string.unquoted.text.daad-dsf scope instead of either being
  // invisible (match always wins the whole line) or stripping the rest of
  // the line's scope (a flat match and #escape tying at column 0, escape
  // winning the tie by list order). scopesFor only proves a scope is present
  // somewhere on a word; these three assert the adjacent tokens' full scope
  // stacks directly with tokenize, since the failure mode being guarded is
  // the text around the escape losing its scope, not the escape itself.
  it('nests a mid-line escape inside unquoted text without breaking the surrounding scope', async () => {
    const src = ['/MTX', '/0 "x"', 'Wait #n then go'].join('\n')
    const lines = src.split('\n')
    const tokens = (await tokenize(src))[lines.length - 1]!
    const before = tokens.find((t) => t.text === 'Wait ')
    const escape = tokens.find((t) => t.text === '#n')
    const after = tokens.find((t) => t.text === ' then go')
    expect(before).toBeDefined()
    expect(escape).toBeDefined()
    expect(after).toBeDefined()
    expect(before!.scopes).toContain('string.unquoted.text.daad-dsf')
    expect(before!.scopes).not.toContain('constant.character.escape.daad-dsf')
    expect(escape!.scopes).toContain('string.unquoted.text.daad-dsf')
    expect(escape!.scopes).toContain('constant.character.escape.daad-dsf')
    expect(after!.scopes).toContain('string.unquoted.text.daad-dsf')
    expect(after!.scopes).not.toContain('constant.character.escape.daad-dsf')
  })

  it('keeps the rest of the line scoped when a backslash escape opens it at column 0', async () => {
    // The regression case from the finding: before the begin/end fix, this
    // escape scoped correctly but everything after it lost
    // string.unquoted.text.daad-dsf entirely.
    const src = ['/MTX', '/0 "x"', '\\Aqui and more text'].join('\n')
    const lines = src.split('\n')
    const tokens = (await tokenize(src))[lines.length - 1]!
    const escape = tokens.find((t) => t.text === '\\A')
    const after = tokens.find((t) => t.text === 'qui and more text')
    expect(escape).toBeDefined()
    expect(after).toBeDefined()
    expect(escape!.scopes).toContain('string.unquoted.text.daad-dsf')
    expect(escape!.scopes).toContain('constant.character.escape.daad-dsf')
    expect(after!.scopes).toContain('string.unquoted.text.daad-dsf')
    expect(after!.scopes).not.toContain('constant.character.escape.daad-dsf')
  })

  it('nests a mid-line backslash escape the same way', async () => {
    const src = ['/MTX', '/0 "x"', 'plain \\k middle'].join('\n')
    const lines = src.split('\n')
    const tokens = (await tokenize(src))[lines.length - 1]!
    const before = tokens.find((t) => t.text === 'plain ')
    const escape = tokens.find((t) => t.text === '\\k')
    const after = tokens.find((t) => t.text === ' middle')
    expect(before).toBeDefined()
    expect(escape).toBeDefined()
    expect(after).toBeDefined()
    expect(before!.scopes).toContain('string.unquoted.text.daad-dsf')
    expect(escape!.scopes).toContain('string.unquoted.text.daad-dsf')
    expect(escape!.scopes).toContain('constant.character.escape.daad-dsf')
    expect(after!.scopes).toContain('string.unquoted.text.daad-dsf')
    expect(after!.scopes).not.toContain('constant.character.escape.daad-dsf')
  })
})
