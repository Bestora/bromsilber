/** The picture of a printed chart, from a camera or a scanner, and how to read values out of it. */
import type { Mat3 } from '@bromsilber/engine/types/common'
import type { SourceImage } from '@bromsilber/engine/types/image'
import { srgbDecode } from './color.ts'

export interface ChartCapture {
  width: number
  height: number
  channels: 3 | 4
  /** Integers span their full range; floats are 0..1 with 1 = clipping. */
  data: Uint8Array | Uint8ClampedArray | Uint16Array | Float32Array
  /** 'linear' for demosaiced RAW data, 'srgb' for scans, JPEG and TIFF files. */
  transfer: 'linear' | 'srgb'
  /** Linear RGB of this file → XYZ. Defaults to sRGB; for camera RAW data pass the camera matrix. */
  toXyz?: Mat3
}

export interface Gray {
  width: number
  height: number
  data: Float32Array
}

/** Returns the stored values scaled to 0..1 and a function that linearises them. */
export function decoding(capture: ChartCapture): { scale: number; linear: (v: number) => number } {
  const { data, transfer } = capture
  const max = data instanceof Float32Array ? 1 : data instanceof Uint16Array ? 65535 : 255
  if (transfer === 'linear') return { scale: 1 / max, linear: v => v }
  if (max === 1) return { scale: 1, linear: srgbDecode }
  const table = Float64Array.from({ length: max + 1 }, (_, i) => srgbDecode(i / max))
  return { scale: 1 / max, linear: v => table[Math.round(v * max)] }
}

/** Square root of linear luminance: roughly perceptual, so one threshold ratio works in light and shadow. */
export function toGray(capture: ChartCapture): Gray {
  const { width, height, channels, data } = capture
  const { scale, linear } = decoding(capture)
  const out = new Float32Array(width * height)
  for (let i = 0; i < out.length; i++) {
    const o = i * channels
    const y = 0.25 * linear(data[o] * scale) + 0.65 * linear(data[o + 1] * scale) + 0.1 * linear(data[o + 2] * scale)
    out[i] = Math.sqrt(Math.max(0, y))
  }
  return { width, height, data: out }
}

/** Bilinear value at a position where (0.5, 0.5) is the centre of the first pixel. */
export function grayAt(gray: Gray, x: number, y: number): number {
  const { width, height, data } = gray
  const fx = Math.min(width - 1.001, Math.max(0, x - 0.5)), fy = Math.min(height - 1.001, Math.max(0, y - 0.5))
  const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy
  const i = iy * width + ix
  return (data[i] * (1 - tx) + data[i + 1] * tx) * (1 - ty) + (data[i + width] * (1 - tx) + data[i + width + 1] * tx) * ty
}

/**
 * A capture from a decoded RAW file at half resolution (one RGB pixel per Bayer quad), which is far more than a chart needs.
 * Lens shading maps are left out: the white patches of the chart measure the falloff anyway.
 * The EXIF orientation is not applied (the markers give the rotation), so picture coordinates such as `greyCard` are in sensor orientation.
 */
export function captureFromSource(source: SourceImage): ChartCapture {
  const { data, black, white, width } = source
  const bayer = source.layout === 'bayer'
  const step = bayer ? 2 : 1
  const w = Math.floor(source.width / step), h = Math.floor(source.height / step)
  const out = new Float32Array(w * h * 3)
  const count = [0, 0, 0]
  for (const c of source.cfa ?? []) count[c]++
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 3
      if (!bayer) {
        for (let c = 0; c < 3; c++) out[o + c] = (data[o + c] - black[c]) / (white[c] - black[c])
        continue
      }
      for (let q = 0; q < 4; q++) {
        const c = source.cfa![q]
        const v = data[(2 * y + (q >> 1)) * width + 2 * x + (q & 1)]
        out[o + c] += (v - black[q]) / (white[q] - black[q]) / count[c]
      }
    }
  }
  return { width: w, height: h, channels: 3, data: out, transfer: 'linear', toXyz: source.color.toXyz }
}
