/** Applies a printer correction to an image, tetrahedral interpolation, fast enough for whole A3+ pages in the browser. */
import type { OutputImage } from '@bromsilber/engine/types/image'
import type { PrinterCalibration } from './fit.ts'
import { decodeTable } from './table.ts'

type Pixels = OutputImage['data']

/** Returns a new image of the same size and sample type. The image must be sRGB: that is the space the chart was printed in. */
export function applyCalibration(image: OutputImage, calibration: Pick<PrinterCalibration, 'table'>): OutputImage {
  if (image.colorSpace !== 'srgb') throw new Error('printer calibration applies to sRGB images only')
  const { data, channels } = image
  if (data.length !== image.width * image.height * channels) throw new Error('printer calibration: the image data does not match its size')
  const size = calibration.table.size
  const max = data instanceof Float32Array ? 1 : data instanceof Uint16Array ? 65535 : 255
  const lut = Float32Array.from(decodeTable(calibration.table), v => (v / 65535) * max)
  const out = data.slice()
  if (data instanceof Float32Array) interpolateFloats(data, out as Float32Array, channels, lut, size)
  else interpolateIntegers(data, out as Uint8ClampedArray | Uint16Array, channels, lut, size, max)
  return { ...image, data: out }
}

/** Integer images find cell and fraction of each channel value in a table made once. */
function interpolateIntegers(data: Pixels, out: Uint8ClampedArray | Uint16Array, channels: number, lut: Float32Array, size: number, max: number): void {
  const cells = new Int32Array(max + 1), fractions = new Float32Array(max + 1)
  for (let v = 0; v <= max; v++) {
    const x = (v / max) * (size - 1)
    cells[v] = Math.min(size - 2, Math.floor(x))
    fractions[v] = x - cells[v]
  }
  // Writing bytes is much faster than Uint8ClampedArray; no clamping is needed because interpolation stays within the table's range.
  const target = out instanceof Uint16Array ? out : new Uint8Array(out.buffer, out.byteOffset, out.length)
  const sr = size * size * 3, sg = size * 3
  for (let o = 0; o < data.length; o += channels) {
    const r = data[o], g = data[o + 1], b = data[o + 2]
    tetrahedron(target, o, lut, size, cells[r] * sr + cells[g] * sg + cells[b] * 3, fractions[r], fractions[g], fractions[b], 0.5)
  }
}

/** Clamped to 0..1; NaN counts as 0, because it cannot index the table. */
const unit = (v: number): number => (v > 0 ? Math.min(1, v) : 0)

function interpolateFloats(data: Float32Array, out: Float32Array, channels: number, lut: Float32Array, size: number): void {
  const last = size - 1
  for (let o = 0; o < data.length; o += channels) {
    const x = unit(data[o]) * last
    const y = unit(data[o + 1]) * last
    const z = unit(data[o + 2]) * last
    const i = Math.min(size - 2, Math.floor(x)), j = Math.min(size - 2, Math.floor(y)), k = Math.min(size - 2, Math.floor(z))
    tetrahedron(out, o, lut, size, (i * size * size + j * size + k) * 3, x - i, y - j, z - k, 0)
  }
}

/**
 * The cube splits into six tetrahedra along its grey diagonal; walk from the low corner `p0` along the largest fraction first.
 * `half` rounds integer outputs, which otherwise truncate.
 */
function tetrahedron(
  out: Uint8Array | Uint16Array | Float32Array,
  o: number,
  lut: Float32Array,
  size: number,
  p0: number,
  fr: number,
  fg: number,
  fb: number,
  half: number,
): void {
  const sr = size * size * 3, sg = size * 3, sb = 3
  let first: number, second: number, high: number, middle: number, low: number
  if (fr >= fg) {
    if (fg >= fb) { first = sr; second = sg; high = fr; middle = fg; low = fb }
    else if (fr >= fb) { first = sr; second = sb; high = fr; middle = fb; low = fg }
    else { first = sb; second = sr; high = fb; middle = fr; low = fg }
  } else if (fr >= fb) { first = sg; second = sr; high = fg; middle = fr; low = fb }
  else if (fg >= fb) { first = sg; second = sb; high = fg; middle = fb; low = fr }
  else { first = sb; second = sg; high = fb; middle = fg; low = fr }
  const p1 = p0 + first, p2 = p1 + second, p3 = p0 + sr + sg + sb
  const w0 = 1 - high, w1 = high - middle, w2 = middle - low
  out[o] = w0 * lut[p0] + w1 * lut[p1] + w2 * lut[p2] + low * lut[p3] + half
  out[o + 1] = w0 * lut[p0 + 1] + w1 * lut[p1 + 1] + w2 * lut[p2 + 1] + low * lut[p3 + 1] + half
  out[o + 2] = w0 * lut[p0 + 2] + w1 * lut[p1 + 2] + w2 * lut[p2 + 2] + low * lut[p3 + 2] + half
}
