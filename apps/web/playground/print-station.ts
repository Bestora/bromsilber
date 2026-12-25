/**
 * The print station with stand-ins for stores and engine. The "engine" here is a rough imitation in plain canvas, good enough
 * to see which way each control pushes the picture. `?film=<id>&mode=scan|print|direct&lang=de&portrait&fail&empty&areas`
 */
import { createPinia } from 'pinia'
import { createApp, defineComponent, h, onMounted, reactive, ref, watch } from 'vue'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { PaperStock } from '@bromsilber/engine/types/paper'
import type { Recipe } from '@bromsilber/engine/types/recipe'
import type { Points } from '@bromsilber/engine/types/common'
import PrintPanel from '../src/components/panels/PrintPanel.vue'
import { weight } from '../src/components/enlarger/areas.ts'
import PrintOverlay from '../src/components/enlarger/PrintOverlay.vue'
import { STATION, type Station } from '../src/components/enlarger/useStation.ts'
import { i18n, setLanguage } from '../src/i18n.ts'
import { builtInFilms, builtInPapers, builtInScanners } from '../src/stores/data.ts'
import { defaultOutput, defaultRecipe, mergeRecipe } from '../src/stores/recipe.ts'
import '../src/styles/index.css'

const query = new URLSearchParams(location.search)
setLanguage(query.get('lang') === 'de' ? 'de' : 'en')

/* ------------------------------------------------------------------ papers: the real ones, stand-ins while there are none */
const band = (centre: number, width = 50): Points => Array.from({ length: 36 }, (_, i) => [380 + i * 10, Math.exp(-(((380 + i * 10 - centre) / width) ** 2))])
const sCurve = (max: number, gamma: number): Points => Array.from({ length: 41 }, (_, i) => { const x = -2 + i * 0.1; return [x, max / (1 + Math.exp((-4 * gamma * x) / max))] })
function fakePaper(id: string, name: string, kind: PaperStock['kind'], surface: PaperStock['surface'], max: number, gamma: number, base: [number, number], flare: number, description: string): PaperStock {
  return {
    schema: 'paper/1', id, name, kind, surface, flare, description, process: kind === 'bw-paper' ? 'BW' : 'RA-4',
    dmin: [[380, base[0]], [480, (base[0] + base[1]) / 2], [730, base[1]]],
    emulsions: [650, 545, 445].map(nm => ({ label: String(nm), sensitivity: band(kind === 'bw-paper' ? 420 + (nm - 445) / 4 : nm, 40), curve: sCurve(kind === 'bw-paper' ? max / 3 : max, gamma), density: kind === 'bw-paper' ? [[380, 1], [730, 1]] as Points : band(nm, 55) })),
  }
}
const papers: PaperStock[] = builtInPapers.length ? builtInPapers : [
  fakePaper('ra4-glossy', 'Fujicolor Crystal Archive', 'color-paper', 'glossy', 2.3, 2.6, [0.11, 0.09], 0.005, 'The everyday minilab paper: bright white, firm contrast.'),
  fakePaper('portra-endura', 'Kodak Professional Endura', 'color-paper', 'luster', 2.2, 2.3, [0.14, 0.1], 0.012, 'A portrait paper with gentle contrast and a warm base.'),
  fakePaper('vision-2383', 'Kodak Vision 2383', 'print-film', 'film', 3.6, 3.2, [0.05, 0.05], 0.001, 'Cinema print film, projected.'),
  fakePaper('mg-fb-warm', 'Ilford Multigrade FB Warmtone', 'bw-paper', 'glossy', 2.2, 2.2, [0.16, 0.08], 0.006, 'Fibre base with a warm white.'),
  fakePaper('mg-rc-pearl', 'Ilford Multigrade RC Pearl', 'bw-paper', 'luster', 2.1, 2.4, [0.07, 0.07], 0.012, 'Resin coated, neutral.'),
  fakePaper('foma-matte', 'Fomaspeed Variant 312 matt', 'bw-paper', 'matte', 2.0, 2.1, [0.09, 0.08], 0.03, 'Soft surface without reflections; blacks look grey.'),
]

const film: FilmStock = builtInFilms.find(f => f.id === query.get('film')) ?? builtInFilms.find(f => f.kind === 'color-negative') ?? builtInFilms[0]

/* ------------------------------------------------------------------ the picture */
const portrait = query.has('portrait')
const photo = { id: 'demo', width: portrait ? 4000 : 6000, height: portrait ? 6000 : 4000 }

function scene(width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height)
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  const sky = c.createLinearGradient(0, 0, 0, height * 0.65)
  sky.addColorStop(0, '#5d84b8'); sky.addColorStop(1, '#e4d9c4')
  c.fillStyle = sky; c.fillRect(0, 0, width, height)
  c.fillStyle = '#fff6da'; c.beginPath(); c.arc(width * 0.76, height * 0.2, Math.min(width, height) * 0.06, 0, 7); c.fill()
  const ridge = (base: number, amp: number, colour: string, phase: number) => {
    c.fillStyle = colour; c.beginPath(); c.moveTo(0, height)
    for (let x = 0; x <= width; x += width / 80) c.lineTo(x, height * (base + amp * (Math.sin(x / width * 9 + phase) + 0.45 * Math.sin(x / width * 23 + phase * 3))))
    c.lineTo(width, height); c.fill()
  }
  ridge(0.5, 0.075, '#6b7890', 1); ridge(0.6, 0.05, '#3f5247', 4); ridge(0.72, 0.03, '#8c8a46', 2); ridge(0.86, 0.02, '#4d4f27', 5)
  c.fillStyle = '#a23a2c'; c.fillRect(width * 0.14, height * 0.6, width * 0.16, height * 0.12)
  c.fillStyle = '#2e2420'; c.beginPath(); c.moveTo(width * 0.125, height * 0.6); c.lineTo(width * 0.22, height * 0.53); c.lineTo(width * 0.315, height * 0.6); c.fill()
  c.fillStyle = '#e9e4d8'; c.fillRect(width * 0.2, height * 0.65, width * 0.035, height * 0.07)
  // someone in the foreground
  const u = Math.min(width, height)
  c.fillStyle = '#1d3f63'; c.beginPath(); c.ellipse(width * 0.62, height * 0.98, u * 0.13, u * 0.24, 0, 0, 7); c.fill()
  c.fillStyle = '#c98f6f'; c.beginPath(); c.ellipse(width * 0.62, height * 0.69, u * 0.065, u * 0.082, 0, 0, 7); c.fill()
  c.fillStyle = '#4a2f1f'; c.beginPath(); c.ellipse(width * 0.62, height * 0.65, u * 0.075, u * 0.055, 0, 3.14, 6.29); c.fill()
  return canvas
}

function develop(width: number, height: number, recipe: Recipe, stock: FilmStock): OffscreenCanvas {
  const canvas = scene(width, height)
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  const data = c.getImageData(0, 0, width, height)
  const px = data.data
  const o = recipe.output
  const bw = stock.kind.startsWith('bw')
  let gain = [1, 1, 1], contrast = 1, lift = 0, top = 1, saturation = 1
  if (o.mode === 'scan') {
    gain = o.balance.map(b => 2 ** (o.brightness + b)); contrast = o.contrast; lift = -o.black * 0.6; top = o.white; saturation = o.saturation ?? 1
  } else if (o.mode === 'print') {
    const [cy, m, y] = o.filters
    gain = [2 ** (cy / 60 - o.exposure * 0.8), 2 ** (m / 60 - o.exposure * 0.8), 2 ** (y / 60 - o.exposure * 0.8)]
    contrast = 1 + ((o.grade ?? 2) - 2) * 0.18; lift = (o.preflash ?? 0) * -0.04
  } else gain = [1, 1, 1].map(() => 2 ** o.brightness)
  const local = o.mode === 'print' ? o.local ?? [] : []
  const negative = o.mode === 'direct' && !stock.kind.endsWith('reversal')
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const k = (j * width + i) * 4
      let burn = 1
      for (const area of local) burn *= 2 ** (-area.stops * weight(area, { width, height }, i + 0.5, j + 0.5))
      let rgb = [0, 1, 2].map(ch => {
        const linear = (px[k + ch] / 255) ** 2.2 * gain[ch] * burn
        const v = 0.18 * (Math.max(linear, 1e-6) / 0.18) ** contrast
        return Math.min(1, Math.max(0, (v + lift * (1 - v)) / top))
      })
      const grey = 0.25 * rgb[0] + 0.65 * rgb[1] + 0.1 * rgb[2]
      rgb = rgb.map(v => (bw ? grey : grey + (v - grey) * saturation))
      if (negative) rgb = bw ? rgb.map(v => 0.7 * (1 - v) + 0.04) : [0.75 * (1 - rgb[0]) + 0.05, 0.42 * (1 - rgb[1]) + 0.03, 0.25 * (1 - rgb[2]) + 0.015]
      for (let ch = 0; ch < 3; ch++) px[k + ch] = 255 * Math.max(0, rgb[ch]) ** (1 / 2.2)
    }
  }
  c.putImageData(data, 0, 0)
  return canvas
}

/* ------------------------------------------------------------------ stand-ins */
const mode = query.get('mode')
let start = defaultRecipe(film, { papers })
if (mode === 'scan' || mode === 'print' || mode === 'direct') start = { ...start, output: defaultOutput(mode, film, papers) }
if (query.has('areas') && start.output.mode === 'print') {
  start.output.local = [
    { shape: 'circle', x: 0.62, y: 0.7, size: 0.11, feather: 0.45, stops: -0.5 },
    { shape: 'gradient', x: 0.5, y: 0.34, size: 0.34, angle: 0, feather: 0.5, stops: 5 / 6 },
  ]
}

const state = reactive({ recipe: query.has('empty') ? undefined : (start as Recipe | undefined) })
const changes: { commit: boolean; output: unknown }[] = []
Object.assign(window, { changes, state })

const station: Station = {
  darkroom: reactive({
    view: 'darkroom' as const,
    station: 'print' as const,
    get recipe() { return state.recipe },
    get film() { return state.recipe ? film : undefined },
    histogram: { bins: [], clippedLow: 0.0042, clippedHigh: 0.013 },
    change(patch: never, options: { commit?: boolean } = {}) {
      state.recipe = mergeRecipe(state.recipe!, patch, { film: () => film, papers })
      changes.push({ commit: options.commit !== false, output: JSON.parse(JSON.stringify(state.recipe.output)) })
    },
  }) as unknown as Station['darkroom'],
  library: { films: builtInFilms, papers, scanners: builtInScanners } as unknown as Station['library'],
  roll: { currentId: 'demo', current: photo } as unknown as Station['roll'],
  engine: {
    async sample(stock, options) {
      await new Promise(resolve => setTimeout(resolve, 40))
      if (query.has('fail')) throw new Error('There is not enough graphics memory for this. Close other tabs and apps.')
      return createImageBitmap(develop(options.width, options.height, options.recipe as Recipe, stock))
    },
  },
}

/** A stand-in for the viewer: the picture on grey with the overlay slot exactly over it. */
const Viewer = defineComponent(() => {
  const canvas = ref<HTMLCanvasElement>()
  const draw = () => {
    if (!state.recipe || !canvas.value) return
    const [w, h] = portrait ? [600, 900] : [900, 600]
    canvas.value.width = w
    canvas.value.height = h
    canvas.value.getContext('2d')!.drawImage(develop(w, h, state.recipe, film), 0, 0)
  }
  onMounted(draw)
  watch(() => JSON.stringify(state.recipe), draw)
  return () => h('div', { class: 'pg-stage' }, [h('div', { class: 'pg-picture' }, [h('canvas', { ref: canvas }), h(PrintOverlay)])])
})

const style = document.createElement('style')
style.textContent = `
  .pg-app { display: grid; grid-template-columns: 1fr var(--panel-width); height: 100dvh; }
  .pg-stage { display: grid; place-items: center; min-width: 0; min-height: 0; padding: 16px; container-type: size; }
  .pg-picture { position: relative; width: min(100cqw, 100cqh * ${portrait ? 2 / 3 : 3 / 2}); aspect-ratio: ${portrait ? '2 / 3' : '3 / 2'}; }
  .pg-picture canvas { width: 100%; height: 100%; }
  .pg-side { overflow-y: auto; background: var(--panel); min-height: 0; }
  @media (max-width: 959px) { .pg-app { grid-template-columns: 1fr; grid-template-rows: ${portrait ? '50dvh' : '34dvh'} minmax(0, 1fr); } }
`
document.head.append(style)

createApp({ render: () => h('div', { class: 'pg-app' }, [h(Viewer), h('aside', { class: 'pg-side' }, [h(PrintPanel)])]) })
  .use(createPinia()).use(i18n).provide(STATION, station).mount('#app')
