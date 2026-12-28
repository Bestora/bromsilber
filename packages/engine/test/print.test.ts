import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { NeutralScale, Region } from '../src/contracts.ts'
import { compileFilm } from '../src/film/compile.ts'
import { readDensity, spectralDensity } from '../src/film/density.ts'
import { neutralScale } from '../src/film/neutral.ts'
import { lerpPoints } from '../src/math/interp.ts'
import { solve } from '../src/math/linalg.ts'
import { hash, unit } from '../src/math/rng.ts'
import { balancePrint, midGreyAmounts, negativeTransmittance } from '../src/print/balance.ts'
import { compilePrint, type CompiledPrint } from '../src/print/compile.ts'
import { colourHead, enlargerLamp, gradeFilters } from '../src/print/light.ts'
import { develop, exposeThrough, paperModel, viewPaper } from '../src/print/model.ts'
import { film as stock } from '../src/film/library.ts'
import { usualPaper } from '../src/print/pairing.ts'
import { paper, papers } from '../src/print/papers.ts'
import { enlargeReference, localStops } from '../src/stages/enlarge.reference.ts'
import { EnlargeStage } from '../src/stages/enlarge.ts'
import { sampleBlackAndWhite, sampleNegative, sampleReversal } from '../src/testing/sample-films.ts'
import { maxDiff, testGpu } from '../src/testing/index.ts'
import type { Points } from '../src/types/common.ts'
import type { FilmStock } from '../src/types/film.ts'
import type { PrintSettings } from '../src/types/recipe.ts'

const development = { pushStops: 0, celsiusOffset: 0, agitation: 'normal' as const }
const compiled = (stock: FilmStock) => {
  const film = compileFilm(stock, { development, shutterS: 0.01 })
  return { film, neutral: neutralScale(film) }
}
const negative = compiled(sampleNegative)
const bw = compiled(sampleBlackAndWhite)
const settings = (paperId: string, change: Partial<PrintSettings> = {}): PrintSettings => ({ mode: 'print', paperId, exposure: 0, filters: [0, 0, 0], ...change })
const patch: Region = { frameWidth: 1, frameHeight: 1, x: 0, y: 0, scale: 1, umPerPixel: 10 }

const datasheet = (id: string) => JSON.parse(readFileSync(new URL(`../../../data/datasheets/${id}.json`, import.meta.url), 'utf8'))

/** CIE L*, a*, b* of XYZ relative to the D50 white. */
function lab([X, Y, Z]: ArrayLike<number> & Iterable<number>): [number, number, number] {
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  const [x, y, z] = [f(X / 0.9642), f(Y), f(Z / 0.8249)]
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
const chroma = (v: [number, number, number]) => Math.hypot(v[1], v[2])

/** L*a*b* of the print of an even patch with these film lane amounts (the stage's reference, one pixel). */
const printed = (p: CompiledPrint, amounts: number[]) => lab(enlargeReference([...amounts, 0, 0, 0, 0].slice(0, 4), 1, 1, patch, p))

/** Film amounts for a neutral exposure `stops` away from mid grey. */
function grey(film: { film: typeof negative.film; neutral: NeutralScale }, stops: number): number[] {
  const at = Math.log10(film.film.midExposure) + stops * Math.log10(2)
  return film.neutral.amount.map(q => lerpPoints(Array.from(film.neutral.logH, (h, i) => [h, q[i]] as [number, number]), at))
}

describe('paper stocks', () => {
  it('are well formed: rising or falling curves, dyes with peak 1', () => {
    expect(papers.length).toBeGreaterThan(15)
    for (const p of papers) {
      expect(p.schema).toBe('paper/1')
      expect([1, 3]).toContain(p.emulsions.length)
      const { negativeWorking } = paperModel(p)
      for (const e of p.emulsions) {
        e.curve.slice(1).forEach(([x, y], i) => {
          expect(x).toBeGreaterThan(e.curve[i][0])
          expect((y - e.curve[i][1]) * (negativeWorking ? 1 : -1)).toBeGreaterThanOrEqual(-1e-4)
        })
        expect(Math.max(...e.density.map(d => d[1]))).toBeCloseTo(1, 1)
      }
    }
  })

  it('dye amounts read the published status A densities again', () => {
    for (const p of papers.filter(p => p.kind !== 'bw-paper' && p.emulsions.length === 3)) {
      const sheet = datasheet(p.id)
      const model = paperModel(p)
      const curves: Points[] = ['red', 'green', 'blue'].map(c => sheet.curves[c])
      // The stock's x axis is zero where the sheet's curve has net density 1 (see tools/papers/build.ts).
      const zero = curves.map(c => {
        const target = Math.min(...c.map(v => v[1])) + 1
        const i = c.findIndex((v, k) => k > 0 && (v[1] - target) * (c[k - 1][1] - target) <= 0)
        return c[i - 1][0] + ((target - c[i - 1][1]) / (c[i][1] - c[i - 1][1])) * (c[i][0] - c[i - 1][0])
      })
      let sum = 0, n = 0
      for (const [x] of curves[1]) {
        const amounts = develop(model, zero.map(z => x - z))
        const read = readDensity(spectralDensity({ dminGrid: model.dmin, dyesGrid: model.dyes }, amounts), 'status-A')
        read.forEach((d, c) => { sum += (d - lerpPoints(curves[c], x)) ** 2; n++ })
      }
      expect(Math.sqrt(sum / n), p.id).toBeLessThan(0.035)
    }
  })

  it('variable-contrast paper reproduces the published ISO ranges with the head settings of each grade', () => {
    for (const id of ['ilford-multigrade-fb-classic', 'ilford-multigrade-rc-deluxe']) {
      const sheet = datasheet(id)
      const model = paperModel(paper(id))
      const blank = new Float64Array(71).fill(1)
      let harder = Infinity
      for (const family of sheet.curveFamily as { label: string; curves: { visual: Points } }[]) {
        const name = family.label.replace('Grade ', '')
        const light = colourHead(gradeFilters(name === '00' ? -1 : Number(name))).map((t, i) => t * enlargerLamp[i])
        const offsets = exposeThrough(model, light, blank).map(Math.log10)
        const silver = (logH: number) => develop(model, offsets.map(o => o + logH)).reduce((a, b) => a + b, 0)
        const range = (density: (x: number) => number, max: number) => {
          const at = (d: number) => { let lo = -8, hi = 8; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (density(m) < d) lo = m; else hi = m } return lo }
          return 100 * (at(0.9 * max) - at(0.04))
        }
        const published = family.curves.visual
        const base = Math.min(...published.map(v => v[1]))
        const net: Points = published.map(([x, y]) => [x, y - (base > 0.02 ? base : 0)])
        const max = net[net.length - 1][1]
        const ours = range(silver, max)
        const theirs = range(x => lerpPoints(net, x), max)
        expect(Math.abs(ours - theirs), `${id} grade ${name}: ${ours.toFixed(0)} against ${theirs.toFixed(0)}`).toBeLessThan(12)
        expect(ours).toBeLessThan(harder)
        harder = ours
      }
    }
  })
})

describe('balance', () => {
  it('renders a metered grey card neutral at its aim density on every paper', () => {
    for (const film of [negative, bw]) {
      for (const p of papers) {
        const model = paperModel(p)
        const { filters, logTime } = balancePrint(film.film, film.neutral, model)
        const light = colourHead(filters).map((t, i) => t * enlargerLamp[i])
        const T = negativeTransmittance(film.film, midGreyAmounts(film.film, film.neutral))
        const xyz = viewPaper(model, develop(model, exposeThrough(model, light, T).map(e => Math.log10(e) + logTime)))
        expect(-Math.log10(xyz[1]) + model.baseDensity, p.id).toBeCloseTo(p.kind === 'print-film' ? 1.0 : 0.75, 3)
        // Silver and monochrome stock keeps its own tone, colour material is filtered to neutral.
        if (!model.monochrome) expect(chroma(lab(xyz)), p.id).toBeLessThan(0.05)
      }
    }
  })

  it('shows clear print film as the white of the projector and unexposed paper as paper white', () => {
    for (const p of papers) {
      const model = paperModel(p)
      const white = lab(viewPaper(model, [0, 0, 0]))
      expect(white[0], p.id).toBeCloseTo(100, 1)
      // The eye adapts to the white it sees: no base tint is left in it.
      expect(chroma(white), p.id).toBeLessThan(0.1)
    }
  })

  it('gives glossy paper the black of its published densities, without the surface counted twice', () => {
    for (const p of papers.filter(p => p.surface === 'glossy')) {
      const model = paperModel(p)
      // Visual density of the darkest tone the emulsions can make, base included: what the densitometer would read.
      const most = p.emulsions.map(e => Math.max(...e.curve.map(v => v[1])))
      const density = model.baseDensity - Math.log10(viewPaper(model, most)[1])
      expect(density, p.id).toBeGreaterThan(2)
    }
  })

  it('prints a negative on the material of its maker', () => {
    const on = (id: string) => usualPaper(stock(id), papers)?.id
    expect(on('kodak-vision3-250d-5207')).toBe('kodak-vision-2383')
    expect(on('fuji-eterna-500')).toBe('fuji-eterna-cp-type-3513di')
    expect(on('kodak-portra-400')).toBe('kodak-portra-endura-paper')
    expect(on('fuji-pro-400h')).toBe('fuji-crystal-archive-dpii')
  })

  it('says why when a print is impossible', () => {
    const model = paperModel(paper('kodak-portra-endura-paper'))
    const red = { ...negative.film, dminGrid: negative.film.dminGrid.map((d, i) => (i < 40 ? d + 6 : d)) }
    expect(() => balancePrint(red, negative.neutral, model)).toThrow(/Portra Endura.*cannot print.*filter/)
  })
})

describe('print behaviour', () => {
  const id = 'kodak-portra-endura-paper'
  const print = (change: Partial<PrintSettings> = {}, film = negative, on = id) => compilePrint(film.film, film.neutral, paper(on), settings(on, change))

  it('keeps a neutral wedge neutral when the negative is matched to the paper', () => {
    // A negative designed for this paper: every step changes the exposure of all three paper layers by the same amount.
    const model = paperModel(paper(id))
    const p = print()
    const light = colourHead(p.filters).map((t, i) => t * enlargerLamp[i])
    const logE = (q: number[]) => exposeThrough(model, light, negativeTransmittance(negative.film, q)).map(Math.log10)
    const mid = midGreyAmounts(negative.film, negative.neutral).slice(0, 3)
    const at = logE(mid)
    for (const step of [-0.5, -0.3, -0.15, 0.15, 0.3]) {
      let q = [...mid]
      for (let it = 0; it < 12; it++) {
        const miss = (v: number[]) => logE(v).map((e, i) => e - at[i] - step)
        const r = miss(q)
        const columns = q.map((_, j) => miss(q.map((v, k) => (k === j ? v + 1e-4 : v))).map((v, i) => (v - r[i]) / 1e-4))
        const move = solve(r.map((_, i) => columns.map(c => c[i])), r)
        q = q.map((v, i) => v - move[i])
      }
      expect(chroma(printed(p, q)), `${step}`).toBeLessThan(2)
    }
  })

  it('renders the scene wedge in order: more scene light is a lighter print', () => {
    const p = print()
    const L = [-3, -2, -1, 0, 1, 2, 3].map(s => printed(p, grey(negative, s))[0])
    L.slice(1).forEach((v, i) => expect(v).toBeGreaterThan(L[i]))
  })

  it('makes a darker print with more exposure, on negative and on reversal paper', () => {
    const mid = grey(negative, 0)
    expect(printed(print({ exposure: 0.5 }), mid)[0]).toBeLessThan(printed(print(), mid)[0] - 5)
    const slide = compiled(sampleReversal)
    const on = 'kodak-ektachrome-radiance-iii-paper'
    const tone = grey(slide, 0)
    expect(printed(print({ exposure: 0.5 }, slide, on), tone)[0]).toBeLessThan(printed(print({}, slide, on), tone)[0] - 3)
  })

  it('turns greener with more magenta and bluer with more yellow filtration', () => {
    const mid = grey(negative, 0)
    const base = printed(print(), mid)
    expect(printed(print({ filters: [0, 10, 0] }), mid)[1]).toBeLessThan(base[1] - 3)
    expect(printed(print({ filters: [0, 0, 10] }), mid)[2]).toBeLessThan(base[2] - 3)
  })

  it('grade 5 is harder than grade 0 with the same mid tone', () => {
    const on = 'ilford-multigrade-rc-deluxe'
    const [soft, hard] = [0, 5].map(grade => print({ grade }, bw, on))
    const L = (p: CompiledPrint, stops: number) => printed(p, grey(bw, stops))[0]
    expect(L(hard, 0)).toBeCloseTo(L(soft, 0), 0)
    expect(L(hard, 1) - L(hard, -1)).toBeGreaterThan(1.4 * (L(soft, 1) - L(soft, -1)))
  })

  it('pre-flash lowers the contrast around an unchanged mid grey', () => {
    const [plain, flashed] = [print(), print({ preflash: 0.8 })]
    const L = (p: CompiledPrint, stops: number) => printed(p, grey(negative, stops))[0]
    expect(L(flashed, 0)).toBeCloseTo(L(plain, 0), 1)
    expect(L(flashed, 3)).toBeLessThan(L(plain, 3) - 1)
    expect(L(flashed, -2)).toBeGreaterThan(L(plain, -2) + 1)
  })

  it('burns and dodges only where placed', () => {
    const region: Region = { frameWidth: 400, frameHeight: 200, x: 0, y: 0, scale: 4, umPerPixel: 60 }
    const circle = [{ shape: 'circle' as const, x: 0.25, y: 0.5, size: 0.1, feather: 0.5, stops: 1 }]
    expect(localStops(circle, region, 100, 100)).toBe(1)
    expect(localStops(circle, region, 100 + 40, 100)).toBeCloseTo(0.5, 6)
    expect(localStops(circle, region, 300, 100)).toBe(0)
    const sky = [{ shape: 'gradient' as const, x: 0.5, y: 0.5, size: 0.25, angle: 0, feather: 0, stops: -1 }]
    expect(localStops(sky, region, 10, 0)).toBe(-1)
    expect(localStops(sky, region, 10, 100)).toBeCloseTo(-0.5, 6)
    expect(localStops(sky, region, 10, 200)).toBeCloseTo(0, 6)
    // A quarter into the fade: the smooth step the overlay draws, whatever the circles' feather says.
    expect(localStops([{ ...sky[0], feather: 0.5 }], region, 10, 75)).toBeCloseTo(-(1 - 0.25 * 0.25 * (3 - 0.5)), 6)
  })
})

describe('enlarge stage', () => {
  const W = 40, H = 24
  const amounts = Float32Array.from({ length: W * H * 4 }, (_, i) => (i % 4 === 3 ? 0 : 1.6 * unit(hash(5, i))))
  // A tile inside a larger frame, so the placement of the local exposure is tested too.
  const region: Region = { frameWidth: 300, frameHeight: 200, x: 90, y: 40, scale: 3, umPerPixel: 10 }
  const local = [
    { shape: 'circle' as const, x: 0.45, y: 0.3, size: 0.12, feather: 0.4, stops: 1.2 },
    { shape: 'gradient' as const, x: 0.5, y: 0.35, size: 0.2, angle: 30, feather: 0.7, stops: -0.8 },
  ]

  it('matches the reference for colour, multigrade and reversal paper and print film', async () => {
    const gpu = await testGpu()
    const stage = new EnlargeStage(gpu)
    for (const id of ['kodak-portra-endura-paper', 'ilford-multigrade-rc-deluxe', 'kodak-ektachrome-radiance-iii-paper', 'kodak-vision-2383']) {
      const p = compilePrint(negative.film, negative.neutral, paper(id), settings(id, { local, preflash: 0.5, filters: [0, 5, -5] }))
      const input = gpu.upload(amounts, W, H)
      const enc = gpu.encoder()
      const out = stage.encode(enc, input, region, p)
      gpu.submit(enc)
      expect(maxDiff(await gpu.read(out), enlargeReference(amounts, W, H, region, p)), id).toBeLessThan(5e-4)
      gpu.release(out)
    }
  })

  it('compiles tables that agree with the 5 nm model of film and paper', () => {
    for (const p of papers) {
      const print = compilePrint(negative.film, negative.neutral, p, settings(p.id, { filters: [0, 10, -10], exposure: 0.3 }))
      const model = paperModel(p)
      const light = colourHead(print.filters).map((t, i) => t * enlargerLamp[i])
      for (let n = 0; n < 12; n++) {
        const q = [0, 1, 2, 3].map(lane => (lane < 3 ? 1.8 * unit(hash(9, n, lane)) : 0))
        const logE = exposeThrough(model, light, negativeTransmittance(negative.film, q)).map(e => Math.log10(e) + print.logTime)
        const exact = lab(viewPaper(model, develop(model, logE)))
        const got = printed(print, q)
        expect(Math.hypot(...got.map((v, k) => v - exact[k])), p.id).toBeLessThan(2)
      }
    }
  })

  it('stays neutral on the 10 nm grid of the GPU', async () => {
    const gpu = await testGpu()
    const stage = new EnlargeStage(gpu)
    for (const p of papers.filter(p => p.kind !== 'bw-paper' && p.emulsions.length === 3)) {
      const print = compilePrint(negative.film, negative.neutral, p, settings(p.id))
      const input = gpu.upload(Float32Array.from([...midGreyAmounts(negative.film, negative.neutral)]), 1, 1)
      const enc = gpu.encoder()
      const out = stage.encode(enc, input, patch, print)
      gpu.submit(enc)
      const xyz = await gpu.read(out)
      gpu.release(out)
      expect(chroma(lab(xyz.subarray(0, 3))), p.id).toBeLessThan(0.5)
      expect(-Math.log10(xyz[1]) + paperModel(p).baseDensity, p.id).toBeCloseTo(p.kind === 'print-film' ? 1.0 : 0.75, 2)
    }
  })

  /** Run the stage on one field. */
  async function enlarge(data: Float32Array, width: number, height: number, at: Region, p: CompiledPrint): Promise<Float32Array> {
    const gpu = await testGpu()
    const input = gpu.upload(data, width, height)
    const enc = gpu.encoder()
    const out = new EnlargeStage(gpu).encode(enc, input, at, p)
    gpu.submit(enc)
    const xyz = await gpu.read(out)
    gpu.release(out)
    return xyz
  }

  it('gives the same pixels whatever tile they are computed in, apron and one-pixel strips included', async () => {
    const p = compilePrint(negative.film, negative.neutral, paper('kodak-portra-endura-paper'), settings('kodak-portra-endura-paper', { local }))
    const grey = (w: number, h: number) => Float32Array.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 0 : 0.8))
    const frame: Region = { frameWidth: 300, frameHeight: 200, x: -12, y: -6, scale: 3, umPerPixel: 10 }
    const whole = await enlarge(grey(96, 64), 96, 64, frame, p)
    for (const [i, j, w, h] of [[37, 11, 24, 16], [0, 0, 1, 64], [0, 63, 96, 1]]) {
      const tile = await enlarge(grey(w, h), w, h, { ...frame, x: frame.x + i * frame.scale, y: frame.y + j * frame.scale }, p)
      for (let row = 0; row < h; row++) {
        const from = ((j + row) * 96 + i) * 4
        expect(maxDiff(tile.subarray(row * w * 4, (row + 1) * w * 4), whole.subarray(from, from + w * 4))).toBeLessThan(1e-5)
      }
    }
  })

  it('ends at paper black and paper white for any negative and any amount of burning', async () => {
    const id = 'kodak-portra-endura-paper'
    const model = paperModel(paper(id))
    const black = viewPaper(model, paper(id).emulsions.map(e => e.curve[e.curve.length - 1][1]))
    const everywhere = (stops: number) => [{ shape: 'circle' as const, x: 0.5, y: 0.5, size: 9, feather: 0, stops }]
    // Clear film, opaque film, and both with the paper exposed a thousand trillion times too much or too little.
    const film = Float32Array.from([0, 0, 0, 0, 40, 40, 40, 0])
    for (const stops of [-50, 0, 50]) {
      const p = compilePrint(negative.film, negative.neutral, paper(id), settings(id, { local: everywhere(stops) }))
      const xyz = await enlarge(film, 2, 1, { ...patch, frameWidth: 2 }, p)
      expect(xyz.every(Number.isFinite)).toBe(true)
      if (stops > 0) expect(maxDiff(xyz.subarray(0, 3), black)).toBeLessThan(1e-4)
      if (stops < 0) expect(xyz[1]).toBeCloseTo(1, 3)
      if (stops <= 0) expect(xyz[5]).toBeCloseTo(1, 3)
    }
  })
})
