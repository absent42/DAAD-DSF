import { describe, it, expect } from 'vitest'
import { CONDACTS } from '../../src/core/condacts'
import { scopesFor, tokenize } from './tokenize'

const CONDITION = 'keyword.control.condition.daad-dsf'
const ACTION = 'keyword.other.action.daad-dsf'
const VOCAB = 'variable.language.vocabulary.daad-dsf'

const PRO = (body: string) => `/PRO 0\n${body}`

/** The scope a condact's own CondactMeta.kind implies. */
function scopeFor(name: string): string {
  const meta = CONDACTS[name]
  if (!meta) throw new Error(`unknown condact ${name}`)
  return meta.kind === 'condition' ? CONDITION : ACTION
}

describe('condact highlighting', () => {
  // The grammar shipped 34 hand-written condacts out of the 135 the
  // analyser knows, so most of DAAD went uncoloured. Reported from real
  // use. Both alternations are generated from CONDACTS in core, and this
  // test is what keeps the two from drifting apart again - each condact
  // must land in the scope its own kind implies, not merely in "a" condact
  // scope.
  it('colours every condact the analyser knows with the scope its kind implies', async () => {
    const names = Object.keys(CONDACTS)
    expect(names.length).toBeGreaterThan(130)

    const missed: string[] = []
    for (const name of names) {
      const scopes = await scopesFor(PRO(`      ${name} 1`), name)
      if (!scopes.includes(scopeFor(name))) missed.push(name)
    }
    expect(missed).toEqual([])
  })

  it('colours the condacts reported as missing', async () => {
    const reported = [
      'SAME', 'PREP', 'NOUN2', 'SYNONYM', 'NEWLINE', 'SYSMESS', 'AUTOD',
      'DOALL', 'CHANCE', 'COPYFF', 'GT', 'PRINT', 'LT', 'ISAT', 'ISNOTAT',
      'ADJECT1', 'WHATO', 'NOTEQ', 'GFX', 'SFX', 'MOVE', 'SKIP', 'EXTERN',
      'DISPLAY', 'PAUSE', 'PAPER', 'INK', 'SPACE', 'TAB', 'DPRINT', 'WINAT',
      'WINSIZE', 'ISDONE', 'WEAR', 'QUIT', 'END', 'LOAD', 'RAMSAVE',
      'RAMLOAD', 'NOTSAME', 'DROP',
    ]
    for (const name of reported) {
      const scopes = await scopesFor(PRO(`      ${name} 1`), name)
      expect(scopes, `${name} should be a condact`).toContain(scopeFor(name))
    }
  })

  it('does not shadow a longer condact with a shorter one that prefixes it', async () => {
    // AT prefixes ATGT and ATLT; GT and LT are condacts in their own right.
    // All seven are conditions, so they share one scope here.
    for (const name of ['AT', 'ATGT', 'ATLT', 'GT', 'LT', 'ISAT', 'ISNOTAT']) {
      const line = await tokenize(PRO(`      ${name} 1`))
      const token = line[1]!.find((t) => t.scopes.includes(scopeFor(name)))
      expect(token?.text.trim(), `${name} should be matched whole`).toBe(name)
    }
  })
})

describe('condacts are only condacts inside a process table', () => {
  // GET, DROP, WEAR, QUIT, LOAD and friends are condacts and also the
  // verbs an author defines in /VOC. test.DSF has twelve such collisions.
  it('does not colour a vocabulary verb in /VOC as a condact', async () => {
    const src = '/VOC\nDROP    20  verb\nGET     21  verb\nQUIT    22  verb'
    for (const word of ['DROP', 'GET', 'QUIT']) {
      const scopes = await scopesFor(src, word)
      expect(scopes, `${word} in /VOC`).not.toContain(scopeFor(word))
    }
  })

  it('does not colour an object noun in /OBJ as a condact', async () => {
    const src = '/OBJ\n/0 _ 1 _ _  _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ LOAD _'
    expect(await scopesFor(src, 'LOAD')).not.toContain(scopeFor('LOAD'))
  })

  it('colours the same word as a condact once inside /PRO', async () => {
    expect(await scopesFor(PRO('      DROP 5'), 'DROP')).toContain(scopeFor('DROP'))
  })

  it('ends the process table at the next section header', async () => {
    const src = '/PRO 0\n> _ _ DONE\n/VOC\nDROP    20  verb'
    expect(await scopesFor(src, 'DROP')).not.toContain(scopeFor('DROP'))
  })

  it('reopens for a second process table', async () => {
    const src = '/PRO 0\n> _ _ DONE\n/PRO 5\n      MESSAGE 3'
    expect(await scopesFor(src, 'MESSAGE')).toContain(scopeFor('MESSAGE'))
  })
})

describe('process entry lines', () => {
  // The verb and noun columns of an entry are vocabulary, and both can be
  // spelled the same as a condact: "> DROP _ MESSAGE 5" is verb DROP with
  // condact MESSAGE.
  it('treats the verb and noun columns as vocabulary, not condacts', async () => {
    const [, line] = await tokenize(PRO('> DROP  _   MESSAGE 5'))
    const drop = line!.find((t) => t.text.trim() === 'DROP')
    expect(drop!.scopes).toContain(VOCAB)
    expect(drop!.scopes).not.toContain(scopeFor('DROP'))
  })

  it('still colours the condact that follows on the same line', async () => {
    expect(await scopesFor(PRO('> DROP  _   MESSAGE 5'), 'MESSAGE')).toContain(
      scopeFor('MESSAGE'),
    )
  })

  it('colours a noun column that shares a condact spelling as vocabulary', async () => {
    const [, line] = await tokenize(PRO('> EXAM  LOAD  PRESENT 3'))
    const load = line!.find((t) => t.text.trim() === 'LOAD')
    expect(load!.scopes).toContain(VOCAB)
    expect(load!.scopes).not.toContain(scopeFor('LOAD'))
  })
})

describe('other tokens', () => {
  it('colours a SKIP jump label', async () => {
    const scopes = await scopesFor(PRO('      SKIP $again'), '$again')
    expect(scopes).toContain('entity.name.label.daad-dsf')
  })

  it('colours the preprocessor directives DRC actually lexes', async () => {
    for (const d of ['#echo', '#userptr', '#hex', '#db', '#dw', '#incbin', '#classic']) {
      const scopes = await scopesFor(`${d} 0`, d)
      expect(scopes, d).toContain('keyword.control.preprocessor.daad-dsf')
    }
  })

  it('does not colour a condact spelling inside a message string', async () => {
    const src = '/MTX\n/0 "You drop the LOAD of bricks."'
    const [, line] = await tokenize(src)
    const load = line!.find((t) => t.text.includes('LOAD'))
    expect(load!.scopes.some((s) => s.startsWith('string.'))).toBe(true)
    expect(load!.scopes).not.toContain(scopeFor('LOAD'))
  })

  it('does not colour a condact spelling inside a comment', async () => {
    const [, line] = await tokenize(PRO('; remember to DROP the key'))
    const drop = line!.find((t) => t.text.includes('DROP'))
    expect(drop!.scopes.some((s) => s.startsWith('comment.'))).toBe(true)
    expect(drop!.scopes).not.toContain(scopeFor('DROP'))
  })
})
