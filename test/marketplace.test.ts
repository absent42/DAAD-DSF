import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { existsSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))

// Every string in `contributes`, with the JSON path that reached it, so a
// failure names the offending contribution instead of just the value.
function contributedStrings(node: unknown, path = 'contributes'): [string, string][] {
  if (typeof node === 'string') return [[path, node]]
  if (Array.isArray(node)) return node.flatMap((v, i) => contributedStrings(v, `${path}[${i}]`))
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([k, v]) => contributedStrings(v, `${path}.${k}`))
  }
  return []
}

describe('SVG restrictions', () => {
  // The marketplace refuses SVG for the extension icon outright, and accepts
  // SVG in readme content only from a fixed list of badge providers. Nothing
  // here ships an SVG today; these keep it that way, because the failure mode
  // is a rejected publish rather than a broken build.
  it('uses a raster extension icon', () => {
    expect(pkg.icon).toBeTruthy()
    expect(pkg.icon.toLowerCase().endsWith('.svg')).toBe(false)
  })

  it('contributes no SVG assets', () => {
    for (const [path, value] of contributedStrings(pkg.contributes)) {
      expect(value.toLowerCase(), path).not.toMatch(/\.svg(\?|#|$)/)
    }
  })

  for (const doc of ['README.md', 'CHANGELOG.md']) {
    it(`${doc} references no SVG and embeds no inline SVG`, () => {
      const text = readFileSync(doc, 'utf8')
      expect(text.toLowerCase()).not.toMatch(/\.svg(\?|#|["')\s]|$)/)
      expect(text.toLowerCase()).not.toContain('<svg')
    })
  }

  it('declares no badges from untrusted providers', () => {
    // Only these hosts may serve an SVG badge into a marketplace page. The
    // list is a subset of the one vsce enforces, holding the providers this
    // project would plausibly reach for.
    const TRUSTED = [
      'img.shields.io', 'badge.fury.io', 'codecov.io', 'coveralls.io',
      'dev.azure.com', 'github.com', 'githubusercontent.com',
      'marketplace.visualstudio.com',
    ]
    for (const badge of pkg.badges ?? []) {
      const url = new URL(badge.url)
      expect(url.protocol).toBe('https:')
      expect(TRUSTED, badge.url).toContain(url.hostname)
    }
  })
})

describe('extension icon', () => {
  // Read lazily: a manifest pointing at a missing icon must fail this suite
  // by name, not abort collection of the whole file.
  const icon = () => readFileSync(pkg.icon)

  it('is a real PNG', () => {
    expect([...icon().subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })

  it('is at least the 128x128 the marketplace requires', () => {
    // Width and height are the first two fields of the IHDR chunk, which the
    // PNG spec requires to come first, at a fixed offset.
    expect(icon().readUInt32BE(16)).toBeGreaterThanOrEqual(128)
    expect(icon().readUInt32BE(20)).toBeGreaterThanOrEqual(128)
  })
})

describe('readme rendering', () => {
  for (const doc of ['README.md', 'CHANGELOG.md']) {
    it(`${doc} links images absolutely`, () => {
      // The marketplace serves the readme from its own domain, so a relative
      // image path resolves to nothing. vsce rejects the package rather than
      // shipping a broken image.
      const text = readFileSync(doc, 'utf8')
      const sources = [
        ...[...text.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)].map((m) => m[1]!),
        ...[...text.matchAll(/<img[^>]+src=["']([^"']+)/gi)].map((m) => m[1]!),
      ]
      for (const src of sources) {
        expect(src, `${doc} image ${src}`).toMatch(/^https:\/\//)
      }
    })
  }
})

describe('manifest metadata', () => {
  it('names a real publisher', () => {
    expect(pkg.publisher).toBeTruthy()
    expect(pkg.publisher).not.toBe('set-me-before-publish')
    // The marketplace identity, which is also the first half of the extension
    // id that users install by.
    expect(pkg.publisher).toMatch(/^[A-Za-z0-9][A-Za-z0-9-]*$/)
  })

  it('carries a version the marketplace will accept', () => {
    // Strictly three integers. A prerelease suffix such as 0.1.0-beta.1 is
    // valid semver and is what a beta tag looks like, but vsce refuses it in
    // the manifest, so the suffix lives on the git tag alone.
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it('is flagged as a preview while below 1.0.0', () => {
    // Absent means not a preview, so reaching 1.0.0 is a matter of deleting
    // the key rather than setting it to false.
    const major = Number(pkg.version.split('.')[0])
    expect(pkg.preview ?? false).toBe(major < 1)
  })

  it('describes itself within the marketplace summary limit', () => {
    expect(pkg.description.length).toBeLessThanOrEqual(200)
    expect(pkg.displayName).toBeTruthy()
  })

  it('uses only recognised marketplace categories', () => {
    const CATEGORIES = [
      'Programming Languages', 'Snippets', 'Linters', 'Themes', 'Debuggers',
      'Formatters', 'Keymaps', 'SCM Providers', 'Other', 'Extension Packs',
      'Language Packs', 'Data Science', 'Machine Learning', 'Visualization',
      'Notebooks', 'Education', 'Testing', 'AI', 'Chat',
    ]
    expect(pkg.categories.length).toBeGreaterThan(0)
    for (const category of pkg.categories) expect(CATEGORIES).toContain(category)
  })

  it('targets the VS Code API version it is typed against', () => {
    // A manifest claiming an older engine than the typings compile against
    // installs happily and then calls an API that is not there.
    expect(pkg.engines.vscode).toBe(pkg.devDependencies['@types/vscode'])
  })
})

describe('contributed file paths', () => {
  it('all exist on disk', () => {
    for (const [path, value] of contributedStrings(pkg.contributes)) {
      if (!/^[\w./-]+\.(json|png|css|html|js)$/.test(value)) continue
      expect(existsSync(value), `${path} points at missing ${value}`).toBe(true)
    }
  })
})
