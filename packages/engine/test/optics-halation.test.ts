import { describe, expect, it } from 'vitest'
import type { RadialKernel, Region } from '../src/contracts.ts'
import type { Gpu } from '../src/gpu/gpu.ts'
import { hash, unit } from '../src/math/rng.ts'
import { film as shipped, films } from '../src/film/library.ts'
import { besselI0Scaled, besselJ0 } from '../src/optics/bessel.ts'
import {
  backReflectance, defaultGain, defaultHalation, EMULSION_SIGMA_UM, halationKernel, returnedFraction, ringRadiusUm, transferAt, transferFunction,
  UNDERSIDE_REFLECTANCE,
} from '../src/optics/halation.ts'
import { energySensitivity } from '../src/film/compile.ts'
import { integrate } from '../src/spectral/grid.ts'
import { balanceIlluminant } from '../src/spectral/tables.ts'
import { spectrumForXy } from '../src/spectral/upsample.ts'
import { mergeReference, spreadReference } from '../src/stages/halation.reference.ts'
import { HalationStage, planSpread } from '../src/stages/halation.ts'
import { maxDiff, testGpu } from '../src/testing/index.ts'
import { sampleBlackAndWhite, sampleNegative, sampleTungstenNoRemjet } from '../src/testing/sample-films.ts'

const base = sampleTungstenNoRemjet.base // acetate, 127 µm, n = 1.48
const film = sampleTungstenNoRemjet.halation
const kernel = halationKernel(base, film)

const region = (width: number, height: number, umPerPixel: number, more: Partial<Region> = {}): Region =>
  ({ frameWidth: width, frameHeight: height, x: 0, y: 0, scale: 1, umPerPixel, ...more })

const spread = async (gpu: Gpu, data: Float32Array, w: number, h: number, pitch: number, psf: RadialKernel = kernel) => {
  const input = gpu.upload(data, w, h)
  const enc = gpu.encoder()
  const out = new HalationStage(gpu).spread(enc, input, region(w, h, pitch), psf)
  gpu.submit(enc)
  const result = await gpu.read(out)
  expect([out.width, out.height]).toEqual([w, h])
  gpu.release(out)
  return result
}

const total = (v: ArrayLike<number>, lane = 0) => { let s = 0; for (let i = lane; i < v.length; i += 4) s += v[i]; return s }
const points = (w: number, h: number, list: [x: number, y: number, lane: number, value: number][]) => {
  const data = new Float32Array(w * h * 4)
  for (const [x, y, lane, value] of list) data[(y * w + x) * 4 + lane] = value
  return data
}
/** Energy of a kernel inside radius r. */
const within = (k: RadialKernel, r: number) => {
  let sum = 0
  for (let i = 1; i < k.value.length && i * k.stepUm <= r; i++) sum += k.value[i] * 2 * Math.PI * i * k.stepUm * k.stepUm
  return sum
}

describe('halation geometry', () => {
  it('Fresnel reflectance: normal incidence, total internal reflection, returned share of a clear base', () => {
    expect(backReflectance(1, 1.49)).toBeCloseTo((0.49 / 2.49) ** 2, 12)
    const critical = Math.sqrt(1 - 1 / 1.49 ** 2)
    expect(backReflectance(critical - 1e-6, 1.49)).toBe(1)
    expect(backReflectance(critical + 1e-6, 1.49)).toBeGreaterThan(0.98)
    // docs/research/optics-of-film.md section 5: about 0.59 without any protection, 0.10 with a base of density 0.2.
    const acetate = { ...base, refractiveIndex: 1.49 }
    expect(returnedFraction(acetate, 1)).toBeCloseTo(0.59, 2)
    expect(returnedFraction(acetate, 10 ** -0.2)).toBeCloseTo(0.1, 1)
  })

  it('kernel is normalised and has its ring at 2·d·tan θc', () => {
    const thetaC = Math.asin(1 / base.refractiveIndex)
    const rc = 2 * base.thicknessUm * Math.tan(thetaC)
    expect(ringRadiusUm(base)).toBeCloseTo(rc, 9)
    expect(rc).toBeCloseTo(232.8, 0)
    expect(within(kernel, 1e9)).toBeCloseTo(1, 2)
    const v = kernel.value
    let peak = 0, steepest = 1
    for (let i = 1; i < v.length - 1; i++) {
      if (v[i] > v[peak]) peak = i
      if (v[i + 1] - v[i - 1] > v[steepest + 1] - v[steepest - 1]) steepest = i
    }
    // The inner edge rises at rc; the maximum lies just outside, moved by the blur in the emulsion.
    expect(Math.abs(steepest * kernel.stepUm - rc)).toBeLessThan(EMULSION_SIGMA_UM)
    expect(peak * kernel.stepUm).toBeGreaterThan(rc)
    expect(peak * kernel.stepUm).toBeLessThan(rc + 4 * EMULSION_SIGMA_UM)
    expect(v[peak] / v[0]).toBeGreaterThan(4)
  })

  it('agrees with photons traced through the base one by one', () => {
    const photons = 4e5
    const radii = [150, 232, 260, 320, 500, 1000]
    const energy = new Float64Array(radii.length)
    const reach = (kernel.value.length - 1) * kernel.stepUm
    let all = 0, n = 0
    const random = () => unit(hash(29, n++))
    // Lambertian direction in the base: sin²θ is uniform. Returns the weight that comes back and where.
    const bounce = () => {
      const s2 = random(), c = Math.sqrt(1 - s2), azimuth = 2 * Math.PI * random()
      const r = 2 * base.thicknessUm * Math.sqrt(s2) / c
      return { x: r * Math.cos(azimuth), y: r * Math.sin(azimuth), w: backReflectance(c, base.refractiveIndex) * film.transmittance ** (2 / c) }
    }
    const deposit = (x: number, y: number, w: number) => {
      const g = EMULSION_SIGMA_UM * Math.sqrt(-2 * Math.log(random())), a = 2 * Math.PI * random()
      const r = Math.hypot(x + g * Math.cos(a), y + g * Math.sin(a))
      if (r > reach) return
      all += w
      for (let i = 0; i < radii.length; i++) if (r <= radii[i]) energy[i] += w
    }
    for (let i = 0; i < photons; i++) {
      const first = bounce()
      deposit(first.x, first.y, first.w)
      const second = bounce()
      deposit(first.x + second.x, first.y + second.y, first.w * UNDERSIDE_REFLECTANCE * second.w)
    }
    radii.forEach((r, i) => expect(Math.abs(within(kernel, r) - energy[i] / all), `inside ${r} µm`).toBeLessThan(0.006))
  })

  it('gives a usable kernel for any support a film may state', () => {
    // Thinner than any film, index 1 (nothing reflects, the gain is 0) and a 3 mm glass plate.
    for (const [thicknessUm, refractiveIndex] of [[0.01, 1.5], [127, 1], [3000, 1.52]]) {
      const k = halationKernel({ ...base, thicknessUm, refractiveIndex }, film)
      expect(k.value.every(v => v >= 0 && Number.isFinite(v)), `${thicknessUm} µm, n = ${refractiveIndex}`).toBe(true)
      expect(within(k, 1e9)).toBeCloseTo(1, 1)
    }
    expect(defaultGain({ ...sampleTungstenNoRemjet, base: { ...base, refractiveIndex: 1 } })[0]).toBeLessThan(1e-12)
  })

  it('Hankel transform: a Gaussian stays a Gaussian, H(0) = 1', () => {
    expect(besselJ0(2.404825557695773)).toBeCloseTo(0, 6)
    expect(besselI0Scaled(2)).toBeCloseTo(2.2795853023360673 * Math.exp(-2), 7)
    const sigma = 40, stepUm = 1
    const gauss = { stepUm, value: Float64Array.from({ length: 401 }, (_, i) => Math.exp(-((i * stepUm) ** 2) / (2 * sigma ** 2)) / (2 * Math.PI * sigma ** 2)) }
    const table = transferFunction(gauss)
    for (const nu of [0, 0.001, 0.003, 0.006, 0.01]) expect(transferAt(table, nu)).toBeCloseTo(Math.exp(-2 * (Math.PI * sigma * nu) ** 2), 4)
    expect(transferFunction(kernel).value[0]).toBeCloseTo(1, 6)
  })

  it('returns CineStill-strong light without antihalation and little through an undercoat', () => {
    const gain = (layer: 'undercoat' | 'remjet' | 'dyed-base' | 'none') => defaultHalation(sampleNegative, layer).gain
    // docs/PHYSICS.md section 2: red lane 0.36 without protection, 0.045 dyed base, 0.0015 undercoat, 0.0006 remjet.
    const within = (value: number, from: number, to: number) => { expect(value).toBeGreaterThan(from); expect(value).toBeLessThan(to) }
    within(gain('none')[0], 0.25, 0.5)
    within(gain('dyed-base')[0], 0.02, 0.07)
    within(gain('undercoat')[0], 0.0007, 0.004)
    within(gain('remjet')[0], 0.0003, gain('undercoat')[0])
    // Red-orange: the green-sensitive layer gets about a tenth, the blue-sensitive one next to nothing.
    const [r, g, b] = gain('none')
    within(g / r, 0.08, 0.2)
    expect(b / r).toBeLessThan(0.001)
    expect(defaultGain(sampleTungstenNoRemjet)).toEqual(defaultGain({ ...sampleNegative, halation: sampleTungstenNoRemjet.halation }))
    expect(defaultGain({ ...sampleNegative, base: { ...sampleNegative.base, material: 'paper' } })).toEqual([0, 0, 0, 0])
  })

  it('returns less blue than red to black and white film, whatever thickness its layer states', () => {
    const [layer] = sampleBlackAndWhite.emulsions
    const gain = (changes: Partial<typeof layer>) => defaultHalation({ ...sampleBlackAndWhite, emulsions: [{ ...layer, ...changes }] }, 'dyed-base').gain
    const panchromatic = gain({})
    expect(panchromatic.slice(1)).toEqual([0, 0, 0])
    expect(gain({ sensitivity: [[380, 0], [470, 0], [480, -4]] })[0]).toBeLessThan(0.75 * panchromatic[0])
    expect(gain({ thicknessUm: 3 * layer.thicknessUm })).toEqual(panchromatic)
  })

  it('gives a blue lamp no blue halo to compare with the red halo of a red lamp', () => {
    const film = sampleTungstenNoRemjet
    const reference = balanceIlluminant(film.balanceKelvin)
    const gain = defaultHalation(film, 'none').gain
    // Returned exposure per lane for a lamp of this chromaticity and unit luminance, in units of a neutral lamp's direct one.
    const halo = (x: number, y: number) => {
      const lamp = spectrumForXy([x, y], reference)
      return film.emulsions.reduce((out, e) => {
        const sensitivity = energySensitivity(e.sensitivity)
        out[e.lane] = (gain[e.lane] * integrate(lamp, sensitivity)) / integrate(reference, sensitivity)
        return out
      }, [0, 0, 0])
    }
    const [red, blue, white] = [halo(0.64, 0.33), halo(0.15, 0.06), halo(0.3127, 0.329)]
    expect(blue[2]).toBeLessThan(red[0] / 100) // yellow dye of the blue lamp against cyan dye of the red one
    expect(Math.max(...blue)).toBeLessThan(red[0] / 20) // nor much halo of any other colour
    expect(white[0]).toBeGreaterThan(3 * white[1]) // a white lamp rings red-orange
  })
})

describe('the shipped films', () => {
  // A film file keeps the numbers computed when it was fitted: without this they can go stale when the estimate changes.
  it('carry the halation that their construction gives', () => {
    for (const { id } of films) {
      const stock = shipped(id)
      if (stock.base.material === 'paper') continue // opaque: nothing comes back
      const { layer, transmittance, gain } = defaultHalation(stock, stock.halation.layer)
      expect(stock.halation.layer, id).toBe(layer)
      expect(stock.halation.transmittance, id).toBe(transmittance)
      gain.forEach((g, lane) => expect(Math.abs(stock.halation.gain[lane] - g), `${id}, lane ${lane}`).toBeLessThanOrEqual(0.01 * g + 1e-7))
    }
  })
})

describe('HalationStage', () => {
  it('draws a point source as a ring at the predicted radius', async () => {
    const gpu = await testGpu()
    const size = 256, pitch = 4, c = 128, flux = 1e4
    const out = await spread(gpu, points(size, size, [[c, c, 0, flux]]), size, size, pitch)
    // Radial profile in bins of one pixel, against the kernel itself.
    const sum = new Float64Array(120), count = new Float64Array(120), expected = new Float64Array(120)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const r = Math.hypot(x - c, y - c)
        const bin = Math.round(r)
        if (bin >= 120) continue
        sum[bin] += out[(y * size + x) * 4]
        expected[bin] += flux * pitch * pitch * kernel.value[Math.round((r * pitch) / kernel.stepUm)]
        count[bin]++
      }
    }
    const profile = sum.map((v, i) => v / count[i])
    const peak = profile.indexOf(Math.max(...profile))
    expect(Math.abs(peak * pitch - kernel.value.indexOf(Math.max(...kernel.value)) * kernel.stepUm)).toBeLessThanOrEqual(2 * pitch)
    const top = Math.max(...expected.map((v, i) => v / count[i]))
    for (let i = 0; i < 120; i++) expect(Math.abs(profile[i] - expected[i] / count[i]) / top, `radius ${i * pitch} µm`).toBeLessThan(0.025)
  })

  it('keeps the ring of a small lamp on the coarser grid it takes for a whole 35 mm frame', async () => {
    const gpu = await testGpu()
    const w = 1536, h = 1024, pitch = 36000 / w, c = [768, 512], radius = 4, flux = 1000
    const plan = planSpread(w, h, pitch, (kernel.value.length - 1) * kernel.stepUm)
    expect(plan.size).toEqual([1024, 1024])
    const lamp: [number, number][] = []
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) if (x * x + y * y <= radius * radius) lamp.push([x, y])
    const out = await spread(gpu, points(w, h, lamp.map(([x, y]) => [c[0] + x, c[1] + y, 0, flux])), w, h, pitch)
    // What the continuous kernel gives along a line from the lamp, integrated over its pixels and the receiving one.
    const at = (um: number) => {
      const t = um / kernel.stepUm, i = Math.floor(t)
      return i + 1 < kernel.value.length ? kernel.value[i] + (kernel.value[i + 1] - kernel.value[i]) * (t - i) : 0
    }
    const sub = [-1 / 3, 0, 1 / 3]
    const expected = Array.from({ length: 40 }, (_, r) => {
      let sum = 0
      for (const [x, y] of lamp) for (const sx of sub) for (const sy of sub) for (const tx of sub) for (const ty of sub) sum += at(pitch * Math.hypot(r + tx - x - sx, ty - y - sy))
      return (flux * pitch * pitch * sum) / 81
    })
    const top = Math.max(...expected)
    expected.forEach((v, r) => expect(Math.abs(out[(c[1] * w + c[0] + r) * 4] - v) / top, `${r} px from the lamp`).toBeLessThan(0.05))
  })

  it('conserves light, keeps even areas and takes none from outside the frame', async () => {
    const gpu = await testGpu()
    const w = 128, h = 96, pitch = 100
    const point = await spread(gpu, points(w, h, [[64, 48, 0, 1000], [64, 48, 1, 10]]), w, h, pitch)
    expect(total(point, 0)).toBeCloseTo(1000, 0)
    expect(total(point, 1)).toBeCloseTo(10, 2)
    expect(total(point, 2)).toBeLessThan(1e-2)

    const even = await spread(gpu, new Float32Array(w * h * 4).fill(2), w, h, pitch)
    const at = (x: number, y: number) => even[(y * w + x) * 4 + 3]
    expect(at(64, 48)).toBeCloseTo(2, 4)
    // At the border half of the surroundings are dark.
    expect(at(0, 48)).toBeGreaterThan(0.9); expect(at(0, 48)).toBeLessThan(1.3)

    const edge = await spread(gpu, points(w, h, [[0, 48, 0, 1000]]), w, h, pitch)
    expect(total(edge) / 1000).toBeGreaterThan(0.45)
    expect(total(edge) / 1000).toBeLessThan(0.75)
    // A cyclic convolution without margin would light up the opposite border.
    for (let y = 0; y < h; y++) for (let x = w - 20; x < w; x++) expect(edge[(y * w + x) * 4]).toBeLessThan(1e-3)
  })

  it('matches the CPU reference', async () => {
    const gpu = await testGpu()
    const w = 61, h = 40, pitch = 40
    const data = Float32Array.from({ length: w * h * 4 }, (_, i) => unit(hash(5, i)) ** 8 * 50)
    const out = await spread(gpu, data, w, h, pitch)
    const expected = spreadReference(data, w, h, pitch, kernel)
    const top = expected.reduce((m, v) => Math.max(m, v), 0)
    expect(out.reduce((m, v, i) => Math.max(m, Math.abs(v - expected[i])), 0) / top).toBeLessThan(2e-5)
  })

  it('convolves on a coarser grid when the frame is too large for the FFT, with the same result as the reference', async () => {
    const gpu = await testGpu()
    const narrow = { stepUm: 2, value: Float64Array.from({ length: 41 }, (_, i) => Math.exp(-((i * 2) ** 2) / 800) / (2 * Math.PI * 400)) }
    const w = 4200, h = 1, pitch = 20
    expect(planSpread(w, h, pitch, 80).factor).toBeGreaterThan(1)
    const data = points(w, h, [[1000, 0, 0, 100], [4199, 0, 2, 100], [2000, 0, 3, 7]])
    const out = await spread(gpu, data, w, h, pitch, narrow)
    const expected = spreadReference(data, w, h, pitch, narrow)
    const top = expected.reduce((m, v) => Math.max(m, v), 0)
    expect(out.reduce((m, v, i) => Math.max(m, Math.abs(v - expected[i])), 0) / top).toBeLessThan(2e-4) // f32 positions across 4096 pixels
  })

  it('plans a grid with a dark margin that fits the FFT', () => {
    for (const [w, h, pitch] of [[2048, 1365, 17.6], [1365, 2048, 17.6], [2048, 1700, 34], [300, 200, 2], [64, 64, 500]]) {
      const reach = (kernel.value.length - 1) * kernel.stepUm
      const plan = planSpread(w, h, pitch, reach)
      expect(plan.size[0] * plan.size[1]).toBeLessThanOrEqual(2 ** 21)
      expect(plan.size[0] - w / plan.factor).toBeGreaterThanOrEqual(reach / plan.pitchUm + 2)
      expect(plan.size[1] - h / plan.factor).toBeGreaterThanOrEqual(reach / plan.pitchUm + 2)
    }
    // A full 36 mm frame is still convolved finely enough to show the 233 µm ring, on a quarter of the largest FFT side by side.
    expect(planSpread(2048, 1365, 17.6, 3048).pitchUm).toBeLessThan(40)
    expect(planSpread(2048, 1365, 17.6, 3048).size).toEqual([1024, 1024])
    // 6×7 film would have only three pixels in the ring on that grid: it takes the large one.
    const medium = planSpread(2048, 1700, 34, 2400)
    expect(medium.size[0] * medium.size[1]).toBe(2 ** 21)
  })

  it('merge keeps even areas, matches the reference and places the coarse field correctly', async () => {
    const gpu = await testGpu()
    const stage = new HalationStage(gpu)
    const w = 48, h = 32, sw = 40, sh = 30
    const tile = region(400, 300, 6, { x: -5, y: 17, scale: 1.5 })
    const coarse = region(400, 300, 6, { scale: 10 })
    const gain: [number, number, number, number] = [0.18, 0.05, 0, 1]
    const exposure = Float32Array.from({ length: w * h * 4 }, (_, i) => unit(hash(1, i)))
    const spreadData = Float32Array.from({ length: sw * sh * 4 }, (_, i) => unit(hash(2, i)) * 3)
    const even = new Float32Array(w * h * 4).fill(0.7)
    const evenSpread = new Float32Array(sw * sh * 4).fill(0.7)
    const enc = gpu.encoder()
    const out = stage.merge(enc, gpu.upload(exposure, w, h), tile, gpu.upload(spreadData, sw, sh), coarse, gain)
    const flat = stage.merge(enc, gpu.upload(even, w, h), tile, gpu.upload(evenSpread, sw, sh), coarse, gain)
    gpu.submit(enc)
    const result = await gpu.read(out)
    const expected = mergeReference(exposure, w, h, tile, spreadData, sw, sh, coarse, gain)
    expect(result.reduce((m, v, i) => Math.max(m, Math.abs(v - expected[i])), 0)).toBeLessThan(2e-6)
    for (const v of await gpu.read(flat)) expect(v).toBeCloseTo(0.7, 6)

    // Where the two grids coincide the field is added as it is, without being blurred again.
    const e3 = gpu.encoder()
    const same = stage.merge(e3, gpu.upload(new Float32Array(sw * sh * 4), sw, sh), coarse, gpu.upload(spreadData, sw, sh), coarse, [1, 1, 1, 1])
    gpu.submit(e3)
    expect(maxDiff(await gpu.read(same), spreadData.map(v => v / 2))).toBeLessThan(1e-6)

    // A linear ramp in the coarse field must arrive at the same place on the film.
    const ramp = Float32Array.from({ length: sw * sh * 4 }, (_, i) => (Math.floor(i / 4) % sw + 0.5) * coarse.scale)
    const e2 = gpu.encoder()
    const placed = stage.merge(e2, gpu.upload(new Float32Array(w * h * 4), w, h), tile, gpu.upload(ramp, sw, sh), coarse, [1, 1, 1, 1])
    gpu.submit(e2)
    const values = await gpu.read(placed)
    for (let x = 16; x < w; x++) expect(values[x * 4] * 2).toBeCloseTo(tile.x + (x + 0.5) * tile.scale, 3)
  })
})
