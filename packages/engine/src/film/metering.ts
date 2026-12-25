/**
 * Exposure proposal for a scene, the default exposure of a photo.
 *
 * 0 EV is what the camera and the photographer exposed (mid grey = 0.18, BaselineExposure included). It is trusted, and corrected
 * only by a limited amount where the picture itself says it is off, as a matrix meter would:
 *
 * 1. The brightness of the lit surfaces is the log-average in stops around mid grey (a linear average follows the brightest
 *    spot). Black and lights say nothing about how to expose and get almost no weight.
 * 2. Inside the trusted range nothing happens. Below it (phones expose to protect highlights) the frame is lifted by part of
 *    the shortfall, above it pulled down by part of the excess.
 * 3. Night stays night: the lift fades out as the middle pixel of the whole frame, black included, gets darker, and it never
 *    pushes the brightest percent far past white. Where lamps or a sky already sit up there, the frame was not underexposed.
 * 4. Reversal film loses highlights for good, so there bright areas are kept on the film. Small lamps and glints may burn out.
 *    Negative film holds highlights anyway.
 */

/** Brightness of the lit surfaces, in stops from mid grey, that the camera's exposure is trusted with. */
const TRUSTED_FROM = -1, TRUSTED_TO = 0.75
/** Share of the distance to the trusted range that is corrected, so that darker scenes stay darker. */
const STRENGTH = 0.8
/** Median of the frame, in stops from mid grey: no lift at NIGHT and below, the full lift at DIM and above. */
const NIGHT = -4, DIM = -2
/** The lift stops where the 99th percentile of the frame reaches this many stops above mid grey, a stop past a white surface. */
const LIFT_CEILING = 3.5
/** Black: weight fades out between these levels, in stops from mid grey. */
const BLACK_FROM = -7, BLACK_TO = -5
/** Lights: weight fades out between these levels. A white surface sits at +2.5. */
const LIGHT_FROM = 2.5, LIGHT_TO = 4
/** Black and lights keep this much weight, so that a frame with nothing else still has a reading. */
const OUTSIDE_WEIGHT = 1e-6
/** Limits of the proposal in stops: [most darkening, most brightening]. A slide has little room above its exposure. */
const NEGATIVE_LIMITS = [-1, 1.5] as const, REVERSAL_LIMITS = [-1, 0.5] as const
/** Reversal film: all but this share of the frame stays below the ceiling, in stops above mid grey, where a slide still has tone. */
const REVERSAL_PERCENTILE = 0.95
const REVERSAL_CEILING = 2.3

const LOW = -16, HIGH = 12, PER_STOP = 20

const ramp = (from: number, to: number, x: number): number => Math.min(1, Math.max(0, (x - from) / (to - from)))
const clamp = (x: number, [min, max]: readonly [number, number]): number => Math.min(max, Math.max(min, x))

/** Exposure compensation in stops for a scene given by the luminances Y of a proxy of the frame (mid grey = 0.18). */
export function suggestEv(proxyLuminance: ArrayLike<number>, reversal = false): number {
  const counts = new Float64Array((HIGH - LOW) * PER_STOP)
  let total = 0
  for (let i = 0; i < proxyLuminance.length; i++) {
    const Y = proxyLuminance[i]
    if (Number.isNaN(Y)) continue
    const stops = Y > 0 ? Math.log2(Y / 0.18) : LOW
    counts[Math.min(counts.length - 1, Math.max(0, Math.floor((stops - LOW) * PER_STOP)))]++
    total++
  }
  if (total === 0 || counts[0] === total) return 0

  const level = (bin: number) => LOW + (bin + 0.5) / PER_STOP
  const percentile = (share: number): number => {
    let below = 0
    let bin = 0
    while (bin < counts.length - 1 && below + counts[bin] < share * total) below += counts[bin++]
    return level(bin)
  }

  let sum = 0
  let weights = 0
  counts.forEach((n, bin) => {
    const stops = level(bin)
    const w = n * Math.max(OUTSIDE_WEIGHT, ramp(BLACK_FROM, BLACK_TO, stops) * (1 - ramp(LIGHT_FROM, LIGHT_TO, stops)))
    sum += w * stops
    weights += w
  })
  const surfaces = sum / weights

  const limits = reversal ? REVERSAL_LIMITS : NEGATIVE_LIMITS
  const headroom = Math.max(0, LIFT_CEILING - percentile(0.99))
  const shortfall = Math.max(0, TRUSTED_FROM - surfaces)
  const lift = Math.min(limits[1], STRENGTH * shortfall, headroom) * ramp(NIGHT, DIM, percentile(0.5))
  const pull = STRENGTH * Math.max(0, surfaces - TRUSTED_TO)
  let ev = lift - pull
  if (reversal) ev = Math.min(ev, REVERSAL_CEILING - percentile(REVERSAL_PERCENTILE))
  return clamp(ev, limits)
}
