/** Double-precision mirror of the shaders in `microscope.ts`. The layout of the planes is host code and shared. */
import type { CompiledFilm, MicroscopeView, Region } from '../contracts.ts'
import { dyeAmount, dyeSlope } from '../film/coupler.ts'
import { couplerOf, potentialMoments } from '../film/neutral.ts'
import { hash, pcg, unit } from '../math/rng.ts'
import { clamp } from '../math/special.ts'
import { LANES, POPULATIONS_PER_LANE, type Vec3 } from '../types/common.ts'
import { populationsOf, type Population } from './crystal-wgsl.ts'
import { cellCrystals, crystalShape, imageShare, type Crystal } from './crystals.reference.ts'
import {
  BROMIDE, CLUMP, DEVELOPED, DROPLETS, FIXED, GELATIN, NUTTING, OPAQUE, RIM_UM, SECTION, SILVER_FOCUS, SMALL_CRYSTAL, SMALL_GRAIN, TINT, VIGNETTE,
  lampLevel, lightWeights, microscopeLayout, spectrumTable, type MicroscopeLayout, type Plane,
} from './microscope.ts'

type Shape = ReturnType<typeof crystalShape>
type Point = [number, number]

const smoothstep = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }

/** The fixed-point accumulators of all planes. */
class Sums {
  readonly data: Float64Array
  readonly layout: MicroscopeLayout
  constructor(layout: MicroscopeLayout) {
    this.layout = layout
    this.data = new Float64Array(layout.texels * 4)
  }

  add(plane: Plane, x: number, y: number, channel: number, value: number): void {
    this.data[(plane.offset + y * plane.width + x) * 4 + channel] += Math.round(value * FIXED) / FIXED
  }

  point(plane: Plane, centre: Point, channel: number, amount: number): void {
    const px = (centre[0] - plane.originX) / plane.texelUm - 0.5, py = (centre[1] - plane.originY) / plane.texelUm - 0.5
    const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0
    const value = amount / plane.texelUm ** 2
    for (let k = 0; k < 4; k++) {
      const x = x0 + (k & 1), y = y0 + (k >> 1)
      if (x < 0 || y < 0 || x >= plane.width || y >= plane.height) continue
      this.add(plane, x, y, channel, value * (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy))
    }
  }

  /** A body smaller than a texel covers a share of the four nearest ones. */
  cover(plane: Plane, centre: Point, channel: number, area: number, absorbance: number): void {
    const px = (centre[0] - plane.originX) / plane.texelUm - 0.5, py = (centre[1] - plane.originY) / plane.texelUm - 0.5
    const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0
    const share = area / plane.texelUm ** 2
    for (let k = 0; k < 4; k++) {
      const x = x0 + (k & 1), y = y0 + (k >> 1)
      if (x < 0 || y < 0 || x >= plane.width || y >= plane.height) continue
      const w = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy)
      this.add(plane, x, y, channel, -Math.log10(1 - Math.min(1, share * w) * (1 - 10 ** -absorbance)))
    }
  }

  /** Call f with every texel within radius of centre and its position relative to the centre. */
  footprint(plane: Plane, centre: Point, radius: number, f: (x: number, y: number, rx: number, ry: number) => void): void {
    const lo = (c: number, origin: number, n: number) => clamp(Math.floor((c - radius - origin) / plane.texelUm), 0, n)
    const hi = (c: number, origin: number, n: number) => clamp(Math.ceil((c + radius - origin) / plane.texelUm), 0, n)
    for (let y = lo(centre[1], plane.originY, plane.height); y < hi(centre[1], plane.originY, plane.height); y++) {
      for (let x = lo(centre[0], plane.originX, plane.width); x < hi(centre[0], plane.originX, plane.width); x++) {
        f(x, y, plane.originX + (x + 0.5) * plane.texelUm - centre[0], plane.originY + (y + 0.5) * plane.texelUm - centre[1])
      }
    }
  }
}

function splatDye(sums: Sums, plane: Plane, centre: Point, shape: Shape, amount: number, spread: number, lane: number): void {
  let h = shape.bits
  for (let k = 0; k < DROPLETS.count; k++) {
    h = pcg((h + 1) >>> 0)
    const r = Math.min(3, Math.sqrt(-2 * Math.log(((h >>> 16) + 0.5) / 65536)))
    const a = (2 * Math.PI * (h & 0xffff)) / 65536
    sums.point(plane, [centre[0] + spread * r * Math.cos(a), centre[1] + spread * r * Math.sin(a)], lane, amount / DROPLETS.count)
  }
}

/** Arms of a silver grain of the given opaque area: knee and tip of each, relative to the centre. */
export function clumpArms(shape: Shape, area: number): { radius: number; arms: [Point, Point][] } {
  const unitUm = Math.sqrt(area)
  const arms = [0, 1, 2, 3].map((s): [Point, Point] => {
    const a = pcg((shape.bits + s) >>> 0)
    const u = [a & 0xff, (a >>> 8) & 0xff, (a >>> 16) & 0xff, a >>> 24].map(v => (v + 0.5) / 256)
    const first = shape.angle + (2 * Math.PI * s) / 4 + (u[0] - 0.5) * 1.8
    const second = first + (u[3] - 0.5) * 3
    const l1 = (CLUMP.inner[0] + CLUMP.inner[1] * u[1]) * unitUm, l2 = (CLUMP.outer[0] + CLUMP.outer[1] * u[2]) * unitUm
    const knee: Point = [l1 * Math.cos(first), l1 * Math.sin(first)]
    return [knee, [knee[0] + l2 * Math.cos(second), knee[1] + l2 * Math.sin(second)]]
  })
  return { radius: CLUMP.radius * unitUm, arms }
}

function segment(q: Point, a: Point, b: Point): number {
  const abx = b[0] - a[0], aby = b[1] - a[1]
  const t = clamp(((q[0] - a[0]) * abx + (q[1] - a[1]) * aby) / (abx * abx + aby * aby), 0, 1)
  return Math.hypot(q[0] - a[0] - abx * t, q[1] - a[1] - aby * t)
}

/** Signed distance from q to the edge of the grain. */
export function clumpDistance({ radius, arms }: ReturnType<typeof clumpArms>, q: Point): number {
  let d = Math.hypot(q[0], q[1]) - CLUMP.core * radius
  for (const [knee, tip] of arms) d = Math.min(d, segment(q, [0, 0], knee) - radius, segment(q, knee, tip) - CLUMP.tip * radius)
  return d
}

function splatSilver(sums: Sums, plane: Plane, centre: Point, shape: Shape, area: number, density: number, lane: number): void {
  const grain = NUTTING * density * area
  if (Math.sqrt(grain) < SMALL_GRAIN * plane.texelUm) { sums.cover(plane, centre, lane, grain, OPAQUE); return }
  const c = clumpArms(shape, grain)
  sums.footprint(plane, centre, CLUMP.reach * Math.sqrt(grain) + plane.texelUm, (x, y, rx, ry) => {
    const cover = clamp(0.5 - clumpDistance(c, [rx, ry]) / plane.texelUm, 0, 1)
    if (cover > 0) sums.add(plane, x, y, lane, -Math.log10(1 - cover * (1 - 10 ** -OPAQUE)))
  })
}

interface Outline {
  kind: 'hexagon' | 'triangle' | 'square' | 'pyramid' | 'irregular'
  size: Vec3
  phase: Vec3
  reach: number
}

function outline(habit: number, shape: Shape, diameter: number): Outline {
  const a = pcg((shape.bits + 7) >>> 0)
  const u = [a & 0x3ff, (a >>> 10) & 0x3ff, (a >>> 20) & 0x3ff].map(v => (v + 0.5) / 1024) as Vec3
  const v = shape.variant
  const all = (x: number): Vec3 => [x, x, x]
  if (habit === 2) {
    if (v < 0.72) return { kind: 'hexagon', size: u.map(x => 0.4761 * diameter * (1 + 0.3 * (x - 0.5))) as Vec3, phase: u, reach: 1.35 * diameter * 0.55 }
    return { kind: 'triangle', size: v > 0.9 ? [0.3894 * diameter, 1.9, 0] : [0.4026 * diameter, 1.55, 0], phase: u, reach: 0.81 * diameter }
  }
  if (habit === 0) return { kind: 'square', size: all(0.4431 * diameter), phase: u, reach: 0.64 * diameter }
  if (habit === 1) {
    if (v < 0.55) return { kind: 'pyramid', size: all(0.4431 * diameter), phase: u, reach: 0.64 * diameter }
    return { kind: 'hexagon', size: all(0.4761 * diameter), phase: u, reach: 0.56 * diameter }
  }
  return { kind: 'irregular', size: all(0.49 * diameter), phase: u.map(x => 2 * Math.PI * x) as Vec3, reach: 0.65 * diameter }
}

function edgeDistance(o: Outline, x: number, y: number): number {
  const s = 0.8660254
  if (o.kind === 'hexagon') return Math.max(Math.abs(x) - o.size[0], Math.abs(0.5 * x + s * y) - o.size[1], Math.abs(-0.5 * x + s * y) - o.size[2])
  if (o.kind === 'triangle') {
    const a = -y, b = s * x + 0.5 * y, c = -s * x + 0.5 * y
    return Math.max(Math.max(a, b, c) - o.size[0], Math.max(-a, -b, -c) - o.size[1] * o.size[0])
  }
  if (o.kind === 'irregular') {
    const t = Math.atan2(y, x)
    return Math.hypot(x, y) - o.size[0] * (1 + 0.14 * Math.cos(2 * t + o.phase[0]) + 0.1 * Math.cos(3 * t + o.phase[1]) + 0.06 * Math.cos(5 * t + o.phase[2]))
  }
  return Math.max(Math.abs(x), Math.abs(y)) - o.size[0]
}

const thickness = (p: Population, diameter: number): number => (p.habit === 0 ? 0.89 * diameter : p.habit === 1 ? 0.7 * diameter : diameter / Math.max(p.aspect, 1))

function crystalColour(o: Outline, x: number, y: number, d: number, texel: number, depth: number, dark: boolean, bits: number, tint: number[]): Vec3 {
  const inside = -d
  const width = Math.max(RIM_UM, texel)
  const rim = (1 - smoothstep(0.4 * RIM_UM, width + 0.02, inside)) * (RIM_UM / width)
  let face = 0
  if (o.kind === 'pyramid') {
    face = Math.abs(x) > Math.abs(y) ? (x > 0 ? 0.105 : 0.07) : y > 0 ? 0.035 : 0
    face += 0.2 * (1 - smoothstep(0, 0.6 * RIM_UM, Math.abs(Math.abs(x) - Math.abs(y))))
  }
  if (dark) {
    const grain = unit(hash(Math.floor(x / 0.07), Math.floor(y / 0.07), bits))
    const mottle = 0.9 * Math.min(1, 0.07 / texel) * (grain - 0.5)
    return DEVELOPED.map((v, c) => v * (1 + mottle) + 0.6 * tint[c]) as Vec3
  }
  const line = smoothstep(0.6 * RIM_UM, RIM_UM, inside) * (1 - smoothstep(1.4 * RIM_UM, 2.4 * RIM_UM, inside))
  return BROMIDE.map((b, c) => tint[c] + depth * b + 0.012 + face + rim * (0.45 + 0.5 * Math.min(depth, 0.6)) - line * 0.11) as Vec3
}

function splatCrystal(sums: Sums, plane: Plane, share: number, centre: Point, p: Population, shape: Shape, area: number, dark: boolean, tint: number[]): void {
  const diameter = p.medianUm * Math.sqrt(area)
  const o = outline(p.habit, shape, diameter)
  const depth = thickness(p, diameter)
  const texel = plane.texelUm
  if (diameter < SMALL_CRYSTAL * texel) {
    const rim = dark ? 0 : Math.min(1, (3 * RIM_UM) / diameter)
    for (let c = 0; c < 3; c++) {
      const body = dark ? DEVELOPED[c] + 0.6 * tint[c] : tint[c] + depth * BROMIDE[c] + 0.012
      const edge = body + 0.45 + 0.5 * Math.min(depth, 0.6)
      const a = -Math.log10((1 - rim) * 10 ** (-share * body) + rim * 10 ** (-share * edge))
      sums.cover(plane, centre, c, 0.785398 * diameter * diameter, a)
    }
    return
  }
  const tilt = unit(pcg((shape.bits + 11) >>> 0))
  const flatten = 1 - 0.3 * tilt * tilt
  const cos = Math.cos(shape.angle), sin = Math.sin(shape.angle)
  sums.footprint(plane, centre, o.reach + 0.04 * diameter + texel, (x, y, rx, ry) => {
    const qx = cos * rx + sin * ry, qy = (cos * ry - sin * rx) / flatten
    let d = edgeDistance(o, qx, qy)
    if (dark) {
      const t = Math.atan2(qy, qx)
      d += 0.018 * diameter * (Math.sin(7 * t + 2 * Math.PI * tilt) + Math.sin(12 * t + 9 * shape.variant))
    }
    const cover = clamp(0.5 - d / texel, 0, 1)
    if (cover <= 0) return
    const colour = crystalColour(o, qx, qy, d, texel, depth, dark, shape.bits, tint)
    for (let c = 0; c < 3; c++) sums.add(plane, x, y, c, share * -Math.log10(1 - cover * (1 - 10 ** -colour[c])))
  })
}

function splatPopulation(sums: Sums, film: CompiledFilm, view: MicroscopeView, p: Population, crystals: Crystal[], cellX: number, cellY: number, cellUm: number, slope: number): void {
  const { layout } = sums
  const plane = layout.planes[layout.planeOfLane[p.lane]]
  const thick = layout.laneThickness[p.lane]
  for (const c of crystals) {
    const shape = crystalShape(c.word)
    const centre: Point = [(cellX + shape.atX) * cellUm, (cellY + shape.atY) * cellUm]
    if (view.show === 'clouds') {
      const image = c.area * imageShare(film, c.developed)
      if (image <= 0) continue
      if (layout.silver[p.lane]) {
        const defocused = Math.abs(shape.depth - 0.5) * thick > SILVER_FOCUS.halfUm
        splatSilver(sums, layout.planes[layout.planeOfLane[p.lane] + (defocused ? 1 : 0)], centre, shape, image, p.density, p.lane)
      } else {
        const spread = Math.sqrt(Math.max(0, film.cloudUm[p.lane] ** 2 - DROPLETS.sigmaUm ** 2))
        splatDye(sums, plane, centre, shape, p.density * image * slope, spread, p.lane)
      }
      continue
    }
    const distance = Math.abs(shape.depth - 0.5) * thick
    const section = clamp((SECTION.half + SECTION.edge - distance) / SECTION.edge, 0, 1)
    const tint = film.stock.emulsions.length > 1 ? TINT[p.lane] : [0, 0, 0]
    if (section > 0) splatCrystal(sums, plane, section * layout.strength[p.lane], centre, p, shape, c.area, c.developed > 0, tint)
    if (section < 1) splatCrystal(sums, layout.planes[2], (1 - section) * SECTION.haze, centre, p, shape, c.area, c.developed > 0, tint)
  }
}

function blur(data: Float64Array, plane: Plane): Float64Array {
  const sigma = plane.sigmaUm / plane.texelUm
  const radius = Math.ceil(3 * sigma)
  const weights = Array.from({ length: 2 * radius + 1 }, (_, k) => Math.exp((-0.5 * (k - radius) ** 2) / (sigma * sigma)))
  const total = weights.reduce((a, b) => a + b, 0)
  const pass = (source: Float64Array, dx: number, dy: number) => {
    const out = new Float64Array(source.length)
    for (let y = 0; y < plane.height; y++) {
      for (let x = 0; x < plane.width; x++) {
        for (let k = -radius; k <= radius; k++) {
          const tx = clamp(x + k * dx, 0, plane.width - 1), ty = clamp(y + k * dy, 0, plane.height - 1)
          for (let c = 0; c < 4; c++) out[(y * plane.width + x) * 4 + c] += (weights[k + radius] * source[(ty * plane.width + tx) * 4 + c]) / total
        }
      }
    }
    return out
  }
  const own = data.slice(plane.offset * 4, (plane.offset + plane.width * plane.height) * 4)
  return pass(pass(plane.opacity ? own.map(v => 10 ** -v) : own, 1, 0), 0, 1)
}

/**
 * The microscope picture, linear sRGB RGBA. `exposure` and `developed` are full-resolution fields of fieldWidth·fieldHeight vec4.
 */
export function microscopeReference(film: CompiledFilm, region: Region, view: MicroscopeView, exposure: Float32Array, developed: Float32Array, fieldWidth: number): Float32Array {
  const layout = microscopeLayout(film, view)
  const sums = new Sums(layout)
  const cellUm = region.umPerPixel
  const fieldHeight = exposure.length / 4 / fieldWidth
  const texel = (cellX: number, cellY: number): number => (clamp(cellY - region.y, 0, fieldHeight - 1) * fieldWidth + clamp(cellX - region.x, 0, fieldWidth - 1)) * 4
  const expected = (population: number, cellX: number, cellY: number): number => {
    const lane = Math.floor(population / POPULATIONS_PER_LANE)
    const at = texel(cellX, cellY) + lane
    return potentialMoments(film, population, exposure[at], developed[at]).mean
  }
  /** The even dye under the clouds in one cell. */
  const veilOfCell = (cellX: number, cellY: number): number[] => {
    const veil = [0, 0, 0, 0]
    for (let s = 0; s < LANES * POPULATIONS_PER_LANE; s++) {
      const lane = Math.floor(s / POPULATIONS_PER_LANE)
      if (!view.lanes[lane]) continue
      const S = expected(s, cellX, cellY), Q = couplerOf(film, s)
      veil[lane] += dyeAmount(S, Q) - dyeSlope(S, Q) * S
    }
    return veil
  }
  /** Bilinear between cell centres. */
  const veilAt = (x: number, y: number): number[] => {
    const px = x / cellUm - 0.5, py = y / cellUm - 0.5
    const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0
    const [a, b, c, d] = [veilOfCell(x0, y0), veilOfCell(x0 + 1, y0), veilOfCell(x0, y0 + 1), veilOfCell(x0 + 1, y0 + 1)]
    return a.map((v, i) => (v * (1 - fx) + b[i] * fx) * (1 - fy) + (c[i] * (1 - fx) + d[i] * fx) * fy)
  }
  const heightUm = layout.pixelUm * view.outputHeight
  for (let cellY = Math.floor((layout.topUm - layout.marginUm) / cellUm); cellY <= Math.floor((layout.topUm + heightUm + layout.marginUm) / cellUm); cellY++) {
    for (let cellX = Math.floor((layout.leftUm - layout.marginUm) / cellUm); cellX <= Math.floor((layout.leftUm + view.widthUm + layout.marginUm) / cellUm); cellX++) {
      const at = texel(cellX, cellY)
      for (const p of populationsOf(film)) {
        if (!view.lanes[p.lane]) continue
        const crystals = cellCrystals(film, p, cellUm * cellUm, view.seed, cellX, cellY, exposure[at + p.lane], developed[at + p.lane])
        splatPopulation(sums, film, view, p, crystals, cellX, cellY, cellUm, dyeSlope(expected(p.index, cellX, cellY), p.capacity))
      }
    }
  }

  const planes = layout.planes.map(plane => blur(sums.data, plane))
  const sample = (k: number, x: number, y: number): number[] => {
    const plane = layout.planes[k]
    const px = (x - plane.originX) / plane.texelUm - 0.5, py = (y - plane.originY) / plane.texelUm - 0.5
    const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0
    const at = (i: number, j: number, c: number) => planes[k][(clamp(j, 0, plane.height - 1) * plane.width + clamp(i, 0, plane.width - 1)) * 4 + c]
    return [0, 1, 2, 3].map(c => (at(x0, y0, c) * (1 - fx) + at(x0 + 1, y0, c) * fx) * (1 - fy) + (at(x0, y0 + 1, c) * (1 - fx) + at(x0 + 1, y0 + 1, c) * fx) * fy)
  }

  const spectrum = spectrumTable(film)
  const { toRgb } = lightWeights()
  const lamp = lampLevel(film)
  const { outputWidth: width, outputHeight: height } = view
  const image = new Float32Array(width * height * 4)
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const x = layout.leftUm + (i + 0.5) * layout.pixelUm, y = layout.topUm + (j + 0.5) * layout.pixelUm
      let rgb: number[]
      if (view.show === 'clouds') {
        const veil = veilAt(x, y)
        const amount = film.development.fogOffset.map((v, lane) => (view.lanes[lane] ? veil[lane] - v : 0))
        layout.planes.forEach((plane, k) => sample(k, x, y).forEach((v, c) => (amount[c] += plane.opacity ? -Math.log10(Math.max(v, 1e-6)) : v)))
        const xyz = [0, 0, 0]
        for (let l = 0; l < 36; l++) {
          let density = spectrum[(36 + l) * 4]
          for (let c = 0; c < 4; c++) density += spectrum[l * 4 + c] * amount[c]
          for (let c = 0; c < 3; c++) xyz[c] += spectrum[(72 + l) * 4 + c] * 10 ** -density
        }
        rgb = [0, 3, 6].map(r => lamp * (toRgb[r] * xyz[0] + toRgb[r + 1] * xyz[1] + toRgb[r + 2] * xyz[2]))
      } else {
        rgb = [...GELATIN]
        layout.planes.forEach((_, k) => sample(k, x, y).forEach((v, c) => { if (c < 3) rgb[c] *= v }))
      }
      const cx = (i + 0.5 - 0.5 * width) / (0.5 * Math.hypot(width, height)), cy = (j + 0.5 - 0.5 * height) / (0.5 * Math.hypot(width, height))
      const vignette = 1 - VIGNETTE * (cx * cx + cy * cy) ** 2
      image.set([...rgb.map(v => clamp(v * vignette, 0, 1)), 1], (j * width + i) * 4)
    }
  }
  return image
}
