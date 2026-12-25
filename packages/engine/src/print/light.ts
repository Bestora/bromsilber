/** The enlarger: lamp, subtractive dichroic head and the grade settings for variable-contrast paper. */
import { GRID } from '../spectral/grid.ts'
import { filter, lightSource } from '../spectral/library.ts'
import type { Vec3 } from '../types/common.ts'

/**
 * Tungsten halogen lamp at 3200 K behind the KG3 heat filter and the ultraviolet filter (Wratten 2B) of a printing head:
 * papers and print films see the near ultraviolet, which would print what the eye cannot see in the negative.
 * Its brightness is arbitrary: print time absorbs it.
 */
export const enlargerLamp: Float64Array = lightSource('halogen_3200k').map((v, i) => v * filter('heat_kg3_2mm')[i] * filter('wratten_2b')[i])

/** Fully inserted dichroic filters, cyan, magenta, yellow, with the mean transmittance of their blocking band. */
const DICHROICS = ['dichroic_cyan_full', 'dichroic_magenta_full', 'dichroic_yellow_full'].map(id => {
  const full = filter(id)
  const blocked = full.filter(t => t < 0.05)
  return { full, block: blocked.reduce((s, t) => s + t, 0) / blocked.length }
})

/** Highest usable dial value in CC units: beyond it the filter is fully in the beam (density 2.4). */
export const MAX_CC = 230

/**
 * Transmittance of the colour head on GRID. CC / 100 is the density in the blocked band; the head gets it by pushing a
 * full filter partly into the beam, so a share f of the light passes through the filter and the rest goes past it.
 */
export function colourHead(cmy: ArrayLike<number>): Float64Array {
  const out = new Float64Array(GRID.length).fill(1)
  DICHROICS.forEach(({ full, block }, k) => {
    const cc = Math.min(MAX_CC, Math.max(0, cmy[k]))
    const f = (1 - 10 ** (-cc / 100)) / (1 - block)
    for (let i = 0; i < out.length; i++) out[i] *= 1 - f + f * full[i]
  })
  return out
}

/**
 * Head settings for Multigrade paper as [grade, magenta, yellow] in Kodak CC units (Ilford, "Contrast control for
 * Ilford Multigrade papers", 2001). Grade -1 is "00". Ilford gives no Kodak value for grade 5: full magenta is used.
 */
const GRADES: [number, number, number][] = [[-1, 0, 162], [0, 0, 90], [1, 10, 68], [2, 32, 41], [3, 56, 23], [4, 102, 6], [5, 200, 0]]

/** Cyan, magenta, yellow for a grade between -1 (00) and 5; half grades are interpolated. */
export function gradeFilters(grade: number): Vec3 {
  const g = Math.min(5, Math.max(-1, grade))
  const i = Math.max(1, GRADES.findIndex(([n]) => n >= g))
  const [a, ma, ya] = GRADES[i - 1]
  const [b, mb, yb] = GRADES[i]
  const t = (g - a) / (b - a)
  return [0, ma + t * (mb - ma), ya + t * (yb - ya)]
}
