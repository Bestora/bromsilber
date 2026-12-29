import { describe, expect, it } from 'vitest'
import looks from '../../../../../data/looks.json'
import { builtInFilms } from '../../stores/data.ts'
import { arrange, pixelsFor } from './arrange.ts'
import { contenders, GLANCE_FILM, groupOf, place, shares } from './looks.ts'

describe('films to choose from', () => {
  it('knows the look of every film that ships', () => {
    // If this fails after films were added or fitted again: node tools/looks/build.ts
    expect(Object.keys(looks.films).sort()).toEqual(builtInFilms.map(f => f.id).sort())
    for (const numbers of Object.values(looks.films)) expect(numbers).toHaveLength(24 * 3 + 2)
  })

  it('takes real films of one kind, without the invented ones and the exotic ones', () => {
    const colour = contenders(builtInFilms, 'colour', () => false).map(c => c.id)
    const bw = contenders(builtInFilms, 'bw', () => false).map(c => c.id)
    expect(colour).toContain(GLANCE_FILM)
    expect(bw).toContain('kodak-tri-x-400')
    expect(colour.length).toBeGreaterThan(120)
    expect(bw.length).toBeGreaterThan(50)
    expect(colour.filter(id => bw.includes(id))).toEqual([])
    for (const id of ['zweiklang-100', 'kodak-aerochrome-iii-infrared-film-1443', 'kodak-ektachrome-64t-7280']) expect(colour).not.toContain(id)
    expect(bw).not.toContain('polaroid-55-negative')
    expect(bw).toContain('kodak-high-speed-infrared')
    expect(groupOf(builtInFilms.find(f => f.id === 'kodak-bw400cn')!)).toBe('bw')
  })

  it('leaves out films nobody has measured, such as own ones', () => {
    const own = { ...builtInFilms[0]!, id: 'my-film' }
    expect(contenders([own], groupOf(own), () => true)).toEqual([])
  })

  it('tells what makes a film from what does not: how bright the picture is, its grain, and the glow around lamps', () => {
    const numbers = [...Array.from({ length: 72 }, () => 50), 60, 0]
    const at = (grain: number, glow: number) => place([...numbers.slice(0, 72), grain, glow])
    const far = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(...Array.from(a, (v, i) => v - b[i]!))
    expect(far(at(60, 0).feel!, at(120, 0).feel!)).toBeCloseTo(3)
    expect(far(at(60, 0).feel!, at(60, 40).feel!)).toBeCloseTo(4.8)
    expect(far(at(60, 0).look, at(120, 40).look)).toBe(0)
    // The same picture, only brighter: anybody can have that from any film.
    const brighter = place(numbers.map((v, i) => (i < 72 && i % 3 === 0 ? v + 10 : v)))
    expect(far(at(60, 0).look, brighter.look)).toBeCloseTo(0)
    expect(far(at(60, 0).feel!, brighter.feel!)).toBeCloseTo(10)
    // More contrast, or another colour: ten units on every patch are ten units apart.
    const harder = place(numbers.map((v, i) => (i < 72 && i % 3 === 0 ? v + (i % 2 ? 10 : -10) : v)))
    expect(far(at(60, 0).look, harder.look)).toBeCloseTo(10)
    const warmer = place(numbers.map((v, i) => (i < 72 && i % 3 === 2 ? v + 10 : v)))
    expect(far(at(60, 0).look, warmer.look)).toBeCloseTo(10)
  })
})

describe('what the photo is made of', () => {
  const pixels = (...colours: [number, number, number][]) => Uint8ClampedArray.from(colours.flatMap(c => [...c, 255]))
  const black: [number, number, number] = [12, 12, 12], white: [number, number, number] = [245, 245, 245], red: [number, number, number] = [180, 40, 45]

  it('counts every pixel for the patch it is most like', () => {
    const weight = shares(pixels(black, black, black, white), 'kodak-portra-400')
    expect(weight.reduce((a, b) => a + b, 0)).toBeCloseTo(1)
    // The patches of the chart: 19 is white, 24 black, 15 red.
    expect(weight[23]).toBeGreaterThan(0.7)
    expect(weight[18]).toBeGreaterThan(0.2)
    expect(weight[14]).toBeLessThan(0.01)
    expect(shares(pixels(red), 'kodak-portra-400')[14]).toBeGreaterThan(0.9)
  })

  it('treats all colours alike when there is nothing to go by', () => {
    for (const weight of [shares(pixels(), 'kodak-portra-400'), shares(pixels(red), 'my-film')]) for (const w of weight) expect(w).toBeCloseTo(1 / 24)
  })

  it('finds films alike that differ only in colours the photo does not have', () => {
    const at = (id: string, weight?: Float64Array) => contenders(builtInFilms, 'colour', () => false, weight).find(c => c.id === id)!.look
    const far = (a: string, b: string, weight?: Float64Array) => { const [p, q] = [at(a, weight), at(b, weight)]; let sum = 0; for (let i = 0; i < p.length; i++) sum += (p[i]! - q[i]!) ** 2; return Math.sqrt(sum) }
    // Ultra Color is Portra with louder colours: at night on an empty street that is nothing, in front of a blue wall it is a lot.
    const night = shares(pixels(black, black, black, black, [60, 60, 60]), 'kodak-portra-400'), wall = shares(pixels([44, 62, 155]), 'kodak-portra-400')
    const usual = far('kodak-portra-400', 'kodak-ultra-color-400uc')
    expect(far('kodak-portra-400', 'kodak-ultra-color-400uc', night)).toBeLessThan(0.5 * usual)
    expect(far('kodak-portra-400', 'kodak-ultra-color-400uc', wall)).toBeGreaterThan(1.2 * usual)
  })
})

describe('two pictures in one window', () => {
  it('puts them side by side or one above the other, whichever makes them larger', () => {
    expect(arrange(1400, 700, 1.5)).toMatchObject({ stacked: false, width: 692, label: 36 })
    expect(arrange(366, 640, 1.5)).toMatchObject({ stacked: true, width: 366, height: 244 })
    // Too narrow for the question and what to look for on one line.
    expect(arrange(366, 640, 2 / 3)).toMatchObject({ stacked: false, width: 175, label: 56 })
    expect(arrange(0, 0, 1.5)).toMatchObject({ width: 0, height: 0 })
  })

  it('always leaves room for the words', () => {
    for (const [w, h] of [[1400, 700], [366, 640], [800, 360], [320, 420]] as const) for (const aspect of [0.67, 1, 1.5]) {
      const { stacked, width, height, label } = arrange(w, h, aspect)
      expect(stacked ? width : 2 * width + 16).toBeLessThanOrEqual(w)
      expect(stacked ? 2 * (height + label) + 16 : height + label).toBeLessThanOrEqual(h)
    }
  })

  it('renders in steps, sharp and not too large', () => {
    const at = (width: number, density: number) => pixelsFor({ width, height: width / 1.5 }, density)
    expect(at(692, 1)).toEqual({ width: 704, height: 469 })
    expect(at(690, 1)).toEqual(at(692, 1))
    expect(at(692, 2)).toEqual({ width: 1024, height: 683 })
    expect(at(0, 2)).toEqual({ width: 0, height: 0 })
  })
})
