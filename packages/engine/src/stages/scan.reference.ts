import { SPACES } from '../color/spaces.ts'
import { apply3 } from '../math/linalg.ts'
import { scanDensities, TABLE_SIZE, type ScanProgram } from '../scan/compile.ts'
import { levels, liftSlide, paperCurve } from '../scan/tone.ts'
import type { Vec3 } from '../types/common.ts'

/** Look up what a scan density of channel k stands for (binary search, linear between entries, clamped at the ends). */
function lookup(table: Float32Array, density: number, k: number): number {
  let lo = 0, hi = TABLE_SIZE - 1
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (table[m * 4 + k] < density) lo = m
    else hi = m
  }
  const d0 = table[lo * 4 + k]
  const f = Math.min(1, Math.max(0, (density - d0) / Math.max(table[hi * 4 + k] - d0, 1e-7)))
  return table[lo * 4 + 3] + f * (table[hi * 4 + 3] - table[lo * 4 + 3])
}

/** First half: sensor densities → per channel log10 exposure (negative) or log10 transmittance (slide). */
export function readFilm(p: ScanProgram, amount: ArrayLike<number>): Vec3 {
  return scanDensities(p.spectrum, amount).map((d, k) => lookup(p.table, d, k)) as Vec3
}

/** Second half: colour matrix, tone, saturation → XYZ (D50, media white Y = 1). */
export function renderValues(p: ScanProgram, value: Vec3): Vec3 {
  const linear = apply3(p.matrix, value.map(v => 10 ** v))
  const rgb = linear.map((v, k) => {
    const x = p.pivot + p.contrast * (Math.log10(Math.max(v, 1e-7)) - p.pivot) + p.shift[k]
    const y = p.lift > 0 ? liftSlide(x, p.lift) : paperCurve(x)
    return 10 ** levels(y, p.black, p.white)
  })
  const { toXyz, toXyzD50 } = SPACES['linear-rec2020']
  const luma = rgb.reduce((s, v, k) => s + v * toXyz[3 + k], 0)
  return apply3(toXyzD50, rgb.map(v => Math.max(0, luma + p.saturation * (v - luma))))
}

/** Double-precision version of ScanStage: amounts (4 per pixel) → XYZ1 (4 per pixel). */
export function scanReference(amount: ArrayLike<number>, p: ScanProgram): Float64Array {
  const out = new Float64Array(amount.length)
  for (let i = 0; i < amount.length; i += 4) out.set([...renderValues(p, readFilm(p, [amount[i], amount[i + 1], amount[i + 2], amount[i + 3]])), 1], i)
  return out
}
