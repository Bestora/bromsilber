/** The two synthetic scenes: a colour chart from measured reflectances and a grey wedge around 18 %. */
import checker from './data/colorchecker.json' with { type: 'json' }
import { colorOf } from './colorimetry.ts'
import type { LinearImage } from './radiance.ts'
import type { Vec3 } from '../../packages/engine/src/types/common.ts'

/** Light on the chart: mid-morning daylight, the balance light of daylight film. */
export const CHART_KELVIN = 5503

function canvas(width: number, height: number, level: number): LinearImage & { fill(x: number, y: number, w: number, h: number, rgb: Vec3 | number): void } {
  const data = new Float32Array(width * height * 3).fill(level)
  return {
    width, height, data,
    fill(x, y, w, h, value) {
      const rgb = typeof value === 'number' ? [value, value, value] : value
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data.set(rgb, (j * width + i) * 3)
    },
  }
}

/** Exposure of step `s` stops from mid grey, as a scene value. */
export const grey = (stops: number): number => 0.18 * 2 ** stops

/**
 * The 24 patches of a ColorChecker Classic on a black board on an 18 % grey card, and below it a wedge of 13 steps from
 * −6 to +6 stops. The wedge goes beyond what a reflective chart can show: its upper steps are lights.
 */
export function colorChart(): LinearImage {
  const c = canvas(768, 512, 0.18)
  const [w, h, gap] = [96, 80, 8]
  const left = (768 - 6 * w - 7 * gap) / 2, top = 24
  c.fill(left, top, 6 * w + 7 * gap, 4 * h + 5 * gap, 0.012)
  checker.patches.forEach((patch, i) => {
    c.fill(left + gap + (i % 6) * (w + gap), top + gap + Math.floor(i / 6) * (h + gap), w, h, colorOf(patch.reflectance, CHART_KELVIN).rgb)
  })
  // The dark frame keeps the middle step, which is as grey as the card, visible as a step.
  const step = 48, wedge = (768 - 13 * step) / 2
  c.fill(wedge - 4, 420, 13 * step + 8, 68, 0.012)
  for (let i = 0; i < 13; i++) c.fill(wedge + i * step, 424, step, 60, grey(i - 6))
  return c
}

/** Above: 17 steps of one stop from −8 to +8. Below: the same range as a continuous ramp. Around them: 18 % grey. */
export function greyWedge(): LinearImage {
  const c = canvas(768, 512, 0.18)
  const step = 44, left = (768 - 17 * step) / 2
  for (const y of [60, 276]) c.fill(left - 4, y, 17 * step + 8, 176, 0.012)
  for (let i = 0; i < 17; i++) c.fill(left + i * step, 64, step, 168, grey(i - 8))
  const width = 17 * step
  // The centre of each step lies under the ramp at the same value.
  for (let x = 0; x < width; x++) c.fill(left + x, 280, 1, 168, grey(((x + 0.5) / width) * 17 - 8.5))
  // Notches mark mid grey.
  c.fill(left + 8 * step + step / 2 - 2, 244, 4, 8, 0.012)
  c.fill(left + 8 * step + step / 2 - 2, 260, 4, 8, 0.012)
  return c
}
