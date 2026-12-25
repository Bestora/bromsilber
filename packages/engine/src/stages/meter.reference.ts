/** Double-precision reference of the histogram in meter.ts. */

export const HISTOGRAM = { bins: 256, log2Min: -12, log2Max: 4 } as const

/** Bin of a value: log2 between −12 and +4, everything outside (including 0 and negative noise) goes to the end bins. */
export function histogramBin(value: number): number {
  if (!(value > 0)) return 0
  const x = ((Math.log2(value) - HISTOGRAM.log2Min) / (HISTOGRAM.log2Max - HISTOGRAM.log2Min)) * HISTOGRAM.bins
  return Math.floor(Math.min(HISTOGRAM.bins - 1, Math.max(0, x)))
}

/** Layout [bin·4 + channel]; a field with one channel only fills channel 0. */
export function histogram(data: ArrayLike<number>, channels: 1 | 4): Uint32Array {
  const out = new Uint32Array(HISTOGRAM.bins * 4)
  for (let i = 0; i < data.length; i++) out[histogramBin(data[i]) * 4 + (i % channels)]++
  return out
}
