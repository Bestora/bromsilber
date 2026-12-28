/** Big, clear changes a beginner can make with one tap. Each returns a new film. */
import { describeFilm } from '@bromsilber/engine/film/validate'
import type { Emulsion, FilmStock } from '@bromsilber/engine/types/film'
import { isReversal, starveCoupler, STARVED, THICKNESS, tidy, withAntihalation } from './film.ts'
import { boxSpeed } from './numbers.ts'
import { peakNm, sensitisation, sensitivityWord } from './spectra.ts'

export type MoveId = 'bigger' | 'finer' | 'starve' | 'halo' | 'swap' | 'infrared' | 'slow' | 'vivid' | 'expire'

export interface Move {
  id: MoveId
  /** Text key suffix; moves that switch something have one label per direction. */
  label(film: FilmStock): string
  /** Whether the move would do anything on this film. */
  possible(film: FilmStock): boolean
  apply(film: FilmStock): FilmStock
}

/** Share of a layer that crystals may fill; above this `validateFilm` warns. */
const FULL = 0.38

/**
 * Bigger crystals need more gelatin around them: a layer that would get too full is coated thicker, and so is one that a
 * single crystal no longer fits into. Real films do the same.
 */
function makeRoom(film: FilmStock): FilmStock {
  const fill = describeFilm(film).emulsions.map(e => e.volumeFraction)
  return {
    ...film,
    emulsions: film.emulsions.map((e, i) => {
      const tallest = Math.max(...e.crystals.map(c => c.diameterUm / c.aspectRatio))
      const needed = Math.max(e.thicknessUm * (fill[i] / FULL), tallest * 1.1)
      return needed > e.thicknessUm ? { ...e, thicknessUm: tidy(Math.ceil(needed * 10) / 10, 3) } : e
    }),
  }
}
const fits = (film: FilmStock) => film.emulsions.every(e => e.thicknessUm <= THICKNESS.max)

/**
 * Resize all crystals. Coverage falls with the area and each crystal covers more, so the film keeps its maximum density;
 * what changes is speed (bigger crystals catch more photons) and grain.
 */
export function scaleCrystals(film: FilmStock, factor: number): FilmStock {
  const iso = boxSpeed(film.iso * factor * factor)
  // "Silver 200" that is 400 now should say so, on the box and along the edge.
  const renumber = (text: string) => text.replace(new RegExp(`\\b${film.iso}(?!\\d)`), String(iso))
  return makeRoom({
    ...film,
    name: renumber(film.name),
    packaging: film.packaging?.edgeText ? { ...film.packaging, edgeText: renumber(film.packaging.edgeText) } : film.packaging,
    iso,
    emulsions: film.emulsions.map(e => ({
      ...e,
      image: { ...e.image, cloudUm: tidy(e.image.cloudUm * Math.sqrt(factor), 3) },
      crystals: e.crystals.map(c => ({
        ...c,
        diameterUm: tidy(c.diameterUm * factor, 3),
        coveragePerUm2: tidy(c.coveragePerUm2 / factor ** 2),
        densityPerCrystal: tidy(c.densityPerCrystal * factor ** 2),
      })),
    })),
  })
}

const CRYSTAL_RANGE = { min: 0.05, max: 6 }
const sizes = (film: FilmStock) => film.emulsions.flatMap(e => e.crystals.map(c => c.diameterUm))

/** Indices of the layers that see the longest and the shortest wavelengths. */
function redAndBlue(film: FilmStock): [number, number] | undefined {
  if (film.emulsions.length < 2) return undefined
  const byPeak = film.emulsions.map((e, i) => ({ i, nm: peakNm(e.sensitivity) })).sort((a, b) => a.nm - b.nm)
  return [byPeak[byPeak.length - 1].i, byPeak[0].i]
}

const reddest = (film: FilmStock) => redAndBlue(film)?.[0] ?? 0
export const seesInfrared = (film: FilmStock) => film.emulsions.some(e => sensitivityWord(e.sensitivity) === 'deepRed')

const mapLayer = (film: FilmStock, index: number, change: (e: Emulsion) => Emulsion): FilmStock => ({
  ...film,
  emulsions: film.emulsions.map((e, i) => (i === index ? change(e) : e)),
})

export const isStarved = (film: FilmStock) => film.emulsions.some(e => e.image.type === 'dye' && (e.image.couplerRatio ?? 0) >= STARVED - 0.5)
/**
 * Most negative films fitted to a datasheet already wait a little at the start, so a wait alone says nothing: only the tap
 * below also lets the bright parts go first.
 */
export const isSlow = (film: FilmStock) => (film.process.inductionMinutes ?? 0) > 0 && (film.process.exposureGain ?? 0) >= SLOW.gain

/** What "Slow development" does, as factors so that the same tap takes it back. */
const SLOW = { time: 2, completion: 0.4, induction: 0.2, gain: 1, inhibition: 1.5, lifetime: 1.5, reach: 2 }

/** Long, gentle development in a thin developer: a wait at the start, strong exposures first, neighbours braking each other. */
export function slowDevelopment(film: FilmStock, on: boolean): FilmStock {
  const power = on ? 1 : -1
  const times = (v: number, factor: number) => tidy(v * factor ** power)
  const { inductionMinutes: wait = 0, exposureGain: was = 0, ...process } = film.process
  const minutes = times(process.minutes, SLOW.time)
  const gain = tidy(Math.min(5, Math.max(0, was + power * SLOW.gain)))
  // A wait the film brought along grows with the time, and the tap back finds it again.
  const induction = on
    ? Math.min(0.8 * minutes, tidy(SLOW.time * wait + SLOW.induction * minutes))
    : tidy((wait - SLOW.induction * film.process.minutes) / SLOW.time)
  return {
    ...film,
    process: {
      ...process,
      minutes,
      completion: process.completion.map(k => times(k, SLOW.completion)) as FilmStock['process']['completion'],
      // Below a tenth of a second it is only rounding.
      ...(induction > 0.0015 ? { inductionMinutes: induction } : {}),
      ...(gain > 0 ? { exposureGain: gain } : {}),
    },
    interimage: {
      inhibition: film.interimage.inhibition.map(row => row.map(v => Math.min(20, times(v, SLOW.inhibition)))) as FilmStock['interimage']['inhibition'],
      lifetime: times(film.interimage.lifetime, SLOW.lifetime),
      diffusionUm: Math.min(500, times(film.interimage.diffusionUm, SLOW.reach)),
    },
  }
}

export const MOVES: Move[] = [
  {
    id: 'bigger',
    label: () => 'bigger',
    possible: film => Math.max(...sizes(film)) * 1.45 <= CRYSTAL_RANGE.max && fits(scaleCrystals(film, Math.SQRT2)),
    apply: film => scaleCrystals(film, Math.SQRT2),
  },
  {
    id: 'finer',
    label: () => 'finer',
    possible: film => Math.min(...sizes(film)) / 1.45 >= CRYSTAL_RANGE.min,
    apply: film => scaleCrystals(film, Math.SQRT1_2),
  },
  {
    id: 'starve',
    label: film => (isStarved(film) ? 'starve.off' : 'starve.on'),
    // Silver needs no coupler, and slides with scarce coupler do not clear.
    possible: film => !isReversal(film.kind) && film.emulsions.some(e => e.image.type === 'dye') && (isStarved(film) || fits(makeRoom(starveCoupler(film, STARVED)))),
    apply: film => makeRoom(starveCoupler(film, isStarved(film) ? 0 : STARVED)),
  },
  {
    id: 'halo',
    // Only remjet is called remjet: an undercoat or a dyed base is "halo protection".
    label: film => (film.halation.layer === 'none' ? 'halo.add' : film.halation.layer === 'remjet' ? 'halo.remove' : 'halo.strip'),
    possible: () => true,
    apply: film => withAntihalation(film, film.halation.layer === 'none' ? 'remjet' : 'none'),
  },
  {
    id: 'swap',
    label: () => 'swap',
    possible: film => redAndBlue(film) !== undefined && new Set(film.emulsions.map(e => e.image.name)).size > 1,
    apply: film => {
      const [r, b] = redAndBlue(film)!
      // The dye moves; how much of its coupler there is belongs to the crystals it is coated with.
      const swapped = (to: Emulsion, from: Emulsion): Emulsion => {
        const { couplerRatio: _, ...image } = from.image
        const ratio = to.image.couplerRatio
        return { ...to, image: ratio === undefined ? image : { ...image, couplerRatio: ratio } }
      }
      const [red, blue] = [film.emulsions[r], film.emulsions[b]]
      return { ...film, emulsions: film.emulsions.map((e, i) => (i === r ? swapped(red, blue) : i === b ? swapped(blue, red) : e)) }
    },
  },
  {
    id: 'infrared',
    label: film => (seesInfrared(film) ? 'infrared.off' : 'infrared.on'),
    possible: () => true,
    apply: film => {
      const index = film.emulsions.findIndex(e => sensitivityWord(e.sensitivity) === 'deepRed')
      if (index >= 0) return mapLayer(film, index, e => ({ ...e, sensitivity: sensitisation(e.image.type === 'silver' ? 'panchromatic' : 'red') }))
      return mapLayer(film, reddest(film), e => ({ ...e, sensitivity: sensitisation('deep-red') }))
    },
  },
  {
    id: 'slow',
    label: film => (isSlow(film) ? 'slow.off' : 'slow.on'),
    // Slides are timed to clear their highlights; slowing their first developer only fogs them.
    possible: film => !isReversal(film.kind),
    apply: film => slowDevelopment(film, !isSlow(film)),
  },
  {
    id: 'vivid',
    label: () => 'vivid',
    possible: film => film.emulsions.length > 1 && (film.interimage.inhibition[0][1] ?? 0) < 1.5,
    apply: film => ({
      ...film,
      interimage: {
        ...film.interimage,
        inhibition: film.interimage.inhibition.map((row, i) => row.map((v, j) => (i === j ? v : tidy(Math.min(2, v * 1.8 + 0.15), 3)))) as FilmStock['interimage']['inhibition'],
      },
    }),
  },
  {
    id: 'expire',
    label: () => 'expire',
    possible: film => film.process.fog[0] < 0.2,
    // Years in a warm drawer: more fog, less speed, weaker interimage effects.
    apply: film => ({
      ...film,
      process: { ...film.process, fog: film.process.fog.map(f => tidy(Math.min(0.3, f + 0.05), 3)) as FilmStock['process']['fog'] },
      interimage: { ...film.interimage, inhibition: film.interimage.inhibition.map(row => row.map(v => tidy(v / 3, 3))) as FilmStock['interimage']['inhibition'] },
      emulsions: film.emulsions.map((e, i) => ({
        ...e,
        crystals: e.crystals.map(c => ({ ...c, quantumEfficiency: tidy(c.quantumEfficiency * (i === film.emulsions.length - 1 ? 0.5 : 0.75), 3) })),
      })),
    }),
  },
]
