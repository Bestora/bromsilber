/** Is this film physically possible, and what is in it? Used by the film designer. */
import type { FilmIssue } from '../contracts.ts'
import { onGrid } from '../spectral/grid.ts'
import { balanceIlluminant } from '../spectral/tables.ts'
import { LANES, POPULATIONS_PER_LANE, type Points } from '../types/common.ts'
import type { CrystalPopulation, Emulsion, FilmStock } from '../types/film.ts'
import { FORMAT_MM } from '../types/recipe.ts'
import { energySensitivity, photonFlux } from './compile.ts'
import { couplerCapacity, dyeAmount } from './coupler.ts'

/** g of silver per cm³ of silver bromide: 6.473 g/cm³ × 107.87 / 187.77. Per µm of solid halide that is g/m². */
const SILVER_PER_HALIDE_VOLUME = 3.72

/**
 * Mean volume in µm³ of the crystals of a population with log-normal equivalent circular diameters δ. Tabular grains of one
 * emulsion share their thickness (median diameter / aspect ratio), all other habits keep their shape at every size
 * (docs/research/crystals.md section 2).
 */
function meanVolume(c: CrystalPopulation): number {
  const s2 = c.sizeSpread ** 2
  if (c.habit === 'tabular') return (Math.PI / 4) * (c.diameterUm / c.aspectRatio) * c.diameterUm ** 2 * Math.exp(2 * s2)
  // × δ³: a cube with the same face area, an octahedron lying on a face, or a disc of thickness δ / aspect ratio.
  const shape = c.habit === 'cubic' ? (Math.PI / 4) ** 1.5 : c.habit === 'octahedral' ? 0.407 : Math.PI / 4 / c.aspectRatio
  return shape * c.diameterUm ** 3 * Math.exp(4.5 * s2)
}

/** µm of solid silver halide per µm² of film. */
const halideVolume = (e: Emulsion): number => e.crystals.reduce((v, c) => v + c.coveragePerUm2 * meanVolume(c), 0)

const midGrey = (stock: FilmStock): number => 8.125 / stock.iso

/** Useful photons the median crystal of each population collects from mid grey (µ of docs/PHYSICS.md section 3). */
function photonsAtMidGrey(stock: FilmStock, e: Emulsion, reference: Float64Array): number[] {
  const perArea = midGrey(stock) * photonFlux(energySensitivity(e.sensitivity), reference)
  return e.crystals.map(c => perArea * c.quantumEfficiency * (Math.PI / 4) * c.diameterUm ** 2)
}

export interface FilmDescription {
  /** Silver coating weight of all emulsions, g/m². */
  silverGm2: number
  crystalsPerUm2: number
  /** On a 36 × 24 mm frame. */
  crystalsPerFrame: number
  /** µm, the sum of the emulsion layers. */
  emulsionThicknessUm: number
  emulsions: {
    id: string
    label: string
    silverGm2: number
    /** Share of the layer that is silver halide. */
    volumeFraction: number
    populations: { label: string; crystalsPerUm2: number; photonsAtMidGrey: number }[]
  }[]
}

export function describeFilm(stock: FilmStock): FilmDescription {
  const reference = balanceIlluminant(stock.balanceKelvin)
  const emulsions = stock.emulsions.map(e => {
    const photons = photonsAtMidGrey(stock, e, reference)
    const volume = halideVolume(e)
    return {
      id: e.id,
      label: e.label,
      silverGm2: volume * SILVER_PER_HALIDE_VOLUME,
      volumeFraction: volume / e.thicknessUm,
      populations: e.crystals.map((c, i) => ({ label: c.label, crystalsPerUm2: c.coveragePerUm2, photonsAtMidGrey: photons[i] })),
    }
  })
  const crystalsPerUm2 = emulsions.flatMap(e => e.populations).reduce((n, p) => n + p.crystalsPerUm2, 0)
  const [width, height] = FORMAT_MM['35mm']
  return {
    silverGm2: emulsions.reduce((s, e) => s + e.silverGm2, 0),
    crystalsPerUm2,
    crystalsPerFrame: crystalsPerUm2 * width * height * 1e6,
    emulsionThicknessUm: stock.emulsions.reduce((s, e) => s + e.thicknessUm, 0),
    emulsions,
  }
}

type Report = (severity: FilmIssue['severity'], path: string, message: string) => void

/** Error unless min ≤ value ≤ max. NaN, undefined and infinity fail. */
function range(report: Report, path: string, value: number, min: number, max: number, what: string): void {
  if (Number.isFinite(value) && value >= min && value <= max) return
  const allowed = max === Infinity ? `at least ${min}` : `between ${min} and ${max}`
  report('error', path, `${what} must be ${allowed}, not ${value}.`)
}

/** Larger than zero. */
function positive(report: Report, path: string, value: number, what: string): void {
  if (!(Number.isFinite(value) && value > 0)) report('error', path, `${what} must be larger than 0, not ${value}.`)
}

/** A curve needs points with rising wavelengths and finite values; `min` bounds the values. */
function curve(report: Report, path: string, points: Points | undefined, what: string, min = -Infinity): boolean {
  if (!points?.length) report('error', path, `${what} is missing.`)
  else if (points.some(([x, y], i) => !Number.isFinite(x) || !Number.isFinite(y) || (i > 0 && x <= points[i - 1][0]))) report('error', path, `${what} needs numbers with rising wavelengths.`)
  else if (points.some(([, y]) => y < min)) report('error', path, `${what} cannot be negative.`)
  else return true
  return false
}

function checkCrystals(report: Report, path: string, c: CrystalPopulation, layerUm: number): void {
  positive(report, `${path}.coveragePerUm2`, c.coveragePerUm2, 'Crystals per µm²')
  positive(report, `${path}.diameterUm`, c.diameterUm, 'Crystal diameter')
  range(report, `${path}.sizeSpread`, c.sizeSpread, 0, 1.2, 'Size spread (ln sigma)')
  if (c.sizeSpread > 0.6) report('warning', `${path}.sizeSpread`, `A size spread of ${c.sizeSpread} is wider than any real emulsion component (0.1 to 0.55). Use two or three populations instead.`)
  range(report, `${path}.aspectRatio`, c.aspectRatio, 1, 50, 'Aspect ratio (diameter / thickness)')
  if ((c.habit === 'cubic' || c.habit === 'octahedral') && c.aspectRatio > 2) report('warning', `${path}.aspectRatio`, `${c.habit} crystals are compact: an aspect ratio of ${c.aspectRatio} needs the habit "tabular".`)
  if (!(c.quantumEfficiency > 0 && c.quantumEfficiency <= 1)) report('error', `${path}.quantumEfficiency`, `Quantum efficiency is the share of photons that count, above 0 and at most 1, not ${c.quantumEfficiency}.`)
  else if (c.quantumEfficiency > 0.5) report('warning', `${path}.quantumEfficiency`, `A quantum efficiency of ${c.quantumEfficiency} is far beyond real emulsions (a few percent to about 0.2).`)
  range(report, `${path}.threshold`, c.threshold, 1, 20, 'Threshold (photons)')
  if (c.threshold > 8) report('warning', `${path}.threshold`, `Crystals that need ${c.threshold} photons are insensitive and very hard in contrast; real ones need about 3 to 5.`)
  positive(report, `${path}.stateLifetimeS`, c.stateLifetimeS, 'Lifetime of the one-atom state')
  positive(report, `${path}.densityPerCrystal`, c.densityPerCrystal, 'Density per crystal')
  const thickness = c.diameterUm / c.aspectRatio
  if (thickness > layerUm) report('error', `${path}.diameterUm`, `A crystal ${thickness.toFixed(2)} µm thick does not fit into a layer of ${layerUm} µm.`)
}

function checkEmulsion(report: Report, path: string, e: Emulsion): void {
  positive(report, `${path}.thicknessUm`, e.thicknessUm, 'Layer thickness')

  if (curve(report, `${path}.sensitivity`, e.sensitivity, 'Spectral sensitivity')) {
    // The curve between its points counts, not only the points that happen to lie in the visible range.
    const visible = Math.max(...onGrid(e.sensitivity, -Infinity))
    if (visible === -Infinity) report('error', `${path}.sensitivity`, 'The layer has no sensitivity between 380 and 730 nm, so no light reaches it.')
    else if (visible < Math.max(...e.sensitivity.map(p => p[1])) - 1) report('warning', `${path}.sensitivity`, 'Most of the sensitivity lies outside 380 to 730 nm, which is all the light the simulator has.')
  }

  if (!e.crystals?.length || e.crystals.length > POPULATIONS_PER_LANE) report('error', `${path}.crystals`, `A layer needs 1 to ${POPULATIONS_PER_LANE} crystal populations, not ${e.crystals?.length ?? 0}.`)
  e.crystals?.forEach((c, i) => checkCrystals(report, `${path}.crystals[${i}]`, c, e.thicknessUm))
  const fraction = e.crystals?.length ? halideVolume(e) / e.thicknessUm : 0
  if (fraction > 0.6) report('error', `${path}.crystals`, `The crystals do not fit into the layer: they would fill ${(100 * fraction).toFixed(0)} % of it. Use fewer, smaller or flatter crystals, or a thicker layer.`)
  else if (fraction > 0.4) report('warning', `${path}.crystals`, `The crystals fill ${(100 * fraction).toFixed(0)} % of the layer; real coatings stay below about 40 % because the rest is gelatin.`)

  if (curve(report, `${path}.image.density`, e.image.density, 'Image density curve', 0)) {
    const top = Math.max(...e.image.density.map(p => p[1]))
    if (top < 0.8 || top > 1.2) report('warning', `${path}.image.density`, `The density curve should peak at 1 (it peaks at ${top.toFixed(2)}); the amount belongs into "density per crystal".`)
  }
  range(report, `${path}.image.cloudUm`, e.image.cloudUm, 0, 20, 'Dye cloud size')
  if (e.image.couplerRatio !== undefined) {
    range(report, `${path}.image.couplerRatio`, e.image.couplerRatio, 0, 20, 'Coupler ratio')
    if (e.image.couplerRatio > 6) report('warning', `${path}.image.couplerRatio`, `With a coupler ratio of ${e.image.couplerRatio} almost all of the developed silver finds no coupler to form dye with.`)
    if (e.image.type === 'silver' && e.image.couplerRatio > 0) report('warning', `${path}.image.couplerRatio`, 'Silver images need no coupler; the ratio is ignored.')
  }
  if (e.image.type === 'silver' && e.image.cloudUm > 0) report('warning', `${path}.image.cloudUm`, 'Silver grains do not spread into clouds; use 0.')

  range(report, `${path}.scatter.coreUm`, e.scatter.coreUm, 0, 200, 'Scatter core')
  range(report, `${path}.scatter.wideUm`, e.scatter.wideUm, 0, 500, 'Wide scatter')
  range(report, `${path}.scatter.wideWeight`, e.scatter.wideWeight, 0, 1, 'Share of wide scatter')
}

function checkProcess(report: Report, stock: FilmStock): void {
  const p = stock.process
  positive(report, 'process.minutes', p.minutes, 'Development time')
  range(report, 'process.celsius', p.celsius, 0, 60, 'Temperature')
  range(report, 'process.q10', p.q10, 1, 5, 'Rate increase per 10 °C')
  range(report, 'process.thresholdGain', p.thresholdGain, 0, 3, 'Threshold gain per doubled time')
  range(report, 'process.exhaustion', p.exhaustion, 0, 5, 'Developer exhaustion')
  if (p.development !== undefined && p.development !== 'partial' && p.development !== 'granular') report('error', 'process.development', `Development is 'partial' or 'granular', not '${p.development}'.`)
  // A process that is nearly all induction would turn every small change of time into a huge one.
  if (p.inductionMinutes !== undefined) range(report, 'process.inductionMinutes', p.inductionMinutes, 0, 0.8 * p.minutes, 'Induction period (minutes)')
  if (p.exposureGain !== undefined) range(report, 'process.exposureGain', p.exposureGain, 0, 5, 'Faster development of strong exposures')
  for (const { lane } of stock.emulsions) {
    positive(report, `process.completion[${lane}]`, p.completion[lane], 'Development completion of a used lane')
    range(report, `process.fog[${lane}]`, p.fog[lane], 0, 1, 'Fog')
    if (p.fog[lane] > 0.2) report('warning', `process.fog[${lane}]`, `${(100 * p.fog[lane]).toFixed(0)} % of the unexposed crystals develop: the film will be veiled.`)
  }
  stock.interimage.inhibition.forEach((row, i) => row.forEach((v, j) => range(report, `interimage.inhibition[${i}][${j}]`, v, 0, 20, 'Inhibition')))
  range(report, 'interimage.diffusionUm', stock.interimage.diffusionUm, 0, 500, 'Inhibitor diffusion length')
  positive(report, 'interimage.lifetime', stock.interimage.lifetime, 'Inhibitor lifetime')
}

/** Does the box speed fit the crystals? Only meaningful when everything else is in order. */
function checkSpeed(report: Report, stock: FilmStock): void {
  const reference = balanceIlluminant(stock.balanceKelvin)
  stock.emulsions.forEach((e, i) => {
    const photons = photonsAtMidGrey(stock, e, reference)
    const need = Math.min(...e.crystals.map(c => c.threshold))
    if (Math.max(...photons) < 0.1 * need) {
      report('warning', `emulsions[${i}].crystals`, `At ISO ${stock.iso} mid grey gives even the largest crystals only ${Math.max(...photons).toFixed(2)} photons: the film is far slower than its box speed.`)
    } else if (Math.min(...photons) > 10 * need) {
      report('warning', `emulsions[${i}].crystals`, `At ISO ${stock.iso} mid grey already gives the smallest crystals ${Math.min(...photons).toFixed(0)} photons: the film is far faster than its box speed.`)
    }
    const ratio = e.image.type === 'dye' ? e.image.couplerRatio ?? 0 : 0
    const dmax = e.crystals.reduce((d, c) => {
      const potential = c.coveragePerUm2 * c.densityPerCrystal * Math.exp(2 * c.sizeSpread ** 2)
      return d + dyeAmount(potential, couplerCapacity(potential, ratio))
    }, 0)
    if (dmax < 0.3 || dmax > 8) report('warning', `emulsions[${i}].crystals`, `With every crystal developed this layer reaches a density of ${dmax.toFixed(2)}; films lie between about 0.5 and 5.`)
  })
}

export function validateFilm(stock: FilmStock): FilmIssue[] {
  const issues: FilmIssue[] = []
  const report: Report = (severity, path, message) => issues.push({ severity, path, message })

  positive(report, 'iso', stock.iso, 'Film speed (ISO)')
  range(report, 'balanceKelvin', stock.balanceKelvin, 1500, 25000, 'Balance colour temperature (K)')
  positive(report, 'base.thicknessUm', stock.base.thicknessUm, 'Base thickness')
  range(report, 'base.refractiveIndex', stock.base.refractiveIndex, 1, 2.5, 'Refractive index of the base')
  curve(report, 'base.dmin', stock.base.dmin, 'Minimum density (D-min) of the processed film', 0)

  if (!stock.emulsions.length || stock.emulsions.length > LANES) report('error', 'emulsions', `A film needs 1 to ${LANES} emulsions, not ${stock.emulsions.length}.`)
  const lanes = new Set<number>()
  const blackAndWhite = stock.kind.startsWith('bw')
  stock.emulsions.forEach((e, i) => {
    const path = `emulsions[${i}]`
    if (![0, 1, 2, 3].includes(e.lane)) report('error', `${path}.lane`, `Lanes are numbered 0 to ${LANES - 1}, not ${e.lane}.`)
    else if (lanes.has(e.lane)) report('error', `${path}.lane`, `Lane ${e.lane} is used twice; every emulsion needs its own.`)
    lanes.add(e.lane)
    // Chromogenic black-and-white film (C-41) forms dye.
    const silver = blackAndWhite && stock.process.id !== 'C-41'
    if (silver !== (e.image.type === 'silver')) report('warning', `${path}.image.type`, `A ${stock.kind} film normally forms ${silver ? 'silver' : 'dye'}, not ${e.image.type}.`)
    checkEmulsion(report, path, e)
  })
  if (blackAndWhite && (stock.emulsions.length > 1 || !lanes.has(0))) report('warning', 'emulsions', 'Black-and-white film is one emulsion in lane 0; more lanes are shown as colours.')

  checkProcess(report, stock)
  range(report, 'halation.transmittance', stock.halation.transmittance, 0, 1, 'Transmittance of the antihalation layer')
  stock.halation.gain.forEach((g, i) => range(report, `halation.gain[${i}]`, g, 0, 2, 'Halation gain'))

  if (!issues.some(x => x.severity === 'error')) checkSpeed(report, stock)
  return issues
}
