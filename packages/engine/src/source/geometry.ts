/**
 * Where the negative comes from on the sensor. A negative pixel is exactly one sensor pixel: orientation, quarter turns and crop
 * only permute indices, nothing is resampled.
 */
import type { SourceImage } from '../types/image.ts'
import { FORMAT_MM, type FrameSettings } from '../types/recipe.ts'

/**
 * Integer map from negative pixel (i, j) to sensor pixel (x, y): x = x0 + xx·i + xy·j, y = y0 + yx·i + yy·j.
 * The four factors form a signed permutation matrix, so its inverse is its transpose.
 */
export interface SensorMap {
  xx: number
  xy: number
  x0: number
  yx: number
  yy: number
  y0: number
}

export interface FrameGeometry {
  /** Upright, cropped negative in full-resolution pixels. */
  frameWidth: number
  frameHeight: number
  /** µm on the film per negative pixel. */
  umPerPixel: number
  sensorWidth: number
  sensorHeight: number
  map: SensorMap
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** EXIF orientation 1..8 as a map from upright pixel to sensor pixel, for a sensor of w × h. */
function exifMap(orientation: number, w: number, h: number): SensorMap {
  const r = w - 1
  const b = h - 1
  switch (orientation) {
    case 2: return { xx: -1, xy: 0, x0: r, yx: 0, yy: 1, y0: 0 }
    case 3: return { xx: -1, xy: 0, x0: r, yx: 0, yy: -1, y0: b }
    case 4: return { xx: 1, xy: 0, x0: 0, yx: 0, yy: -1, y0: b }
    case 5: return { xx: 0, xy: 1, x0: 0, yx: 1, yy: 0, y0: 0 }
    case 6: return { xx: 0, xy: 1, x0: 0, yx: -1, yy: 0, y0: b }
    case 7: return { xx: 0, xy: -1, x0: r, yx: -1, yy: 0, y0: b }
    case 8: return { xx: 0, xy: -1, x0: r, yx: 1, yy: 0, y0: 0 }
    default: return { xx: 1, xy: 0, x0: 0, yx: 0, yy: 1, y0: 0 }
  }
}

/**
 * Size, scale and sensor mapping of the negative. The crop refers to the picture as the user sees it, after orientation and turns.
 * The long side of the picture lies along the long side of the format, and the picture is as large as fits inside the format.
 */
export function frameGeometry(source: Pick<SourceImage, 'width' | 'height' | 'orientation'>, frame: FrameSettings): FrameGeometry {
  const { width: sensorWidth, height: sensorHeight, orientation } = source
  let map = exifMap(orientation, sensorWidth, sensorHeight)
  let width = orientation >= 5 ? sensorHeight : sensorWidth
  let height = orientation >= 5 ? sensorWidth : sensorHeight

  for (let turn = 0; turn < (frame.turns ?? 0); turn++) {
    // A clockwise quarter turn: pixel (i, j) of the turned picture was pixel (j, height − 1 − i).
    const { xx, xy, x0, yx, yy, y0 } = map
    map = { xx: -xy, xy: xx, x0: x0 + xy * (height - 1), yx: -yy, yy: yx, y0: y0 + yy * (height - 1) }
    ;[width, height] = [height, width]
  }

  const crop = frame.crop ?? { x: 0, y: 0, width: 1, height: 1 }
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)))
  const frameWidth = clamp(crop.width * width, Math.min(2, width), width)
  const frameHeight = clamp(crop.height * height, Math.min(2, height), height)
  const cx = clamp(crop.x * width, 0, width - frameWidth)
  const cy = clamp(crop.y * height, 0, height - frameHeight)
  map.x0 += map.xx * cx + map.xy * cy
  map.y0 += map.yx * cx + map.yy * cy

  const [longMm, shortMm] = FORMAT_MM[frame.format]
  const umPerPixel = 1000 * Math.min(longMm / Math.max(frameWidth, frameHeight), shortMm / Math.min(frameWidth, frameHeight))
  return { frameWidth, frameHeight, umPerPixel, sensorWidth, sensorHeight, map }
}

/** Sensor pixel under negative pixel (i, j). */
export function sensorPixel({ map }: FrameGeometry, i: number, j: number): [number, number] {
  return [map.x0 + map.xx * i + map.xy * j, map.y0 + map.yx * i + map.yy * j]
}

/** Negative pixel that shows sensor pixel (x, y); outside the frame for cropped parts. */
export function negativePixel({ map }: FrameGeometry, x: number, y: number): [number, number] {
  const dx = x - map.x0
  const dy = y - map.y0
  // + 0 turns the -0 of a mirrored axis into 0
  return [map.xx * dx + map.yx * dy + 0, map.xy * dx + map.yy * dy + 0]
}

/** Sensor rectangle covered by a rectangle of the negative. */
export function sensorRect(g: FrameGeometry, { x, y, width, height }: Rect): Rect {
  const [ax, ay] = sensorPixel(g, x, y)
  const [bx, by] = sensorPixel(g, x + width - 1, y + height - 1)
  return { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax) + 1, height: Math.abs(by - ay) + 1 }
}

/** Index into 0..n−1 mirrored at the borders, the edge pixel repeated (… 1 0 | 0 1 2 …). */
export function mirrorIndex(i: number, n: number): number {
  const m = ((i % (2 * n)) + 2 * n) % (2 * n)
  return m < n ? m : 2 * n - 1 - m
}
