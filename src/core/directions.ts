export type Direction =
  | 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW'
  | 'UP' | 'DOWN' | 'IN' | 'OUT'

/** Screen coordinates: north is negative y. */
export const VECTORS: Record<Direction, { dx: number; dy: number } | null> = {
  N: { dx: 0, dy: -1 },
  NE: { dx: 1, dy: -1 },
  E: { dx: 1, dy: 0 },
  SE: { dx: 1, dy: 1 },
  S: { dx: 0, dy: 1 },
  SW: { dx: -1, dy: 1 },
  W: { dx: -1, dy: 0 },
  NW: { dx: -1, dy: -1 },
  UP: null,
  DOWN: null,
  IN: null,
  OUT: null,
}

export const OPPOSITE: Record<Direction, Direction> = {
  N: 'S', S: 'N', E: 'W', W: 'E',
  NE: 'SW', SW: 'NE', NW: 'SE', SE: 'NW',
  UP: 'DOWN', DOWN: 'UP', IN: 'OUT', OUT: 'IN',
}

/**
 * Words are matched uppercased. Five-character truncations are included
 * explicitly because DRC truncates vocabulary words to five characters,
 * so NOROESTE and NOROE are the same word.
 */
const LEXICON: Record<string, Direction> = {
  // English
  N: 'N', NORTH: 'N',
  NE: 'NE', NORTHEAST: 'NE', NORTH_EAST: 'NE',
  E: 'E', EAST: 'E',
  SE: 'SE', SOUTHEAST: 'SE', SOUTH_EAST: 'SE',
  S: 'S', SOUTH: 'S',
  SW: 'SW', SOUTHWEST: 'SW', SOUTH_WEST: 'SW',
  W: 'W', WEST: 'W',
  NW: 'NW', NORTHWEST: 'NW', NORTH_WEST: 'NW',
  U: 'UP', UP: 'UP', ASCEND: 'UP', ASCEN: 'UP', CLIMB: 'UP',
  D: 'DOWN', DOWN: 'DOWN', DESCEND: 'DOWN', DESCE: 'DOWN',
  IN: 'IN', ENTER: 'IN', INSIDE: 'IN', INSID: 'IN',
  OUT: 'OUT', EXIT: 'OUT', LEAVE: 'OUT', OUTSIDE: 'OUT', OUTSI: 'OUT',

  // Spanish, including five-character truncations
  NORTE: 'N', NORT: 'N',
  SUR: 'S',
  ESTE: 'E',
  OESTE: 'W', OESTE_: 'W',
  NORESTE: 'NE', NORES: 'NE',
  NOROESTE: 'NW', NOROE: 'NW',
  SURESTE: 'SE', SURES: 'SE',
  SUROESTE: 'SW', SUROE: 'SW',
  SUBIR: 'UP', SUBO: 'UP', SUBE: 'UP', ARRIBA: 'UP', ARRIB: 'UP', TREPAR: 'UP', TREPA: 'UP',
  BAJAR: 'DOWN', BAJO: 'DOWN', BAJA: 'DOWN', ABAJO: 'DOWN',
  ENTRAR: 'IN', ENTRO: 'IN', ENTRA: 'IN',
  SALIR: 'OUT', SALGO: 'OUT', SAL: 'OUT',

  // German
  NORD: 'N', SUED: 'S', SUD: 'S', OST: 'E',
  NORDOST: 'NE', NORDWEST: 'NW', SUEDOST: 'SE', SUEDWEST: 'SW',
  HOCH: 'UP', RUNTER: 'DOWN', HINEIN: 'IN', HINAUS: 'OUT',
}

export function resolveDirection(
  word: string,
  overrides: Record<string, Direction> = {},
): Direction | undefined {
  const key = word.toUpperCase()
  const normalizedOverrides = Object.fromEntries(
    Object.entries(overrides).map(([k, v]) => [k.toUpperCase(), v]),
  )
  return normalizedOverrides[key] ?? LEXICON[key]
}
