/**
 * The skin-tone scene: no person, but a studio still life in the colours of measured human skin (NIST, seven subjects from
 * the lightest to the darkest). Eggs carry the gradient from highlight to shadow that a face has, the tiles in front are the
 * same colours flat. A small path tracer with a window light, a soft fill and a lens with depth of field renders it.
 *
 * Units are centimetres, colours linear Rec.2020 under the window light (D55).
 */
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import skin from './data/skin-reflectance.json' with { type: 'json' }
import { colorOf } from './colorimetry.ts'
import { denoise, FLOOR, luminance, type Render } from './denoise.ts'
import type { LinearImage } from './radiance.ts'

export const STILL_LIFE_KELVIN = 5503

type V = [number, number, number]
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V): V => mul(a, 1 / Math.sqrt(dot(a, a)))
const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/* ------------------------------------------------------------------ noise */

const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Smooth value noise, −1..1. */
function noise(p: V, scale: number, seed: number): number {
  const x = p[0] / scale + seed * 17.3, y = p[1] / scale + seed * 5.1, z = p[2] / scale + seed * 9.7
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  const s = (t: number) => t * t * (3 - 2 * t)
  const u = s(x - xi), v = s(y - yi), w = s(z - zi)
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  return 2 * lerp(
    lerp(lerp(hash(xi, yi, zi), hash(xi + 1, yi, zi), u), lerp(hash(xi, yi + 1, zi), hash(xi + 1, yi + 1, zi), u), v),
    lerp(lerp(hash(xi, yi, zi + 1), hash(xi + 1, yi, zi + 1), u), lerp(hash(xi, yi + 1, zi + 1), hash(xi + 1, yi + 1, zi + 1), u), v),
    w,
  ) - 1
}

/* ------------------------------------------------------------------ materials */

interface Material {
  /** Diffuse colour at a point of the object. */
  albedo(p: V): V
  /** Reflectance at normal incidence and GGX roughness of the surface gloss. */
  f0: number
  roughness: number
  /** Depth of the pores as a tilt of the normal. */
  bump?: number
}

/** The measured skin colours under the window light, lightest first. */
export const tones: V[] = skin.samples.map(s => colorOf(s.reflectance, STILL_LIFE_KELVIN).rgb)

/** Skin colour `i` with what makes skin alive: patchy melanin, finer mottle, freckles. All between measured spectra. */
function skinMaterial(i: number, freckles: number, roughness = 0.36): Material {
  const base = tones[i]!, lighter = tones[Math.max(0, i - 1)]!, darker = tones[Math.min(tones.length - 1, i + 1)]!
  return {
    f0: 0.028,
    roughness,
    bump: 0.06,
    albedo(p) {
      const t = noise(p, 1.3, i + 1) + 0.6 * noise(p, 0.45, i + 11)
      let c = mix(base, t > 0 ? darker : lighter, Math.min(1, Math.abs(t)) * 0.75)
      if (freckles > 0) {
        const spot = noise(p, 0.17, i + 23) * 0.8 + noise(p, 0.5, i + 31) * 0.35
        if (spot > 0.62 - 0.2 * freckles) c = mix(c, tones[tones.length - 1]!, Math.min(1, (spot - (0.62 - 0.2 * freckles)) * 5) * 0.8)
      }
      return mul(c, 1 + 0.05 * noise(p, 0.09, i + 41))
    },
  }
}

const plain = (colour: V, roughness: number, f0: number, texture = 0, size = 0.1, bump?: number): Material => ({
  f0, roughness, bump,
  albedo: p => mul(colour, 1 + texture * noise(p, size, 3)),
})

// Hardly any texture: in a test picture for film grain a speckled backdrop reads as noise.
const paper = plain([0.18, 0.18, 0.18], 0.7, 0.02, 0.012, 0.35)
const plaster = plain([0.84, 0.835, 0.82], 0.8, 0.02, 0.008, 0.35)
const glaze = plain([0.012, 0.011, 0.011], 0.09, 0.045)

/* ------------------------------------------------------------------ shapes */

interface Hit { t: number; n: V; local: V; material: Material }
type Shape = (o: V, d: V, max: number) => Hit | undefined

/** Cheap test against the ball around a shape; `d` is a unit vector. */
function missesBall([cx, cy, cz]: V, radius: number) {
  return (o: V, d: V, max: number): boolean => {
    const x = cx - o[0], y = cy - o[1], z = cz - o[2]
    const along = x * d[0] + y * d[1] + z * d[2]
    return x * x + y * y + z * z - along * along > radius * radius || along < -radius || along - radius > max
  }
}

/** Ellipsoid with radii `r`, turned by `yaw` about the vertical and tilted by `tilt`, resting on the floor unless `y` is given. */
function ellipsoid(x: number, z: number, r: V, yaw: number, tilt: number, material: Material, y?: number): Shape {
  const [cy, sy, ct, st] = [Math.cos(yaw), Math.sin(yaw), Math.cos(tilt), Math.sin(tilt)]
  // Columns: the ellipsoid's axes in the world.
  const ax: V = [cy * ct, st, -sy * ct]
  const ay: V = [-cy * st, ct, sy * st]
  const az: V = [sy, 0, cy]
  const rest = Math.hypot(r[0] * ax[1], r[1] * ay[1], r[2] * az[1])
  const c: V = [x, y ?? rest, z]
  const local = (v: V): V => [dot(v, ax), dot(v, ay), dot(v, az)]
  const misses = missesBall(c, Math.max(...r))
  return (o, d, max) => {
    if (misses(o, d, max)) return
    const lo = local(sub(o, c)), ld = local(d)
    const oo: V = [lo[0] / r[0], lo[1] / r[1], lo[2] / r[2]], dd: V = [ld[0] / r[0], ld[1] / r[1], ld[2] / r[2]]
    const a = dot(dd, dd), b = dot(oo, dd), disc = b * b - a * (dot(oo, oo) - 1)
    if (disc < 0) return
    let t = (-b - Math.sqrt(disc)) / a
    if (t < 1e-4) t = (-b + Math.sqrt(disc)) / a
    if (t < 1e-4 || t >= max) return
    const p = add(lo, mul(ld, t))
    const g: V = [p[0] / (r[0] * r[0]), p[1] / (r[1] * r[1]), p[2] / (r[2] * r[2])]
    const n = norm(add(add(mul(ax, g[0]), mul(ay, g[1])), mul(az, g[2])))
    return { t, n, local: p, material }
  }
}

/** Box standing or lying at (x, y, z), turned about the vertical. */
function box(c: V, half: V, yaw: number, material: Material, bevel = 0.18): Shape {
  const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)]
  const toLocal = (v: V): V => [v[0] * cy - v[2] * sy, v[1], v[0] * sy + v[2] * cy]
  const toWorld = (v: V): V => [v[0] * cy + v[2] * sy, v[1], -v[0] * sy + v[2] * cy]
  const misses = missesBall(c, Math.hypot(...half))
  return (o, d, max) => {
    if (misses(o, d, max)) return
    const lo = toLocal(sub(o, c)), ld = toLocal(d)
    let near = -Infinity, far = Infinity, axis = 0
    for (let k = 0; k < 3; k++) {
      const a = (-half[k]! - lo[k]!) / ld[k]!, b = (half[k]! - lo[k]!) / ld[k]!
      const enter = Math.min(a, b)
      if (enter > near) { near = enter; axis = k }
      far = Math.min(far, Math.max(a, b))
    }
    if (near > far || near < 1e-4 || near >= max) return
    const p = add(lo, mul(ld, near))
    const n: V = [0, 0, 0]
    // A small rounding of the edges, so that they catch the light.
    for (let k = 0; k < 3; k++) n[k] = k === axis ? -Math.sign(ld[k]!) : Math.sign(p[k]!) * Math.max(0, 1 - (half[k]! - Math.abs(p[k]!)) / bevel) * 0.7
    return { t: near, n: norm(toWorld(n)), local: p, material }
  }
}

/** Studio sweep: floor, quarter round, wall. One sheet of grey paper. */
const sweep: Shape = (o, d, max) => {
  const zBend = -9, radius = 11, zWall = zBend - radius
  let best: Hit | undefined
  const take = (t: number, n: V) => {
    if (t > 1e-4 && t < (best?.t ?? max)) best = { t, n, local: add(o, mul(d, t)), material: paper }
  }
  if (d[1] < 0) { const t = -o[1] / d[1]; if (o[2] + t * d[2] >= zBend) take(t, [0, 1, 0]) }
  if (d[2] < 0) { const t = (zWall - o[2]) / d[2]; if (o[1] + t * d[1] >= radius) take(t, [0, 0, 1]) }
  // Cylinder along x with its axis at (y = radius, z = zBend); only the lower back quarter exists.
  const oy = o[1] - radius, oz = o[2] - zBend
  const a = d[1] * d[1] + d[2] * d[2], b = oy * d[1] + oz * d[2], disc = b * b - a * (oy * oy + oz * oz - radius * radius)
  if (disc > 0) {
    for (const t of [(-b - Math.sqrt(disc)) / a, (-b + Math.sqrt(disc)) / a]) {
      const y = oy + t * d[1], z = oz + t * d[2]
      if (y <= 0 && z <= 0) take(t, [0, -y / radius, -z / radius])
    }
  }
  return best
}

function sceneShapes(): Shape[] {
  const shapes: Shape[] = [sweep]
  const egg = (x: number, z: number, tone: number, yaw: number, tilt: number, size = 1, freckles = 0) =>
    shapes.push(ellipsoid(x, z, [3 * size, 2.3 * size, 2.3 * size], yaw, tilt, skinMaterial(tone, freckles)))
  // Lightest near the window, darkest away from it; one stands, the rest lie as eggs do.
  egg(-9.6, 0.6, 0, 0.5, 0.06)
  egg(-6.0, -4.6, 1, -0.35, 1.45, 1.04)
  egg(-3.4, 1.4, 2, -0.7, -0.08, 1, 0.9)
  egg(0.9, -2.6, 3, 0.25, 0.1, 1.06)
  egg(3.4, 2.2, 4, 0.8, 0.05, 0.98, 0.35)
  egg(6.6, -3.4, 5, -0.5, 1.38)
  egg(9.4, 1.0, 6, -0.2, 0.07, 1.02)
  // The same colours as flat matt swatches in a row, exactly as measured: the reference next to the eggs.
  for (let i = 0; i < tones.length; i++) {
    shapes.push(box([(i - (tones.length - 1) / 2) * 2.75, 0.07, 7.3], [1.2, 0.07, 1.4], 0, plain(tones[i]!, 0.8, 0.015), 0.04))
  }
  // A white plaster cube and a black glazed vase: the two ends of the scale, one matt and one glossy.
  shapes.push(box([-11.2, 2.7, -7.4], [2.7, 2.7, 2.7], 0.55, plaster))
  shapes.push(ellipsoid(10.6, -7.6, [2.9, 3.6, 2.9], 0, 0, glaze))
  shapes.push(ellipsoid(10.6, -7.6, [0.95, 1.8, 0.95], 0, 0, glaze, 8))
  shapes.push(ellipsoid(10.6, -7.6, [1.4, 0.38, 1.4], 0, 0, glaze, 9.8))
  return shapes
}

/* ------------------------------------------------------------------ light */

/** The window: a rectangle up and to the left, in front. */
const WINDOW = (() => {
  const centre: V = [-34, 30, 14]
  const n = norm(sub([0, 2, 0], centre))
  const u = norm(cross(n, [0, 1, 0])), v = cross(u, n)
  const [w, h] = [20, 26]
  return { centre, n, u, v, w, h, area: w * h, radiance: [7.6, 7.6, 7.6] as V }
})()

function windowHit(o: V, d: V, max: number): number | undefined {
  const facing = dot(d, WINDOW.n)
  if (facing >= -1e-6) return
  const t = dot(sub(WINDOW.centre, o), WINDOW.n) / facing
  if (t < 1e-4 || t >= max) return
  const p = sub(add(o, mul(d, t)), WINDOW.centre)
  const a = dot(p, WINDOW.u), b = dot(p, WINDOW.v)
  // Panes with a slim cross of glazing bars.
  return Math.abs(a) < WINDOW.w / 2 && Math.abs(b) < WINDOW.h / 2 && Math.abs(a) > 0.5 && Math.abs(b - 3) > 0.5 ? t : undefined
}

/** What a ray sees that leaves the set: a dim warm room, a bright reflector card to the right. */
function surroundings(d: V): V {
  if (d[0] > 0.8 && d[1] < 0.55 && d[1] > -0.1) return [0.2, 0.2, 0.19]
  const up = Math.max(0, d[1])
  return [0.055 + 0.05 * up, 0.052 + 0.05 * up, 0.049 + 0.052 * up]
}

/* ------------------------------------------------------------------ transport */

function trace(shapes: Shape[], o: V, d: V, max: number): Hit | undefined {
  let best: Hit | undefined
  for (const s of shapes) {
    const h = s(o, d, best?.t ?? max)
    if (h) best = h
  }
  return best
}

const ggx = (nh: number, a: number) => a * a / (Math.PI * ((nh * nh) * (a * a - 1) + 1) ** 2)
const smith = (nv: number, a: number) => (2 * nv) / (nv + Math.sqrt(a * a + (1 - a * a) * nv * nv))

/** BRDF · cos θ for light from `l` seen from `v`. */
function reflect(n: V, v: V, l: V, albedo: V, m: Material): V {
  const nl = dot(n, l), nv = Math.max(1e-3, dot(n, v))
  if (nl <= 0) return [0, 0, 0]
  const h = norm(add(v, l))
  const a = m.roughness * m.roughness
  const fresnel = m.f0 + (1 - m.f0) * (1 - Math.max(0, dot(v, h))) ** 5
  const specular = (ggx(Math.max(0, dot(n, h)), a) * smith(nv, a) * smith(nl, a) * fresnel) / (4 * nv)
  const enter = 1 - (m.f0 + (1 - m.f0) * (1 - nl) ** 5 * 0.5)
  return [albedo[0] * enter * nl / Math.PI + specular, albedo[1] * enter * nl / Math.PI + specular, albedo[2] * enter * nl / Math.PI + specular]
}

function basis(n: V): [V, V] {
  const t = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n))
  return [t, cross(n, t)]
}

/** Density per solid angle with which `light sampling` picks the direction `l` to a point of the window. */
const lightPdf = (l: V, distance: number) => (distance * distance) / (Math.max(1e-4, -dot(l, WINDOW.n)) * WINDOW.area)

/** What the camera ray saw first, for the noise filter. */
interface First { albedo: V; normal: V; depth: number }

function radiance(shapes: Shape[], origin: V, direction: V, random: () => number, first: First): V {
  let o = origin, d = direction
  let weight: V = [1, 1, 1]
  const sum: V = [0, 0, 0]
  let bouncePdf = 0
  for (let bounce = 0; bounce < 4; bounce++) {
    const hit = trace(shapes, o, d, 1e9)
    const lit = windowHit(o, d, hit?.t ?? 1e9)
    if (bounce === 0 && (lit !== undefined || !hit)) {
      first.albedo = [1, 1, 1]
      first.normal = mul(d, -1)
      first.depth = lit ?? 1e3
    }
    if (lit !== undefined) {
      // Multiple importance sampling: the window was also sampled directly at the last surface.
      const share = bounce === 0 ? 1 : bouncePdf ** 2 / (bouncePdf ** 2 + lightPdf(d, lit) ** 2)
      for (let k = 0; k < 3; k++) sum[k]! += Math.min(12, weight[k]! * WINDOW.radiance[k]! * share)
      break
    }
    if (!hit) {
      const e = surroundings(d)
      for (let k = 0; k < 3; k++) sum[k]! += weight[k]! * e[k]!
      break
    }
    const m = hit.material
    const p = add(o, mul(d, hit.t))
    let n = hit.n
    if (m.bump) {
      const s = 0.07
      const tilt: V = [noise(hit.local, s, 51), noise(hit.local, s, 61), noise(hit.local, s, 71)]
      n = norm(add(n, mul(sub(tilt, mul(n, dot(tilt, n))), m.bump)))
    }
    const v = mul(d, -1)
    if (dot(n, v) < 0.02) n = hit.n
    const albedo = m.albedo(hit.local)
    if (bounce === 0) {
      first.albedo = albedo
      // Without the pores: the filter is to smooth the light across them, not to keep every one as an edge.
      first.normal = hit.n
      first.depth = hit.t
    }
    const above = add(p, mul(hit.n, 1e-3))

    const share = Math.min(0.6, Math.max(0.12, m.f0 * 4 + (0.3 - m.roughness)))
    const a = m.roughness * m.roughness
    const density = (next: V): number => {
      const h = norm(add(v, next))
      const nh = Math.max(0, dot(n, h))
      return (1 - share) * Math.max(0, dot(n, next)) / Math.PI + share * ggx(nh, a) * nh / (4 * Math.max(1e-3, dot(v, h)))
    }

    // Light straight from the window.
    const q = add(WINDOW.centre, add(mul(WINDOW.u, (random() - 0.5) * WINDOW.w), mul(WINDOW.v, (random() - 0.5) * WINDOW.h)))
    const to = sub(q, above), distance = Math.sqrt(dot(to, to)), l = mul(to, 1 / distance)
    const facing = -dot(l, WINDOW.n)
    if (facing > 0 && dot(hit.n, l) > 0 && windowHit(above, l, distance + 1) !== undefined && !trace(shapes, above, l, distance - 0.01)) {
      const f = reflect(n, v, l, albedo, m)
      const pdf = lightPdf(l, distance)
      const mis = pdf ** 2 / (pdf ** 2 + density(l) ** 2)
      for (let k = 0; k < 3; k++) sum[k]! += Math.min(12, (weight[k]! * f[k]! * WINDOW.radiance[k]! * mis) / pdf)
    }

    // Onwards: diffuse or glossy, sampled by the mixture of both densities.
    const [tx, ty] = basis(n)
    let next: V
    if (random() < share) {
      const u = random(), phi = 2 * Math.PI * random()
      const cos = Math.sqrt((1 - u) / (1 + (a * a - 1) * u)), sin = Math.sqrt(1 - cos * cos)
      const h = add(add(mul(tx, sin * Math.cos(phi)), mul(ty, sin * Math.sin(phi))), mul(n, cos))
      next = sub(mul(h, 2 * dot(v, h)), v)
    } else {
      const u = random(), phi = 2 * Math.PI * random(), r = Math.sqrt(u)
      next = add(add(mul(tx, r * Math.cos(phi)), mul(ty, r * Math.sin(phi))), mul(n, Math.sqrt(1 - u)))
    }
    if (dot(next, hit.n) <= 0) break
    const pdf = density(next)
    if (!(pdf > 1e-6)) break
    const f = reflect(n, v, next, albedo, m)
    weight = [weight[0] * f[0] / pdf, weight[1] * f[1] / pdf, weight[2] * f[2] / pdf]
    bouncePdf = pdf
    o = above
    d = next
  }
  return sum
}

/* ------------------------------------------------------------------ camera */

interface Job { width: number; height: number; samples: number; row: number; stride: number }

/** Values per pixel in what a worker sends back: colour, albedo, normal (3 each), depth, variance. */
const CHANNELS = 11

function renderRows({ width, height, samples, row, stride }: Job): Float32Array {
  const shapes = sceneShapes()
  const eye: V = [0, 29, 55], target: V = [0, 2.3, -1]
  const forward = norm(sub(target, eye)), right = norm(cross(forward, [0, 1, 0])), up = cross(right, forward)
  const focal = 70, lens = 0.55
  const focus = dot(sub([0, 2.5, 0.8], eye), forward)
  const data = new Float32Array(width * height * CHANNELS)
  const strata = Math.floor(Math.sqrt(samples)), count = strata * strata
  const first: First = { albedo: [1, 1, 1], normal: [0, 0, 1], depth: 0 }
  for (let j = row; j < height; j += stride) {
    let state = 0x9e3779b9 ^ Math.imul(j + 1, 2654435761)
    const random = () => {
      state = (state + 0x6d2b79f5) | 0
      let t = Math.imul(state ^ (state >>> 15), 1 | state)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    for (let i = 0; i < width; i++) {
      const color: V = [0, 0, 0], albedo: V = [0, 0, 0], normal: V = [0, 0, 0]
      let depth = 0, light = 0, squared = 0
      for (let s = 0; s < count; s++) {
        const x = ((i + (s % strata + random()) / strata) / width - 0.5) * 36 / focal
        const y = (0.5 - (j + (Math.floor(s / strata) + random()) / strata) / height) * 24 / focal
        const aim = add(eye, mul(add(forward, add(mul(right, x), mul(up, y))), focus))
        const r = lens * Math.sqrt(random()), phi = 2 * Math.PI * random()
        const from = add(eye, add(mul(right, r * Math.cos(phi)), mul(up, r * Math.sin(phi))))
        const c = radiance(shapes, from, norm(sub(aim, from)), random, first)
        for (let k = 0; k < 3; k++) {
          color[k]! += c[k]!
          albedo[k]! += first.albedo[k]!
          normal[k]! += first.normal[k]!
        }
        depth += first.depth
        const l = luminance(c[0] / (first.albedo[0] + FLOOR), c[1] / (first.albedo[1] + FLOOR), c[2] / (first.albedo[2] + FLOOR))
        light += l
        squared += l * l
      }
      const variance = Math.max(0, squared / count - (light / count) ** 2) / Math.max(1, count - 1)
      data.set([...mul(color, 1 / count), ...mul(albedo, 1 / count), ...mul(normal, 1 / count), depth / count, variance], (j * width + i) * CHANNELS)
    }
  }
  return data
}

/** The path traced picture with what the noise filter needs. The same for any number of workers: every row has its own seed. */
export async function traceStillLife(width: number, height: number, samples: number, workers = 4): Promise<Render> {
  const data = new Float32Array(width * height * CHANNELS)
  await Promise.all(Array.from({ length: workers }, (_, row) => new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { stillLife: { width, height, samples, row, stride: workers } satisfies Job } })
    worker.once('message', (part: Float32Array) => {
      for (let j = row; j < height; j += workers) data.set(part.subarray(j * width * CHANNELS, (j + 1) * width * CHANNELS), j * width * CHANNELS)
      resolve()
    })
    worker.once('error', reject)
  })))
  const channel = (offset: number, size: number): Float32Array => {
    const out = new Float32Array(width * height * size)
    for (let p = 0; p < width * height; p++) out.set(data.subarray(p * CHANNELS + offset, p * CHANNELS + offset + size), p * size)
    return out
  }
  return { width, height, color: channel(0, 3), albedo: channel(3, 3), normal: channel(6, 3), depth: channel(9, 1), variance: channel(10, 1) }
}

export async function renderStillLife(width: number, height: number, samples: number, workers = 4): Promise<LinearImage> {
  return { width, height, data: denoise(await traceStillLife(width, height, samples, workers)) }
}

if (!isMainThread && workerData?.stillLife) parentPort!.postMessage(renderRows(workerData.stillLife as Job))
