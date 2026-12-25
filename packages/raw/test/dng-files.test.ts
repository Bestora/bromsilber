// JPEG XL through jxl-oxide-wasm and the sample files of real phones. Both parts are skipped when their
// prerequisite is missing: the package (or JXL_OXIDE_DIR pointing at an unpacked copy) and $RAWS.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { decodeDngSamples, jxlOxideDecoder, readDng, type JxlDecoder, type JxlOxide } from '../src/dng/index.ts'
import { LONG, buildDng } from './dng-writer.ts'

async function findJxl(): Promise<JxlDecoder | undefined> {
  const dir = process.env.JXL_OXIDE_DIR
  if (dir) {
    return jxlOxideDecoder(async () => {
      const module = (await import(/* @vite-ignore */ pathToFileURL(resolve(dir, 'jxl_oxide_wasm.js')).href)) as JxlOxide
      await module.default({ module_or_path: new Uint8Array(readFileSync(resolve(dir, 'jxl_oxide_wasm_bg.wasm'))) })
      return module
    })
  }
  try {
    process.getBuiltinModule('node:module').createRequire(import.meta.url).resolve('jxl-oxide-wasm/package.json')
    return jxlOxideDecoder()
  } catch {
    return undefined
  }
}
const jxl = await findJxl()

// Lossless codestreams written by libjxl: 8 × 6 grey, 12 bit, value 85·i; 6 × 4 RGB, 16 bit (boxed), value 919·i.
const GRAY12 = '/wooMBgULQIIAAEAoABLOGmYyoP3SygESHhi2BjLJ7TOc6aqHCpV5VCpKodKVTlUqsqhUlUA'
const RGB16 = 'AAAADEpYTCANCocKAAAAFGZ0eXBqeGwgAAAAAGp4bCAAAAAJanhsbAoAAABNanhsY/8KGED8ABQtAggAAQDYAEs4aZjKg/dLKARIeGVw6qDDkSsjlnwXCAxAT7FuXJePXLXqcl2uy/p2Xa7LwjocBgCRICjCGg=='

describe.skipIf(!jxl)('JPEG XL', () => {
  const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, 'base64'))

  it('returns samples in the depth of the codestream, not of the intermediate PNG', async () => {
    const dng = buildDng({ width: 16, height: 6, bits: 12, compression: 52546, tile: [8, 6], chunks: [bytes(GRAY12), bytes(GRAY12)] })
    const out = await decodeDngSamples(dng, readDng(dng)!, { jxl })
    expect([...out.data]).toEqual(Array.from({ length: 96 }, (_, i) => 85 * (Math.floor(i / 16) * 8 + (i % 8))))
  })

  it('decodes a boxed RGB strip', async () => {
    const dng = buildDng({ width: 6, height: 4, bits: 16, samplesPerPixel: 3, compression: 52546, chunks: [bytes(RGB16)] })
    const out = await decodeDngSamples(dng, readDng(dng)!, { jxl })
    expect([...out.data]).toEqual(Array.from({ length: 72 }, (_, i) => 919 * i))
  })

  it('reassembles interleaved fields', async () => {
    const dng = buildDng({ width: 8, height: 6, bits: 12, compression: 52546, chunks: [bytes(GRAY12)], extra: [[50975, LONG, [2]]] })
    const out = await decodeDngSamples(dng, readDng(dng)!, { jxl })
    // Stored rows 0..5 belong to image rows 0, 2, 4, 1, 3, 5.
    const stored = [0, 3, 1, 4, 2, 5]
    expect([...out.data]).toEqual(Array.from({ length: 48 }, (_, i) => 85 * (stored[i >> 3] * 8 + (i % 8))))
  })
})

const RAWS = process.env.RAWS
const file = (name: string) => new Uint8Array(readFileSync(join(RAWS!, name)))
const have = (name: string) => RAWS !== undefined && existsSync(join(RAWS, name))
const sum = (data: Iterable<number>) => {
  let total = 0
  for (const v of data) total += v
  return total
}

// Reference values: tags by tifffile, samples by LibRaw (Pixel, S22) and libjpeg-turbo (S23, which LibRaw rejects).
describe('phone files', () => {
  it.skipIf(!have('pixel7pro.dng'))('Pixel 7 Pro: Bayer, lossless JPEG tiles', async () => {
    const bytes = file('pixel7pro.dng')
    const info = readDng(bytes)!
    expect(info).toMatchObject({ width: 3882, height: 2924, layout: 'bayer', cfa: [2, 1, 1, 0], compression: 7, orientation: 3, baselineExposure: 0.58 })
    expect(info.defaultCrop).toEqual({ x: 8, y: 8, width: 3866, height: 2908 })
    expect(info.black).toEqual([262172 / 256, 262224 / 256, 262223 / 256, 262178 / 256])
    expect(info.white[0]).toBe(16368)
    expect(info.color.asShotNeutral).toEqual([0.642636, 1, 0.559075])
    expect(info.exif).toMatchObject({ make: 'Google', model: 'Pixel 7 Pro', iso: 142, aperture: 3.5, focalLengthMm: 19 })
    expect(info.gainMaps.map((g) => [g.planes, g.columns, g.rows])).toEqual([3, 2, 1, 0].map((p) => [[p], 40, 30]))
    expect(info.warpRectilinear).toHaveLength(1)
    expect(info.preview).toMatchObject({ width: 1280, height: 964 })
    const { data } = await decodeDngSamples(bytes, info)
    expect([...data.subarray(0, 3)]).toEqual([1412, 1674, 1404])
    expect(sum(data)).toBe(24033803871)
  })

  it.skipIf(!have('s23-9mp.dng'))('Galaxy S23: LinearRaw, one lossless JPEG with restart markers', async () => {
    const bytes = file('s23-9mp.dng')
    const info = readDng(bytes)!
    expect(info).toMatchObject({ width: 4000, height: 2252, layout: 'rgb', bitsPerSample: 12, white: [4095, 4095, 4095, 4095], gainMaps: [], warnings: [] })
    const { data, channels } = await decodeDngSamples(bytes, info)
    expect(channels).toBe(3)
    expect([...data.subarray(0, 3)]).toEqual([228, 548, 451])
    expect(sum(data)).toBe(16093153522)
  }, 30_000)

  it.skipIf(!have('s901e.dng'))('Galaxy S22 with DNG 1.7: JPEG XL metadata', () => {
    const info = readDng(file('s901e.dng'))!
    expect(info).toMatchObject({ width: 4000, height: 3000, layout: 'rgb', compression: 52546, bitsPerSample: 16, orientation: 6 })
    expect(info.color.illuminant1!.cct).toBe(6500)
    expect(info.preview).toMatchObject({ width: 4000, height: 3000 })
  })
})
