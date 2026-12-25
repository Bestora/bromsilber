/** Geometry and contents of the cross-section: layers to scale in µm, crystals sampled from the populations, light falling in. */
import { developable } from '@bromsilber/engine/film/latent'
import { photonFlux, energySensitivity } from '@bromsilber/engine/film/compile'
import { returnedFraction } from '@bromsilber/engine/optics/halation'
import { balanceIlluminant } from '@bromsilber/engine/spectral/tables'
import { GRID } from '@bromsilber/engine/spectral/grid'
import { hash, unit } from '@bromsilber/engine/math/rng'
import type { CrystalHabit, CrystalPopulation, FilmStock } from '@bromsilber/engine/types/film'
import { crystalsPerUm2 } from './numbers.ts'
import { relativeSensitivity } from './spectra.ts'

/* ------------------------------------------------------------------ layers */

export type BandKind = 'air' | 'supercoat' | 'emulsion' | 'interlayer' | 'undercoat' | 'base' | 'remjet'
export interface Band {
  kind: BandKind
  /** Top edge and height in px. */
  y: number
  h: number
  /** Real thickness; the base is drawn shortened. */
  um: number
  /** For emulsions: index into `film.emulsions`. */
  layer?: number
}

/** Layers that are coated on every film but carry no crystals. The model does not vary them. */
const SUPERCOAT_UM = 1.2, INTERLAYER_UM = 0.9, UNDERCOAT_UM = 1.4, REMJET_UM = 2.4

export interface Layout {
  bands: Band[]
  pxPerUm: number
  height: number
}

/** Stack top to bottom. `sky` and `base` are fixed heights in px, everything else is to scale. */
export function stack(film: FilmStock): { kind: BandKind; um: number; layer?: number }[] {
  const parts: { kind: BandKind; um: number; layer?: number }[] = [{ kind: 'supercoat', um: SUPERCOAT_UM }]
  film.emulsions.forEach((e, i) => {
    if (i > 0) parts.push({ kind: 'interlayer', um: INTERLAYER_UM })
    parts.push({ kind: 'emulsion', um: e.thicknessUm, layer: i })
  })
  if (film.halation.layer === 'undercoat') parts.push({ kind: 'undercoat', um: UNDERCOAT_UM })
  parts.push({ kind: 'base', um: film.base.thicknessUm })
  if (film.halation.layer === 'remjet') parts.push({ kind: 'remjet', um: REMJET_UM })
  return parts
}

export const SKY_PX = 56
export const BASE_PX = 84
export const BOTTOM_PX = 10

const toScaleUm = (film: FilmStock) => stack(film).reduce((s, p) => s + (p.kind === 'base' ? 0 : p.um), 0)

/** The scale that fits the film into `height`, rounded so it does not change with every small edit. */
export function fitScale(film: FilmStock, height: number): number {
  const scale = (height - SKY_PX - BASE_PX - BOTTOM_PX) / toScaleUm(film)
  return Math.max(6, Math.min(48, scale))
}

export function layout(film: FilmStock, pxPerUm: number): Layout {
  const bands: Band[] = [{ kind: 'air', y: 0, h: SKY_PX, um: 0 }]
  let y = SKY_PX
  for (const p of stack(film)) {
    const h = p.kind === 'base' ? BASE_PX : p.um * pxPerUm
    bands.push({ ...p, y, h })
    y += h
  }
  return { bands, pxPerUm, height: y + BOTTOM_PX }
}

/* ------------------------------------------------------------------ crystals */

export interface Grain {
  layer: number
  population: number
  /** Centre: µm from the left, and position within its layer 0 (top) … 1 (bottom). */
  xUm: number
  depth: number
  diameterUm: number
  thicknessUm: number
  habit: CrystalHabit
  /** Random numbers 0..1 fixed to this crystal: orientation and outline. */
  turn: number
  shape: number
  /** Its luck: it becomes developable when this is below P(n, µ), and develops when `rate` is below the completion. */
  luck: number
  rate: number
}

/** Inverse of the standard normal distribution (Acklam's approximation, |error| < 1.2e-9). */
export function normalQuantile(p: number): number {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239]
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572]
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783]
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416]
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(p))
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  }
  if (p > 1 - 0.02425) return -normalQuantile(1 - p)
  const q = p - 0.5, r = q * q
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
}

/** How deep the slice is that the drawing shows: as deep as 2 µm, thinner when that would mean more crystals than `limit`. */
export function sliceDepthUm(film: FilmStock, widthUm: number, limit: number): number {
  const all = crystalsPerUm2(film) * widthUm
  const depth = all > 0 ? Math.min(2, limit / all) : 2
  // Two digits, so the label stays readable and the drawing does not flicker while values change.
  return +depth.toPrecision(2)
}

const idSeed = (id: string) => [...id].reduce((h, ch) => hash(h, ch.charCodeAt(0)), 7)

/**
 * Crystals whose centres lie in a slice `widthUm` × `depthUm`. The number is coverage × area, the sizes are spread evenly over the
 * quantiles of the log-normal distribution, so the drawn sample has the median and spread the film describes.
 */
export function sampleGrains(film: FilmStock, widthUm: number, depthUm: number): Grain[] {
  const grains: Grain[] = []
  film.emulsions.forEach((e, layer) => {
    const seed = idSeed(e.id)
    e.crystals.forEach((c, population) => {
      const expected = c.coveragePerUm2 * widthUm * depthUm
      const whole = Math.floor(expected)
      const count = whole + (unit(hash(seed, population, 1)) < expected - whole ? 1 : 0)
      // A stride coprime to the count visits every quantile once, in mixed order.
      let stride = Math.max(1, Math.round(count * 0.618))
      while (gcd(stride, count) > 1) stride++
      for (let i = 0; i < count; i++) {
        const u = (k: number) => unit(hash(seed, population, i, k))
        const quantile = (((i * stride) % count) + 0.5) / count
        const diameterUm = c.diameterUm * Math.exp(c.sizeSpread * normalQuantile(quantile))
        grains.push({
          layer,
          population,
          // Jittered columns: random like a real coating, without the clumps of pure chance hiding each other.
          xUm: ((i + u(2)) / count) * widthUm,
          depth: u(3),
          diameterUm,
          thicknessUm: diameterUm / Math.max(1, c.aspectRatio),
          habit: c.habit,
          turn: u(4),
          shape: u(5),
          luck: u(6),
          rate: u(7),
        })
      }
    })
  })
  return grains
}
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))

/* ------------------------------------------------------------------ exposure and development of single crystals */

export interface Sensitivity {
  /** µ = H · scale · diameter² per layer and population. */
  scale: number[][]
  threshold: number[][]
  /** Per layer: k·t_std, the exposure at which half of its silver is developable, and ρ for strong exposures. */
  completion: number[]
  half: number[]
  gain: number
  /** Every developable crystal part of the way, or one after the other completely. */
  partial: boolean
  fog: number[]
  midExposure: number
}

export function sensitivityOf(film: FilmStock): Sensitivity {
  const light = balanceIlluminant(film.balanceKelvin)
  const flux = film.emulsions.map(e => photonFlux(energySensitivity(e.sensitivity), light))
  const scale = film.emulsions.map((e, i) => e.crystals.map(c => (flux[i] * c.quantumEfficiency * Math.PI) / 4))
  const threshold = film.emulsions.map(e => e.crystals.map(c => Math.max(1, c.threshold)))
  const gain = film.process.exposureGain ?? 0
  return {
    scale,
    threshold,
    completion: film.emulsions.map(e => film.process.completion[e.lane]),
    half: gain > 0 ? film.emulsions.map((e, i) => halfExposure(e.crystals, scale[i], threshold[i])) : [],
    gain,
    partial: (film.process.development ?? (film.emulsions.every(e => e.image.type === 'silver') ? 'granular' : 'partial')) === 'partial',
    fog: film.emulsions.map(e => film.process.fog[e.lane]),
    midExposure: 8.125 / film.iso,
  }
}

/** Exposure at which half of a layer's silver is developable, judged by the median crystal of each size. */
function halfExposure(crystals: CrystalPopulation[], scale: number[], threshold: number[]): number {
  const silver = crystals.map(c => c.coveragePerUm2 * c.densityPerCrystal * Math.exp(2 * c.sizeSpread ** 2))
  const half = silver.reduce((a, b) => a + b, 0) / 2
  let low = -9, high = 3
  for (let i = 0; i < 24; i++) {
    const logH = (low + high) / 2
    const developableSilver = crystals.reduce((sum, c, p) => sum + silver[p] * developable(10 ** logH * scale[p] * c.diameterUm ** 2, threshold[p]), 0)
    if (developableSilver < half) low = logH
    else high = logH
  }
  return 10 ** low
}

/** Has this crystal caught enough photons at `stops` from mid grey? */
export function hasLatentImage(g: Grain, s: Sensitivity, stops: number): boolean {
  const mu = s.midExposure * 2 ** stops * s.scale[g.layer][g.population] * g.diameterUm ** 2
  return g.luck < developable(mu, s.threshold[g.layer][g.population])
}

/** How far the developable crystals of each layer have come at `stops` when the film leaves the developer (no inhibitor). */
export function developedShare(s: Sensitivity, stops: number): number[] {
  const H = s.midExposure * 2 ** stops
  return s.completion.map((k, i) => 1 - Math.exp(-k * (1 + (s.gain > 0 ? s.gain * Math.max(0, Math.log10(H / s.half[i])) : 0))))
}

/** How much of this crystal turns into silver, 0..1: by its latent image, or as fog. */
export function developedPart(g: Grain, s: Sensitivity, latent: boolean, share: number[]): number {
  if (!latent) return g.rate > 1 - s.fog[g.layer] ? 1 : 0
  return s.partial ? share[g.layer] : g.rate < share[g.layer] ? 1 : 0
}

/** Share of crystals with a latent image per layer, for the labels. */
export function exposedShare(film: FilmStock, grains: Grain[], s: Sensitivity, stops: number): number[] {
  const hit = film.emulsions.map(() => 0), all = film.emulsions.map(() => 0)
  for (const g of grains) {
    all[g.layer]++
    if (hasLatentImage(g, s, stops)) hit[g.layer]++
  }
  return hit.map((h, i) => (all[i] ? h / all[i] : 0))
}

/* ------------------------------------------------------------------ scarce coupler */

export interface Coupling {
  /** Per layer and population: how much one more developed crystal still adds, 0..1 (d'(S) of docs/PHYSICS.md section 5). */
  cloud: number[][]
  /** Per layer: the even dye that the clouds lie on, as a share of the densest the layer would be with coupler to spare. */
  veil: number[]
}

/**
 * What a scarce coupler does to the picture at this exposure. The coupler is shared by hundreds of crystals, so it is the
 * mean of each size that runs into the limit: clouds in dense places are fainter and lie on an even veil of dye.
 */
export function coupling(film: FilmStock, grains: Grain[], s: Sensitivity, stops: number): Coupling {
  const share = developedShare(s, stops)
  const reversal = film.kind.endsWith('reversal')
  const taken = film.emulsions.map(e => e.crystals.map(() => 0)), all = film.emulsions.map(e => e.crystals.map(() => 0))
  for (const g of grains) {
    const size = g.diameterUm ** 2
    const part = developedPart(g, s, hasLatentImage(g, s, stops), share)
    all[g.layer][g.population] += size
    taken[g.layer][g.population] += size * (reversal ? 1 - part : part)
  }
  const veil: number[] = []
  const cloud = film.emulsions.map((e, l) => {
    const ratio = e.image.type === 'dye' ? (e.image.couplerRatio ?? 0) : 0
    let dye = 0, most = 0
    const slopes = e.crystals.map((c, p) => {
      if (!(ratio > 0)) return 1
      const x = ratio * (all[l][p] ? taken[l][p] / all[l][p] : 0)
      const full = c.coveragePerUm2 * c.densityPerCrystal * Math.exp(2 * c.sizeSpread ** 2)
      most += full
      // d(S) − d'(S)·S in units of the population's full silver.
      dye += (full * (1 - Math.exp(-x) * (1 + x))) / ratio
      return Math.exp(-x)
    })
    veil.push(most > 0 ? dye / most : 0)
    return slopes
  })
  return { cloud, veil }
}

/* ------------------------------------------------------------------ light */

export interface Photon {
  nm: number
  /** Where it enters, µm from the left, and its slant (µm sideways per µm down). */
  xUm: number
  slope: number
  /** Layer that catches it; undefined if no layer does. */
  caught?: number
  /** Depth within that layer, 0..1. */
  depth: number
  /** After passing all layers: absorbed by the antihalation layer, lost through the back, or reflected back up. */
  fate: 'caught' | 'absorbed' | 'lost' | 'reflected'
  /** Caught on the way back up, far from where it entered: that is halation. */
  returned: boolean
}

/** Light of the colour the film is balanced for. Each photon is caught by the first layer that happens to see its colour. */
export function samplePhotons(film: FilmStock, count: number, widthUm: number): Photon[] {
  const light = balanceIlluminant(film.balanceKelvin)
  const sensitivity = film.emulsions.map(e => relativeSensitivity(e.sensitivity))
  // Photons per wavelength ∝ power × wavelength.
  const cdf: number[] = []
  GRID.reduce((sum, nm, i) => (cdf[i] = sum + light[i] * nm), 0)
  const total = cdf[cdf.length - 1]
  const T = film.halation.transmittance
  // Of the light that enters the base, this much comes back up (the same number the halos are computed from).
  const back = returnedFraction(film.base, T)

  return Array.from({ length: count }, (_, k) => {
    const u = (j: number) => unit(hash(1009, k, j))
    const target = ((k + u(0)) / count) * total
    const i = cdf.findIndex(v => v >= target)
    const photon: Photon = {
      nm: GRID[i < 0 ? GRID.length - 1 : i],
      xUm: unit(hash(2003, k)) * widthUm,
      slope: (u(2) - 0.5) * 0.35,
      depth: u(3),
      fate: 'lost',
      returned: false,
    }
    const at = i < 0 ? GRID.length - 1 : i
    const catches = (layer: number, j: number) => u(10 + j) < 0.85 * sensitivity[layer][at]
    for (let l = 0; l < film.emulsions.length; l++) {
      if (catches(l, l)) return { ...photon, caught: l, fate: 'caught' as const }
    }
    if (u(5) >= back) {
      // Held by the antihalation layer, or out through the back of the film.
      if (u(4) > T) return { ...photon, fate: 'absorbed' as const }
      return { ...photon, fate: film.halation.layer === 'remjet' ? ('absorbed' as const) : ('lost' as const) }
    }
    for (let l = film.emulsions.length - 1; l >= 0; l--) {
      if (catches(l, 4 + l)) return { ...photon, caught: l, fate: 'reflected' as const, returned: true }
    }
    return { ...photon, fate: 'reflected' as const }
  })
}
