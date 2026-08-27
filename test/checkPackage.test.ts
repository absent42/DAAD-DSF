import { describe, it, expect } from 'vitest'
import { readZipEntryNames, findViolations, requiredEntries } from '../scripts/checkPackage'

// A minimal store-mode zip, built here so the parser is proved against bytes
// rather than against whatever happens to be lying in the working directory.
function zip(names: string[]): Buffer {
  const locals: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const name of names) {
    const n = Buffer.from(name, 'utf8')
    const local = Buffer.alloc(30 + n.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(n.length, 26)
    n.copy(local, 30)
    locals.push(local)

    const cd = Buffer.alloc(46 + n.length)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(n.length, 28)
    cd.writeUInt32LE(offset, 42)
    n.copy(cd, 46)
    central.push(cd)
    offset += local.length
  }
  const cdBuf = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(names.length, 8)
  eocd.writeUInt16LE(names.length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cdBuf, eocd])
}

describe('readZipEntryNames', () => {
  it('lists every entry in the central directory', () => {
    expect(readZipEntryNames(zip(['extension/package.json', 'extension/dist/extension.js'])))
      .toEqual(['extension/package.json', 'extension/dist/extension.js'])
  })

  it('handles an empty archive', () => {
    expect(readZipEntryNames(zip([]))).toEqual([])
  })

  it('rejects a buffer that is not a zip', () => {
    expect(() => readZipEntryNames(Buffer.from('not a zip at all'))).toThrow(/central directory/i)
  })
})

const CLEAN = [
  '[Content_Types].xml',
  'extension.vsixmanifest',
  'extension/package.json',
  'extension/dist/extension.js',
  'extension/media/icon.png',
  'extension/README.md',
  'extension/CHANGELOG.md',
  'extension/LICENSE',
  'extension/src/webview/style.css',
]

describe('findViolations', () => {
  it('passes a clean package', () => {
    expect(findViolations(CLEAN, ['extension/dist/extension.js'])).toEqual([])
  })

  it('rejects an SVG anywhere in the package', () => {
    expect(findViolations([...CLEAN, 'extension/media/logo.svg'], [])).toEqual([
      expect.stringContaining('media/logo.svg'),
    ])
  })

  for (const leak of [
    'extension/node_modules/left-pad/index.js',
    'extension/.claude/settings.json',
    'extension/.superpowers/state.json',
    'extension/CLAUDE.md',
    'extension/test/packaging.test.ts',
    'extension/docs/dev/notes.md',
    'extension/scripts/build-grammar.ts',
    'extension/test-dsf/sample.dsf',
    'extension/src/core/parser.ts',
    'extension/dist/extension.js.map',
  ]) {
    it(`rejects ${leak}`, () => {
      expect(findViolations([...CLEAN, leak], [])).toEqual([expect.stringContaining(leak)])
    })
  }

  it('keeps the webview stylesheet, which is loaded at runtime', () => {
    // src/** is excluded wholesale except this one file, so the src rule must
    // not be a blanket ban.
    expect(findViolations(CLEAN, ['extension/src/webview/style.css'])).toEqual([])
  })

  // vsce normalises the marketplace documents on its way into the archive:
  // README.md and CHANGELOG.md are lowercased, and LICENSE gains a .txt
  // extension. A required entry must survive that rename.
  it('accepts the documents under the names vsce gives them', () => {
    const packaged = [
      'extension/readme.md', 'extension/changelog.md', 'extension/LICENSE.txt',
    ]
    const required = [
      'extension/README.md', 'extension/CHANGELOG.md', 'extension/LICENSE',
    ]
    expect(findViolations(packaged, required)).toEqual([])
  })

  it('reports a required entry that is missing', () => {
    expect(findViolations(CLEAN, ['extension/syntaxes/daad.tmLanguage.json'])).toEqual([
      expect.stringContaining('syntaxes/daad.tmLanguage.json'),
    ])
  })

  it('reports every violation, not just the first', () => {
    const names = [...CLEAN, 'extension/a.svg', 'extension/node_modules/x/i.js']
    expect(findViolations(names, ['extension/missing.json'])).toHaveLength(3)
  })

  it('rejects a package with implausibly many entries', () => {
    const names = [...CLEAN, ...Array.from({ length: 200 }, (_, i) => `extension/f${i}.txt`)]
    expect(findViolations(names, [])).toContainEqual(expect.stringMatching(/209 entries/))
  })
})

describe('requiredEntries', () => {
  const manifest = {
    icon: 'media/icon.png',
    main: './dist/extension.js',
    contributes: {
      grammars: [{ path: './syntaxes/daad.tmLanguage.json' }],
      languages: [{ configuration: 'language-configuration.json' }],
    },
  }

  it('derives the packaged path of every contributed file', () => {
    expect(requiredEntries(manifest)).toEqual(
      expect.arrayContaining([
        'extension/media/icon.png',
        'extension/dist/extension.js',
        'extension/syntaxes/daad.tmLanguage.json',
        'extension/language-configuration.json',
      ]),
    )
  })

  it('always requires the marketplace documents', () => {
    expect(requiredEntries(manifest)).toEqual(
      expect.arrayContaining([
        'extension/package.json',
        'extension/README.md',
        'extension/CHANGELOG.md',
        'extension/LICENSE',
      ]),
    )
  })
})
