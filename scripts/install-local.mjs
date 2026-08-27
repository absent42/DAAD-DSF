// Build, package and install the extension into every editor found on this
// machine, then prove each installed copy matches this working tree.
//
// Two traps this exists to close, both of which report success while doing
// nothing:
//
// 1. `code` on PATH is not necessarily VS Code. On a machine with Cursor,
//    Windsurf or another fork installed, the fork's CLI often wins, and it
//    installs into its own extensions directory. An install can therefore
//    "succeed" without the editor you are actually looking at changing at
//    all. Each editor is addressed by its own CLI path here, never by
//    whatever `code` happens to resolve to.
//
// 2. `--install-extension --force` no-ops when the editor already has that
//    version registered, and uninstalling only marks the folder obsolete
//    while the editor is running. So the folder is removed directly, and
//    the result is verified by hashing files rather than trusting exit
//    codes.
//
// Run with: npm run install:local

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const HOME = homedir()
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const vsix = `${pkg.name}-${pkg.version}.vsix`
const extensionId = `${pkg.publisher}.${pkg.name}`

/**
 * Editors that can host this extension. `cli` is looked up as an explicit
 * path first so a fork's `code` on PATH cannot stand in for VS Code.
 */
const EDITORS = [
  {
    name: 'VS Code',
    dir: join(HOME, '.vscode', 'extensions'),
    candidates: [
      join(HOME, 'AppData', 'Local', 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd'),
      '/usr/share/code/bin/code',
      '/usr/local/bin/code',
      '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
    ],
  },
  {
    name: 'Cursor',
    dir: join(HOME, '.cursor', 'extensions'),
    candidates: [
      join(HOME, 'AppData', 'Local', 'Programs', 'cursor', 'resources', 'app', 'bin', 'code.cmd'),
      join(HOME, 'AppData', 'Local', 'Programs', 'cursor', 'resources', 'app', 'bin', 'code'),
      '/Applications/Cursor.app/Contents/Resources/app/bin/code',
    ],
  },
]

const step = (msg) => process.stdout.write(`\n== ${msg}\n`)
const run = (cmd, args) =>
  execFileSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' })
const quiet = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', shell: true })
  } catch (err) {
    return err.stdout ?? ''
  }
}
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 12)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitFor(ready, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (ready()) return true
    await sleep(250)
  }
  return ready()
}

/** vsce lower-cases the two markdown files on the way in. */
const CHECKS = [
  ['README.md', 'readme.md'],
  ['CHANGELOG.md', 'changelog.md'],
  ['dist/extension.js', 'dist/extension.js'],
  ['dist/webview.js', 'dist/webview.js'],
  ['syntaxes/daad-dsf.tmLanguage.json', 'syntaxes/daad-dsf.tmLanguage.json'],
  ['media/toolbar.html', 'media/toolbar.html'],
]

function verify(installedPath) {
  const stale = []
  for (const [here, there] of CHECKS) {
    if (!existsSync(here)) continue
    const target = join(installedPath, there)
    if (!existsSync(target)) {
      stale.push(`${there} (missing)`)
      continue
    }
    if (hash(here) !== hash(target)) stale.push(there)
  }
  // package.json is rewritten by vsce, so compare what we care about.
  const target = join(installedPath, 'package.json')
  if (existsSync(target)) {
    const theirs = JSON.parse(readFileSync(target, 'utf8'))
    if (theirs.version !== pkg.version) stale.push('package.json (version)')
    if (JSON.stringify(theirs.contributes) !== JSON.stringify(pkg.contributes)) {
      stale.push('package.json (contributes)')
    }
  }
  return stale
}

step('Typecheck and lint')
run('npm', ['run', 'typecheck'])
run('npm', ['run', 'lint'])

step('Build')
run('npm', ['run', 'build'])

step(`Package ${vsix}`)
run('npx', ['@vscode/vsce', 'package', '--allow-missing-repository', '--skip-license'])

const found = EDITORS
  .map((e) => ({ ...e, cli: e.candidates.find((c) => existsSync(c)) }))
  .filter((e) => e.cli !== undefined && existsSync(e.dir))

if (found.length === 0) {
  console.error('\nNo editor found. Looked for VS Code and Cursor.')
  process.exit(1)
}

let failed = 0
for (const editor of found) {
  step(`${editor.name}  (${editor.dir})`)

  // Clear every version of this extension, not just the current one: a
  // leftover folder from an earlier version keeps the editor believing it
  // is installed, and the next install quietly no-ops.
  quiet(`"${editor.cli}"`, ['--uninstall-extension', extensionId])
  for (const entry of readdirSync(editor.dir)) {
    if (entry.startsWith(`${extensionId}-`)) {
      rmSync(join(editor.dir, entry), { recursive: true, force: true })
    }
  }

  quiet(`"${editor.cli}"`, ['--install-extension', vsix, '--force'])

  const installedPath = join(editor.dir, `${extensionId}-${pkg.version}`)
  const appeared = await waitFor(() => existsSync(join(installedPath, 'package.json')), 20_000)
  if (!appeared) {
    console.error(
      `  FAILED  nothing appeared at ${installedPath}\n` +
      `          Close ${editor.name} and run this again.`,
    )
    failed++
    continue
  }

  const stale = verify(installedPath)
  if (stale.length > 0) {
    console.error(`  FAILED  does not match this tree: ${stale.join(', ')}`)
    failed++
    continue
  }
  console.log(`  ok      ${extensionId} ${pkg.version} verified`)
}

if (failed > 0) {
  console.error(`\n${failed} of ${found.length} editor(s) did not take the install.`)
  process.exit(1)
}

console.log(
  `\nInstalled and verified in ${found.map((e) => e.name).join(' and ')}.\n` +
  'Reload the editor window to pick it up.',
)
