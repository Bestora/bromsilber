/** Scales, ticks and number formats of the graphs. No DOM. */

export interface Scale {
  (value: number): number
  invert(position: number): number
  domain: [number, number]
  range: [number, number]
}

export function linearScale(domain: [number, number], range: [number, number]): Scale {
  const [d0, d1] = domain
  const [r0, r1] = range
  const span = d1 - d0 || 1
  const scale = ((value: number) => r0 + ((value - d0) / span) * (r1 - r0)) as Scale
  scale.invert = position => d0 + ((position - r0) / (r1 - r0 || 1)) * span
  scale.domain = domain
  scale.range = range
  return scale
}

/** Largest step of 1, 2, 2.5 or 5 × 10^k that gives at most `maxCount` intervals. */
export function niceStep(span: number, maxCount: number): number {
  const raw = Math.abs(span) / Math.max(1, maxCount)
  if (!(raw > 0)) return 1
  const power = 10 ** Math.floor(Math.log10(raw))
  const unit = [1, 2, 2.5, 5, 10].find(u => u * power >= raw * (1 - 1e-9)) ?? 10
  return unit * power
}

/** Round values inside [min, max], at most `maxCount` + 1 of them. */
export function ticks(min: number, max: number, maxCount: number): number[] {
  const step = niceStep(max - min, maxCount)
  const first = Math.ceil(min / step - 1e-9)
  const last = Math.floor(max / step + 1e-9)
  // Multiply instead of accumulating, and round away binary noise (0.30000000000000004).
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => Number(((first + i) * step).toPrecision(12)) + 0)
}

/** Widen [min, max] to the next ticks. */
export function niceDomain(min: number, max: number, maxCount = 5): [number, number] {
  if (!(max > min)) return [min - 0.5, min + 0.5]
  const step = niceStep(max - min, maxCount)
  return [Number((Math.floor(min / step + 1e-9) * step).toPrecision(12)), Number((Math.ceil(max / step - 1e-9) * step).toPrecision(12))]
}

export function extent(values: Iterable<number>): [number, number] {
  let min = Infinity, max = -Infinity
  for (const v of values) {
    if (!Number.isFinite(v)) continue
    if (v < min) min = v
    if (v > max) max = v
  }
  return min <= max ? [min, max] : [0, 1]
}

export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v))

/** log10 of one stop. */
export const LOG2 = Math.log10(2)
export const stopsFrom = (logH: number, midLogH: number): number => (logH - midLogH) / LOG2
export const logFromStops = (stops: number, midLogH: number): number => midLogH + stops * LOG2

/** A number for the screen: decimal mark of the language and a real minus sign. */
export function formatNumber(value: number, locale: string, digits = 0, options: { sign?: boolean; trim?: boolean } = {}): string {
  const rounded = Number(value.toFixed(digits))
  const text = new Intl.NumberFormat(locale, {
    minimumFractionDigits: options.trim ? 0 : digits,
    maximumFractionDigits: digits,
    signDisplay: options.sign ? 'exceptZero' : 'auto',
    useGrouping: false,
  }).format(rounded === 0 ? 0 : rounded)
  return text.replace('-', '−')
}
