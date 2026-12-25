/** Same integer hash as `pcg` in wgsl/common.ts, so CPU reference and GPU see identical random numbers. */
export function pcg(v: number): number {
  const s = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0
  const w = Math.imul(((s >>> ((s >>> 28) + 4)) ^ s) >>> 0, 277803737) >>> 0
  return ((w >>> 22) ^ w) >>> 0
}
/** Combine several integers into one hash. */
export const hash = (...v: number[]): number => v.reduce((h, x) => pcg((h ^ (x >>> 0)) >>> 0), 0x9e3779b9)
/** Uniform number in (0, 1); never exactly 0 or 1. */
export const unit = (h: number): number => ((h >>> 9) + 0.5) / 8388608
