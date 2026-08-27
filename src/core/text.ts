/**
 * Windows-1252 differs from Latin-1 only in 0x80-0x9F, where Latin-1 has
 * control characters and Windows-1252 has printable punctuation. DSF sources
 * are Windows-1252, so that range must use this table rather than a naive
 * byte-to-codepoint cast.
 */
const CP1252_HIGH = [
  0x20ac, 0x81, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8d, 0x017d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x9d, 0x017e, 0x0178,
]

export function decodeWindows1252(bytes: Uint8Array): string {
  let out = ''
  for (const b of bytes) {
    if (b >= 0x80 && b <= 0x9f) out += String.fromCharCode(CP1252_HIGH[b - 0x80]!)
    else out += String.fromCharCode(b)
  }
  return out
}

/**
 * A semicolon starts a comment except inside a quoted string.
 * /LTX and /MTX hold arbitrary prose, so cutting at the first semicolon
 * silently truncates location descriptions.
 */
export function stripComment(line: string): string {
  let inString = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') inString = !inString
    else if (c === ';' && !inString) return line.slice(0, i)
  }
  return line
}

export function splitLines(text: string): string[] {
  return text.split(/\r?\n/)
}

export function hasReplacementChar(text: string): boolean {
  return text.includes('�')
}
