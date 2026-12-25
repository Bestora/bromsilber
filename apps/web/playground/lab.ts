/**
 * The emulsion lab on its own. Curves and validation are the engine's real code. The test picture is a stand-in: the same film
 * model run pixel by pixel on a painted scene (no optics beyond a glow for halation), so that every change can be seen
 * without the GPU engine. `?film=night` starts from a template, `?lang=de` switches the language.
 */
import { createPinia } from 'pinia'
import { createApp, h } from 'vue'
import { compileFilm } from '@bromsilber/engine/film/compile'
import { filmCurves } from '@bromsilber/engine/film/curves'
import { developEven } from '@bromsilber/engine/film/neutral'
import { validateFilm } from '@bromsilber/engine/film/validate'
import { GRID, integrate, onGrid } from '@bromsilber/engine/spectral/grid'
import { illuminant } from '@bromsilber/engine/spectral/tables'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { Vec4 } from '@bromsilber/engine/types/common'
import '../src/styles/index.css'
import { i18n, setLanguage } from '../src/i18n.ts'
import UiToast from '../src/components/ui/UiToast.vue'
import LabWorkbench from '../src/components/lab/LabWorkbench.vue'
import { createDraft } from '../src/components/lab/draft.ts'
import { TEMPLATES, type TemplateId } from '../src/components/lab/templates.ts'
import type { LabServices, Scene } from '../src/components/lab/services.ts'
import { paintScene } from '../src/engine/fake.ts'

const query = new URLSearchParams(location.search)
if (query.get('lang')) setLanguage(query.get('lang') as 'en' | 'de')

const compile = (film: FilmStock) => compileFilm(film, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 1 / 125 })

/* ------------------------------------------------------------------ stand-in test picture */

const bump = (peak: number, width: number) => Float64Array.from(GRID, nm => Math.exp(-0.5 * ((nm - peak) / width) ** 2))
/** Three smooth primaries of a scene, and three narrow scanner channels. */
const PRIMARIES = [bump(625, 40), bump(540, 40), bump(455, 35)]
const SCANNER = [bump(660, 14), bump(545, 16), bump(445, 16)]
const D65 = illuminant('D65')

function develop(film: FilmStock, scene: Scene, width: number, height: number): ImageData {
  const compiled = compile(film)
  const painted = paintScene(scene === 'current' ? 'landscape' : scene, width, height)
  const source = painted.getContext('2d')!.getImageData(0, 0, width, height).data
  const warm = scene === 'night' ? [1.25, 0.95, 0.6] : [1, 1, 1]
  const tungsten = film.balanceKelvin < 4000 ? [0.62, 1, 1.75] : [1, 1, 1]
  const response = [0, 1, 2, 3].map(lane => {
    const e = film.emulsions.find(x => x.lane === lane)
    if (!e) return [0, 0, 0]
    const s = onGrid(e.sensitivity, -12).map(v => 10 ** v)
    const parts = PRIMARIES.map(p => integrate(s, p))
    const sum = parts.reduce((a, b) => a + b, 0) || 1
    return parts.map(v => v / sum)
  })

  const n = width * height
  const H = new Float32Array(n * 4)
  const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
  for (let i = 0; i < n; i++) {
    // Lamps and the sun are far brighter than the paint can say.
    const lamp = scene === 'night' || scene === 'landscape' ? (Math.max(source[i * 4], source[i * 4 + 1], source[i * 4 + 2]) > 236 ? 12 : 1) : 1
    const rgb = [0, 1, 2].map(c => linear(source[i * 4 + c]) * warm[c] * tungsten[c] * lamp)
    for (let lane = 0; lane < 4; lane++) {
      const w = response[lane]
      H[i * 4 + lane] = (compiled.midExposure / 0.18) * (w[0] * rgb[0] + w[1] * rgb[1] + w[2] * rgb[2]) * (scene === 'night' ? 1.6 : 1)
    }
  }

  // Halation: light returning from the back of the base.
  const glow = blur(H, width, height, Math.round(width / 70))
  for (let i = 0; i < n * 4; i++) {
    const g = film.halation.gain[i % 4] * 1.6
    H[i] = (H[i] + g * glow[i]) / (1 + g * 0.25)
  }

  const dyes = compiled.dyesGrid
  const spectrum = (amount: Vec4) => Float64Array.from(GRID, (_, k) => 10 ** -(compiled.dminGrid[k] + amount[0] * dyes[0][k] + amount[1] * dyes[1][k] + amount[2] * dyes[2][k] + amount[3] * dyes[3][k]))
  const scan = (T: Float64Array) => SCANNER.map(s => -Math.log10(integrate(s, T) / integrate(s)))
  const even = (h: number) => scan(spectrum(developEven(compiled, [h, h, h, h]).amount))
  const steps = Array.from({ length: 81 }, (_, i) => Math.log10(compiled.midExposure) - 3.5 + i * 0.08)
  const neutral = steps.map(x => even(10 ** x))
  const reversal = compiled.reversal
  const invert = (d: number, c: number) => {
    const sign = reversal ? -1 : 1
    let i = 1
    while (i < steps.length - 1 && sign * neutral[i][c] < sign * d) i++
    const a = neutral[i - 1][c], b = neutral[i][c]
    const f = b === a ? 0 : Math.min(1, Math.max(0, (d - a) / (b - a)))
    return steps[i - 1] + f * 0.08 - Math.log10(compiled.midExposure)
  }
  const tone = (v: number) => {
    const x = v <= 0 ? 0 : (v * 1.15) / (1 + v * 0.35)
    return 255 * Math.min(1, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)
  }

  const out = new ImageData(width, height)
  const cache = new Map<string, number[]>()
  const bw = film.kind.startsWith('bw')
  const grain = filmCurves(compiled, '35mm').rmsGranularity / 1000
  let seed = 1
  const noise = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) - 0.5
  for (let i = 0; i < n; i++) {
    const h4: Vec4 = [H[i * 4], H[i * 4 + 1], H[i * 4 + 2], H[i * 4 + 3]]
    const key = h4.map(v => Math.round(Math.log2(v + 1e-9) * 6)).join()
    let rgb = cache.get(key)
    if (!rgb) {
      const d = scan(spectrum(developEven(compiled, h4).amount))
      rgb = [0, 1, 2].map(c => 0.18 * 10 ** (invert(d[c], c) * (reversal ? 1.15 : 1)))
      cache.set(key, rgb)
    }
    const speckle = noise() * grain * 14
    const [r, g, b] = rgb.map(v => v * 10 ** (speckle + noise() * grain * (bw ? 0 : 5)))
    const grey = 0.3 * r + 0.55 * g + 0.15 * b
    out.data.set(bw ? [tone(grey), tone(grey), tone(grey), 255] : [tone(r), tone(g), tone(b), 255], i * 4)
  }
  return out
}

function blur(data: Float32Array, width: number, height: number, radius: number): Float32Array {
  let from = data
  for (const [step, length, lines, across] of [[4, width, height, width * 4], [width * 4, height, width, 4]]) {
    const to = new Float32Array(data.length)
    for (let line = 0; line < lines; line++) {
      for (let lane = 0; lane < 4; lane++) {
        const at = (k: number) => from[line * across + Math.min(length - 1, Math.max(0, k)) * step + lane]
        let sum = 0
        for (let k = -radius; k <= radius; k++) sum += at(k)
        for (let k = 0; k < length; k++) {
          to[line * across + k * step + lane] = sum / (2 * radius + 1)
          sum += at(k + radius + 1) - at(k - radius)
        }
      }
    }
    from = to
  }
  return from
}

/* ------------------------------------------------------------------ app */

const own: FilmStock[] = []
const pause = () => new Promise(resolve => setTimeout(resolve))
const services: LabServices = {
  films: () => [...own],
  isOwn: id => own.some(f => f.id === id),
  validate: validateFilm,
  async curves(film) {
    await pause()
    return filmCurves(compile(film), '35mm')
  },
  async sample(film, { scene, width, height }) {
    await pause()
    return createImageBitmap(develop(film, scene, width, height))
  },
  async save(film) {
    const id = own.some(f => f.id === film.id) ? film.id : `own-${own.length + 1}`
    own.push({ ...film, id })
    return id
  },
  async open(file) {
    const film = JSON.parse(await file.text()) as FilmStock
    if (film.schema !== 'film/1') throw new Error('This is not a film file.')
    return film
  },
  hasPhoto: () => false,
  close: () => {},
}

const start = (query.get('film') as TemplateId | null) ?? 'colour-negative'
const film = TEMPLATES[start]()
const draft = createDraft(film)

createApp({ render: () => [h(LabWorkbench, { services, draft }), h(UiToast)] }).use(createPinia()).use(i18n).mount('#app')

