// Opt-in smoke test against a local corpus of real adventures.
// Not part of CI: those sources are third-party and are not committed.
// Usage: npx tsx scripts/smoke-corpus.mjs test-dsf
// (tsx is required because this script imports the .ts sources directly.)
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { analyze } from '../src/core/analyze.ts'
import { decodeWindows1252 } from '../src/core/text.ts'

const dir = process.argv[2]
if (!dir) {
  console.error('usage: npx tsx scripts/smoke-corpus.mjs <dir>')
  process.exit(2)
}

const files = readdirSync(dir).filter((f) => /\.(dsf|sce)$/i.test(f)).sort()
let failures = 0

console.log('file'.padEnd(24), 'ms'.padStart(6), 'locs'.padStart(5),
  'exits'.padStart(6), 'objs'.padStart(5), 'pro'.padStart(4),
  'unresolvedDirs'.padStart(15), 'problems'.padStart(9))

for (const f of files) {
  const text = decodeWindows1252(new Uint8Array(readFileSync(join(dir, f))))
  const t0 = process.hrtime.bigint()
  const m = analyze(text)
  const ms = Number(process.hrtime.bigint() - t0) / 1e6

  const exits = m.locations.flatMap((l) => l.exits)
  const unresolvedDirs = exits.filter((e) => e.dirId === null).length
  const errors = m.problems.filter((p) => p.severity === 'error').length
  if (m.locations.length === 0) failures++

  console.log(f.padEnd(24), ms.toFixed(1).padStart(6),
    String(m.locations.length).padStart(5), String(exits.length).padStart(6),
    String(m.objects.length).padStart(5), String(m.processes.length).padStart(4),
    String(unresolvedDirs).padStart(15), String(errors).padStart(9))
}

console.log(failures === 0
  ? `\nOK: ${files.length} files parsed`
  : `\nFAIL: ${failures} file(s) yielded no locations`)
process.exit(failures === 0 ? 0 : 1)
