// CalibrationIlluminant codes. The temperatures are those of the DNG SDK, so that interpolation between
// ColorMatrix1 and ColorMatrix2 matches other raw converters; the chromaticities are the CIE values.
import type { Xy } from '../../../engine/src/types/common.ts'
import type { Illuminant } from './types.ts'

const D55: Xy = [0.33242, 0.34743]
const D65: Xy = [0.31271, 0.32902]
const D75: Xy = [0.29902, 0.31485]
const A: Xy = [0.44757, 0.40745]

const TABLE: Record<number, [cct: number, xy: Xy]> = {
  1: [5500, D55], // daylight
  2: [4150, [0.37208, 0.37529]], // fluorescent (F2)
  3: [2850, A], // tungsten
  4: [5500, D55], // flash
  9: [5500, D55], // fine weather
  10: [6500, D65], // cloudy
  11: [7500, D75], // shade
  12: [6400, [0.3131, 0.33727]], // daylight fluorescent
  13: [5050, [0.34588, 0.35875]], // day white fluorescent
  14: [4150, [0.37208, 0.37529]], // cool white fluorescent
  15: [3525, [0.4091, 0.3943]], // white fluorescent
  16: [2925, [0.44018, 0.40329]], // warm white fluorescent
  17: [2850, A], // standard light A
  18: [5500, [0.34842, 0.35161]], // standard light B
  19: [6500, [0.31006, 0.31616]], // standard light C
  20: [5500, D55],
  21: [6500, D65],
  22: [7500, D75],
  23: [5000, [0.34567, 0.3585]], // D50
  24: [3200, [0.4234, 0.399]], // ISO studio tungsten
}

/** McCamy's approximation, good to a few kelvin in the range of photographic light. */
function temperature([x, y]: Xy): number {
  const n = (x - 0.332) / (0.1858 - y)
  return Math.round(((449 * n + 3525) * n + 6823.3) * n + 5520.33)
}

/** `data` is IlluminantData1/2, needed for code 255. Only its chromaticity form (type 0) is read, not spectra. */
export function illuminant(code: number, data: Uint8Array | undefined, littleEndian: boolean): Illuminant | undefined {
  const known = TABLE[code]
  if (known) return { code, cct: known[0], xy: [...known[1]] }
  if (code !== 255 || !data || data.length < 18) return undefined
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (view.getUint16(0, littleEndian) !== 0) return undefined
  const rational = (at: number) => view.getUint32(at, littleEndian) / view.getUint32(at + 4, littleEndian)
  const xy: Xy = [rational(2), rational(10)]
  return xy[0] > 0 && xy[1] > 0 ? { code, cct: temperature(xy), xy } : undefined
}
