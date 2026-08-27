import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { renderPackageJson } from '../scripts/build-colours'
import { SEMANTIC_TOKEN_SCOPES } from '../scripts/colours'
import { TOKEN_TYPES, TOKEN_MODIFIERS } from '../src/core/semanticTokens'

describe('package.json colour contribution', () => {
  const source = readFileSync('package.json', 'utf8')
  const pkg = JSON.parse(source)

  it('matches scripts/colours.ts', () => {
    // Run `npm run build:colours` if this fails.
    expect(renderPackageJson(source)).toBe(source)
  })

  it('ships no colour customisations', () => {
    // The extension used to force a hand-built palette over every theme
    // through configurationDefaults. Two palettes in a row read worse
    // than the theme the user already chose: plain numeric arguments
    // shared a grey with comments, and condact names were near-white
    // greys barely apart from string text. Neither setting is
    // language-overridable and neither has a light/dark wildcard, so a
    // shipped value also overrode the user's own choice on every theme
    // it named and fell back wrong on every theme it did not. Colour now
    // comes from the theme, through conventional TextMate scopes and the
    // semanticTokenScopes fallbacks.
    const defaults = pkg.contributes.configurationDefaults
    expect(Object.keys(defaults)).not.toContain('editor.tokenColorCustomizations')
    expect(Object.keys(defaults)).not.toContain('editor.semanticTokenColorCustomizations')
  })

  it('keeps the encoding default', () => {
    expect(pkg.contributes.configurationDefaults['[daad-dsf]'])
      .toEqual({ 'files.encoding': 'windows1252' })
  })

  it('declares its custom token types and modifiers', () => {
    const ids = (xs: Array<{ id: string }>) => xs.map((x) => x.id)
    expect(ids(pkg.contributes.semanticTokenTypes)).toEqual([...TOKEN_TYPES])
    expect(ids(pkg.contributes.semanticTokenModifiers)).toEqual([...TOKEN_MODIFIERS])
    for (const entry of [
      ...pkg.contributes.semanticTokenTypes,
      ...pkg.contributes.semanticTokenModifiers,
    ]) {
      expect(entry.description, entry.id).toBeTruthy()
    }
  })

  it('ends every fallback with a bare standard scope', () => {
    // The .daad-dsf-suffixed entries exist for users to target in their
    // own settings; no theme styles them. The colour arrives through the
    // last entry, so that one must be a scope with no language suffix or
    // the type renders in the plain editor foreground everywhere.
    for (const [selector, list] of Object.entries(SEMANTIC_TOKEN_SCOPES)) {
      const last = list[list.length - 1]!
      expect(last.endsWith('.daad-dsf'), `${selector} -> ${last}`).toBe(false)
    }
  })
})

describe('the grammar leaves colour to the theme', () => {
  // The complaint that forced the redesign, pinned: an untyped numeric
  // argument (GFX 0 17, CHANCE 40) must reach the theme as a plain
  // number, and comments as a comment, so the two can never share a
  // colour unless the theme itself paints numbers and comments alike.
  const grammar = readFileSync('syntaxes/daad-dsf.tmLanguage.json', 'utf8')

  it('scopes untyped numbers and comments to different standard roots', () => {
    expect(grammar).toContain('constant.numeric.daad-dsf')
    expect(grammar).toContain('comment.line.semicolon.daad-dsf')
  })

  it('names only scopes under roots the built-in themes style', () => {
    const STANDARD_ROOTS = [
      'comment', 'constant', 'entity', 'invalid', 'keyword',
      'markup', 'meta', 'storage', 'string', 'support', 'variable',
    ]
    const names = [...grammar.matchAll(/"name": "([a-z][a-z0-9.-]*)"/g)]
      .map((m) => m[1]!)
      .filter((n) => n !== 'DAAD DSF')
    expect(names.length).toBeGreaterThan(0)
    for (const name of new Set(names)) {
      expect(STANDARD_ROOTS, name).toContain(name.split('.')[0])
    }
  })
})
