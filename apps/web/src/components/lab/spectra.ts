/** Spectra of the lab: dyes, sensitising bands, masks and the colour they have in white light. */
import { GRID, integrate, onGrid } from '@bromsilber/engine/spectral/grid'
import { illuminant, observer } from '@bromsilber/engine/spectral/tables'
import type { Points } from '@bromsilber/engine/types/common'
import { MEASURED_DYES, ORANGE_MASK } from './dyes.data.ts'

const NM = Array.from({ length: 36 }, (_, i) => 380 + i * 10)
const round = (v: number, digits = 3) => +v.toFixed(digits)
const fromRow = (row: number[]): Points => NM.map((nm, i) => [nm, row[i]])

/** A smooth band: peak 1 at `peak`, `left`/`right` are the Gaussian sigmas towards short and long wavelengths. */
export const band = (peak: number, left: number, right = left): number[] =>
  NM.map(nm => round(Math.exp(-0.5 * ((nm - peak) / (nm < peak ? left : right)) ** 2)))

const sum = (...rows: number[][]): number[] => {
  const s = NM.map((_, i) => rows.reduce((a, r) => a + r[i], 0))
  const max = Math.max(...s)
  return s.map(v => round(v / max))
}

export type DyeFamily = 'measured' | 'invented' | 'silver'

export interface Dye {
  id: string
  /** Stored in the film file (`image.name`); the label on screen is translated from the id. */
  name: string
  family: DyeFamily
  type: 'dye' | 'silver'
  density: Points
}

const dye = (id: string, name: string, family: DyeFamily, row: number[], type: 'dye' | 'silver' = 'dye'): Dye => ({ id, name, family, type, density: fromRow(row) })
const measured = (stock: keyof typeof MEASURED_DYES, label: string): Dye[] =>
  (['cyan', 'magenta', 'yellow'] as const).map(c => dye(`${stock}-${c}`, `${label} ${c}`, 'measured', MEASURED_DYES[stock][c]))

export const DYES: Dye[] = [
  ...measured('vision3', 'Vision3'),
  ...measured('ektachrome', 'Ektachrome'),
  ...measured('velvia', 'Velvia'),
  ...measured('kodachrome', 'Kodachrome'),
  ...measured('aerochrome', 'Aerochrome'),
  dye('vermilion', 'Vermilion', 'invented', sum(band(520, 90, 48), band(440, 45).map(v => v * 0.8))),
  dye('teal', 'Teal', 'invented', band(665, 72, 90)),
  dye('emerald', 'Emerald', 'invented', sum(band(420, 45, 40), band(655, 45, 70))),
  dye('cobalt', 'Cobalt', 'invented', band(595, 55, 45)),
  dye('rose', 'Rose', 'invented', band(510, 28)),
  dye('amber', 'Amber', 'invented', band(455, 40, 32)),
  dye('silver', 'Silver', 'silver', NM.map(() => 1), 'silver'),
  dye('silver-warm', 'Warm silver', 'silver', NM.map(nm => round(1 - (0.28 * (nm - 380)) / 350)), 'silver'),
  dye('silver-cold', 'Blue-black silver', 'silver', NM.map(nm => round(0.82 + (0.18 * (nm - 380)) / 350)), 'silver'),
]

export const dyeById = (id: string): Dye => DYES.find(d => d.id === id) ?? DYES[0]

/** The library dye whose spectrum is closest to this one, if it is (nearly) the same. */
export function matchDye(density: Points): string | undefined {
  const a = onGrid(density)
  let best: { id: string; error: number } | undefined
  for (const d of DYES) {
    const b = onGrid(d.density)
    const error = a.reduce((e, v, i) => e + (v - b[i]) ** 2, 0) / a.length
    if (!best || error < best.error) best = { id: d.id, error }
  }
  return best && best.error < 4e-4 ? best.id : undefined
}

/* ------------------------------------------------------------------ spectral sensitivity */

export interface Sensitisation {
  id: 'blue' | 'green' | 'red' | 'panchromatic' | 'orthochromatic' | 'deep-red' | 'ultraviolet' | 'cyan'
  log: Points
}

const logBand = (energy: number[]): Points => NM.map((nm, i) => [nm, round(Math.max(-4, Math.log10(Math.max(energy[i], 1e-4))), 2)])
/** Flat between `from` and `to` with soft edges. */
const plateau = (from: number, to: number, soft = 14): number[] =>
  NM.map(nm => (nm < from ? Math.exp(-0.5 * ((nm - from) / soft) ** 2) : nm > to ? Math.exp(-0.5 * ((nm - to) / soft) ** 2) : 1))

export const SENSITISATIONS: Sensitisation[] = [
  { id: 'blue', log: logBand(band(445, 40, 30)) },
  { id: 'green', log: logBand(band(548, 30, 28)) },
  { id: 'red', log: logBand(band(640, 34, 24)) },
  { id: 'panchromatic', log: logBand(plateau(410, 640)) },
  { id: 'orthochromatic', log: logBand(plateau(400, 560)) },
  { id: 'deep-red', log: logBand(band(710, 22, 30)) },
  { id: 'ultraviolet', log: logBand(band(385, 40, 20)) },
  { id: 'cyan', log: logBand(band(495, 28)) },
]
export const sensitisation = (id: Sensitisation['id']): Points => SENSITISATIONS.find(s => s.id === id)!.log.map(p => [...p])

/** Energy sensitivity on GRID, peak 1. */
export function relativeSensitivity(log: Points): Float64Array {
  const s = onGrid(log, -12).map(v => 10 ** v)
  const max = Math.max(...s) || 1
  return s.map(v => v / max)
}

/** Wavelength where a layer is most sensitive (centre of mass of the upper half). */
export function peakNm(log: Points): number {
  const s = relativeSensitivity(log)
  let sum = 0, weight = 0
  s.forEach((v, i) => { if (v > 0.5) { sum += GRID[i] * v; weight += v } })
  return weight ? sum / weight : 550
}

/** How broad the sensitisation is: width in nm above half the peak. */
export const widthNm = (log: Points): number => relativeSensitivity(log).filter(v => v > 0.5).length * 5

export type ColourWord = 'ultraviolet' | 'blue' | 'cyan' | 'green' | 'red' | 'deepRed' | 'panchromatic' | 'orthochromatic'

/** The everyday word for what a layer sees. */
export function sensitivityWord(log: Points): ColourWord {
  const s = relativeSensitivity(log)
  const at = (nm: number) => s[Math.round((nm - 380) / 5)]
  const peak = peakNm(log)
  if (widthNm(log) >= 130) return at(620) > 0.3 && at(450) > 0.3 ? 'panchromatic' : peak < 590 ? 'orthochromatic' : 'red'
  if (peak < 405) return 'ultraviolet'
  if (peak < 480) return 'blue'
  if (peak < 515) return 'cyan'
  if (peak < 590) return 'green'
  if (peak < 675) return 'red'
  return 'deepRed'
}

/* ------------------------------------------------------------------ base and mask */

export type BaseTint = 'clear' | 'orange' | 'grey' | 'lavender' | 'blue'

const flat = (v: number) => NM.map(() => v)
export const BASES: Record<BaseTint, Points> = {
  clear: fromRow(flat(0.08)),
  orange: fromRow(ORANGE_MASK),
  grey: fromRow(flat(0.3)),
  lavender: fromRow(band(560, 70).map(v => round(0.12 + 0.28 * v))),
  blue: fromRow(band(620, 90, 80).map(v => round(0.08 + 0.45 * v))),
}

export function baseTint(dmin: Points): BaseTint | undefined {
  const a = onGrid(dmin)
  return (Object.keys(BASES) as BaseTint[]).find(k => onGrid(BASES[k]).every((v, i) => Math.abs(v - a[i]) < 0.02))
}

/* ------------------------------------------------------------------ colour on screen */

const D65 = illuminant('D65')
const gamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const byte = (v: number) => Math.round(Math.min(1, Math.max(0, gamma(Math.max(0, v)))) * 255)

function xyzToLinear(x: number, y: number, z: number): [number, number, number] {
  return [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z]
}

export type Rgb = [number, number, number]
export const css = ([r, g, b]: Rgb, alpha = 1) => (alpha === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha})`)

/** Colour of white light (D65) after passing a layer with this spectral density. */
export function transmittedRgb(density: Points, amount = 1): Rgb {
  const d = onGrid(density)
  const T = d.map(v => 10 ** (-v * amount))
  const rgb = xyzToLinear(integrate(D65, T, observer.x), integrate(D65, T, observer.y), integrate(D65, T, observer.z))
  return [byte(rgb[0]), byte(rgb[1]), byte(rgb[2])]
}

/** Colour of light of one wavelength, as bright as a screen can show it. */
export function wavelengthRgb(nm: number): Rgb {
  const i = Math.min(GRID.length - 1, Math.max(0, Math.round((nm - 380) / 5)))
  const rgb = xyzToLinear(observer.x[i], observer.y[i], observer.z[i]).map(v => Math.max(0, v))
  const max = Math.max(...rgb, 1e-9)
  // Keep the ends of the spectrum visible but dimmer, as the eye sees them.
  const dim = 0.45 + 0.55 * Math.min(1, observer.y[i] * 3 + observer.z[i])
  return [byte((rgb[0] / max) * dim + 0.02), byte((rgb[1] / max) * dim + 0.02), byte((rgb[2] / max) * dim + 0.02)]
}
