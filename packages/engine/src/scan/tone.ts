/**
 * The default rendering of a scanned negative, shaped like photographic paper: log exposure relative to mid grey → log10 of the
 * display light. Mid grey lands on 18 % of white with a slope of `slope`; shadows and highlights roll off softly and approach
 * paper black (0.2 %) and white. The exponents set how abrupt toe and shoulder are.
 */
export const TONE = { mid: Math.log10(0.18), black: -2.7, slope: 1.45, shoulder: 2.8, toe: 2 } as const

/** x for small x, approaches 1; `power` sets how long it stays straight. */
const roll = (x: number, power: number): number => x / (1 + x ** power) ** (1 / power)

export function paperCurve(logExposure: number): number {
  const range = logExposure >= 0 ? -TONE.mid : TONE.mid - TONE.black
  return TONE.mid + Math.sign(logExposure) * range * roll((TONE.slope * Math.abs(logExposure)) / range, logExposure >= 0 ? TONE.shoulder : TONE.toe)
}

/**
 * Slides are not inverted, but a scanner sets its exposure: a correctly exposed slide holds mid grey at only about a tenth of the
 * light of its clear film. This scales the shadows by `lift` and rolls off so that clear film stays white.
 */
export const liftSlide = (logLight: number, lift: number): number => {
  const x = Math.min(logLight, 0)
  return x + Math.log10(lift / (1 + (lift - 1) * 10 ** x))
}

/**
 * Black and white point on the density scale of the output (0 = paper black, 1 = paper white).
 * `y` and the result are log10 of display light.
 */
export const levels = (y: number, black: number, white: number): number =>
  Math.min(0, TONE.black + (y - TONE.black + black * TONE.black) / Math.max(white - black, 0.01))
