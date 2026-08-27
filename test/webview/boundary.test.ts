import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (full.endsWith('.ts')) out.push(full)
  }
  return out
}

// Spec 5.1: the webview bundle is a sandboxed browser script. It must never
// import vscode, and it must never pull runtime code from src/core except
// these two modules, deliberately shared rather than duplicated because
// both are pure data/arithmetic with no dependencies of their own:
//  - '../core/map/layout' (the `layout` function): grid-placement math over
//    plain objects/arrays only - no vscode, no node:fs, no I/O.
//  - '../core/directions' (`VECTORS`): a static compass-direction lookup
//    table, again plain data.
// Type-only imports of core's plain data shapes (MapProjection, MapEdge,
// MapNode, Placement, ...) are not checked against this list: `import type`
// is erased entirely at build time and carries no runtime code into the
// bundle, so it cannot be the vector for the failure this test exists to
// catch - a future core module pulling in something like node:fs at
// runtime and dragging it into the webview bundle.
const ALLOWED_CORE_VALUE_IMPORTS = new Set([
  '../core/map/layout',
  '../core/directions',
])

// Matches a single `import ... from '...'` statement, capturing whether it
// is a type-only import and the module specifier. Good enough for this
// small, hand-written directory; it does not need to handle every ES
// module import form.
const IMPORT_RE = /^import\s+(type\s+)?[\s\S]*?\s+from\s+['"]([^'"]+)['"]/gm

describe('webview boundary', () => {
  const files = walk('src/webview')

  it('src/webview is non-empty so the guard is meaningful', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it('no file under src/webview imports vscode', () => {
    const offenders = files.filter((file) =>
      /from\s+['"]vscode['"]|require\(\s*['"]vscode['"]\s*\)/.test(
        readFileSync(file, 'utf8'),
      ),
    )
    expect(offenders).toEqual([])
  })

  it('imports only the allowlisted value modules from src/core', () => {
    const offenders: string[] = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      IMPORT_RE.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = IMPORT_RE.exec(text)) !== null) {
        const isTypeOnly = m[1] !== undefined
        const source = m[2]!
        if (!source.startsWith('../core')) continue
        if (isTypeOnly) continue
        if (!ALLOWED_CORE_VALUE_IMPORTS.has(source)) {
          offenders.push(`${file}: imports "${source}" from core (not in the allowlist)`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('the allowlist itself is non-empty, so the previous test is not vacuous', () => {
    expect(ALLOWED_CORE_VALUE_IMPORTS.size).toBeGreaterThan(0)
  })
})
