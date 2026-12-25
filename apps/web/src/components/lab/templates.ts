/** Starting points for films that never existed. All numbers are plain film data: everything can be changed afterwards. */
import type { FilmStock } from '@bromsilber/engine/types/film'
import { interimage, isReversal, layer, population, processFor, tidy, withAntihalation, type AntihalationLayer } from './film.ts'
import { BASES } from './spectra.ts'

export type TemplateId = 'colour-negative' | 'bw' | 'night' | 'swapped' | 'two-colour'

interface Spec {
  name: string
  kind: FilmStock['kind']
  iso: number
  kelvin?: number
  base: keyof typeof BASES
  antihalation: AntihalationLayer
  emulsions: FilmStock['emulsions']
  inhibition: number
  colors: string[]
  edgeText: string
}

/** Slide films develop strong exposures faster, so that their highlights come out clear. */
const SLIDE_GAIN = 0.3

function film(id: string, s: Spec): FilmStock {
  const stock: FilmStock = {
    schema: 'film/1',
    id,
    name: s.name,
    kind: s.kind,
    iso: s.iso,
    balanceKelvin: s.kelvin ?? 5500,
    base: { material: 'acetate', thicknessUm: 127, refractiveIndex: 1.48, dmin: BASES[s.base].map(p => [...p]) },
    emulsions: s.emulsions,
    process: { ...processFor(s.kind), ...(isReversal(s.kind) ? { exposureGain: SLIDE_GAIN } : {}) },
    interimage: { inhibition: interimage(s.inhibition), diffusionUm: 12, lifetime: 0.3 },
    halation: { layer: s.antihalation, transmittance: 1, gain: [0, 0, 0, 0] },
    packaging: { colors: s.colors, edgeText: s.edgeText },
    provenance: { origin: 'designed' },
  }
  return withAntihalation(stock, s.antihalation)
}

/**
 * Three populations per layer: a few large fast crystals catch the shadows, many small slow ones hold the highlights. That is how
 * real films get both speed and latitude.
 *
 * `size` is the diameter of the large crystals, `dmax` the density the layer reaches when everything develops, `grain` how much
 * density a crystal makes per µm² of its own area (more = coarser grain for the same density).
 */
function trio(size: number, dmax: number, grain: number, o: { ratio?: number; shares?: [number, number, number]; qe?: [number, number, number]; habit?: 'tabular' | 'cubic' | 'irregular'; spread?: number } = {}) {
  const ratio = o.ratio ?? 2
  const spread = o.spread ?? 0.26
  const shares = o.shares ?? [0.22, 0.34, 0.44]
  const habit = o.habit ?? 'tabular'
  const qe = o.qe ?? [0.26, 0.17, 0.09]
  return (['Fast', 'Medium', 'Slow'] as const).map((label, i) => {
    const diameter = tidy(size / ratio ** i, 3)
    const density = tidy(grain * diameter * diameter, 3)
    return population(label, {
      diameter,
      density,
      spread,
      qe: qe[i],
      habit: i === 2 ? 'cubic' : habit,
      aspect: i === 2 || habit === 'cubic' ? 1 : habit === 'irregular' ? 1.6 : i === 0 ? 8 : 5,
      coverage: tidy((shares[i] * dmax) / (density * Math.exp(2 * spread * spread)), 3),
    })
  })
}

const colourLayers = (dyes: [string, string, string], size: number, dmax: [number, number, number], grain: number, o: Parameters<typeof trio>[3] = {}) => [
  layer({ id: 'blue', label: 'Blue-sensitive', lane: 2, thickness: 4, sees: 'blue', dye: dyes[2], cloud: 1.4, crystals: trio(size * 1.04, dmax[2], grain, o) }),
  layer({ id: 'green', label: 'Green-sensitive', lane: 1, thickness: 4.5, sees: 'green', dye: dyes[1], cloud: 1.2, crystals: trio(size, dmax[1], grain, o) }),
  layer({ id: 'red', label: 'Red-sensitive', lane: 0, thickness: 5, sees: 'red', dye: dyes[0], cloud: 1.2, crystals: trio(size * 1.05, dmax[0], grain, o) }),
]

export const TEMPLATES: Record<TemplateId, () => FilmStock> = {
  'colour-negative': () =>
    film('lab-colour-negative', {
      name: 'Colour 400', kind: 'color-negative', iso: 400, base: 'orange', antihalation: 'undercoat', inhibition: 0.3,
      emulsions: colourLayers(['vision3-cyan', 'vision3-magenta', 'vision3-yellow'], 0.93, [2.2, 2.2, 2.2], 1.4, { ratio: 1.85, shares: [0.3, 0.34, 0.36], qe: [0.215, 0.114, 0.05] }),
      colors: ['#f0b429', '#14213d', '#d7263d'], edgeText: 'LAB 400',
    }),
  bw: () =>
    film('lab-black-and-white', {
      name: 'Silver 200', kind: 'bw-negative', iso: 200, base: 'grey', antihalation: 'undercoat', inhibition: 0,
      emulsions: [
        layer({
          id: 'pan', label: 'Panchromatic', lane: 0, thickness: 7, sees: 'panchromatic', dye: 'silver',
          crystals: trio(1.0, 2.2, 0.4, { ratio: 2.15, spread: 0.34, habit: 'irregular', shares: [0.24, 0.34, 0.42], qe: [0.045, 0.03, 0.019] }),
        }),
      ],
      colors: ['#e9e9e4', '#111111'], edgeText: 'SILVER 200 SAFETY',
    }),
  night: () =>
    film('lab-night', {
      name: 'Night 800', kind: 'color-negative', iso: 800, kelvin: 3200, base: 'orange', antihalation: 'none', inhibition: 0.3,
      emulsions: colourLayers(['vision3-cyan', 'vision3-magenta', 'vision3-yellow'], 1.55, [2.2, 2.2, 2.2], 1.4, { ratio: 1.85, shares: [0.3, 0.34, 0.36], qe: [0.2, 0.107, 0.047] }),
      colors: ['#1b1033', '#ff5d8f', '#4cc9f0'], edgeText: 'NIGHT 800T',
    }),
  swapped: () =>
    film('lab-swapped', {
      name: 'Cross 200', kind: 'color-reversal', iso: 200, base: 'clear', antihalation: 'undercoat', inhibition: 0.25,
      emulsions: colourLayers(['ektachrome-yellow', 'ektachrome-magenta', 'ektachrome-cyan'], 0.72, [3.1, 3.1, 3.1], 0.8, { ratio: 1.22, spread: 0.2, shares: [0.3, 0.4, 0.3], qe: [0.135, 0.115, 0.1] }),
      colors: ['#2a9d8f', '#f4a261', '#1d1d1b'], edgeText: 'CROSS 200',
    }),
  'two-colour': () =>
    film('lab-two-colour', {
      name: 'Duo 100', kind: 'color-reversal', iso: 100, base: 'clear', antihalation: 'undercoat', inhibition: 0.2,
      emulsions: [
        layer({ id: 'cool', label: 'Green- and blue-sensitive', lane: 1, thickness: 6, sees: 'orthochromatic', dye: 'vermilion', crystals: trio(0.51, 2.6, 1.6, { ratio: 1.35, shares: [0.3, 0.4, 0.3], qe: [0.092, 0.078, 0.062] }) }),
        layer({ id: 'warm', label: 'Red-sensitive', lane: 0, thickness: 6, sees: 'red', dye: 'teal', crystals: trio(0.54, 2.6, 1.6, { ratio: 1.35, shares: [0.3, 0.4, 0.3], qe: [0.092, 0.078, 0.062] }) }),
      ],
      colors: ['#d1495b', '#00798c', '#edeade'], edgeText: 'DUO 100',
    }),
}

export const TEMPLATE_IDS = Object.keys(TEMPLATES) as TemplateId[]
