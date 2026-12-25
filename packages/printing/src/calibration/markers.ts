/**
 * Corner fiducials of the chart: a black square ring of one module around 4×4 data modules (bit set = black). The data say which page and which
 * corner it is, so the detector also learns the orientation. Codes differ in at least five bits under every rotation: two misread modules are
 * corrected.
 */
export const MARKER_MODULES = 6
export const MAX_PAGES = 4

/** Quarter turn clockwise of a 4×4 bit field (bit index = row·4 + column). */
export function rotateCode(code: number): number {
  let out = 0
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) out |= ((code >> ((3 - c) * 4 + r)) & 1) << (r * 4 + c)
  }
  return out
}

const bits = (v: number): number => {
  let n = 0
  for (; v; v &= v - 1) n++
  return n
}

const rotations = (code: number): number[] => {
  const all = [code]
  for (let i = 1; i < 4; i++) all.push(rotateCode(all[i - 1]))
  return all
}

function buildCodes(): number[] {
  const codes: number[] = []
  for (let i = 1; codes.length < MAX_PAGES * 4 && i < 0x10000; i++) {
    // An odd multiplier visits every code once in a scattered order, which gives patterns with more edges than counting up.
    const code = (i * 40503) & 0xffff
    if (bits(code) < 5 || bits(code) > 11) continue
    const turned = rotations(code)
    if (turned.slice(1).some(t => bits(t ^ code) < 5)) continue
    if (codes.every(other => turned.every(t => bits(t ^ other) >= 5))) codes.push(code)
  }
  if (codes.length < MAX_PAGES * 4) throw new Error('marker code search failed')
  return codes
}

const CODES = buildCodes()

/** Corner 0..3 = top left, top right, bottom right, bottom left. */
export const markerCode = (page: number, corner: number): number => CODES[page * 4 + corner]

export interface MarkerMatch {
  page: number
  corner: number
  /** Clockwise quarter turns that brought the read field to the printed one. */
  turns: number
  errors: number
}

export function matchCode(read: number): MarkerMatch | null {
  const turned = rotations(read)
  for (let errors = 0; errors <= 2; errors++) {
    for (let turns = 0; turns < 4; turns++) {
      const index = CODES.findIndex(c => bits(c ^ turned[turns]) === errors)
      if (index >= 0) return { page: Math.floor(index / 4), corner: index % 4, turns, errors }
    }
  }
  return null
}
