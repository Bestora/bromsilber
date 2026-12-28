/** Pure helpers to build and change a `FilmStock`. Every function returns a new object and leaves its input alone. */
import { ANTIHALATION_TRANSMITTANCE, defaultGain, defaultHalation } from '@bromsilber/engine/optics/halation'
import type { Vec4 } from '@bromsilber/engine/types/common'
import type { CrystalHabit, CrystalPopulation, Emulsion, FilmKind, FilmStock, Halation } from '@bromsilber/engine/types/film'
import { BASES, dyeById, sensitisation, type Sensitisation } from './spectra.ts'

export const MAX_LAYERS = 4
export const MAX_POPULATIONS = 3

export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
/** Keep numbers in files readable. */
export const tidy = (v: number, digits = 4): number => +v.toPrecision(digits)

const freshId = () => `lab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

/**
 * A film taken onto the bench. Only the user's own films keep their id, so that saving replaces that film and never another one.
 * `named` marks a variant of somebody else's film: it gets that name and loses the maker and the claim to be measured.
 */
export function benchCopy(film: FilmStock, { own, named }: { own: boolean; named?: string }): FilmStock {
  const copy = clone(film)
  if (own) return copy
  copy.id = freshId()
  if (named) {
    copy.name = named.slice(0, 40)
    delete copy.maker
    copy.provenance = { origin: 'derived', notes: `Changed in the emulsion lab, starting from "${film.name}".` }
  }
  return copy
}

/** The film as it goes onto the shelf: a changed film no longer is what was fitted to a datasheet. */
export function asSaved(film: FilmStock): FilmStock {
  const origin = film.provenance?.origin ?? 'designed'
  if (origin !== 'fitted') return { ...film, provenance: { ...film.provenance, origin } }
  const { datasheets: _d, fitError: _f, ...rest } = film.provenance!
  return { ...film, provenance: { ...rest, origin: 'derived' } }
}

export interface PopulationSpec {
  diameter: number
  coverage: number
  density: number
  spread?: number
  aspect?: number
  habit?: CrystalHabit
  qe?: number
  threshold?: number
}

export const population = (label: string, s: PopulationSpec): CrystalPopulation => ({
  label,
  coveragePerUm2: s.coverage,
  diameterUm: s.diameter,
  sizeSpread: s.spread ?? 0.25,
  aspectRatio: s.aspect ?? 1,
  habit: s.habit ?? 'cubic',
  quantumEfficiency: s.qe ?? 0.2,
  threshold: s.threshold ?? 3.5,
  stateLifetimeS: 1,
  densityPerCrystal: s.density,
})

export interface LayerSpec {
  id: string
  label: string
  lane: number
  thickness: number
  sees: Sensitisation['id']
  dye: string
  cloud?: number
  crystals: CrystalPopulation[]
}

export function layer(s: LayerSpec): Emulsion {
  const dye = dyeById(s.dye)
  const silver = dye.type === 'silver'
  return {
    id: s.id,
    label: s.label,
    lane: s.lane,
    thicknessUm: s.thickness,
    sensitivity: sensitisation(s.sees),
    crystals: s.crystals,
    image: { type: dye.type, name: dye.name, density: dye.density.map(p => [...p]), cloudUm: silver ? 0 : (s.cloud ?? 1.2) },
    scatter: { coreUm: 1.5, wideUm: 8, wideWeight: 0.15 },
  }
}

export type AntihalationLayer = Halation['layer']

/** The film with this kind of antihalation layer; how much light comes back is computed the same way as for the film library. */
export function withAntihalation(film: FilmStock, kind: AntihalationLayer, transmittance = ANTIHALATION_TRANSMITTANCE[kind]): FilmStock {
  const halation = { ...defaultHalation(film, kind), transmittance }
  return { ...film, halation: { ...halation, gain: defaultGain({ ...film, halation }) } }
}

/**
 * The returned light depends on the base and on what each layer sees. A change to those carries the gains along, unless the
 * user set them by hand: then they differ from the computed ones and stay.
 */
export function keepHalation(before: FilmStock, after: FilmStock): FilmStock {
  if (after.halation !== before.halation) return after
  const computed = defaultGain(before)
  if (before.halation.gain.some((g, i) => Math.abs(g - computed[i]) > 1e-3 * computed[i] + 1e-9)) return after
  const gain = defaultGain(after)
  return gain.every((g, i) => g === after.halation.gain[i]) ? after : { ...after, halation: { ...after.halation, gain } }
}

/* ------------------------------------------------------------------ coupler */

/** Coupler ratio of "Starve the coupler": the crystals make three times the oxidised developer the coupler can turn into dye. */
export const STARVED = 3

/** How much more silver halide a layer needs for the same densest dye when the coupler is scarce: r / (1 − e^−r). */
const extraSilver = (ratio: number) => (ratio > 0 ? ratio / -Math.expm1(-ratio) : 1)

/**
 * Put the coupler ratio of every dye layer to `ratio`, as real film makers do it: more crystals for the same densest colour,
 * and less sensitive ones so that the speed stays (the extra crystals would otherwise make the film faster).
 */
export function starveCoupler(film: FilmStock, ratio: number): FilmStock {
  return {
    ...film,
    emulsions: film.emulsions.map(e => {
      const before = e.image.couplerRatio ?? 0
      if (e.image.type === 'silver' || before === ratio) return e
      const more = extraSilver(ratio) / extraSilver(before)
      // Speed grows about as the square root of the number of crystals here (measured on the simulated curves).
      const slower = more ** -0.5
      const { couplerRatio: _, ...image } = e.image
      return {
        ...e,
        image: ratio > 0 ? { ...image, couplerRatio: ratio } : image,
        crystals: e.crystals.map(c => ({
          ...c,
          coveragePerUm2: tidy(c.coveragePerUm2 * more),
          quantumEfficiency: tidy(Math.min(1, c.quantumEfficiency * slower)),
        })),
      }
    }),
  }
}

export function interimage(strength: number, self = 0.12): [Vec4, Vec4, Vec4, Vec4] {
  return [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => (i === j ? self : strength)) as Vec4) as [Vec4, Vec4, Vec4, Vec4]
}

export const isSilver = (film: FilmStock) => film.emulsions.every(e => e.image.type === 'silver')
export const isReversal = (kind: FilmKind) => kind.endsWith('reversal')
/** The kind of film that results from its images (silver or dye) and whether it gives a positive. */
export const kindFor = (silver: boolean, reversal: boolean): FilmKind =>
  silver ? (reversal ? 'bw-reversal' : 'bw-negative') : reversal ? 'color-reversal' : 'color-negative'

export function processFor(kind: FilmKind): FilmStock['process'] {
  const common = { fog: [0.015, 0.015, 0.015, 0.015] as Vec4, completion: [3, 3, 3, 3] as Vec4, thresholdGain: 0.6, exhaustion: 0.12, q10: 2.3 }
  if (kind === 'color-negative') return { ...common, id: 'C-41', minutes: 3.25, celsius: 37.8 }
  if (kind === 'color-reversal') return { ...common, completion: [4.5, 4.5, 4.5, 4.5] as Vec4, id: 'E-6', minutes: 6, celsius: 38 }
  return { ...common, id: 'BW', developer: 'D-76', minutes: 8, celsius: 20 }
}

/** Process ids the lab offers, with the kind of film they make. */
export const PROCESSES: { id: string; kind: FilmKind; minutes: number; celsius: number }[] = [
  { id: 'C-41', kind: 'color-negative', minutes: 3.25, celsius: 37.8 },
  { id: 'ECN-2', kind: 'color-negative', minutes: 3, celsius: 41.1 },
  { id: 'E-6', kind: 'color-reversal', minutes: 6, celsius: 38 },
  { id: 'BW', kind: 'bw-negative', minutes: 8, celsius: 20 },
  { id: 'BW reversal', kind: 'bw-reversal', minutes: 7, celsius: 20 },
]

export function withProcess(film: FilmStock, id: string): FilmStock {
  const p = PROCESSES.find(x => x.id === id) ?? PROCESSES[0]
  const silver = p.kind.startsWith('bw')
  // Silver images need no coupler, and a slide with scarce coupler would not clear: give the silver halide back first.
  const fed = silver || isReversal(p.kind) ? starveCoupler(film, 0) : film
  // The induction period keeps its share of the development time.
  const wait = fed.process.inductionMinutes
  const inductionMinutes = wait === undefined ? undefined : tidy((wait * p.minutes) / fed.process.minutes, 3)
  const process = { ...fed.process, id: p.id, minutes: p.minutes, celsius: p.celsius, developer: silver ? 'D-76' : undefined, ...(wait === undefined ? {} : { inductionMinutes }) }
  let next: FilmStock = { ...fed, kind: p.kind, process }
  // Black-and-white chemistry leaves silver in every layer, colour chemistry leaves dye.
  if (silver !== isSilver(film)) {
    const colours = ['vision3-cyan', 'vision3-magenta', 'vision3-yellow', 'teal']
    next = {
      ...next,
      base: { ...next.base, dmin: (silver ? BASES.grey : p.kind === 'color-negative' ? BASES.orange : BASES.clear).map(q => [...q]) },
      emulsions: next.emulsions.map(e => {
        const dye = dyeById(silver ? 'silver' : colours[e.lane])
        return { ...e, image: { type: dye.type, name: dye.name, density: dye.density.map(q => [...q]), cloudUm: silver ? 0 : 1.2 } }
      }),
    }
  }
  return next
}

/** New lane number for a layer that is added. */
export const freeLane = (film: FilmStock): number => [0, 1, 2, 3].find(l => !film.emulsions.some(e => e.lane === l)) ?? 3

export function addLayer(film: FilmStock, at: number, label: string): FilmStock {
  if (film.emulsions.length >= MAX_LAYERS) return film
  const lane = freeLane(film)
  const neighbour = film.emulsions[Math.min(at, film.emulsions.length - 1)]
  const silver = isSilver(film)
  const seen: Sensitisation['id'][] = ['red', 'green', 'blue', 'cyan']
  const taken = new Set(film.emulsions.map(e => e.image.name))
  const dyes = silver ? ['silver'] : ['vision3-cyan', 'vision3-magenta', 'vision3-yellow', 'vermilion', 'emerald']
  const added = layer({
    id: `layer-${Date.now().toString(36)}-${lane}`,
    label,
    lane,
    // As thick as the layer whose crystals it copies: they fitted there, so they fit here.
    thickness: neighbour?.thicknessUm ?? 3,
    sees: silver ? 'panchromatic' : seen[lane],
    dye: dyes.find(d => !taken.has(dyeById(d).name)) ?? dyes[0],
    crystals: neighbour ? clone(neighbour.crystals) : [population('Medium', { diameter: 0.7, coverage: 1.2, density: 1.4 })],
  })
  const ratio = neighbour?.image.couplerRatio
  if (ratio && !silver) added.image.couplerRatio = ratio
  const emulsions = [...film.emulsions]
  emulsions.splice(at, 0, added)
  // Films fitted to a datasheet leave the chemistry of their unused lanes at zero: the new layer develops like its neighbour.
  const from = neighbour?.lane ?? 0
  const like = (v: Vec4) => v.map((x, i) => (i === lane ? v[from] : x)) as Vec4
  const process = { ...film.process, completion: like(film.process.completion), fog: like(film.process.fog) }
  const next = { ...film, emulsions, process }
  return withAntihalation(next, film.halation.layer, film.halation.transmittance)
}

export function removeLayer(film: FilmStock, index: number): FilmStock {
  if (film.emulsions.length <= 1) return film
  const next = { ...film, emulsions: film.emulsions.filter((_, i) => i !== index) }
  return withAntihalation(next, film.halation.layer, film.halation.transmittance)
}

export function moveLayer(film: FilmStock, from: number, to: number): FilmStock {
  const target = clamp(to, 0, film.emulsions.length - 1)
  if (from === target) return film
  const emulsions = [...film.emulsions]
  const [moved] = emulsions.splice(from, 1)
  emulsions.splice(target, 0, moved)
  return withAntihalation({ ...film, emulsions }, film.halation.layer, film.halation.transmittance)
}

export const THICKNESS = { min: 0.8, max: 16 }

/**
 * Ranges of the controls that films of the shelf come close to: they must hold every film's value, or the first touch
 * throws it down to the end of the slider.
 */
export const RANGES = {
  efficiencyPercent: { min: 0.1, max: 60 },
  aspect: { min: 1, max: 30 },
  inhibition: { min: 0, max: 8 },
  diffusionUm: { min: 0, max: 200 },
  completion: { min: 0.25, max: 8 },
  minutes: { min: 0.25, max: 30 },
}

/**
 * Change a layer's thickness. With `packed` the emulsion keeps its crystals per volume, so a thicker layer holds more of them
 * (more density) and scatters more light; otherwise the same crystals are spread over the new depth.
 */
export function setThickness(film: FilmStock, index: number, um: number, packed = true): FilmStock {
  const thicknessUm = tidy(clamp(um, THICKNESS.min, THICKNESS.max), 3)
  return {
    ...film,
    emulsions: film.emulsions.map((e, i) => {
      if (i !== index) return e
      if (!packed) return { ...e, thicknessUm }
      const f = thicknessUm / e.thicknessUm
      return {
        ...e,
        thicknessUm,
        crystals: e.crystals.map(c => ({ ...c, coveragePerUm2: tidy(c.coveragePerUm2 * f) })),
        scatter: { ...e.scatter, coreUm: tidy(e.scatter.coreUm * Math.sqrt(f), 3) },
      }
    }),
  }
}
