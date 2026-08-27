import { describe, it, expect } from 'vitest'
import { scopesFor, tokenize } from './tokenize'

describe('/VOC', () => {
  const src = ['/VOC', 'NORTH   2       noun', 'PUT     52      verb    E'].join('\n')

  it('scopes the word column', async () => {
    expect(await scopesFor(src, 'NORTH')).toContain(
      'variable.language.vocabulary.daad-dsf',
    )
  })

  it('scopes the word class column', async () => {
    expect(await scopesFor(src, 'noun')).toContain('storage.type.word-class.daad-dsf')
    expect(await scopesFor(src, 'verb')).toContain('storage.type.word-class.daad-dsf')
  })

  it('scopes the id column as a word id, not a generic number', async () => {
    expect(await scopesFor(src, '2')).toContain('constant.numeric.word-id.daad-dsf')
  })

  it('scopes an optional language tag', async () => {
    expect(await scopesFor(src, 'E')).toContain('entity.name.tag.language.daad-dsf')
  })

  it('does not scope a /VOC word as a condact even when spelled like one', async () => {
    // GET, DROP, WEAR, QUIT and LOAD are each both a condact and a verb an
    // author defines in /VOC. test.DSF has twelve such collisions.
    const collide = ['/VOC', 'GET     40      verb'].join('\n')
    const scopes = await scopesFor(collide, 'GET')
    expect(scopes).not.toContain('keyword.other.action.daad-dsf')
    expect(scopes).toContain('variable.language.vocabulary.daad-dsf')
  })

  it('scopes a word containing Spanish special characters', async () => {
    // Manual 5.1 VOC note (b). The Spanish corpus uses these under
    // Windows-1252, so the word column must not be an ASCII class.
    const accented = ['/VOC', 'AÑADI   61      verb', 'PEQUE   12      adjective'].join('\n')
    expect(await scopesFor(accented, 'AÑADI')).toContain(
      'variable.language.vocabulary.daad-dsf',
    )
    expect(await scopesFor(accented, 'verb')).toContain(
      'storage.type.word-class.daad-dsf',
    )
  })
})

describe('/OBJ', () => {
  const row =
    '/5      lLivingRoom  1  _ Y  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _  KEY    LARGE'
  const src = ['/OBJ', row].join('\n')

  it('scopes the entry id as one unit', async () => {
    expect(await scopesFor(src, '/5')).toContain('constant.numeric.entry.daad-dsf')
  })

  it('scopes a reserved start marker', async () => {
    const reserved =
      '/1      NOTCREATED   1  _ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _  _      _'
    expect(await scopesFor(['/OBJ', reserved].join('\n'), 'NOTCREATED')).toContain(
      'constant.language.reserved.daad-dsf',
    )
  })

  it('scopes the noun and adjective columns as vocabulary', async () => {
    expect(await scopesFor(src, 'KEY')).toContain(
      'variable.language.vocabulary.daad-dsf',
    )
    expect(await scopesFor(src, 'LARGE')).toContain(
      'variable.language.vocabulary.daad-dsf',
    )
  })

  it('falls back to the entry id alone on a row that is not 22 columns', async () => {
    // Decompiled sources vary their leading column count. No colour is
    // preferred to wrong colour.
    const short = ['/OBJ', '/0   5   1   KEY'].join('\n')
    expect(await scopesFor(short, '/0')).toContain('constant.numeric.entry.daad-dsf')
  })
})

describe('/CON', () => {
  const src = ['/CON', '/2', 'S       lRedRoom', 'NORTH   5'].join('\n')

  it('scopes the direction word', async () => {
    expect(await scopesFor(src, 'S')).toContain(
      'variable.language.vocabulary.direction.daad-dsf',
    )
  })

  it('scopes a numeric destination as a location', async () => {
    expect(await scopesFor(src, '5')).toContain('constant.numeric.location.daad-dsf')
  })
})

describe('text sections', () => {
  it('scopes an entry id in /MTX', async () => {
    const src = ['/MTX', '/1 "Red Room"'].join('\n')
    expect(await scopesFor(src, '/1')).toContain('constant.numeric.entry.daad-dsf')
  })

  it('scopes unquoted SCE text as a string', async () => {
    const src = ['/LTX', '/0', 'You are in a hall.'].join('\n')
    expect(await scopesFor(src, 'You')).toContain('string.unquoted.text.daad-dsf')
  })
})

describe('/TOK', () => {
  // Two rows, two tests: a single test with sequential loops let the first
  // expect's throw hide the second row going unchecked entirely - see the
  // fix report in task-10-report.md.
  it('does not treat a row beginning with ; as a comment', async () => {
    // Rows are five-character compression fragments, not source text.
    const src = ['/TOK', ';abcd'].join('\n')
    const lines = await tokenize(src)
    for (const token of lines[1]!) {
      expect(token.scopes).not.toContain('comment.line.semicolon.daad-dsf')
    }
  })

  it('does not treat a row containing a quote as opening a string', async () => {
    const src = ['/TOK', '"abcd'].join('\n')
    const lines = await tokenize(src)
    for (const token of lines[1]!) {
      expect(token.scopes).not.toContain('string.quoted.double.daad-dsf')
    }
  })
})
