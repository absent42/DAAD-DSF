import type { RawDefine } from './preprocess'

type Token = { kind: 'num'; value: number } | { kind: 'name'; value: string } | { kind: 'op'; value: string }

function tokenize(src: string): Token[] | null {
  const tokens: Token[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    if (/\s/.test(c)) { i++; continue }
    if (/[0-9]/.test(c)) {
      let j = i
      while (j < src.length && /[0-9]/.test(src[j]!)) j++
      tokens.push({ kind: 'num', value: Number(src.slice(i, j)) })
      i = j
      continue
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j]!)) j++
      tokens.push({ kind: 'name', value: src.slice(i, j) })
      i = j
      continue
    }
    if ('+-*/()'.includes(c)) {
      tokens.push({ kind: 'op', value: c })
      i++
      continue
    }
    return null
  }
  return tokens
}

/**
 * Recursive descent over: expr := term (('+'|'-') term)*
 *                         term := factor (('*'|'/') factor)*
 *                         factor := number | name | '(' expr ')' | '-' factor
 * Returns null rather than throwing on any failure, including an
 * unresolved symbol, so one bad define never breaks a whole file.
 */
export function evaluateExpression(
  src: string,
  lookup: (name: string) => number | null,
): number | null {
  const tokens = tokenize(src)
  if (tokens === null || tokens.length === 0) return null

  let pos = 0
  const peek = () => tokens[pos]
  const isOp = (v: string) => {
    const t = peek()
    return t !== undefined && t.kind === 'op' && t.value === v
  }

  function factor(): number | null {
    const t = peek()
    if (t === undefined) return null
    if (t.kind === 'num') { pos++; return t.value }
    if (t.kind === 'name') { pos++; return lookup(t.value) }
    if (t.kind === 'op' && t.value === '(') {
      pos++
      const v = expr()
      if (!isOp(')')) return null
      pos++
      return v
    }
    if (t.kind === 'op' && t.value === '-') {
      pos++
      const v = factor()
      return v === null ? null : -v
    }
    return null
  }

  function term(): number | null {
    let left = factor()
    while (left !== null && (isOp('*') || isOp('/'))) {
      const op = (peek() as { value: string }).value
      pos++
      const right = factor()
      if (right === null) return null
      if (op === '/') {
        if (right === 0) return null
        left = Math.trunc(left / right)
      } else left = left * right
    }
    return left
  }

  function expr(): number | null {
    let left = term()
    while (left !== null && (isOp('+') || isOp('-'))) {
      const op = (peek() as { value: string }).value
      pos++
      const right = term()
      if (right === null) return null
      left = op === '+' ? left + right : left - right
    }
    return left
  }

  const result = expr()
  return pos === tokens.length ? result : null
}

export function evaluateDefines(defines: RawDefine[]): {
  values: Record<string, number | null>
  cycles: string[]
} {
  const raw: Record<string, string> = {}
  for (const d of defines) raw[d.name] = d.rawValue

  const values: Record<string, number | null> = {}
  const cycles: string[] = []
  const state: Record<string, 'pending' | 'done'> = {}
  /** The active resolution chain, so a detected cycle marks every member. */
  const stack: string[] = []

  function resolve(name: string): number | null {
    if (state[name] === 'done') return values[name] ?? null
    if (state[name] === 'pending') {
      const from = stack.indexOf(name)
      for (const n of stack.slice(from === -1 ? 0 : from)) {
        if (!cycles.includes(n)) cycles.push(n)
      }
      return null
    }
    const src = raw[name]
    if (src === undefined) return null
    state[name] = 'pending'
    stack.push(name)
    const value = evaluateExpression(src, resolve)
    stack.pop()
    state[name] = 'done'
    values[name] = value
    return value
  }

  for (const d of defines) resolve(d.name)
  for (const name of cycles) values[name] = null
  return { values, cycles }
}
