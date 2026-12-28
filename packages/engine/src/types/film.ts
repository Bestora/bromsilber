import type { Points, Vec4 } from './common.ts'
import type { FilmFormat } from './recipe.ts'

/**
 * A film described by how it is built (`film/1`). Everything the user sees (contrast, speed, grain, halation, colour)
 * is computed from this. Units and formulas: docs/PHYSICS.md.
 */
export interface FilmStock {
  schema: 'film/1'
  id: string
  name: string
  maker?: string
  /** One or two plain sentences for people choosing a film. */
  description?: string
  kind: FilmKind
  /** Nominal speed. Sets how the film is exposed when metered normally; the real speed follows from the crystals. */
  iso: number
  /** Colour temperature (K) the emulsion is balanced for, e.g. 5500 or 3200. */
  balanceKelvin: number
  base: FilmBase
  /** Top (facing the lens) to bottom (next to the base), 1 to 4 emulsions. */
  emulsions: Emulsion[]
  process: FilmProcess
  interimage: Interimage
  halation: Halation
  /** Look of the box and the text along the film edge. */
  packaging?: Packaging
  provenance?: Provenance
}

export type FilmKind = 'color-negative' | 'color-reversal' | 'bw-negative' | 'bw-reversal'

export interface FilmBase {
  material: 'acetate' | 'pet' | 'glass' | 'paper'
  /** 127 for 35 mm acetate, 100 for 120 film, 175 for sheet film. */
  thicknessUm: number
  refractiveIndex: number
  /** Spectral density of unexposed, processed film: base + fog + mask. [nm, density] */
  dmin: Points
}

export interface Emulsion {
  id: string
  /** e.g. "Red-sensitive" */
  label: string
  /** GPU lane this emulsion occupies (0..3), unique within the film. */
  lane: number
  thicknessUm: number
  /** Relative energy sensitivity as [nm, log10 S]. Only the shape matters; absolute speed comes from the crystals. */
  sensitivity: Points
  /** 1 to 3 populations. */
  crystals: CrystalPopulation[]
  image: ImageSubstance
  /** Light scatter above and inside this layer: two Gaussians, sigma in µm. */
  scatter: { coreUm: number; wideUm: number; wideWeight: number }
}

export interface CrystalPopulation {
  label: string
  /** Crystals per µm² of film. */
  coveragePerUm2: number
  /** Median equivalent circular diameter. */
  diameterUm: number
  /** Standard deviation of ln(diameter): 0.1 monodisperse, 0.5 very wide. */
  sizeSpread: number
  /** Diameter / thickness: 1 cubic, 5..20 tabular. */
  aspectRatio: number
  habit: CrystalHabit
  /** Share of the photons hitting the crystal that end up in the latent image, 0..1. More than 1 is impossible. */
  quantumEfficiency: number
  /** Standard deviation of ln(quantum efficiency) between crystals: some collect light better than others of the same size. Default 0. */
  efficiencySpread?: number
  /** Useful photons needed to make the crystal developable, may be fractional. */
  threshold: number
  /** Lifetime of the unstable one-atom state in seconds; short lifetimes cause reciprocity failure. */
  stateLifetimeS: number
  /** Lane density added by one developed crystal of median size, multiplied by the area it is averaged over (density·µm²). */
  densityPerCrystal: number
}

export type CrystalHabit = 'cubic' | 'octahedral' | 'tabular' | 'irregular'

export interface ImageSubstance {
  type: 'dye' | 'silver'
  name: string
  /** Spectral density [nm, D], peak normalised to 1. For silver a nearly flat curve. */
  density: Points
  /** Gaussian sigma of the dye cloud around one crystal; 0 for silver. */
  cloudUm: number
  /**
   * Oxidised developer available at full development divided by the coupler coated next to the crystals of a population
   * (docs/PHYSICS.md section 5). 0 or absent: coupler to spare, dye in proportion to development. Silver ignores it.
   */
  couplerRatio?: number
}

export interface FilmProcess {
  /** "C-41", "ECN-2", "E-6", "BW", ... */
  id: string
  /** Name of the reference developer for black-and-white films. */
  developer?: string
  minutes: number
  celsius: number
  /** k·t_std per lane: 3 means 95 % of the developable crystals develop in the standard time (without inhibitor). */
  completion: Vec4
  /** Rate increase per 10 °C, typically 2 to 2.8. */
  q10: number
  /** Share of unexposed crystals that develop anyway at the standard time, per lane. */
  fog: Vec4
  /** Photons by which the threshold drops when development time doubles. */
  thresholdGain: number
  /** κ: share of the local developer used up per unit of density developed. */
  exhaustion: number
  /**
   * 'partial': every developable crystal develops part of the way (parallel development, colour). 'granular': one crystal after the
   * other, completely (black and white). Absent: granular for silver images, partial for dye images.
   */
  development?: 'partial' | 'granular'
  /** Nothing develops before this many minutes of the standard process. Default 0. */
  inductionMinutes?: number
  /** ρ: strongly exposed crystals develop faster, rate·(1 + ρ·max(0, log10(H / H50))). Default 0. */
  exposureGain?: number
}

export interface Interimage {
  /** inhibition[i][j]: how strongly lane i is slowed by inhibitor from lane j. 4×4. */
  inhibition: [Vec4, Vec4, Vec4, Vec4]
  /** Sideways diffusion length of the inhibitor over the development time (1 sigma, µm). */
  diffusionUm: number
  /** Lifetime of the inhibitor in the emulsion relative to the standard development time. */
  lifetime: number
}

export interface Halation {
  layer: 'undercoat' | 'remjet' | 'dyed-base' | 'none'
  /** One-pass transmittance of the antihalation layer, 0..1. */
  transmittance: number
  /** Returned exposure relative to the direct exposure on a large even area, per lane. */
  gain: Vec4
}

export interface Packaging {
  /** 2 to 4 CSS colours, main colour first. */
  colors: string[]
  /** Printed along the film edge, e.g. "KODAK 5063 TX". */
  edgeText?: string
  /** DX number of a 135 film, "part 1-part 2" as in "95-13": printed along the edge as a barcode. */
  dx?: string
  /** The size the film is mainly sold in, default 35 mm. An instant film has no other: its picture is not enlarged. */
  format?: FilmFormat
}

export interface Provenance {
  /** Datasheet ids this stock was fitted to. */
  datasheets?: string[]
  /** "fitted": derived from measurements. "designed": invented. */
  origin: 'fitted' | 'designed' | 'derived'
  /** Root mean square difference between simulated and published curves, in density. */
  fitError?: number
  notes?: string
  author?: string
  license?: string
}
