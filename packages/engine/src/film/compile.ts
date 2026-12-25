import { LOG_H, POPULATION_STRIDE, type CompiledFilm, type CompileOptions } from '../contracts.ts'
import { buildChromaLut } from '../spectral/chroma-lut.ts'
import { GRID, integrate, onGrid, sampleForGpu } from '../spectral/grid.ts'
import { balanceIlluminant } from '../spectral/tables.ts'
import { LANES, POPULATIONS_PER_LANE, type Vec4 } from '../types/common.ts'
import type { CrystalHabit, FilmStock } from '../types/film.ts'
import type { Developer } from '../types/recipe.ts'
import { couplerCapacity, dyeAmount } from './coupler.ts'
import { developer as developerById } from './developers.ts'
import { logHAt, photonsPerNm, populationLimit, populationResponse, type PopulationNumbers } from './latent.ts'

const HABITS: Record<CrystalHabit, number> = { cubic: 0, octahedral: 1, tabular: 2, irregular: 3 }
/** Development time factor per stop of push processing. */
const TIME_PER_STOP: Record<string, number> = { 'C-41': 1.18, 'ECN-2': 1.25, 'E-6': 1.35, 'K-14': 1.35 }
/** T_agit: how long the developer in the gelatin takes to be exchanged, as a share of the standard time. */
const REPLENISH = { continuous: 0.01, normal: 0.03, reduced: 0.15, stand: 4 }
/** Diffusivity of a small developing agent in swollen gelatin, µm²/s (docs/research/development.md section 8). */
const DEVELOPER_DIFFUSIVITY = 200
/** Share of the density per crystal that a developer of full solvent strength moves into additional, smaller particles. */
const SOLVENT_REFINEMENT = 0.5
/** Neutral density of the silver that stays in the film per unit of dye density when the bleach is skipped. */
const SILVER_PER_DYE = 0.45

const zero4 = (): Vec4 => [0, 0, 0, 0]

/** Effective photons per µm² and lux·s that reach the crystals of an emulsion (quantum efficiency 1). */
export function photonFlux(energySensitivity: Float64Array, reference: Float64Array): number {
  const quantum = energySensitivity.map((s, i) => s / GRID[i])
  const top = Math.max(...quantum)
  // A layer that sees nothing of the visible range collects no photons.
  return top > 0 ? integrate(reference.map((L, i) => photonsPerNm(L, GRID[i])), quantum) / top : 0
}

/** Energy sensitivity on GRID with its peak at 1 (only the shape of [nm, log10 S] matters) and 0 beyond the measured range. */
export function energySensitivity(points: [number, number][]): Float64Array {
  const logS = onGrid(points, -Infinity)
  const peak = Math.max(...logS)
  return logS.map(v => (v > -Infinity ? 10 ** (v - peak) : 0))
}

/**
 * What a developer changes compared with the film's reference developer (D-76 if the film names none that is known).
 * `time` is how long it takes to the same contrast, as a multiple of the reference time.
 */
function developerEffect(stock: FilmStock, chosen: Developer | undefined) {
  const reference = developerById(stock.process.developer ?? '') ?? developerById('d-76')!
  // Colour processes are fixed: only black-and-white film has a choice of developer.
  const used = stock.kind.startsWith('bw') ? chosen : undefined
  const other = used ?? reference
  // With the film's own developer the film's own time counts: its curves were measured with it. A film developed in something
  // that is not on the shelf (D-96, say) is compared with D-76 but keeps the published D-76 time.
  const own = !used || used.id === stock.process.developer
  const published = other.times?.[stock.id]
  const grain = (d: Developer) => 1 - SOLVENT_REFINEMENT * d.solvent
  return {
    time: own ? 1 : published ? published / stock.process.minutes : reference.activity / other.activity,
    thresholdShift: other.thresholdShift - reference.thresholdShift,
    /** Density per developed particle; solvent developers dissolve silver and redeposit it as more, smaller particles. */
    finer: grain(other) / grain(reference),
    exhaustion: other.exhaustion / reference.exhaustion,
    acutance: other.acutance / reference.acutance,
    fog: other.fog / reference.fog,
    stain: used?.stain,
  }
}

/** 1 + ρ·max(0, log10(H / H50)) per lane, H50 the exposure at which half of the lane's maximum is developable. */
function rateFactors(latent: Float32Array, latentMax: Vec4, gain: number): Float32Array {
  const factor = new Float32Array(LOG_H.count * LANES).fill(1)
  for (let lane = 0; lane < LANES; lane++) {
    const half = latentMax[lane] / 2
    let i = 1
    while (i < LOG_H.count && latent[i * LANES + lane] < half) i++
    // A lane that sees nothing, or is never half developable, has no such exposure.
    if (!(half > 0) || i === LOG_H.count) continue
    const below = latent[(i - 1) * LANES + lane]
    const logH50 = logHAt(i - 1) + ((logHAt(i) - logHAt(i - 1)) * (half - below)) / (latent[i * LANES + lane] - below)
    for (let k = 0; k < LOG_H.count; k++) factor[k * LANES + lane] = 1 + gain * Math.max(0, logHAt(k) - logH50)
  }
  return factor
}

/** Turn the description of a film plus the way it is processed into numbers for the shaders. See docs/PHYSICS.md. */
export function compileFilm(stock: FilmStock, options: CompileOptions): CompiledFilm {
  const reference = balanceIlluminant(stock.balanceKelvin)
  const { process } = stock
  const { development } = options
  const developer = developerEffect(stock, options.developer)
  const push = (TIME_PER_STOP[process.id] ?? 1.4) ** development.pushStops
  const warm = process.q10 ** (development.celsiusOffset / 10)
  // How far development goes compared with normal processing. A slower developer used for its own, longer time is still 1.
  // Nothing happens during the induction period, so a change of time or temperature counts more than its share.
  const induction = (process.inductionMinutes ?? 0) / process.minutes
  const progress = induction > 0 ? Math.max(0.05, (push * warm - induction) / (1 - induction)) : push * warm
  const fogFactor = progress ** 1.5 * developer.fog
  const fog = process.fog.map(f => Math.min(1, f * fogFactor)) as Vec4
  const reversal = stock.kind.endsWith('reversal')
  const silver = stock.emulsions.every(e => e.image.type === 'silver')

  const sensitivity: Float64Array[] = Array.from({ length: LANES }, () => new Float64Array(GRID.length))
  const populations = new Float32Array(LANES * POPULATIONS_PER_LANE * POPULATION_STRIDE)
  const numbers: { index: number; p: PopulationNumbers }[] = []
  const latentMax = zero4(), varianceMax = zero4(), cloudUm = zero4()
  // Dye of the fog at this development and at standard development, per lane.
  const fogDye = zero4(), standardFogDye = zero4()
  const scatter = { coreUm: zero4(), wideUm: zero4(), wideWeight: zero4() }
  const dyesGrid: Float64Array[] = Array.from({ length: LANES }, () => new Float64Array(GRID.length))

  for (const e of stock.emulsions) {
    const lane = e.lane
    sensitivity[lane] = energySensitivity(e.sensitivity)
    const flux = photonFlux(sensitivity[lane], reference)
    dyesGrid[lane] = onGrid(e.image.density)
    if (e.image.type === 'dye' && development.bleachBypass) dyesGrid[lane] = dyesGrid[lane].map(d => d + SILVER_PER_DYE * development.bleachBypass!)
    if (e.image.type === 'silver' && developer.stain) { const stain = onGrid(developer.stain); dyesGrid[lane] = dyesGrid[lane].map((d, i) => d + stain[i]) }
    cloudUm[lane] = e.image.cloudUm
    scatter.coreUm[lane] = e.scatter.coreUm
    scatter.wideUm[lane] = e.scatter.wideUm
    scatter.wideWeight[lane] = e.scatter.wideWeight
    e.crystals.slice(0, POPULATIONS_PER_LANE).forEach((c, slot) => {
      const p: PopulationNumbers = {
        // More, smaller image particles with the same total density.
        coverage: c.coveragePerUm2 / developer.finer,
        medianUm: c.diameterUm,
        spread: c.sizeSpread,
        efficiencySpread: c.efficiencySpread ?? 0,
        scale: (flux * c.quantumEfficiency * Math.PI) / 4,
        threshold: Math.max(1, c.threshold - process.thresholdGain * Math.log2(progress) + developer.thresholdShift),
        // An unknown exposure time (no EXIF) means no reciprocity failure.
        ratio: options.shutterS > 0 ? options.shutterS / c.stateLifetimeS : 0,
        density: c.densityPerCrystal * developer.finer,
      }
      const index = lane * POPULATIONS_PER_LANE + slot
      numbers.push({ index, p })
      const limit = populationLimit(p)
      latentMax[lane] += limit.mean
      varianceMax[lane] += limit.variance
      const capacity = couplerCapacity(limit.mean, e.image.type === 'dye' ? e.image.couplerRatio ?? 0 : 0)
      if (!reversal) {
        fogDye[lane] += dyeAmount(Math.min(process.fog[lane], fog[lane]) * limit.mean, capacity)
        standardFogDye[lane] += dyeAmount(process.fog[lane] * limit.mean, capacity)
      }
      populations.set(
        [p.coverage, Math.log(p.medianUm), p.spread, p.scale, p.threshold, p.ratio, p.density, 1 / p.medianUm ** 2, c.aspectRatio, HABITS[c.habit], lane, 1, e.image.cloudUm, capacity, c.efficiencySpread ?? 0],
        index * POPULATION_STRIDE,
      )
    })
  }

  const latent = new Float32Array(LOG_H.count * LANES)
  const variance = new Float32Array(LOG_H.count * LANES)
  const columns = LANES * POPULATIONS_PER_LANE
  const populationLatent = new Float32Array(LOG_H.count * columns)
  const populationVariance = new Float32Array(LOG_H.count * columns)
  for (let i = 0; i < LOG_H.count; i++) {
    const H = 10 ** logHAt(i)
    for (const { index, p } of numbers) {
      const lane = Math.floor(index / POPULATIONS_PER_LANE)
      const r = populationResponse(p, H)
      latent[i * LANES + lane] += r.mean
      variance[i * LANES + lane] += r.variance
      populationLatent[i * columns + index] = r.mean
      populationVariance[i * columns + index] = r.variance
    }
  }

  const dminGrid = onGrid(stock.base.dmin)
  const dyes = new Float32Array(36 * LANES)
  dyesGrid.forEach((d, lane) => sampleForGpu(d).forEach((v, i) => (dyes[i * LANES + lane] = v)))
  // The measured D-min contains the fog of standard processing. With less fog than that (pull, cold, a clean developer) the film
  // comes out clearer. Lowering D-min keeps every lane amount at 0 or above; subtracting the standard fog would cut off the toe.
  dyesGrid.forEach((dye, lane) => {
    const missing = standardFogDye[lane] - fogDye[lane]
    dye.forEach((d, i) => (dminGrid[i] = Math.max(0, dminGrid[i] - missing * d)))
  })

  // The colour table takes longer than everything else; whoever only asks what the crystals do never pays for it.
  let chroma: CompiledFilm['chroma'] | undefined
  return {
    stock,
    reversal,
    midExposure: 8.125 / stock.iso,
    get chroma() {
      return (chroma ??= buildChromaLut(sensitivity, reference, options.filter))
    },
    latent,
    variance,
    latentMax,
    varianceMax,
    populationLatent,
    populationVariance,
    populations,
    dmin: sampleForGpu(dminGrid),
    dyes,
    dminGrid,
    dyesGrid,
    development: {
      // In units of the film's standard time: rate × time = completion × progress, whichever developer is used.
      time: (developer.time * progress) / warm,
      minutes: process.minutes * push * developer.time,
      rate: process.completion.map(k => (k * warm) / developer.time) as Vec4,
      rateFactor: rateFactors(latent, latentMax, process.exposureGain ?? 0),
      partial: (process.development ?? (silver ? 'granular' : 'partial')) === 'partial',
      fog,
      fogOffset: fogDye,
      inhibition: stock.interimage.inhibition.map(row => row.map(v => v * developer.acutance)) as [Vec4, Vec4, Vec4, Vec4],
      inhibitorUm: stock.interimage.diffusionUm,
      // The inhibitor is removed by the same chemistry, so it lasts in proportion to the development time.
      inhibitorLifetime: stock.interimage.lifetime * developer.time,
      exhaustion: process.exhaustion * developer.exhaustion,
      replenishTime: REPLENISH[development.agitation],
      developerUm: Math.sqrt(2 * DEVELOPER_DIFFUSIVITY * process.minutes * 60),
    },
    scatter,
    cloudUm,
  }
}
