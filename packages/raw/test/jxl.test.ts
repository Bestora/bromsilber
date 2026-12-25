// The libjxl decoder of wasm-jxl. The small codestreams were written by libjxl 0.13 (cjxl); the sample file of a
// Samsung phone is skipped when $RAWS does not hold it.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { jxlDecoder } from '../src/dng/jxl.ts'
import { decodeDngSamples, readDng } from '../src/dng/index.ts'

const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, 'base64'))
const range = (length: number, value: (i: number) => number) => Array.from({ length }, (_, i) => value(i))

// Lossless: 8 × 6 grey, 12 bit, value 85·i; 6 × 4 RGB, 16 bit, in a box container, value 919·i.
const GRAY12 = bytes('/wooMBgULQIIAAEAoABLOGmYyoP3SygESHhi2BjLJ7TOc6aqHCpV5VCpKodKVTlUqsqhUlUA')
const RGB16 = bytes(
  'AAAADEpYTCANCocKAAAAFGZ0eXBqeGwgAAAAAGp4bCAAAAAJanhsbAoAAABNanhsY/8KGED8ABQtAggAAQDYAEs4aZjKg/dLKARIeGVw6qDDkSsjlnwXCAxAT7FuXJePXLXqcl2uy/p2Xa7LwjocBgCRICjCGg==',
)

const decode = jxlDecoder()

describe('libjxl', () => {
  it('keeps the bit depth of the codestream', async () => {
    const image = await decode(GRAY12)
    expect(image).toMatchObject({ width: 8, height: 6, channels: 1, depth: 12 })
    expect([...image.data]).toEqual(range(48, (i) => 85 * i))
  })

  it('reads a boxed codestream with three channels', async () => {
    const image = await decode(RGB16)
    expect(image).toMatchObject({ width: 6, height: 4, channels: 3, depth: 16 })
    expect([...image.data]).toEqual(range(72, (i) => 919 * i))
  })

  it('reports broken data and works again afterwards', async () => {
    await expect(decode(new Uint8Array(100))).rejects.toThrow('JPEG XL: corrupt data')
    await expect(decode(GRAY12.subarray(0, 4))).rejects.toThrow('JPEG XL: truncated data')
    await expect(decode(RGB16.subarray(0, RGB16.length - 20))).rejects.toThrow('JPEG XL: truncated data')
    await expect(decode(new Uint8Array(0))).rejects.toThrow('JPEG XL:')
    expect((await decode(GRAY12)).data[47]).toBe(85 * 47)
  })
})

const RAWS = process.env.RAWS
const SAMSUNG = RAWS ? join(RAWS, 's901e.dng') : ''

describe('Samsung Expert RAW', () => {
  it.skipIf(!existsSync(SAMSUNG))('decodes the 12 megapixel tile sample for sample', async () => {
    const dng = new Uint8Array(readFileSync(SAMSUNG))
    const { width, height, channels, data } = await decodeDngSamples(dng, readDng(dng)!, { jxl: decode })
    expect([width, height, channels]).toEqual([4000, 3000, 3])
    // Lossless, so there is one right answer; it was checked against jxl-oxide and against djxl.
    const hash = createHash('sha256').update(new Uint8Array(data.buffer)).digest('hex')
    expect(hash).toBe('58cd5a2fb508844b69cada01180bfdea03c4a14036a0281df7d3556fb2916c4d')
  })
})
