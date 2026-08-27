/**
 * Renders scripts/colours.ts into package.json's contributes block, and
 * test/colours.test.ts fails if package.json drifts from it.
 *
 *   npm run build:colours
 */
import { readFileSync, writeFileSync } from 'node:fs'
import {
  configurationDefaults,
  SEMANTIC_TOKEN_TYPES,
  SEMANTIC_TOKEN_MODIFIERS,
  SEMANTIC_TOKEN_SCOPES,
} from './colours'

type Json = Record<string, unknown>

export function applyColours(pkg: Json): Json {
  const contributes = { ...(pkg.contributes as Json) }

  // Rebuilt in place so the surrounding key order in package.json is kept.
  contributes.configurationDefaults = configurationDefaults()
  contributes.semanticTokenTypes = SEMANTIC_TOKEN_TYPES
  contributes.semanticTokenModifiers = SEMANTIC_TOKEN_MODIFIERS
  contributes.semanticTokenScopes = [
    { language: 'daad-dsf', scopes: SEMANTIC_TOKEN_SCOPES },
  ]

  return { ...pkg, contributes }
}

export function renderPackageJson(source: string): string {
  return JSON.stringify(applyColours(JSON.parse(source)), null, 2) + '\n'
}

if (process.argv[1]?.endsWith('build-colours.ts')) {
  const path = 'package.json'
  writeFileSync(path, renderPackageJson(readFileSync(path, 'utf8')))
  process.stdout.write(
    `colours written: ${SEMANTIC_TOKEN_TYPES.length} token types, ` +
      `${Object.keys(SEMANTIC_TOKEN_SCOPES).length} fallback mappings\n`,
  )
}
