/** The films the finder chooses from, and where they stand among each other (data/looks.json, measured by tools/looks/build.ts). */
import type { FilmStock } from '@bromsilber/engine/types/film'
import { mainFormat } from '@bromsilber/engine/types/recipe'
import measured from '../../../../../data/looks.json'
import { CLASSICS, familyOf, isInfrared } from '../film/traits.ts'
import type { Contender } from './duel.ts'

export type Group = 'colour' | 'bw'
export const groupOf = (film: FilmStock): Group => (film.kind.startsWith('bw') ? 'bw' : 'colour')

/** What the test begins with when no film of that kind is loaded: the films most people have seen pictures of. */
export const STARTS: Record<Group, string> = { colour: 'kodak-portra-400', bw: 'kodak-tri-x-400' }

const PATCHES = 24
/** Grain twice as coarse is a difference about as clear as this many units of colour. */
const GRAIN = 3
/** The red glow of a film without halation protection, as far as a photo has lamps in it. */
const GLOW = 12

/** A colour that takes up nothing of the photo still counts a little: a red coat in the snow is small and matters. */
const REST = 0.05
const EQUAL = new Float64Array(PATCHES).fill(1 / PATCHES)

/** CIELAB (D65) of 8 bit sRGB. */
function labOf(r: number, g: number, b: number): [number, number, number] {
  const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  const [R, G, B] = [linear(r), linear(g), linear(b)]
  const x = f((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047), y = f(0.2126729 * R + 0.7151522 * G + 0.072175 * B)
  return [116 * y - 16, 500 * (x - y), 200 * (y - f((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883))]
}

/**
 * How much of a photo looks like each patch of the chart: every pixel (RGBA) of the photo on a film counts for the patch that is most like
 * it on the same film. With these shares as weights, the chart tells how different any two films look on this photo: compared with real
 * pictures of a night, a garden and a still life on 36 films, the order of all pairs is right to 0.96 to 0.99 (rank correlation), and with
 * equal weights to 0.78 to 0.92.
 */
export function shares(pixels: ArrayLike<number>, filmId: string): Float64Array {
  const numbers = (measured.films as Record<string, number[]>)[filmId]
  if (!numbers || pixels.length < 4) return EQUAL
  const count = new Float64Array(PATCHES)
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const [L, a, b] = labOf(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!)
    let nearest = 0, least = Infinity
    for (let p = 0; p < PATCHES; p++) {
      const off = (L - numbers[p * 3]!) ** 2 + (a - numbers[p * 3 + 1]!) ** 2 + (b - numbers[p * 3 + 2]!) ** 2
      if (off < least) [nearest, least] = [p, off]
    }
    count[nearest]!++
  }
  const all = Math.floor(pixels.length / 4)
  return count.map(n => (1 - REST) * (n / all) + REST / PATCHES)
}

/** A point whose distance from another one is the mean colour difference between two pictures; `weight`: see `shares`. */
export function place(numbers: readonly number[], weight: ArrayLike<number> = EQUAL): Float64Array {
  const lab = numbers.slice(0, PATCHES * 3).map((v, i) => v * Math.sqrt(weight[Math.floor(i / 3)]!))
  const [grain, glow] = numbers.slice(PATCHES * 3) as [number, number]
  return Float64Array.from([...lab, GRAIN * Math.log2(Math.max(2, grain / 10)), (GLOW * glow) / 100])
}

/** How much rather people have a film they have heard of, when two look alike. */
const KNOWN = 4

/**
 * Real films only: whoever looks for a film wants one that exists. Colour film for infrared stays out as well, since nobody looks for
 * red trees by comparing, and so do the negatives of instant film, which come out of the same box as the print. Pictures on Super 8 are
 * above all blurred: whoever turns them down says nothing about the colours of the film.
 */
export function contenders(films: readonly FilmStock[], group: Group, isOwn: (id: string) => boolean, weight?: ArrayLike<number>): Contender[] {
  const looks = measured.films as Record<string, number[]>
  return films.flatMap(film => {
    const look = looks[film.id]
    if (!look || groupOf(film) !== group || familyOf(film, isOwn(film.id)) === 'special') return []
    if ((group === 'colour' && isInfrared(film)) || film.id.endsWith('-negative') || mainFormat(film) === 'super-8') return []
    return { id: film.id, look: place(look, weight), prior: CLASSICS.includes(film.id) ? KNOWN : 1 }
  })
}
