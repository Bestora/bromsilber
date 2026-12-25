/**
 * Geometry of dodging and burning (`LocalExposure`). All positions refer to the upright, cropped picture:
 *
 *  - `x`, `y`: share of width and height. Centre of a circle; middle of a gradient's fade.
 *  - `size`: share of the long side. Radius of a circle; length of a gradient's fade.
 *  - `angle`: degrees, clockwise. 0 = full effect at the top, fading towards the bottom. Gradients only.
 *  - `feather`: 0..1, circles only. The edge fades from radius·(1 − feather) to radius·(1 + feather).
 */
import type { LocalExposure } from '@bromsilber/engine/types/recipe'

export interface Size { width: number; height: number }
export interface Point { x: number; y: number }

export const STOPS_RANGE = { min: -3, max: 3, step: 1 / 6 } as const
export const SIZE_RANGE = { min: 0.03, max: 1.2 } as const

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const long = (s: Size) => Math.max(s.width, s.height)

/* Where the next circle and gradient go: far enough apart that their labels on a phone do not cover each other. */
const CIRCLES = [[0.5, 0.5], [0.76, 0.5], [0.24, 0.5], [0.5, 0.8]] as const
/** y and angle: from the top, from the bottom, and two between. */
const GRADIENTS = [[0.3, 0], [0.72, 180], [0.48, 0], [0.56, 180]] as const

/** New areas are placed where one usually needs them: a face to dodge in the middle, a sky to burn at the top. */
export function newArea(shape: LocalExposure['shape'], stops: number, existing = 0): LocalExposure {
  const [x, y] = CIRCLES[existing % 4]
  const [at, angle] = GRADIENTS[existing % 4]
  return shape === 'circle'
    ? { shape, x, y, size: 0.16, feather: 0.5, stops }
    : { shape, x: 0.5, y: at, size: 0.3, angle, feather: 0.5, stops }
}

export const move = (area: LocalExposure, x: number, y: number): LocalExposure => ({ ...area, x: clamp(x, 0, 1), y: clamp(y, 0, 1) })

export const resize = (area: LocalExposure, size: number): LocalExposure => ({ ...area, size: clamp(size, SIZE_RANGE.min, SIZE_RANGE.max) })

export const withStops = (area: LocalExposure, stops: number): LocalExposure =>
  ({ ...area, stops: clamp(Math.round(stops * 12) / 12, STOPS_RANGE.min, STOPS_RANGE.max) })

/** Unit vector (pixels) from the full effect towards no effect. */
export function fadeDirection(angle = 0): Point {
  const a = (angle * Math.PI) / 180
  return { x: -Math.sin(a) || 0, y: Math.cos(a) }
}

/** Where the handle sits, in pixels of a picture of this size: on the circle's right edge, or at the end of the fade. */
export function handleAt(area: LocalExposure, picture: Size): Point {
  const centre = { x: area.x * picture.width, y: area.y * picture.height }
  const length = area.size * long(picture)
  if (area.shape === 'circle') return { x: centre.x + length, y: centre.y }
  const d = fadeDirection(area.angle)
  return { x: centre.x + (d.x * length) / 2, y: centre.y + (d.y * length) / 2 }
}

/** The handle dragged to `p` (pixels): a circle changes its radius, a gradient its length and direction. */
export function dragHandle(area: LocalExposure, picture: Size, p: Point): LocalExposure {
  const dx = p.x - area.x * picture.width
  const dy = p.y - area.y * picture.height
  const distance = Math.hypot(dx, dy)
  if (area.shape === 'circle') return resize(area, distance / long(picture))
  let angle = (Math.atan2(-dx, dy) * 180) / Math.PI
  // Level and upright fades are what people want most: catch them.
  const quarter = Math.round(angle / 90) * 90
  if (Math.abs(angle - quarter) < 4) angle = quarter
  const degrees = (Math.round(angle) + 360) % 360
  return { ...resize(area, (distance * 2) / long(picture)), angle: distance > 0 ? degrees : area.angle }
}

const smooth = (from: number, to: number, v: number) => {
  const t = clamp((v - from) / (to - from || 1e-9), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Share of the area's stops that reaches the picture point (px, py), 0..1. */
export function weight(area: LocalExposure, picture: Size, px: number, py: number): number {
  const dx = px - area.x * picture.width
  const dy = py - area.y * picture.height
  const length = area.size * long(picture)
  if (area.shape === 'circle') return 1 - smooth(length * (1 - area.feather), length * (1 + area.feather), Math.hypot(dx, dy))
  const d = fadeDirection(area.angle)
  return 1 - smooth(-length / 2, length / 2, dx * d.x + dy * d.y)
}
