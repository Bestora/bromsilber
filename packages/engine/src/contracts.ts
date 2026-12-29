/**
 * Contracts between the parts of the engine. Every module implements the signatures below at the path given in the comment.
 * Units and formulas: docs/PHYSICS.md. Module map and owners: docs/ARCHITECTURE.md.
 */
import type { Field, Gpu } from './gpu/gpu.ts'
import type { Mat3, Points, Vec3, Vec4, Xy } from './types/common.ts'
import type { FilmStock } from './types/film.ts'
import type { OutputImage, OutputSpace, SourceImage } from './types/image.ts'
import type { PaperStock } from './types/paper.ts'
import type { Developer, DevelopmentSettings, LocalExposure, PrintSettings, Recipe, ScanSettings } from './types/recipe.ts'

/* ------------------------------------------------------------------ geometry */

/** Which part of the negative a field covers. Film position of field pixel (i, j) in µm: ((x + (i + 0.5)·scale)·umPerPixel, …). */
export interface Region {
  /** Whole negative in full-resolution pixels, after crop and orientation. */
  frameWidth: number
  frameHeight: number
  /** Left/top edge of the field in full-resolution pixels; negative inside the apron of a tile. */
  x: number
  y: number
  /** Full-resolution pixels per field pixel: 1 = full resolution, larger = preview. */
  scale: number
  /** µm on the film per full-resolution pixel. */
  umPerPixel: number
}

/* ------------------------------------------------------------------ spectral  (owner: spectral) */

/** spectral/tables.ts exports these functions, all arrays on GRID (71 samples). lightSource and filter live in spectral/library.ts. */
export interface SpectralTables {
  observer: { x: Float64Array; y: Float64Array; z: Float64Array }
  /** CIE daylight from 4000 K upwards, Planckian radiator below; scaled so that ∫ L·ȳ dλ = 1. */
  balanceIlluminant(kelvin: number): Float64Array
  /** 'A' | 'D50' | 'D55' | 'D65' | 'E' | 'F2' | 'F11' …, same scaling. */
  illuminant(id: string): Float64Array
  /** data/spectra/light-sources.json by id, same scaling. */
  lightSource(id: string): Float64Array
  /** data/spectra/filters.json by id, transmittance 0..1. */
  filter(id: string): Float64Array
  /** Weights of the three densitometer channels (red, green, blue), each with ∫ = 1; 'visual' returns three equal entries. */
  densitometer(kind: 'status-M' | 'status-A' | 'visual'): [Float64Array, Float64Array, Float64Array]
}

/** spectral/upsample.ts: `spectrumForXy(xy, reference)` smooth positive spectrum with that chromaticity and ∫ L·ȳ dλ = 1. */
export type SpectrumForXy = (xy: Xy, reference: Float64Array) => Float64Array

/**
 * spectral/chroma-lut.ts: response of each lane to light of unit luminance over CIE 1976 (u', v'), relative to the neutral.
 * Texel (i, j) sits at u' = i/(size−1)·uvMax, v' = j/(size−1)·uvMax. Layout [(j·size + i)·4 + lane].
 */
export interface ChromaLut {
  size: number
  uvMax: number
  data: Float32Array
}
export type BuildChromaLut = (energySensitivity: Float64Array[], reference: Float64Array, filter?: Float64Array, size?: number) => ChromaLut

/* ------------------------------------------------------------------ film model  (owner: film) */
/**
 * A full development draws every crystal, up to this many per pixel. Beyond, their number differs by less than 0.7 % from one pixel to the
 * next, which no file shows, while a photo the size of a stamp would take as long as the largest: there they are calculated together.
 */
export const DEVELOP_LIMIT = 20_000


export const LOG_H = { min: -6, max: 4, count: 512 } as const
export const POPULATION_STRIDE = 16

/** film/compile.ts: `compileFilm(stock, options)`. Everything the stages need, as plain arrays. */
export interface CompiledFilm {
  stock: FilmStock
  reversal: boolean
  /** Mid-grey exposure in lux·s at EV 0: 8.125 / ISO. */
  midExposure: number
  chroma: ChromaLut
  /**
   * X_c on the LOG_H axis, layout [i·4 + lane]: density if every developable crystal develops. Contains speed, push, reciprocity.
   * This is the silver that develops (it releases inhibitor and uses up developer); dye follows from the populations below.
   */
  latent: Float32Array
  /** V_c on the LOG_H axis, same layout, density²·µm². */
  variance: Float32Array
  /** Same two numbers for "every crystal develops" (upper limit). */
  latentMax: Vec4
  varianceMax: Vec4
  /** The same two curves for every population, layout [i·12 + population]: what the coupler next to its crystals has to take up. */
  populationLatent: Float32Array
  populationVariance: Float32Array
  /**
   * 12 populations (lane·3 + slot) × POPULATION_STRIDE floats:
   * 0 coverage /µm² · 1 ln(median diameter µm) · 2 ln-sigma · 3 photon scale s, µ = H·s·δ² · 4 threshold n (after push and developer) ·
   * 5 exposure time / state lifetime · 6 density·µm² per median crystal · 7 1/δ_m² · 8 aspect ratio · 9 habit (0 cubic, 1 octahedral, 2 tabular, 3 irregular) ·
   * 10 lane · 11 active (0/1) · 14 ln-sigma of the efficiency · 12 cloud sigma µm · 13 coupler capacity Q in density (0 = unlimited) · 14–15 zero
   */
  populations: Float32Array
  /** On GPU_GRID: D_min (36) and dye curves, layout [i·4 + lane] (36·4). */
  dmin: Float32Array
  dyes: Float32Array
  /** Same on GRID for CPU work. */
  dminGrid: Float64Array
  dyesGrid: Float64Array[]
  development: CompiledDevelopment
  scatter: { coreUm: Vec4; wideUm: Vec4; wideWeight: Vec4 }
  cloudUm: Vec4
}

export interface CompiledDevelopment {
  /** Time during which crystals develop, in units of the standard one (push/pull, developer, induction period taken off). */
  time: number
  /** Time on the clock in minutes, induction period included. */
  minutes: number
  /** k·t_std per lane, including temperature and developer activity. */
  rate: Vec4
  /** Factor on the rate by exposure, on the LOG_H axis, layout [i·4 + lane]: large latent images develop faster. */
  rateFactor: Float32Array
  /** Parallel development: every developable crystal reaches the fraction g, instead of a fraction g of them everything. */
  partial: boolean
  /** Share of unexposed crystals that develop, for the actual time and temperature. */
  fog: Vec4
  /** Lane dye (or silver) of the fog that is part of D_min: the smaller of standard and actual fog. Stages subtract it. 0 for reversal. */
  fogOffset: Vec4
  inhibition: [Vec4, Vec4, Vec4, Vec4]
  /** Sideways diffusion length of the inhibitor over the standard time, µm (1 sigma). */
  inhibitorUm: number
  inhibitorLifetime: number
  /** κ */
  exhaustion: number
  /** T_agit in units of the standard time and diffusion length of the developer over the standard time in µm. */
  replenishTime: number
  developerUm: number
}

export interface CompileOptions {
  development: DevelopmentSettings
  developer?: Developer
  /** Exposure time on the film in seconds. */
  shutterS: number
  /** Transmittance of a lens filter on GRID. */
  filter?: Float64Array
}
export type CompileFilm = (stock: FilmStock, options: CompileOptions) => CompiledFilm

/** film/validate.ts: is this film physically possible? Used by the film designer. */
export interface FilmIssue { severity: 'error' | 'warning'; path: string; message: string }
export type ValidateFilm = (stock: FilmStock) => FilmIssue[]

/* ------------------------------------------------------------------ development  (owner: development) */

/**
 * film/neutral.ts: development of an even area (no sideways diffusion), the CPU reference for the local kinetics.
 * `developEven(film, H)` → developed fraction and lane amounts. `neutralScale(film)` → the characteristic curves of the film.
 */
export type DevelopEven = (film: CompiledFilm, exposure: Vec4, tau?: Vec4) => { developed: Vec4; amount: Vec4 }
export interface NeutralScale {
  /** 256 values from log10(midExposure) − 4.5 to + 4.5 */
  logH: Float64Array
  /** Lane amounts q for a neutral exposure, one array per lane. */
  amount: [Float64Array, Float64Array, Float64Array, Float64Array]
}
export type NeutralScaleOf = (film: CompiledFilm) => NeutralScale

/* ------------------------------------------------------------------ GPU stages
 * Every stage is a class `XyzStage` with `constructor(gpu: Gpu)`. Methods record passes into the encoder and return new fields
 * from `gpu.field()`; the caller releases them. Inputs are never written to. All fields have 4 channels unless noted.
 */

/** stages/demosaic.ts (owner: source). Bayer samples → camera RGB (black/white normalised, not white balanced, highlights may exceed 1 after gain maps). */
export interface DemosaicStage {
  encode(enc: GPUCommandEncoder, input: BayerTile): Field
}
export interface BayerTile {
  /** width·height raw samples, two per u32 (low half first), row by row. */
  samples: Uint16Array
  width: number
  height: number
  /** CFA colour of the 2×2 block at the tile's top left corner. */
  cfa: [number, number, number, number]
  black: Vec4
  white: Vec4
  /** Camera RGB of the scene white, helps the interpolation at edges; does not change the output scale. */
  neutral: Vec3
}

/** stages/expose.ts (owner: spectral). Camera RGB → layer exposure H in lux·s. */
export interface ExposeStage {
  encode(enc: GPUCommandEncoder, rgb: Field, region: Region, p: ExposeParams): Field
}
export interface ExposeParams {
  /** Camera RGB → XYZ where mid grey has Y = 0.18. Contains white handling. */
  toXyz: Mat3
  /** midExposure · 2^EV / 0.18 */
  gain: number
  chroma: ChromaLut
  /** Falloff in stops at the corners of the frame (cos⁴-like). */
  vignetteStops: number
  /** How much brighter light sources are than they look, as a factor less one: 2^stops − 1. 0 for camera files. */
  lamps: number
}

/** stages/blur.ts (owner: optics). Separable Gaussian per lane, sigma in field pixels; mirrored borders; sigma < 0.05 copies. */
export interface BlurStage {
  encode(enc: GPUCommandEncoder, input: Field, sigma: Vec4): Field
  /** (1 − w)·G(core) + w·G(wide) per lane. */
  encodeDouble(enc: GPUCommandEncoder, input: Field, core: Vec4, wide: Vec4, wideWeight: Vec4): Field
}

/** stages/halation.ts (owner: optics). */
export interface HalationStage {
  /** Coarse exposure of the whole frame ⊗ normalised point spread function (FFT). Same size as the input. */
  spread(enc: GPUCommandEncoder, coarse: Field, region: Region, psf: RadialKernel): Field
  /** H' = (H + gain·upsampled spread) / (1 + gain) */
  merge(enc: GPUCommandEncoder, exposure: Field, region: Region, spread: Field, spreadRegion: Region, gain: Vec4): Field
}
/** Radially symmetric kernel: value(r) at r = i·stepUm, normalised so that ∫ value·2πr dr = 1 (r in µm). */
export interface RadialKernel { stepUm: number; value: Float64Array }

/** stages/bath.ts (owner: development). Coarse exposure of the whole frame → effective development time per lane (1 = nominal). */
export interface BathStage {
  encode(enc: GPUCommandEncoder, coarseExposure: Field, region: Region, film: CompiledFilm): Field
}

/** stages/develop.ts (owner: development). Exposure → developed fraction g per lane at field resolution. */
export interface DevelopStage {
  encode(enc: GPUCommandEncoder, exposure: Field, region: Region, bath: Field, bathRegion: Region, film: CompiledFilm): Field
}

/** stages/crystals.ts (owner: crystals). Exposure and developed fraction → lane amounts q. */
export interface CrystalStage {
  /** `auto`: explicit when a pixel holds at most ~2000 crystals, statistical otherwise. */
  encode(enc: GPUCommandEncoder, exposure: Field, developed: Field, region: Region, film: CompiledFilm, p: { seed: number; mode: 'explicit' | 'statistical' | 'mean' | 'auto' }): Field
}

/** stages/microscope.ts (owner: crystals). The same crystals, drawn one by one. */
export interface MicroscopeStage {
  /** exposure and developed must be full-resolution fields (scale 1) that contain the view. Returns RGBA, linear light 0..1. */
  encode(enc: GPUCommandEncoder, exposure: Field, developed: Field, region: Region, film: CompiledFilm, view: MicroscopeView): Field
}
export interface MicroscopeView {
  /** Centre on the film in µm and width of the view in µm. */
  centerXUm: number
  centerYUm: number
  widthUm: number
  outputWidth: number
  outputHeight: number
  seed: number
  /** `crystals`: the emulsion before development, developed crystals dark. `clouds`: dye clouds or silver after processing in transmitted light. */
  show: 'crystals' | 'clouds'
  /** Lanes to draw. */
  lanes: [boolean, boolean, boolean, boolean]
}

/** stages/scan.ts (owner: scan). Lane amounts → XYZ (D50, media white Y = 1). */
export interface ScanStage {
  encode(enc: GPUCommandEncoder, amount: Field, p: CompiledScan): Field
}
/** scan/compile.ts: `compileScan(film, neutral, settings, scanner)`; exact members are up to the owner. */
export interface CompiledScan { readonly kind: 'scan'; readonly film: CompiledFilm }
export type CompileScan = (film: CompiledFilm, neutral: NeutralScale, settings: ScanSettings, scanner: Scanner) => CompiledScan
export interface Scanner {
  schema: 'scanner/1'
  id: string
  name: string
  description: string
  /** Light source as [nm, power] or the id of a light source. */
  source: Points | string
  /** Red, green, blue channel sensitivities. */
  sensors: [Points, Points, Points]
  /** Optical blur on the film, sigma in µm. */
  blurUm: number
  /** 1 = diffuse light. Silver negatives scanned with directed light look denser by this factor (Callier effect). */
  callier: number
}

/** stages/enlarge.ts (owner: print). Lane amounts → print → XYZ (D50, media white Y = 1). `region` places dodging and burning. */
export interface EnlargeStage {
  encode(enc: GPUCommandEncoder, amount: Field, region: Region, p: CompiledPrint): Field
}
/** print/compile.ts: `compilePrint(film, neutral, paper, settings)`; exact members are up to the owner. */
export interface CompiledPrint { readonly kind: 'print'; readonly film: CompiledFilm; readonly paper: PaperStock; readonly local: LocalExposure[] }
export type CompilePrint = (film: CompiledFilm, neutral: NeutralScale, paper: PaperStock, settings: PrintSettings) => CompiledPrint

/** stages/direct.ts (owner: scan). The film itself on a light table or projected. Lane amounts → XYZ (D50). */
export interface DirectStage {
  encode(enc: GPUCommandEncoder, amount: Field, film: CompiledFilm, p: { view: 'lightbox' | 'projection'; brightness: number }): Field
}

/** stages/encode.ts (owner: colour). XYZ D50 → packed pixels in the output space. */
export interface EncodeStage {
  /** 8 bit: one u32 per pixel (RGBA). 16 bit: two u32 per pixel (RG, BA). Dithered. 32f: use `gpu.read` on `linear`. */
  encode(enc: GPUCommandEncoder, xyz: Field, p: { space: OutputSpace; bits: 8 | 16; seed: number }): GPUBuffer
  /** XYZ → linear RGB of the space without gamut mapping, for float export. */
  linear(enc: GPUCommandEncoder, xyz: Field, space: OutputSpace): Field
}

/** stages/meter.ts (owner: meter). Statistics of a field for metering and histograms. */
export interface MeterStage {
  /** 256-bin histogram of log2(value) between −12 and +4 per channel, layout [bin·4 + channel]. */
  histogram(field: Field): Promise<Uint32Array>
}

/* ------------------------------------------------------------------ session  (owner: session) */

export interface FilmSetup {
  film: FilmStock
  recipe: Recipe
  paper?: PaperStock
  scanner?: Scanner
  developer?: Developer
}

export type PreviewView = 'final' | 'exposure' | 'halation' | 'bath' | 'negative'

export interface PreviewOptions {
  /** Part of the upright, cropped frame to show, 0..1. Default: everything. */
  rect?: { x: number; y: number; width: number; height: number }
  /** Size of the output in device pixels; the aspect ratio of rect is kept. */
  maxWidth: number
  maxHeight: number
  view?: PreviewView
  grain?: 'auto' | 'off'
  colorSpace?: 'srgb' | 'display-p3'
}

export interface RenderStats {
  milliseconds: number
  /** Crystals in the rendered part of the frame, simulated one by one or statistically. */
  crystals: number
  mode: 'explicit' | 'statistical'
}

export interface DevelopOptions {
  /** `crystals` (default): every crystal is simulated, up to DEVELOP_LIMIT of them per pixel. `fast`: grain with the same mean and variance, without single crystals. */
  grain?: 'crystals' | 'fast'
  colorSpace: OutputSpace
  bits: 8 | 16 | 32
  /** Longest side of the result; default is the full resolution. */
  maxSide?: number
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
}

export interface LoadedImage {
  /** Upright, uncropped. */
  width: number
  height: number
  /** What a light meter would recommend. 0 for finished pictures: their brightness has been chosen already. */
  suggestedEv: number
  /** Finished pictures only: how much brighter than white the light sources probably were, in stops. */
  suggestedLamps?: number
  /** HDR photos only: stops above white that their gain map holds; the light sources are at least this bright. */
  heldStops?: number
}

/** render/session.ts: `createSession(gpu)`. One photo at a time. Safe to call from a worker. */
export interface FilmSession {
  load(source: SourceImage): Promise<LoadedImage>
  configure(setup: FilmSetup): void
  preview(options: PreviewOptions): Promise<{ image: OutputImage; stats: RenderStats }>
  microscope(view: MicroscopeView): Promise<{ image: OutputImage; stats: RenderStats }>
  /** Full-resolution result, tile by tile, every crystal simulated. */
  develop(options: DevelopOptions): Promise<{ image: OutputImage; stats: RenderStats }>
  /** Numbers for graphs. */
  curves(): FilmCurves
  /** 256-bin luminance histogram of the last preview and share of clipped pixels. */
  histogram(): Promise<{ bins: Uint32Array; clippedLow: number; clippedHigh: number }>
  dispose(): void
}

export interface FilmCurves {
  /** log10 lux·s */
  logH: number[]
  /** Densities a densitometer would read (status M, status A or visual), per channel; black and white: one channel. */
  density: number[][]
  midLogH: number
  /** Measured by simulation. */
  speedIso: number
  gamma: number[]
  rmsGranularity: number
  crystalsPerFrame: number
}

export type { DevelopmentSettings, Field, Gpu, SourceImage }
