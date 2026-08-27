// Authoritative packaging check: build the VSIX that would ship, then read
// the archive itself.
//
// .vscodeignore assertions in the test suite are text over a text file. They
// cannot see what a real `vsce package` run produces, which is how a 4552
// file package once passed a green suite. This reads the zip.

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Entry names from a zip's central directory. No decompression: names only. */
export function readZipEntryNames(buf: Buffer): string[] {
  // The end-of-central-directory record sits last, after a comment of up to
  // 64k, so it is found by scanning backwards for its signature.
  let eocd = -1
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('no zip central directory found')

  const count = buf.readUInt16LE(eocd + 10)
  let at = buf.readUInt32LE(eocd + 16)
  const names: string[] = []
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) {
      throw new Error(`corrupt zip central directory at entry ${i}`)
    }
    const nameLen = buf.readUInt16LE(at + 28)
    const extraLen = buf.readUInt16LE(at + 30)
    const commentLen = buf.readUInt16LE(at + 32)
    names.push(buf.subarray(at + 46, at + 46 + nameLen).toString('utf8'))
    at += 46 + nameLen + extraLen + commentLen
  }
  return names
}

// One rule per entry: the first match wins, so a leaked file is reported once
// with the reason that best explains it.
const FORBIDDEN: [RegExp, string][] = [
  [/\.svg$/i, 'SVG assets are rejected by the marketplace'],
  [/(^|\/)node_modules\//, 'bundled dependencies'],
  [/(^|\/)\.(claude|superpowers|interface-design|github|vscode)\//, 'working directory'],
  [/^extension\/CLAUDE\.md$/, 'working directory'],
  [/^extension\/(test|test-dsf|docs|scripts)\//, 'development-only directory'],
  [/^extension\/src\/(?!webview\/style\.css$)/, 'source, which is bundled into dist'],
  [/\.map$/, 'source map'],
]

// The real package is around fifteen files. This is not a tight bound, it is
// a tripwire for an ignore rule that stopped matching.
const MAX_ENTRIES = 40

export function findViolations(names: string[], required: string[]): string[] {
  const problems: string[] = []
  for (const name of names) {
    const rule = FORBIDDEN.find(([pattern]) => pattern.test(name))
    if (rule) problems.push(`${name}: ${rule[1]}`)
  }
  // vsce normalises the marketplace documents on their way into the archive:
  // README.md and CHANGELOG.md are lowercased, and LICENSE gains a .txt
  // extension. Match through that rename rather than against it.
  const packaged = new Set(names.map((n) => n.toLowerCase()))
  for (const entry of required) {
    const want = entry.toLowerCase()
    if (!packaged.has(want) && !packaged.has(`${want}.txt`)) {
      problems.push(`${entry}: required but not packaged`)
    }
  }
  if (names.length > MAX_ENTRIES) {
    problems.push(`package has ${names.length} entries; expected at most ${MAX_ENTRIES}`)
  }
  return problems
}

/**
 * Packaged paths every contributed file must occupy. A path that exists on
 * disk but is excluded by .vscodeignore breaks the extension at runtime with
 * nothing to show for it at build time.
 */
export function requiredEntries(
  manifest: { icon?: unknown; main?: unknown; contributes?: unknown },
): string[] {
  const paths = new Set(['package.json', 'README.md', 'CHANGELOG.md', 'LICENSE'])

  const walk = (node: unknown): void => {
    if (typeof node === 'string') {
      if (/^\.?\/?[\w./-]+\.(json|png|css|html|js)$/.test(node)) {
        paths.add(node.replace(/^\.?\//, ''))
      }
    } else if (Array.isArray(node)) {
      node.forEach(walk)
    } else if (node && typeof node === 'object') {
      Object.values(node).forEach(walk)
    }
  }
  walk(manifest.icon)
  walk(manifest.main)
  walk(manifest.contributes)

  return [...paths].map((p) => `extension/${p}`)
}

function main(): void {
  // --out keeps the VSIX somewhere the caller can find it, which is how the
  // release workflow gets the artifact it uploads. Without it the package is
  // built in a temporary directory and thrown away.
  const flag = process.argv.indexOf('--out')
  const out = flag < 0 ? mkdtempSync(join(tmpdir(), 'vsix-')) : process.argv[flag + 1]!
  mkdirSync(out, { recursive: true })
  console.log('Packaging into', out)
  execFileSync('npx', ['@vscode/vsce', 'package', '--out', out], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })

  const vsix = readdirSync(out).find((f) => f.endsWith('.vsix'))
  if (!vsix) throw new Error(`vsce produced no .vsix in ${out}`)

  const names = readZipEntryNames(readFileSync(join(out, vsix)))
  console.log(`\n${vsix} contains ${names.length} entries:`)
  for (const name of [...names].sort()) console.log('  ', name)

  const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
  const problems = findViolations(names, requiredEntries(manifest))
  if (problems.length > 0) {
    console.error('\nPackage check failed:')
    for (const problem of problems) console.error('  -', problem)
    process.exit(1)
  }
  console.log('\nPackage check passed:', join(out, vsix))
}

if (process.argv[1] && process.argv[1].endsWith('checkPackage.ts')) main()
