/**
 * Films that do not exist: derived from fitted ones (other treatment of the same emulsion) or designed from scratch. They show
 * what the film designer can do; every number they change is one a user can change.
 */
import { defaultHalation } from '../../packages/engine/src/optics/halation.ts'
import { balanceIlluminant } from '../../packages/engine/src/spectral/tables.ts'
import { onGrid } from '../../packages/engine/src/spectral/grid.ts'
import { energySensitivity, photonFlux, compileFilm } from '../../packages/engine/src/film/compile.ts'
import { neutralScale } from '../../packages/engine/src/film/neutral.ts'
import { fitFilm, type Datasheet, type FitOptions } from '../../packages/engine/src/film/fit.ts'
import type { Points } from '../../packages/engine/src/types/common.ts'
import type { Emulsion, FilmStock } from '../../packages/engine/src/types/film.ts'

/** Fitted films by datasheet id. */
export type Base = (id: string) => FilmStock
export type Sheet = (id: string) => Datasheet

export interface Design {
  id: string
  /** Fitted films this one is made from. */
  needs: string[]
  make(base: Base, sheet: Sheet): FilmStock
}

const lane = (stock: FilmStock, n: number): Emulsion => stock.emulsions.find(e => e.lane === n)!

/**
 * New spectral sensitivity for an emulsion, keeping the speed of its neutral scale: the quantum efficiency takes up the change
 * in the number of photons the new sensitivity collects from the balance illuminant.
 */
export function resensitise(e: Emulsion, sensitivity: Points, balanceKelvin: number): Emulsion {
  const reference = balanceIlluminant(balanceKelvin)
  const gain = photonFlux(energySensitivity(e.sensitivity), reference) / photonFlux(energySensitivity(sensitivity), reference)
  return { ...e, sensitivity, crystals: e.crystals.map(c => ({ ...c, quantumEfficiency: Number(Math.min(0.5, c.quantumEfficiency * gain).toPrecision(4)) })) }
}

function derive(stock: FilmStock, changes: Partial<FilmStock> & { id: string; name: string; description: string }, from: string, notes: string, origin: 'derived' | 'designed'): FilmStock {
  const film: FilmStock = { ...structuredClone(stock), maker: 'Bromsilber', ...changes, provenance: { datasheets: [from], origin, notes } }
  // Computed anew: the donor's halation does not fit layers that see other light.
  return { ...film, halation: defaultHalation(film, film.halation.layer) }
}

/**
 * A motion picture negative with its antihalation layer left off, developed as still film in C-41 (the CineStill recipe).
 * `push` photons less make a crystal developable: the longer effective development.
 */
function crossProcessed(stock: FilmStock, id: string, name: string, iso: number, push: number, description: string, colors: string[], longer = 1.25): FilmStock {
  const emulsions = stock.emulsions.map(e => ({ ...e, crystals: e.crystals.map(c => ({ ...c, threshold: c.threshold - push })) }))
  const completion = stock.process.completion.map(k => Number((k * longer).toPrecision(3))) as FilmStock['process']['completion']
  return derive(
    stock,
    {
      id, name, description, iso, emulsions,
      process: { ...stock.process, id: 'C-41', minutes: 3.25, celsius: 37.8, completion },
      // Nothing absorbs behind the emulsion: the light returns from the back of the base and rings every lamp in red.
      halation: defaultHalation(stock, 'none'),
      packaging: { colors, edgeText: name.toUpperCase() },
    },
    stock.id,
    'Emulsion of the motion picture film, without antihalation, in C-41: development runs further, so contrast and speed rise.',
    'derived',
  )
}

/**
 * A film you can buy: CineStill removes the remjet backing from Kodak Vision3 before it is exposed, so that still labs can
 * develop it in C-41. The emulsion is Kodak's published one; speed and balance are those of the product name; how far C-41
 * takes it (`push`, completion) is our estimate, because we know of no published curves of the result.
 */
function cineStill(stock: FilmStock, id: string, name: string, iso: number, push: number, description: string, colors: string[]): FilmStock {
  // 1.5: C-41 takes the negative a little further than ECN-2, about 15 % more contrast.
  const film = crossProcessed(stock, id, name, iso, push, description, colors, 1.5)
  const notes = `CineStill ${name.slice(10)}: ${stock.name} without remjet, in C-41. Emulsion from Kodak's datasheet; exposure index and balance as in the product name; contrast and speed in C-41 estimated; halation computed for a bare base.`
  return { ...film, maker: 'CineStill', provenance: { ...film.provenance!, notes } }
}

/** A characteristic curve from a few numbers: rises from D-min with a soft toe, slope gamma, and levels off at Dmin + range. */
function drawnCurve(dmin: number, range: number, gamma: number, speedPoint: number, from: number, to: number, toe = 0.2): Points {
  // The speed point is where the density is 0.1 above D-min.
  const start = speedPoint - toe * Math.log(Math.expm1(0.1 / (gamma * toe)))
  return Array.from({ length: 36 }, (_, i) => {
    const x = from + ((to - from) * i) / 35
    const straight = gamma * toe * Math.log1p(Math.exp((x - start) / toe))
    return [x, dmin + range * Math.tanh(straight / range)]
  })
}

interface Invention {
  id: string
  name: string
  description: string
  iso: number
  gamma: number
  dmin: number
  range: number
  stopsAbove: number
  rms: number
  sensitivity: Points
  antihalation: string
  base: 'acetate' | 'pet'
  filmClass?: FitOptions['filmClass']
  colors: string[]
}

/** A black-and-white film from a wish list: draw its datasheet and let the fit build the emulsion. */
function invent(v: Invention): FilmStock {
  const speedPoint = Math.log10(0.8 / v.iso)
  const sheet: Datasheet = {
    id: v.id, name: v.name, manufacturer: 'Bromsilber', kind: 'bw-negative', process: 'BW', iso: v.iso, balanceKelvin: 5500, densitometry: 'visual',
    curves: { visual: drawnCurve(v.dmin, v.range, v.gamma, speedPoint, speedPoint - 0.6, speedPoint + v.stopsAbove * 0.3) },
    curvesNote: 'designed, D-76 8 min 20 C',
    spectralSensitivity: { pan: v.sensitivity },
    granularity: { rms: v.rms },
    physical: { baseMaterial: v.base, antihalation: v.antihalation },
    character: v.description,
  }
  const stock = fitFilm(sheet, { filmClass: v.filmClass, packaging: { colors: v.colors, edgeText: v.name.toUpperCase() } })
  return { ...stock, provenance: { origin: 'designed', notes: 'Invented: the emulsion was solved for a drawn characteristic curve and granularity.' } }
}

export const DESIGNS: Design[] = [
  {
    id: 'cinestill-800t',
    needs: ['kodak-vision3-500t-5219'],
    make: base => cineStill(base('kodak-vision3-500t-5219'), 'cinestill-800t', 'CineStill 800T', 800, 0.5,
      'Cinema film for night streets: tungsten balance, cool shadows under mixed light, and a red-orange glow around bright lamps and neon signs.', ['#14161c', '#d5232a', '#f1ede4']),
  },
  {
    id: 'cinestill-50d',
    needs: ['kodak-vision3-50d-5203'],
    make: base => cineStill(base('kodak-vision3-50d-5203'), 'cinestill-50d', 'CineStill 50D', 50, 0,
      'Very fine daylight cinema film in C-41: clean colour, smooth skin, and warm red fringes where the sun glances off metal and water.', ['#ece6d8', '#e07a1f', '#1d1d1f']),
  },
  {
    id: 'nachtschicht-800t',
    needs: ['kodak-vision3-500t-5219'],
    make: base => crossProcessed(base('kodak-vision3-500t-5219'), 'nachtschicht-800t', 'Nachtschicht 800T', 800, 1.2,
      'Tungsten motion picture negative without antihalation, in C-41. Lamps and neon glow with red halos.', ['#141a33', '#e23b2e', '#e8e2d4']),
  },
  {
    id: 'mittagsglut-50d',
    needs: ['kodak-vision3-50d-5203'],
    make: base => crossProcessed(base('kodak-vision3-50d-5203'), 'mittagsglut-50d', 'Mittagsglut 50D', 50, 0,
      'Very fine daylight motion picture negative without antihalation, in C-41. Hard noon light with warm fringes.', ['#f08a24', '#2a1c14']),
  },
  {
    // Blue is recorded by the cyan layer and red by the yellow one.
    id: 'wechselbalg-200',
    needs: ['kodak-gold-200'],
    make: base => {
      const stock = base('kodak-gold-200')
      const swapped = stock.emulsions.map(e => e.lane === 1 ? e : resensitise(e, lane(stock, 2 - e.lane).sensitivity, stock.balanceKelvin))
      return derive(stock, {
        id: 'wechselbalg-200', name: 'Wechselbalg 200', emulsions: swapped,
        description: 'The red and blue records have traded places: skin turns blue, the sky turns amber.',
        packaging: { colors: ['#2457a6', '#e8892f'], edgeText: 'WECHSELBALG 200' },
      }, 'kodak-gold-200', 'Sensitivities of the red and blue layers exchanged; efficiencies adjusted so that greys stay grey.', 'designed')
    },
  },
  {
    // Foliage exposes the red and the blue record, so it prints purple; blue sky lands in green; red stays red.
    id: 'fliederwald-400',
    needs: ['kodak-ultramax-400'],
    make: base => {
      const stock = base('kodak-ultramax-400')
      const sensitised: Record<number, Points> = {
        0: [[500, -0.5], [530, -0.15], [560, -0.05], [600, 0], [640, 0], [670, -0.25], [690, -1.2], [700, -2.5]],
        1: [[380, -0.2], [420, 0], [460, 0], [480, -0.4], [500, -1.6], [520, -3]],
        2: [[480, -2.5], [500, -0.6], [530, 0], [560, -0.1], [580, -0.8], [600, -2.5]],
      }
      return derive(stock, {
        id: 'fliederwald-400', name: 'Fliederwald 400', emulsions: stock.emulsions.map(e => resensitise(e, sensitised[e.lane], stock.balanceKelvin)),
        description: 'Green leaves turn lilac and purple, blue skies turn green, reds stay red.',
        packaging: { colors: ['#6b3a8e', '#3f9b7c'], edgeText: 'FLIEDERWALD 400' },
      }, 'kodak-ultramax-400', 'Every layer sensitised to another part of the spectrum.', 'designed')
    },
  },
  {
    // Two records, as in the early two-colour processes: red light removes cyan dye, green and blue light remove the orange-red one.
    id: 'zweiklang-100',
    needs: ['fuji-provia-100f'],
    make: base => {
      const stock = base('fuji-provia-100f')
      const red = lane(stock, 0), green = lane(stock, 1), blue = lane(stock, 2)
      // How much yellow goes with magenta in a neutral grey of the donor film, at mid exposure.
      const scale = neutralScale(compileFilm(stock, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 0.01 }))
      const share = scale.amount[2][128] / scale.amount[1][128]
      const magenta = onGrid(green.image.density), yellow = onGrid(blue.image.density)
      const mixed = magenta.map((d, i) => d + share * yellow[i])
      const peak = Math.max(...mixed)
      const nm = green.image.density.map(p => p[0])
      const orange: Emulsion = {
        ...resensitise(green, [[380, -0.3], [420, 0], [500, 0], [560, -0.05], [580, -0.5], [600, -1.8], [620, -3]], stock.balanceKelvin),
        label: 'Blue and green sensitive',
        image: { ...green.image, name: 'orange-red dye', density: nm.map((n, i) => [n, Number((mixed[i * 2] / peak).toPrecision(4))]) },
      }
      orange.crystals = orange.crystals.map(c => ({ ...c, densityPerCrystal: Number((c.densityPerCrystal * peak).toPrecision(4)) }))
      const off = [0, 0, 0, 0]
      const inhibition = stock.interimage.inhibition.map((row, i) => i < 2 ? row.map((v, j) => (j < 2 ? v : 0)) : off) as FilmStock['interimage']['inhibition']
      return derive(stock, {
        id: 'zweiklang-100', name: 'Zweiklang 100', emulsions: [orange, red], interimage: { ...stock.interimage, inhibition },
        description: 'Two-colour slide film: everything is a mix of orange-red and cyan, like the first colour motion pictures.',
        packaging: { colors: ['#d24a2c', '#1f8f94'], edgeText: 'ZWEIKLANG 100' },
      }, 'fuji-provia-100f', 'Two layers: cyan from red light, magenta plus yellow as one dye from blue and green light.', 'designed')
    },
  },
  {
    id: 'korngewitter-6400',
    needs: [],
    make: () => invent({
      id: 'korngewitter-6400', name: 'Korngewitter 6400', iso: 6400, gamma: 0.65, dmin: 0.35, range: 1.9, stopsAbove: 9, rms: 45,
      description: 'Huge crystals for very little light: grain you can count.', antihalation: 'dyed-base', base: 'acetate', colors: ['#111111', '#f2d13d'],
      sensitivity: [[380, -0.1], [420, 0], [500, -0.2], [560, -0.05], [640, -0.05], [660, -0.5], [690, -2]],
      filmClass: { efficiency: 0.12, sigma: [0.25, 0.42, 0.6] },
    }),
  },
  {
    id: 'aktenzeichen-3',
    needs: [],
    make: () => invent({
      id: 'aktenzeichen-3', name: 'Aktenzeichen 3', iso: 3, gamma: 1.9, dmin: 0.05, range: 2.4, stopsAbove: 6, rms: 6,
      description: 'Document film: practically grain-free, very sharp, black and white with little in between.', antihalation: 'undercoat', base: 'pet', colors: ['#f4f1e8', '#1d2a44'],
      sensitivity: [[380, -0.1], [420, 0], [500, -0.3], [550, -0.15], [600, -0.5], [620, -1.5], [640, -3]],
      filmClass: { habit: 'cubic', efficiency: 0.1, threshold: 5, sigma: [0.08, 0.18, 0.35], interimage: 0.15 },
    }),
  },
  {
    // Blind to blue, orange-red sensitive: the sky turns dark and skin pale. No antihalation: highlights glow. The bright
    // foliage of real infrared film cannot be had, a camera file says nothing about infrared reflectance.
    id: 'schwarzhimmel-200',
    needs: [],
    make: () => invent({
      id: 'schwarzhimmel-200', name: 'Schwarzhimmel 200', iso: 200, gamma: 0.8, dmin: 0.25, range: 2, stopsAbove: 10, rms: 14,
      description: 'Infrared mood: dark skies, pale skin and a glow around bright things. Leaves stay dark, camera files hold no infrared.',
      antihalation: 'none', base: 'pet', colors: ['#7d1022', '#f3eeee'],
      sensitivity: [[540, -3], [560, -1], [580, -0.2], [600, 0], [640, -0.3], [670, -1.5], [700, -3]],
    }),
  },
]
