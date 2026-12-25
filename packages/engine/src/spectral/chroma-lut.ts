import type { BuildChromaLut } from '../contracts.ts'
import { clamp } from '../math/special.ts'
import { LANES, type Xy } from '../types/common.ts'
import { GRID, GRID_STEP, integrate } from './grid.ts'
import { clampToLocus, LOCUS, LOCUS_MARGIN, spectrumFamily, type Coefficients } from './upsample.ts'

/** The table covers u' and v' from 0 to this; the spectral locus ends at u' = 0.62, v' = 0.59. */
export const UV_MAX = 0.65
/** v' = 0 is not a colour (y = 0): the first row of texels takes this value. */
const V_MIN = 1e-3
/** Reference illuminants whose spectra are kept, 2.6 MB each at size 96. */
const CACHE_SIZE = 4
/** Cells outside the locus in which the table continues the response: cubic interpolation from inside reaches 2·√2 of them. */
const BAND = 3

/** CIE 1976 (u', v') → (x, y) */
export const uvToXy = (u: number, v: number): Xy => { const d = 6 * u - 16 * v + 12; return [(9 * u) / d, (4 * v) / d] }

type Uv = [u: number, v: number]
const xyToUv = ([x, y]: Xy): Uv => { const d = -2 * x + 12 * y + 3; return [(4 * x) / d, (9 * y) / d] }

/** The point on the edges of a closed polygon that is nearest to (u, v). Without allocations: it runs for most texels. */
function nearestOn(polygon: Uv[], [u, v]: Uv): Uv {
  let nearestU = 0, nearestV = 0, least = Infinity
  let a = polygon[polygon.length - 1]
  for (const b of polygon) {
    const eu = b[0] - a[0], ev = b[1] - a[1]
    const t = clamp(((u - a[0]) * eu + (v - a[1]) * ev) / (eu * eu + ev * ev || 1), 0, 1)
    const du = a[0] + t * eu - u, dv = a[1] + t * ev - v
    if (du * du + dv * dv < least) { least = du * du + dv * dv; nearestU = u + du; nearestV = v + dv }
    a = b
  }
  return [nearestU, nearestV]
}

/**
 * Unit-luminance spectrum of every texel, layout [(j·size + i)·71 + k].
 *
 * Inside the locus (LOCUS_MARGIN away from it) this is the spectrum of the texel's colour. Outside there is none, but the
 * interpolation needs values there: holding the value of the edge would bend the response right where it is used. Instead the
 * response per (X + 15Y + 3Z), which is spectrum·v', is continued linearly along the normal of that limit. A lane that is a
 * combination of the colour matching functions comes out exactly. The result can be negative; lookups clamp to 0.
 */
function solveGrid(reference: Float64Array, size: number): Float32Array {
  const family = spectrumFamily(reference)
  const { white } = family
  const cell = UV_MAX / (size - 1)
  const [whiteI, whiteJ] = xyToUv(white).map(c => Math.round(c / cell))
  const limit = LOCUS.map(([x, y]) => xyToUv([x + LOCUS_MARGIN * (white[0] - x), y + LOCUS_MARGIN * (white[1] - y)]))

  // From the white texel outwards, so that every texel starts its iteration at the solution of a solved neighbour.
  const outwards = (from: number) => Array.from({ length: size }, (_, k) => k).sort((a, b) => Math.abs(a - from) - Math.abs(b - from))
  const columns = outwards(whiteI)
  const n = GRID.length
  const solved: Coefficients[] = new Array(size * size)
  const spectra = new Float32Array(size * size * n)
  const further = new Float64Array(n)
  for (const j of outwards(whiteJ)) {
    for (const i of columns) {
      const at = j * size + i
      // Step towards the white texel.
      const step = i !== whiteI ? Math.sign(i - whiteI) : Math.sign(j - whiteJ) * size
      const q: Uv = [i * cell, Math.max(V_MIN, j * cell)]
      const xy = uvToXy(...q)
      const inside = clampToLocus(xy, white) === xy
      const p = inside ? q : nearestOn(limit, q)
      const distance = Math.hypot(q[0] - p[0], q[1] - p[1])
      if (distance > BAND * cell) {
        // No interpolation from inside comes here: hold the neighbour towards white.
        solved[at] = solved[at - step]
        spectra.copyWithin(at * n, (at - step) * n, (at - step + 1) * n)
        continue
      }
      // Extrapolating from the two solved texels behind saves a Newton step.
      const near = solved[at - step], far = solved[at - 2 * step]
      const start: Coefficients | undefined = near && far ? [2 * near[0] - far[0], 2 * near[1] - far[1]] : near
      const spectrum = spectra.subarray(at * n, (at + 1) * n)
      solved[at] = family.fit(uvToXy(...p), start)
      family.write(solved[at], spectrum)
      if (inside) continue

      // The slope comes from a second colour one cell further in.
      const inner: Uv = [p[0] + ((p[0] - q[0]) * cell) / distance, p[1] + ((p[1] - q[1]) * cell) / distance]
      const innerXy = uvToXy(...inner)
      // At the two sharp tips of the locus that step can leave it: there the response is held.
      const cells = clampToLocus(innerXy, white, 0) === innerXy ? distance / cell : 0
      if (cells > 0) family.write(family.fit(innerXy, solved[at]), further)
      for (let k = 0; k < n; k++) spectrum[k] = (spectrum[k] * p[1] * (1 + cells) - further[k] * inner[1] * cells) / q[1]
    }
  }
  return spectra
}

/** Most recently used first. The spectra depend on the reference only, so every film with that balance shares them. */
const cache: { reference: Float64Array; size: number; spectra: Float32Array }[] = []

function spectraFor(reference: Float64Array, size: number): Float32Array {
  const found = cache.findIndex(e => e.size === size && e.reference.every((v, k) => v === reference[k]))
  const entry = found >= 0 ? cache.splice(found, 1)[0] : { reference: reference.slice(), size, spectra: solveGrid(reference, size) }
  cache.unshift(entry)
  cache.length = Math.min(cache.length, CACHE_SIZE)
  return entry.spectra
}

/** Response of each lane to light of unit luminance, relative to the neutral. See docs/PHYSICS.md section 1. */
export const buildChromaLut: BuildChromaLut = (energySensitivity, reference, filter, size = 96) => {
  const spectra = spectraFor(reference, size)
  const data = new Float32Array(size * size * LANES)
  const n = GRID.length
  energySensitivity.forEach((sensitivity, lane) => {
    const neutral = integrate(reference, sensitivity)
    // A lane without an emulsion has no sensitivity and stays 0.
    if (!(neutral > 0)) return
    const weight = Float64Array.from(GRID, (_, k) => (((k === 0 || k === n - 1 ? 0.5 : 1) * GRID_STEP) / neutral) * sensitivity[k] * (filter?.[k] ?? 1))
    for (let texel = 0; texel < size * size; texel++) {
      let sum = 0
      for (let k = 0; k < n; k++) sum += weight[k] * spectra[texel * n + k]
      data[texel * LANES + lane] = sum
    }
  })
  return { size, uvMax: UV_MAX, data }
}
