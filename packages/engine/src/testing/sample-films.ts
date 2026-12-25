import type { Points, Vec4 } from '../types/common.ts'
import type { CrystalPopulation, Emulsion, FilmStock } from '../types/film.ts'

/** Invented films with plausible numbers for tests. Real films live in data/films. */
const bell = (centre: number, width: number, from = 380, to = 730): Points =>
  Array.from({ length: (to - from) / 10 + 1 }, (_, i) => [from + i * 10, Math.exp(-0.5 * ((from + i * 10 - centre) / width) ** 2)])
const logBell = (centre: number, width: number): Points => bell(centre, width).map(([x, y]) => [x, Math.log10(Math.max(y, 1e-5))])

const populations = (speed: number, density: [number, number, number], perCrystal = 1): CrystalPopulation[] =>
  [
    { label: 'fast', diameterUm: 1.1, quantumEfficiency: 0.055, share: density[0], w: 0.16 },
    { label: 'medium', diameterUm: 0.7, quantumEfficiency: 0.036, share: density[1], w: 0.075 },
    { label: 'slow', diameterUm: 0.42, quantumEfficiency: 0.022, share: density[2], w: 0.035 },
  ].map(({ label, diameterUm, quantumEfficiency, share, w }) => ({
    label, diameterUm, sizeSpread: 0.28, aspectRatio: 6, habit: 'tabular' as const, threshold: 4, stateLifetimeS: 40,
    quantumEfficiency: quantumEfficiency * speed, densityPerCrystal: w * perCrystal, coveragePerUm2: share / (w * perCrystal * Math.exp(2 * 0.28 ** 2)),
  }))

/**
 * Coupler-starved layers: with a coupler ratio of 1.5 only about half of the oxidised developer finds coupler, so every crystal
 * develops 1.93 times the silver (share and density per crystal) for the same dye.
 */
const colourLayer = (id: string, lane: number, centre: number, dye: number, name: string, scatterUm: number): Emulsion => ({
  id, label: id, lane, thicknessUm: 5, sensitivity: logBell(centre, 28), crystals: populations(1.5, [0.87, 1.16, 1.45], 1.93),
  image: { type: 'dye', name, density: bell(dye, 45), cloudUm: 1.4, couplerRatio: 1.5 }, scatter: { coreUm: scatterUm, wideUm: scatterUm * 4, wideWeight: 0.15 },
})

const off: Vec4 = [0, 0, 0, 0]

export const sampleNegative: FilmStock = {
  schema: 'film/1', id: 'sample-negative', name: 'Sample colour negative 400', kind: 'color-negative', iso: 400, balanceKelvin: 5500,
  base: { material: 'acetate', thicknessUm: 127, refractiveIndex: 1.48, dmin: [[380, 1.1], [430, 0.95], [480, 0.85], [530, 0.65], [580, 0.45], [640, 0.25], [730, 0.2]] },
  emulsions: [colourLayer('blue-sensitive', 2, 450, 445, 'yellow', 2.5), colourLayer('green-sensitive', 1, 545, 545, 'magenta', 3.5), colourLayer('red-sensitive', 0, 635, 655, 'cyan', 5.5)],
  process: { id: 'C-41', minutes: 3.25, celsius: 37.8, completion: [1.6, 1.6, 1.6, 1.6], q10: 2.4, fog: [0.02, 0.02, 0.02, 0], thresholdGain: 0.35, exhaustion: 0.078, inductionMinutes: 0.4 },
  // Per unit of developed silver, of which there is more than dye.
  interimage: { inhibition: [[0.26, 0.18, 0.03, 0], [0.16, 0.26, 0.16, 0], [0.03, 0.18, 0.26, 0], off], diffusionUm: 12, lifetime: 0.6 },
  halation: { layer: 'undercoat', transmittance: 0.15, gain: [0.03, 0.01, 0.002, 0] },
}

export const sampleTungstenNoRemjet: FilmStock = {
  ...sampleNegative, id: 'sample-tungsten', name: 'Sample tungsten 800 without remjet', iso: 800, balanceKelvin: 3200, halation: { layer: 'none', transmittance: 0.8, gain: [0.18, 0.05, 0.005, 0] },
}

export const sampleBlackAndWhite: FilmStock = {
  schema: 'film/1', id: 'sample-bw', name: 'Sample black and white 400', kind: 'bw-negative', iso: 400, balanceKelvin: 5500,
  base: { material: 'acetate', thicknessUm: 127, refractiveIndex: 1.48, dmin: [[380, 0.3], [730, 0.24]] },
  emulsions: [{
    id: 'panchromatic', label: 'Panchromatic', lane: 0, thicknessUm: 12, sensitivity: [[380, 0], [420, 0.1], [480, -0.1], [540, 0], [600, 0.05], [640, 0], [660, -0.6], [690, -3]],
    crystals: populations(0.9, [0.6, 0.8, 0.9], 1.6).map(c => ({ ...c, habit: 'irregular', aspectRatio: 2 })),
    image: { type: 'silver', name: 'silver', density: [[380, 1], [730, 0.97]], cloudUm: 0 }, scatter: { coreUm: 4, wideUm: 14, wideWeight: 0.12 },
  }],
  process: { id: 'BW', developer: 'd-76', minutes: 7, celsius: 20, completion: [1.4, 0, 0, 0], q10: 2.2, fog: [0.02, 0, 0, 0], thresholdGain: 0.35, exhaustion: 0.25, inductionMinutes: 0.75 },
  interimage: { inhibition: [[0.25, 0, 0, 0], off, off, off], diffusionUm: 18, lifetime: 0.8 },
  halation: { layer: 'dyed-base', transmittance: 0.45, gain: [0.05, 0, 0, 0] },
}

export const sampleReversal: FilmStock = {
  ...sampleNegative, id: 'sample-reversal', name: 'Sample colour reversal 100', kind: 'color-reversal', iso: 100,
  base: { ...sampleNegative.base, dmin: [[380, 0.25], [430, 0.18], [730, 0.14]] },
  emulsions: sampleNegative.emulsions.map(e => ({
    ...e, image: { ...e.image, couplerRatio: 1 }, crystals: [
      { label: 'fast', coveragePerUm2: 14, diameterUm: 0.55, sizeSpread: 0.2, aspectRatio: 5, habit: 'tabular', quantumEfficiency: 0.24, threshold: 4, stateLifetimeS: 100, densityPerCrystal: 0.142 },
      { label: 'slow', coveragePerUm2: 50, diameterUm: 0.36, sizeSpread: 0.2, aspectRatio: 4, habit: 'tabular', quantumEfficiency: 0.21, threshold: 4, stateLifetimeS: 100, densityPerCrystal: 0.063 },
    ],
  })),
  // Strong interimage effects: highlights only clear because strongly exposed crystals develop faster.
  process: { id: 'E-6', minutes: 6, celsius: 38, completion: [7, 7, 7, 0], q10: 2.4, fog: [0.02, 0.02, 0.02, 0], thresholdGain: 0.4, exhaustion: 0.063, inductionMinutes: 1, exposureGain: 1 },
  interimage: { inhibition: [[0.25, 0.2, 0, 0], [0.2, 0.25, 0.13, 0], [0, 0.2, 0.25, 0], off], diffusionUm: 12, lifetime: 0.6 },
}

export const SAMPLE_FILMS = [sampleNegative, sampleTungstenNoRemjet, sampleBlackAndWhite, sampleReversal]
