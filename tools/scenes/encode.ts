/** Writes a scene file (format in apps/web/public/scenes/README.md). Node only; the app reads it with load.ts. */
import { constants, deflateSync } from 'node:zlib'
import { adaptationMatrix, BRADFORD } from '../../packages/engine/src/color/cat.ts'
import { SPACES } from '../../packages/engine/src/color/spaces.ts'
import { apply3, inv3, mul3 } from '../../packages/engine/src/math/linalg.ts'
import { codeToValue, valueToCode, type SceneHeader } from './load.ts'
import { whiteOf } from './colorimetry.ts'
import type { LinearImage } from './radiance.ts'

/** Linear Rec.709 / sRGB primaries → Rec.2020, both D65 (in place). */
export function toRec2020(image: LinearImage): LinearImage {
  const m = mul3(inv3(SPACES.rec2020.toXyz), SPACES.srgb.toXyz)
  const { data } = image
  for (let i = 0; i < data.length; i += 3) data.set(apply3(m, data.subarray(i, i + 3)).map(v => Math.max(0, v)), i)
  return image
}

/** A copy in linear Rec.709 / sRGB, for previews on a screen. */
export function toRec709(image: LinearImage): LinearImage {
  const m = mul3(inv3(SPACES.srgb.toXyz), SPACES.rec2020.toXyz)
  const data = new Float32Array(image.data.length)
  for (let i = 0; i < data.length; i += 3) data.set(apply3(m, image.data.subarray(i, i + 3)).map(v => Math.max(0, v)), i)
  return { width: image.width, height: image.height, data }
}

/** The reverse of `unpack` in load.ts. */
export function pack(codes: Uint16Array, width: number, height: number): Uint8Array {
  const pixels = width * height
  const planes = new Uint16Array(pixels * 3)
  for (let i = 0; i < pixels; i++) {
    const g = codes[3 * i + 1]!
    planes[i] = g
    planes[pixels + i] = codes[3 * i]! - g
    planes[2 * pixels + i] = codes[3 * i + 2]! - g
  }
  const out = new Uint8Array(pixels * 6)
  for (let p = 0; p < 3; p++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = p * pixels + y * width + x
        const left = x ? planes[i - 1]! : 0
        const up = y ? planes[i - width]! : 0
        const upLeft = x && y ? planes[i - width - 1]! : 0
        const d = (planes[i]! - (left + up - upLeft)) & 0xffff
        out[i] = d >> 8
        out[3 * pixels + i] = d & 0xff
      }
    }
  }
  return out
}

export interface SceneInput {
  /** Linear Rec.2020, white balanced to `whiteKelvin`, 0.18 = mid grey under metered exposure. */
  image: LinearImage
  whiteKelvin: number
  focalLengthMm?: number
  /**
   * Codes are rounded to multiples of this: 16 keeps 128 steps per stop (0.54 % apart, about the precision of the RGBE
   * panoramas) and makes files a good third smaller than all 16 bits would.
   */
  step?: number
}

export function encodeScene({ image, whiteKelvin, focalLengthMm, step = 16 }: SceneInput): Buffer {
  const { width, height, data } = image
  const codes = new Uint16Array(data.length)
  let top = 0
  for (let i = 0; i < data.length; i++) {
    codes[i] = Math.min(65536 - step, Math.round(valueToCode(data[i]!) / step) * step)
    if (codes[i]! > top) top = codes[i]!
  }
  const whiteXy = whiteOf(whiteKelvin)
  const header: SceneHeader = {
    width, height,
    whiteXy: [Number(whiteXy[0].toFixed(5)), Number(whiteXy[1].toFixed(5))],
    toXyz: mul3(adaptationMatrix(SPACES.rec2020.white, whiteXy, BRADFORD), SPACES.rec2020.toXyz).map(v => Number(v.toFixed(7))) as SceneHeader['toXyz'],
    peak: Number(codeToValue(top).toPrecision(6)),
    focalLengthMm,
  }
  const json = Buffer.from(JSON.stringify(header))
  const start = Buffer.alloc(8)
  start.write('BSCN', 0, 'latin1')
  start.writeUInt32LE(json.length, 4)
  return Buffer.concat([start, json, deflateSync(pack(codes, width, height), { level: 9, memLevel: 9, strategy: constants.Z_DEFAULT_STRATEGY })])
}
