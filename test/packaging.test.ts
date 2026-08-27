import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))

describe('marketplace metadata', () => {
  it('declares repository, icon, license and keywords', () => {
    expect(pkg.repository?.url).toBeTruthy()
    expect(pkg.icon).toBe('media/icon.png')
    expect(pkg.license).toBeTruthy()
    expect(pkg.keywords).toEqual(expect.arrayContaining(['daad', 'text adventure', 'dsf']))
  })

  // Since VS Code 1.74 the onLanguage event is generated from the language
  // contribution, so declaring it by hand is redundant and the marketplace
  // linter flags it. What still matters is that nothing forces eager startup:
  // no explicit events at all, and above all never a bare "*".
  it('activates lazily', () => {
    expect(pkg.activationEvents ?? []).not.toContain('*')
    expect(pkg.activationEvents ?? []).not.toContain('onStartupFinished')
    const ids = pkg.contributes.languages.map((l: { id: string }) => l.id)
    expect(ids).toContain('daad-dsf')
  })

  it('ships no runtime dependencies', () => {
    expect(pkg.dependencies ?? {}).toEqual({})
  })
})

describe('required files', () => {
  for (const f of ['README.md', 'CHANGELOG.md', 'LICENSE', '.vscodeignore', 'media/icon.png']) {
    it(`${f} exists`, () => expect(existsSync(f)).toBe(true))
  }
})

describe('README', () => {
  const readme = readFileSync('README.md', 'utf8')

  it('attributes the DAAD reference material', () => {
    expect(readme.toLowerCase()).toContain('daad')
    expect(readme.toLowerCase()).toMatch(/attribut|credit|acknowledge/)
  })

  it('documents the Windows-1252 requirement', () => {
    expect(readme).toContain('windows1252')
  })

  it('contains no emoji', () => {
    expect(readme).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u)
  })
})

describe('.vscodeignore', () => {
  const ignore = readFileSync('.vscodeignore', 'utf8')

  it('excludes sources and tests from the package', () => {
    for (const entry of ['src/**', 'test/**', 'test-dsf/**', 'docs/**']) {
      expect(ignore).toContain(entry)
    }
  })

  it('does not exclude the webview stylesheet, which is loaded at runtime', () => {
    expect(ignore).toContain('!src/webview/style.css')
  })

  // These four were found leaking into a real `vsce ls` run from the main
  // checkout, where they exist. None of them exist inside a worktree, so a
  // worktree-only check reported a clean 13-file package while the real one
  // carried 4552 files, including a nested node_modules and the bundled DAAD
  // reference documentation.
  //
  // Text assertions cannot prove what a package actually contains. The
  // authoritative check is `npm run check:package`, which builds the real
  // VSIX and reads the archive. These pin the specific holes that were found.
  it('excludes working directories that only exist outside a worktree', () => {
    for (const entry of ['.claude/**', '**/node_modules/**', 'CLAUDE.md', '.superpowers/**']) {
      expect(ignore, `.vscodeignore must exclude ${entry}`).toContain(entry)
    }
  })
})

import { TOKEN_TYPES, TOKEN_MODIFIERS } from '../src/core/semanticTokens'

describe('semantic token contribution', () => {
  const scopes = pkg.contributes.semanticTokenScopes.find(
    (s: { language: string }) => s.language === 'daad-dsf',
  ).scopes as Record<string, string[]>

  it('maps every token type declared in the legend', () => {
    // A type present in the legend but absent here colours nothing in a
    // theme that has not been given the recommended settings block.
    for (const type of TOKEN_TYPES) {
      expect(Object.keys(scopes)).toContain(type)
    }
  })

  it('maps only selectors whose type is in the legend', () => {
    for (const selector of Object.keys(scopes)) {
      const [type, modifier] = selector.split('.')
      expect(TOKEN_TYPES).toContain(type)
      if (modifier !== undefined) expect(TOKEN_MODIFIERS).toContain(modifier)
    }
  })

  it('gives every mapping at least one fallback scope', () => {
    for (const [selector, list] of Object.entries(scopes)) {
      expect(list.length, selector).toBeGreaterThan(0)
    }
  })

  it('gives each token type its own fallback scope', () => {
    // Two types sharing a scope render identically in every theme, which
    // is how daadObject and daadFlag were once indistinguishable: both
    // resolved through a theme's single `variable` rule. Modifiers may
    // deliberately share with their base type - a modifier that has no
    // scope of its own simply inherits the type's colour, which is the
    // intended behaviour when a theme has no better slot to offer.
    const byScope = new Map<string, string[]>()
    for (const type of TOKEN_TYPES) {
      const primary = scopes[type]![0]!
      byScope.set(primary, [...(byScope.get(primary) ?? []), type])
    }
    for (const [scope, types] of byScope) {
      expect(types, `${scope} is shared by ${types.join(', ')}`).toHaveLength(1)
    }
  })

  it('reaches the theme with no shipped palette and no command', () => {
    // Colour arrives from the active theme: the grammar's conventional
    // TextMate scopes and the semanticTokenScopes fallbacks above resolve
    // through the theme's own rules. Nothing to run, nothing written to
    // the user's settings file, and no configurationDefaults palette to
    // fight the theme - test/colours.test.ts pins that absence.
    for (const type of TOKEN_TYPES) {
      expect(Object.keys(scopes), `${type} has no theme fallback`).toContain(type)
    }
  })

  it('builds only on the standard TextMate scope roots', () => {
    // The syntax-highlighting guide: "In order to have your grammar as
    // broadly supported as possible, try to build on existing scopes
    // rather than defining new ones." A root outside this list is one no
    // theme styles, so the token falls back to the editor foreground.
    const STANDARD_ROOTS = [
      'comment', 'constant', 'entity', 'invalid', 'keyword',
      'markup', 'meta', 'storage', 'string', 'support', 'variable',
    ]
    for (const [selector, list] of Object.entries(scopes)) {
      for (const scope of list) {
        expect(STANDARD_ROOTS, `${selector} -> ${scope}`).toContain(scope.split('.')[0])
      }
    }
  })
})
