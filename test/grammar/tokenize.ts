import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as oniguruma from 'vscode-oniguruma'
import { Registry, parseRawGrammar, type IGrammar } from 'vscode-textmate'

const require = createRequire(import.meta.url)

/**
 * Loads the real TextMate engine VS Code itself uses, so grammar tests
 * assert on the scopes a user actually sees rather than on whether a
 * pattern's regex happens to match in isolation. Oniguruma is not JS
 * RegExp: lookbehind alternation, leftmost-match-wins between sibling
 * patterns and begin/end nesting all behave differently, and only the
 * real engine settles them.
 */
let grammarPromise: Promise<IGrammar> | null = null

async function loadGrammar(): Promise<IGrammar> {
  const wasm = readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'))
  await oniguruma.loadWASM(wasm.buffer as ArrayBuffer)

  const registry = new Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (sources) => new oniguruma.OnigScanner(sources),
      createOnigString: (str) => new oniguruma.OnigString(str),
    }),
    loadGrammar: async (scopeName) => {
      if (scopeName !== 'source.daad-dsf') return null
      const raw = readFileSync('syntaxes/daad-dsf.tmLanguage.json', 'utf8')
      return parseRawGrammar(raw, 'daad-dsf.tmLanguage.json')
    },
  })

  const grammar = await registry.loadGrammar('source.daad-dsf')
  if (grammar === null) throw new Error('grammar failed to load')
  return grammar
}

export interface Token {
  text: string
  scopes: string[]
}

/** Tokenizes every line, carrying begin/end state across them as VS Code does. */
export async function tokenize(source: string): Promise<Token[][]> {
  grammarPromise ??= loadGrammar()
  const grammar = await grammarPromise

  let state = null
  const out: Token[][] = []
  for (const line of source.split(/\r?\n/)) {
    const result = grammar.tokenizeLine(line, state)
    out.push(
      result.tokens.map((t) => ({
        text: line.slice(t.startIndex, t.endIndex),
        scopes: t.scopes,
      })),
    )
    state = result.ruleStack
  }
  return out
}

/**
 * The scopes applied where `word` appears. A token boundary need not line
 * up with the word - "$again" arrives as "$" plus "again" when only part
 * of it carries a scope - so this looks up the token covering the word's
 * first character rather than one whose text equals it.
 */
export async function scopesFor(source: string, word: string): Promise<string[]> {
  const lines = source.split(/\r?\n/)
  const tokenized = await tokenize(source)

  for (const [i, line] of lines.entries()) {
    const at = line.indexOf(word)
    if (at < 0) continue
    let offset = 0
    for (const token of tokenized[i]!) {
      const end = offset + token.text.length
      if (at >= offset && at < end) return token.scopes
      offset = end
    }
  }
  throw new Error(`no token covering ${JSON.stringify(word)}`)
}
