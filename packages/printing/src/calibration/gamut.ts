/**
 * Inverts a forward model and builds the correction table: screen colour → RGB to send, so that the paper shows that colour. Colours the
 * printer cannot make move towards a grey near the lightness at which the printer is most colourful in that hue, softly, so that gradations
 * inside them survive. Hue is kept (Oklab). Holding lightness instead would wash out light saturated colours, which no ink can make that
 * light. The screen black is lifted to the paper black (black point compensation).
 */
import type { Vec3 } from '@bromsilber/engine/types/common'
import { D50, linearToOklab, mulVec, oklabToLinear, SRGB_TO_XYZ, srgbDecode, XYZ_TO_SRGB } from './color.ts'
import { type Forward, modelLab, toModelSpace } from './model.ts'

export interface Inversion {
  rgb: Vec3
  /** Distance to the wanted colour in ΔE*ab. */
  error: number
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** Finds the RGB in the unit cube whose colour is nearest to a L*a*b* value (Levenberg-Marquardt from the best point of a coarse grid). */
export function inverter(forward: Forward): (lab: Vec3) => Inversion {
  const n = 9
  const grid: { rgb: Vec3; lab: Vec3 }[] = []
  for (let r = 0; r < n; r++) {
    for (let g = 0; g < n; g++) {
      for (let b = 0; b < n; b++) {
        const rgb: Vec3 = [r / (n - 1), g / (n - 1), b / (n - 1)]
        grid.push({ rgb, lab: modelLab(forward(...rgb)) })
      }
    }
  }
  const lab = (x: Vec3) => modelLab(forward(x[0], x[1], x[2]))
  return target => {
    let start = grid[0], nearest = Infinity
    for (const p of grid) {
      // Squared distance written out: this loop runs tens of millions of times per table.
      const dL = p.lab[0] - target[0], da = p.lab[1] - target[1], db = p.lab[2] - target[2]
      const d = dL * dL + da * da + db * db
      if (d < nearest) { nearest = d; start = p }
    }
    let x: Vec3 = [...start.rgb]
    let value = start.lab
    let error = distance(value, target)
    let damping = 1
    for (let it = 0; it < 30 && error > 0.02 && damping < 1e7; it++) {
      const residual = value.map((v, i) => v - target[i])
      const columns = [0, 1, 2].map(k => {
        const step = x[k] > 0.999 ? -1e-3 : 1e-3
        const moved: Vec3 = [...x]
        moved[k] += step
        return lab(moved).map((v, i) => (v - value[i]) / step)
      })
      const gradient = columns.map(c => c[0] * residual[0] + c[1] * residual[1] + c[2] * residual[2])
      // A coordinate that sits on a face of the cube and wants to leave it takes no part in this step.
      const free = [0, 1, 2].filter(k => !(x[k] <= 0 && gradient[k] > 0) && !(x[k] >= 1 && gradient[k] < 0))
      if (!free.length) break
      const a = free.map(i => free.map(j => columns[i].reduce((s, v, m) => s + v * columns[j][m], 0) + (i === j ? damping : 0)))
      const d = gauss(a, free.map(k => -gradient[k]))
      const moved: Vec3 = [...x]
      free.forEach((k, i) => (moved[k] = Math.min(1, Math.max(0, x[k] + d[i]))))
      const next = lab(moved)
      const nextError = distance(next, target)
      if (nextError < error) {
        const gain = error - nextError
        x = moved; value = next; error = nextError; damping /= 4
        if (gain < 1e-4) break
      } else damping *= 6
    }
    return { rgb: x, error }
  }
}

function gauss(a: number[][], b: number[]): number[] {
  const n = b.length
  for (let c = 0; c < n; c++) {
    for (let r = c + 1; r < n; r++) {
      const f = a[r][c] / a[c][c]
      for (let k = c; k < n; k++) a[r][k] -= f * a[c][k]
      b[r] -= f * b[c]
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    for (let k = r + 1; k < n; k++) b[r] -= a[r][k] * b[k]
    b[r] /= a[r][r]
  }
  return b
}

const HUES = 72
/** Oklab lightness of a mid grey. */
const MIDDLE_GREY = 0.57

/** Bilinear lookup over a second coordinate in [lo, hi] and the hue, which wraps around. */
function hueTable(lo: number, hi: number, levels: number, value: (x: number, hue: number) => number): (x: number, hue: number) => number {
  const table = new Float64Array(levels * HUES)
  for (let i = 0; i < levels; i++) {
    for (let j = 0; j < HUES; j++) table[i * HUES + j] = value(lo + ((hi - lo) * i) / (levels - 1), (2 * Math.PI * j) / HUES)
  }
  return (x, hue) => {
    const a = Math.min(levels - 1, Math.max(0, ((x - lo) / (hi - lo)) * (levels - 1)))
    const b = ((hue / (2 * Math.PI)) * HUES + HUES) % HUES
    const i = Math.min(levels - 2, Math.floor(a)), j = Math.floor(b) % HUES, k = (j + 1) % HUES, u = a - i, v = b - Math.floor(b)
    return (table[i * HUES + j] * (1 - v) + table[i * HUES + k] * v) * (1 - u) + (table[(i + 1) * HUES + j] * (1 - v) + table[(i + 1) * HUES + k] * v) * u
  }
}

/** Largest value in [0, limit] for which `inside` holds, assuming it holds from 0 up to there. */
function boundary(limit: number, inside: (v: number) => boolean): number {
  let lo = 0, hi = limit
  for (let it = 0; it < 10; it++) {
    const mid = (lo + hi) / 2
    if (inside(mid)) lo = mid
    else hi = mid
  }
  return lo
}

/**
 * Per hue, the Oklab lightness towards which colours are moved: halfway between middle grey and the lightness of the gamut's largest chroma
 * (its cusp). Aiming below a light cusp keeps light colours such as screen green saturated. Smoothed, so neighbouring hues behave alike.
 */
function focusLightness(range: [number, number], inside: (lab: Vec3) => boolean): (hue: number) => number {
  const best = Array.from({ length: HUES }, (_, j) => {
    const angle = (2 * Math.PI * j) / HUES
    let lightness = 0.5, chroma = 0
    for (let i = 1; i < 16; i++) {
      const L = range[0] + ((range[1] - range[0]) * i) / 16
      const c = boundary(0.4, v => inside([L, v * Math.cos(angle), v * Math.sin(angle)]))
      if (c > chroma) { chroma = c; lightness = L }
    }
    // Stay clear of black and white, where every ray would run almost along the neutral axis.
    const span = range[1] - range[0]
    return Math.min(range[1] - 0.25 * span, Math.max(range[0] + 0.25 * span, (lightness + MIDDLE_GREY) / 2))
  })
  const smooth = best.map((_, j) => [-3, -2, -1, 0, 1, 2, 3].reduce((s, d) => s + best[(j + d + HUES) % HUES], 0) / 7)
  return hue => {
    const b = ((hue / (2 * Math.PI)) * HUES + HUES) % HUES
    const j = Math.floor(b) % HUES, v = b - Math.floor(b)
    return smooth[j] * (1 - v) + smooth[(j + 1) % HUES] * v
  }
}

export interface Rendering {
  /** What the print of a screen colour should look like: XYZ D50 relative to paper white, inside the printer's gamut. */
  target: (rgb: Vec3) => { xyz: Vec3; compressed: boolean }
  /** RGB to send for a screen colour. */
  correct: (rgb: Vec3) => Vec3
  /** Luminance of the paper black relative to the paper white. */
  blackY: number
}

/** Colours farther from the focus than this share of the printer's reach are compressed. */
const KNEE = 0.8

export function rendering(forward: Forward): Rendering {
  const invert = inverter(forward)
  const toXyz = (v: Vec3): Vec3 => {
    const back = (f: number) => (f > 6 / 29 ? f * f * f : (116 * f - 16) / (24389 / 27))
    return [back(v[0]) * D50[0], back(v[1]), back(v[2]) * D50[2]]
  }
  // The model's own white, so that screen white is sent as 255 even if the fit is a fraction off.
  const white = toXyz(forward(1, 1, 1))
  const scale: Vec3 = [white[0] / D50[0], white[1], white[2] / D50[2]]
  const blackY = Math.max(0, toXyz(forward(0, 0, 0))[1] / scale[1])
  const labFor = (xyz: Vec3) => modelLab(toModelSpace([xyz[0] * scale[0], xyz[1] * scale[1], xyz[2] * scale[2]]))

  const fromOklab = (lab: Vec3): Vec3 => mulVec(SRGB_TO_XYZ, oklabToLinear(lab))
  const compensate = (xyz: Vec3): Vec3 => xyz.map((v, i) => v * (1 - blackY) + blackY * D50[i]) as Vec3
  const range: [number, number] = [Math.cbrt(blackY), 1]
  const printable = (lab: Vec3) => invert(labFor(fromOklab(lab))).error < 1
  // The screen gamut after black point compensation: the limit from which compression has to start.
  const onScreen = (lab: Vec3) => {
    const xyz = fromOklab(lab).map((v, i) => (v - blackY * D50[i]) / (1 - blackY)) as Vec3
    return mulVec(XYZ_TO_SRGB, xyz).every(c => c >= -1e-4 && c <= 1.0001)
  }
  const focus = focusLightness(range, printable)
  // Polar coordinates around the focus: angle -90° (towards black) … +90° (towards white) and distance.
  const ray = (angle: number, radius: number, hue: number): Vec3 => {
    const chroma = radius * Math.cos(angle)
    return [focus(hue) + radius * Math.sin(angle), chroma * Math.cos(hue), chroma * Math.sin(hue)]
  }
  const reach = (inside: (lab: Vec3) => boolean) =>
    hueTable(-Math.PI / 2, Math.PI / 2, 49, (angle, hue) => boundary(1, radius => {
      const lab = ray(angle, radius, hue)
      return lab[0] >= range[0] - 1e-4 && lab[0] <= range[1] + 1e-4 && inside(lab)
    }))
  const printerReach = reach(printable), screenReach = reach(onScreen)

  const target = (rgb: Vec3) => {
    const lifted = compensate(mulVec(SRGB_TO_XYZ, [srgbDecode(rgb[0]), srgbDecode(rgb[1]), srgbDecode(rgb[2])]))
    const [L, a, b] = linearToOklab(mulVec(XYZ_TO_SRGB, lifted))
    const chroma = Math.hypot(a, b), hue = Math.atan2(b, a)
    const angle = Math.atan2(L - focus(hue), chroma), radius = Math.hypot(L - focus(hue), chroma)
    const max = printerReach(angle, hue), knee = KNEE * max
    const source = Math.max(radius, screenReach(angle, hue))
    // Where the screen has nothing beyond the printer, nothing needs compressing; greys never do.
    if (chroma < 1e-4 || radius <= knee || source <= max * 1.01) return { xyz: lifted, compressed: false }
    const t = (radius - knee) / (source - knee), s = (source - knee) / Math.max(1e-6, max - knee)
    const squeezed = knee + (max - knee) * ((s * t) / (1 + (s - 1) * t))
    return { xyz: fromOklab(ray(angle, squeezed, hue)), compressed: radius > max * 1.01 }
  }
  return { target, blackY, correct: rgb => invert(labFor(target(rgb).xyz)).rgb }
}
