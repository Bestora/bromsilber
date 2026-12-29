/** Says in a word or two what sets one picture apart from another: whoever knows where to look sees it. Measured on the two pictures themselves. */
import { labOf } from './lab.ts'

export type Trait = 'brighter' | 'darker' | 'harder' | 'softer' | 'richer' | 'paler' | 'warmer' | 'cooler' | 'pinker' | 'greener'

/** Averages over a picture, in CIELAB. */
export interface Impression {
  light: number
  /** How far light and dark lie apart: the spread of the lightness. */
  contrast: number
  colour: number
  /** From blue to yellow. */
  warmth: number
  /** From green to magenta. */
  tint: number
}

/** `pixels`: 8 bit RGBA. */
export function impression(pixels: ArrayLike<number>): Impression {
  const n = Math.max(1, Math.floor(pixels.length / 4))
  let light = 0, squares = 0, colour = 0, warmth = 0, tint = 0
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const [L, a, b] = labOf(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!)
    light += L
    squares += L * L
    colour += Math.hypot(a, b)
    warmth += b
    tint += a
  }
  return { light: light / n, contrast: Math.sqrt(Math.max(0, squares / n - (light / n) ** 2)), colour: colour / n, warmth: warmth / n, tint: tint / n }
}

/** Per quality: how much of it anybody notices, and the words for more and for less. */
const QUALITIES: { of: keyof Impression; noticed: number; more: Trait; less: Trait }[] = [
  { of: 'light', noticed: 3, more: 'brighter', less: 'darker' },
  { of: 'contrast', noticed: 2, more: 'harder', less: 'softer' },
  { of: 'colour', noticed: 3, more: 'richer', less: 'paler' },
  { of: 'warmth', noticed: 3, more: 'warmer', less: 'cooler' },
  { of: 'tint', noticed: 2.5, more: 'pinker', less: 'greener' },
]

/**
 * What the first picture is beside the second: the clearest difference first, two at most. How bright they are comes last, because everybody sees it
 * and can set it for every film. The second picture is the opposite of the first.
 */
export function difference(first: Impression, second: Impression): Trait[] {
  const all = QUALITIES
    .map(({ of, noticed, more, less }) => ({ of, strength: Math.abs(first[of] - second[of]) / noticed, trait: first[of] > second[of] ? more : less }))
    .sort((a, b) => b.strength - a.strength)
  const words = [
    ...all.filter(({ of }) => of !== 'light').filter(({ strength }, i) => strength >= (i ? 1 : 0.7)),
    ...all.filter(({ of, strength }) => of === 'light' && strength >= 1),
  ]
  // Nothing anybody would notice: then at least where to look.
  if (!words.length && all[0]!.strength >= 0.5) words.push(all[0]!)
  return words.slice(0, 2).map(({ trait }) => trait)
}

const PAIRS: [Trait, Trait][] = [['brighter', 'darker'], ['harder', 'softer'], ['richer', 'paler'], ['warmer', 'cooler'], ['pinker', 'greener']]
export const opposite = (trait: Trait): Trait => {
  const [more, less] = PAIRS.find(pair => pair.includes(trait))!
  return trait === more ? less : more
}
