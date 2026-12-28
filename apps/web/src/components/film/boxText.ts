/** What is printed on the front of the box and how large, in box units (100 wide, 140 high). */
import type { FilmStock } from '@bromsilber/engine/types/film'
import { mainFormat, type FilmFormat } from '@bromsilber/engine/types/recipe'

export interface BoxText {
  maker: string
  makerStretch: number
  /** Process code as the lab knows it ("C-41"); black and white has none. */
  code: string
  /** Size of the film as it stands on real boxes and cans: "135", "120", "4×5". */
  size: string
  isoSize: number
  isoBaseline: number
  /** Speed alone on a small box. */
  iconSize: number
  /** Name without the maker, on one or two lines. */
  lines: string[]
  nameSize: number
}

const SIZES: Record<FilmFormat, string> = {
  '35mm': '135', 'half-frame': '135', '110': '110', '645': '120', '6x6': '120', '6x7': '120', '6x9': '120', '4x5': '4×5', '8x10': '8×10',
  'super-35': '35 mm', 'super-16': '16 mm', 'super-8': 'Super 8', 'instax-mini': 'mini', polaroid: '600', 'pack-film': '3¼×4¼',
}

/** Advance widths as a share of the font size, measured for Archivo: expanded heavy digits and normal bold text. */
const DIGIT = 0.76
const LETTER = 0.6
const WIDTH = 87

/** A name as people say it: without the product code in brackets ("Astia 100F (RAP100F)"). */
export const plainName = (name: string): string => name.replace(/\s*\([^)]*\)/g, '').trim() || name

/** "Kodak Portra 400" by "Kodak" is "Portra 400" on a box that already says Kodak. */
export function shortName(full: string, maker?: string): string {
  const name = plainName(full)
  if (!maker) return name
  const brand = maker.split(/\s+/)[0]!.toLowerCase().replace('fujifilm', 'fuji')
  const words = name.split(/\s+/)
  const first = words[0]!.toLowerCase().replace('fujifilm', 'fuji')
  return words.length > 1 && first === brand ? words.slice(1).join(' ') : name
}

/** Greedy wrap into at most two lines of about `perLine` characters; the second line takes the rest. */
export function wrap(name: string, perLine: number): string[] {
  const words = name.split(/\s+/).filter(Boolean)
  if (name.length <= perLine || words.length < 2) return [words.join(' ')]
  // The break that makes the longer of the two lines as short as possible.
  let best: string[] = [words.join(' ')]
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')]
    if (longest(lines) < longest(best)) best = lines
  }
  return best
}

const longest = (lines: string[]): number => Math.max(...lines.map(l => l.length))

export function boxText(film: FilmStock): BoxText {
  const digits = String(film.iso).length
  const isoSize = Math.min(46, WIDTH / (digits * DIGIT))
  // "Ilford (HARMAN technology)" is "Ilford" on the box.
  const maker = (film.maker ?? '').replace(/\s*\([^)]*\)/g, '')
  const lines = wrap(shortName(film.name, film.maker), 12)
  return {
    maker,
    makerStretch: maker.length > 13 ? 70 : 100,
    // edge print is in capitals: "instant" too
    code: film.process.id === 'BW' ? '' : film.process.id.toUpperCase(),
    size: SIZES[mainFormat(film)],
    isoSize: round(isoSize),
    isoBaseline: round(19 + isoSize * 0.72),
    iconSize: round(Math.min(52, 90 / (digits * DIGIT))),
    lines,
    nameSize: round(Math.max(6, Math.min(12.5, WIDTH / (longest(lines) * LETTER)))),
  }
}

const round = (v: number): number => Math.round(v * 10) / 10
