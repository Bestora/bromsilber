/** The greys of slide film are not corrected by anyone, so the colours of the light table have to be right. */
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compileFilm } from '../src/film/compile.ts'
import { readDensity, spectralDensity } from '../src/film/density.ts'
import type { Datasheet } from '../src/film/fit.ts'
import { film } from '../src/film/library.ts'
import { developEven } from '../src/film/neutral.ts'
import { integrate, onGrid } from '../src/spectral/grid.ts'
import { illuminant, observer } from '../src/spectral/tables.ts'
import type { Points } from '../src/types/common.ts'

const table = illuminant('D50')
const seen = (density: ArrayLike<number>) =>
  [observer.x, observer.y, observer.z].map(o => integrate(table, o, Float64Array.from(density, d => 10 ** -d)))

/** CIELAB of a spectral density on a light table of 5000 K, relative to what is white there. */
function lab(density: ArrayLike<number>, white: ArrayLike<number>): [number, number, number] {
  const clear = seen(white)
  const [x, y, z] = seen(density).map((v, k) => {
    const t = v / clear[k]!
    return t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116
  }) as [number, number, number]
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/** Mid grey of a slide film on the light table, its clear parts being white, and its densities as the data sheets give them. */
function midGrey(id: string) {
  const compiled = compileFilm(film(id), { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 0.01 })
  const H = compiled.midExposure
  const density = spectralDensity(compiled, developEven(compiled, [H, H, H, 0]).amount)
  return { lab: lab(density, spectralDensity(compiled, [0, 0, 0, 0])), statusA: readDensity(density, 'status-A') }
}

describe('slides on the light table', () => {
  it('shows the neutral grey that the makers print as neutral', () => {
    // The sheets of Kodak and Agfa show which dyes add up to a "visual neutral" of density 1.0, seen at 5000 K.
    const folder = new URL('../../../data/datasheets/', import.meta.url)
    const sheets = readdirSync(folder).filter(name => name.endsWith('.json')).map(name => JSON.parse(readFileSync(new URL(name, folder), 'utf8')) as Datasheet)
    const printed = sheets.filter(s => s.kind === 'color-reversal' && s.process !== 'instant' && s.dyeDensity?.midscale)
    expect(printed.length).toBeGreaterThan(20)
    for (const { id, dyeDensity } of printed) {
      const [L, a, b] = lab(onGrid(dyeDensity!.midscale as Points), new Float64Array(71))
      expect(Math.abs(L - 37.8), `${id}: density 1.0`).toBeLessThan(1.5)
      expect(Math.max(Math.abs(a), Math.abs(b)), `${id}: a ${a.toFixed(1)}, b ${b.toFixed(1)}`).toBeLessThan(3.5)
    }
  })

  it('leaves slide film the cool grey of its published curves', () => {
    // Status A at mid grey, read off the characteristic curves of the sheets. The dyes would look neutral at 1.14, 1.17, 1.22 and 1.09, 1.15, 1.22.
    for (const [id, sheet, blue] of [['fuji-velvia-50', [1.21, 1.14, 1.14], -5], ['kodak-ektachrome-e100g', [1.15, 1.14, 1.05], -9.5]] as const) {
      const grey = midGrey(id)
      grey.statusA.forEach((d, k) => expect(d, `${id}, channel ${k}`).toBeCloseTo(sheet[k]!, 1))
      expect(Math.abs(grey.lab[2] - blue), `${id}: b ${grey.lab[2].toFixed(1)}`).toBeLessThan(2)
    }
  })
})
