/** Crystal populations: size distributions and the outline of one crystal, to scale. No DOM. */
import type { CrystalHabit, CrystalPopulation } from '@bromsilber/engine/types/film'

/** Crystals per µm² of film per µm of diameter. The area under the curve is the coverage (log-normal sizes). */
export function numberDensity(p: CrystalPopulation, diameterUm: number): number {
  if (!(diameterUm > 0)) return 0
  const s = Math.max(0.01, p.sizeSpread)
  const z = Math.log(diameterUm / p.diameterUm) / s
  return (p.coveragePerUm2 * Math.exp(-0.5 * z * z)) / (diameterUm * s * Math.sqrt(2 * Math.PI))
}

/** Share of the film the crystals of a population would cover side by side; above 1 they overlap. E[d²] = d_m²·e^(2σ²). */
export function areaShare(p: CrystalPopulation): number {
  return p.coveragePerUm2 * (Math.PI / 4) * p.diameterUm ** 2 * Math.exp(2 * p.sizeSpread ** 2)
}

/** Where the diameter axis ends: beyond the 99th percentile of the coarsest population, at a round value. */
export function diameterLimit(populations: CrystalPopulation[]): number {
  const top = Math.max(0, ...populations.map(p => p.diameterUm * Math.exp(2.4 * p.sizeSpread)))
  if (!top) return 1
  const step = top <= 1.2 ? 0.2 : top <= 3 ? 0.5 : 1
  return Number((Math.ceil(top / step) * step).toPrecision(6))
}

export function distribution(p: CrystalPopulation, limit: number, samples = 160): [number, number][] {
  return Array.from({ length: samples + 1 }, (_, i) => {
    const d = (i / samples) * limit
    return [d, numberDensity(p, d)]
  })
}

/** Deterministic noise in 0..1, so an irregular crystal keeps its form between renders. */
const noise = (n: number): number => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v) }

const polygonArea = (p: [number, number][]): number =>
  Math.abs(p.reduce((sum, [x, y], i) => { const [nx, ny] = p[(i + 1) % p.length]; return sum + x * ny - nx * y }, 0)) / 2

/** Closed polygon from its edge lengths, turning by the same angle at every corner. */
function walk(edges: number[], turn: number): [number, number][] {
  let x = 0, y = 0
  return edges.map((length, i): [number, number] => {
    const corner: [number, number] = [x, y]
    const a = turn + (i / edges.length) * 2 * Math.PI
    x += length * Math.cos(a)
    y += length * Math.sin(a)
    return corner
  })
}

const centred = (p: [number, number][]): [number, number][] => {
  const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cy = p.reduce((s, q) => s + q[1], 0) / p.length
  return p.map(([x, y]) => [x - cx, y - cy])
}

/**
 * Outline of a crystal seen from above, centred on 0, with exactly the area of a circle of `diameter`
 * ("equivalent circular diameter"). Cubes lie on a face (square), octahedra and tabular grains on a triangular face (hexagon).
 */
export function crystalOutline(habit: CrystalHabit, diameter: number, seed = 1): [number, number][] {
  const ring = (radii: number[], turn: number): [number, number][] =>
    radii.map((r, i) => { const a = turn + (i / radii.length) * 2 * Math.PI; return [r * Math.cos(a), r * Math.sin(a)] })
  const shape =
    habit === 'cubic' ? ring([1, 1, 1, 1], Math.PI / 4)
    : habit === 'octahedral' ? ring([1, 1, 1, 1, 1, 1], 0)
    // A plate grown from a triangle: all corners 120°, long and short edges alternate.
    : habit === 'tabular' ? centred(walk([1, 0.62, 1, 0.62, 1, 0.62], -0.2))
    : ring(Array.from({ length: 11 }, (_, i) => 0.84 + 0.32 * noise(seed * 13 + i)), noise(seed) * Math.PI)
  const scale = Math.sqrt((Math.PI * diameter ** 2) / 4 / polygonArea(shape))
  return shape.map(([x, y]) => [x * scale, y * scale])
}

export function outlineArea(outline: [number, number][]): number { return polygonArea(outline) }

export function outlineSize(outline: [number, number][]): { width: number; height: number; minX: number; minY: number } {
  const xs = outline.map(p => p[0]), ys = outline.map(p => p[1])
  const minX = Math.min(...xs), minY = Math.min(...ys)
  return { width: Math.max(...xs) - minX, height: Math.max(...ys) - minY, minX, minY }
}
