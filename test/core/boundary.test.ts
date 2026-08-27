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

describe('core boundary', () => {
  it('no file under src/core imports vscode', () => {
    const offenders = walk('src/core').filter((file) =>
      /from\s+['"]vscode['"]|require\(\s*['"]vscode['"]\s*\)/.test(
        readFileSync(file, 'latin1'),
      ),
    )
    expect(offenders).toEqual([])
  })

  it('src/core is non-empty so the guard is meaningful', () => {
    expect(walk('src/core').length).toBeGreaterThan(0)
  })
})
