/** A small bright lamp seen through this film: the light that returns from the back of the base, from the film's own numbers. */
import type { FilmStock } from '@bromsilber/engine/types/film'
import { haloProfile } from './numbers.ts'
import { peakNm } from './spectra.ts'

export const HALO_VIEW_UM = 1100
/** How much brighter than mid grey the lamp is: seven stops. */
const LAMP = 128
const LAMP_RADIUS_UM = 55

/** Returned light per pixel relative to the lamp, for a square of `size` pixels spanning `HALO_VIEW_UM`. */
export function haloField(film: FilmStock, size: number): Float32Array {
  const step = HALO_VIEW_UM / size
  // Radial profile, normalised so that ∫ value · 2πr dr = 1.
  const reach = HALO_VIEW_UM
  const profile = Array.from({ length: Math.ceil(reach / step) + 2 }, (_, i) => haloProfile(i * step, film))
  const area = profile.reduce((sum, v, i) => sum + v * 2 * Math.PI * Math.max(i, 0.125) * step * step, 0) || 1
  const source: [number, number][] = []
  const radius = LAMP_RADIUS_UM / step
  for (let y = -Math.ceil(radius); y <= radius; y++) for (let x = -Math.ceil(radius); x <= radius; x++) if (x * x + y * y <= radius * radius) source.push([x, y])
  const field = new Float32Array(size * size)
  const centre = (size - 1) / 2
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0
      for (const [sx, sy] of source) {
        const r = Math.hypot(x - centre - sx, y - centre - sy)
        const i = Math.floor(r)
        if (i + 1 < profile.length) sum += profile[i] + (r - i) * (profile[i + 1] - profile[i])
      }
      field[y * size + x] = (sum / area) * step * step
    }
  }
  return field
}

/** RGBA pixels of the lamp and its halo. Each layer returns its own share, shown in the colour it records. */
export function haloImage(film: FilmStock, size: number): Uint8ClampedArray<ArrayBuffer> {
  const field = haloField(film, size)
  const gain: [number, number, number] = [0, 0, 0]
  for (const e of film.emulsions) {
    const nm = peakNm(e.sensitivity)
    const channel = nm > 590 ? 0 : nm > 490 ? 1 : 2
    gain[channel] = Math.max(gain[channel], film.halation.gain[e.lane])
  }
  const mono = film.kind.startsWith('bw')
  const white = Math.max(...gain)
  const out = new Uint8ClampedArray(size * size * 4)
  const centre = (size - 1) / 2
  const lamp = (LAMP_RADIUS_UM / HALO_VIEW_UM) * size
  for (let i = 0; i < field.length; i++) {
    const r = Math.hypot((i % size) - centre, Math.floor(i / size) - centre)
    const direct = Math.min(1, Math.max(0, lamp - r + 0.5))
    for (let c = 0; c < 3; c++) {
      const light = direct * LAMP + field[i] * LAMP * (mono ? white : gain[c]) * 8
      out[i * 4 + c] = 255 * (1 - Math.exp(-light * 0.9))
    }
    out[i * 4 + 3] = 255
  }
  return out
}
