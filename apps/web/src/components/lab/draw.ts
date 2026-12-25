/**
 * Paints the cross-section. Two ways of looking at film, as in real life: before processing it lives in the dark (crystals pale,
 * light falling in), after processing it lies on the light table (clear gelatin, dye clouds and silver against white).
 *
 * The colours here are those of materials and light, not of the interface, so they do not follow the theme.
 */
import type { FilmStock } from '@bromsilber/engine/types/film'
import { coupling, developedPart, developedShare, hasLatentImage, type Band, type Grain, type Layout, type Photon, type Sensitivity } from './section.ts'
import { css, transmittedRgb, wavelengthRgb, type Rgb } from './spectra.ts'

export type SectionView = 'crystals' | 'exposed' | 'developed'

const DARK = '#000000'
/** Silver bromide is a pale yellow solid. */
const HALIDE: Rgb = [226, 214, 164]
const CARBON = '#171717'
const SILVER_GRAIN = '#0b0b0b'

export interface Scene {
  film: FilmStock
  layout: Layout
  width: number
  grains: Grain[]
  photons: Photon[]
  sensitivity: Sensitivity
  stops: number
  view: SectionView
  selected?: number
  /** 0..1 while the light is on its way, 1 when it has arrived. */
  flight: number
  /** Background of the light table. */
  paper: string
}

interface Point { x: number; y: number }

const emulsionBands = (layout: Layout): Band[] => layout.bands.filter(b => b.kind === 'emulsion')

/** Where a crystal sits in px. Large crystals stay inside their layer. */
export function grainCentre(g: Grain, band: Band, pxPerUm: number): Point {
  const half = Math.min(band.h / 2, (g.thicknessUm * pxPerUm) / 2)
  return { x: g.xUm * pxPerUm, y: band.y + half + g.depth * Math.max(0, band.h - 2 * half) }
}

function grainPath(ctx: CanvasRenderingContext2D, g: Grain, at: Point, pxPerUm: number) {
  const d = g.diameterUm * pxPerUm
  ctx.beginPath()
  if (g.habit === 'tabular') {
    // Flat grains lie almost parallel to the coating and are seen edge on.
    const h = Math.max(1.4, g.thicknessUm * pxPerUm)
    const tilt = (g.turn - 0.5) * 0.22
    const cos = Math.cos(tilt), sin = Math.sin(tilt)
    const corner = (dx: number, dy: number, first = false) =>
      ctx[first ? 'moveTo' : 'lineTo'](at.x + dx * cos - dy * sin, at.y + dx * sin + dy * cos)
    corner(-d / 2, 0, true)
    corner(-d / 2 + h / 2, -h / 2)
    corner(d / 2 - h / 2, -h / 2)
    corner(d / 2, 0)
    corner(d / 2 - h / 2, h / 2)
    corner(-d / 2 + h / 2, h / 2)
  } else {
    // Cubes and octahedra turned at random; irregular grains are lumpy and a bit flattened.
    const corners = g.habit === 'cubic' ? 4 : g.habit === 'octahedral' ? 6 : 8
    const radius = g.habit === 'cubic' ? (d * Math.sqrt(Math.PI / 2)) / 2 : g.habit === 'octahedral' ? d * 0.55 : d / 2
    const squash = g.habit === 'irregular' ? Math.max(0.45, g.thicknessUm / g.diameterUm) : 1
    for (let i = 0; i < corners; i++) {
      const angle = g.turn * Math.PI * 2 + (i / corners) * Math.PI * 2
      const r = g.habit === 'irregular' ? radius * (0.78 + 0.44 * (((g.shape * 977 + i * 0.6180339) % 1 + 1) % 1)) : radius
      ctx[i ? 'lineTo' : 'moveTo'](at.x + Math.cos(angle) * r, at.y + Math.sin(angle) * r * squash)
    }
  }
  ctx.closePath()
}

const dyeRgb = (film: FilmStock, layer: number): Rgb => transmittedRgb(film.emulsions[layer].image.density, 1.3)

function drawLayers(ctx: CanvasRenderingContext2D, s: Scene) {
  const { layout, width, film, view } = s
  const table = view === 'developed'
  // On the light table everything is seen through base and mask; an orange mask shows as such.
  const support = transmittedRgb(film.base.dmin)
  ctx.fillStyle = table ? s.paper : DARK
  ctx.fillRect(0, 0, width, layout.height)

  for (const b of layout.bands) {
    if (b.kind === 'air') continue
    if (table) {
      if (b.kind === 'remjet') continue // washed off during processing
      ctx.save()
      ctx.globalCompositeOperation = 'multiply'
      ctx.fillStyle = css(support)
      ctx.fillRect(0, b.y, width, b.h)
      ctx.restore()
      ctx.fillStyle = 'rgb(0 0 0 / 0.28)'
      ctx.fillRect(0, b.y, width, 1)
      continue
    }
    if (b.kind === 'emulsion') {
      ctx.fillStyle = css(dyeRgb(film, b.layer!), s.selected === b.layer ? 0.3 : 0.17)
      if (film.emulsions[b.layer!].image.type === 'silver') ctx.fillStyle = s.selected === b.layer ? '#3a3a3a' : '#262626'
    } else if (b.kind === 'base') {
      ctx.fillStyle = film.halation.layer === 'dyed-base' ? '#24272e' : '#141a22'
    } else if (b.kind === 'undercoat') {
      ctx.fillStyle = '#3d3d3d'
    } else if (b.kind === 'remjet') {
      ctx.fillStyle = CARBON
    } else {
      ctx.fillStyle = '#10151b'
    }
    ctx.fillRect(0, b.y, width, b.h)
    ctx.fillStyle = 'rgb(255 255 255 / 0.14)'
    ctx.fillRect(0, b.y, width, 1)
    if (b.kind === 'remjet') speckle(ctx, b, width, '#4a4a4a', 2.2)
    if (b.kind === 'undercoat') speckle(ctx, b, width, '#0a0a0a', 1.6)
  }
  drawBreak(ctx, layout, width, table ? s.paper : DARK)
}

/** Carbon black or colloidal silver: a dense sprinkle, the same every time. */
function speckle(ctx: CanvasRenderingContext2D, band: Band, width: number, color: string, size: number) {
  ctx.fillStyle = color
  const count = Math.round((width * band.h) / 45)
  for (let i = 0; i < count; i++) {
    const x = ((i * 0.7548776662) % 1) * width
    const y = band.y + 1 + ((i * 0.5698402909) % 1) * Math.max(0, band.h - size - 1)
    ctx.fillRect(x, y, size, size)
  }
}

/** The base is many times thicker than everything above it: a break line says that it is drawn shortened. */
function drawBreak(ctx: CanvasRenderingContext2D, layout: Layout, width: number, gap: string) {
  const base = layout.bands.find(b => b.kind === 'base')!
  const mid = base.y + base.h * 0.56
  const zigzag = (offset: number, first: boolean) => {
    for (let x = first ? 0 : width + 12; first ? x <= width + 12 : x >= -12; x += first ? 12 : -12) {
      const y = mid + offset + (Math.round(x / 12) % 2 ? 4 : -4)
      ctx.lineTo(x, y)
    }
  }
  ctx.beginPath()
  zigzag(-5, true)
  zigzag(5, false)
  ctx.closePath()
  ctx.fillStyle = gap
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgb(128 128 128 / 0.8)'
  for (const offset of [-5, 5]) {
    ctx.beginPath()
    zigzag(offset, true)
    ctx.stroke()
  }
}

/* ------------------------------------------------------------------ crystals in the dark */

function drawCrystals(ctx: CanvasRenderingContext2D, s: Scene) {
  const bands = emulsionBands(s.layout)
  const exposed = s.view === 'exposed'
  const specks: Point[] = []
  for (const g of s.grains) {
    const band = bands[g.layer]
    const at = grainCentre(g, band, s.layout.pxPerUm)
    // Latent images appear as the light arrives.
    const lit = exposed && hasLatentImage(g, s.sensitivity, s.stops) && g.shape < s.flight * 1.2
    const layerDim = s.selected === undefined || s.selected === g.layer ? 1 : 0.55
    grainPath(ctx, g, at, s.layout.pxPerUm)
    if (lit) {
      // A soft rim, so a single exposed crystal can be found among a thousand.
      ctx.lineWidth = 5
      ctx.strokeStyle = `rgb(255 244 190 / ${0.3 * layerDim})`
      ctx.stroke()
    }
    ctx.fillStyle = lit ? `rgb(255 253 238 / ${layerDim})` : css(HALIDE, (exposed ? 0.2 : 0.7) * layerDim)
    ctx.fill()
    ctx.lineWidth = 0.75
    ctx.strokeStyle = css(HALIDE, (lit ? 1 : exposed ? 0.5 : 0.85) * layerDim)
    ctx.stroke()
    if (lit) specks.push({ x: at.x + (g.turn - 0.5) * g.diameterUm * s.layout.pxPerUm * 0.45, y: at.y })
  }
  // The latent image itself: a speck of a few silver atoms on the surface of the crystal.
  ctx.fillStyle = SILVER_GRAIN
  for (const p of specks) {
    ctx.beginPath()
    ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2)
    ctx.fill()
  }
}

/* ------------------------------------------------------------------ after processing */

function drawImage(ctx: CanvasRenderingContext2D, s: Scene) {
  const { film, layout } = s
  const bands = emulsionBands(layout)
  const reversal = film.kind.endsWith('reversal')
  const colours = film.emulsions.map((e, i) => (e.image.type === 'silver' ? undefined : dyeRgb(film, i)))
  const share = developedShare(s.sensitivity, s.stops)
  const scarce = coupling(film, s.grains, s.sensitivity, s.stops)
  ctx.save()
  ctx.globalCompositeOperation = 'multiply'
  // Where the coupler is used up, the dye is an even tint and no longer grain.
  bands.forEach((band, i) => {
    const colour = colours[i]
    if (!colour || !(scarce.veil[i] > 0)) return
    ctx.fillStyle = css(colour, Math.min(0.7, scarce.veil[i] * 2.2))
    ctx.fillRect(0, band.y, s.width, band.h)
  })
  for (const g of s.grains) {
    let part = developedPart(g, s.sensitivity, hasLatentImage(g, s.sensitivity, s.stops), share)
    // Reversal film: the first developer removes what was exposed, the image forms on the rest.
    if (reversal) part = 1 - part
    if (part < 0.05) continue
    const at = grainCentre(g, bands[g.layer], layout.pxPerUm)
    const colour = colours[g.layer]
    if (!colour) {
      // Developed silver is a black tangle of filaments about as large as the crystal it grew from, smaller if it got part of the way.
      const grown = Math.sqrt(part)
      grainPath(ctx, { ...g, habit: 'irregular', diameterUm: g.diameterUm * 1.1 * grown, thicknessUm: Math.max(g.thicknessUm, g.diameterUm * 0.6) * grown }, at, layout.pxPerUm)
      ctx.fillStyle = SILVER_GRAIN
      ctx.fill()
      continue
    }
    // With scarce coupler a crystal finds little to make dye from: its cloud stays small and pale.
    const faint = scarce.cloud[g.layer][g.population]
    const sigma = film.emulsions[g.layer].image.cloudUm
    const radius = Math.max(1.5, (g.diameterUm / 2 + sigma * 0.4) * layout.pxPerUm * (0.35 + 0.65 * faint))
    const cloud = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, radius)
    // More dye per crystal, deeper colour.
    const amount = Math.min(0.9, 0.3 + 0.6 * Math.min(1, film.emulsions[g.layer].crystals[g.population].densityPerCrystal)) * part * (0.4 + 0.6 * faint)
    cloud.addColorStop(0, css(colour, amount))
    cloud.addColorStop(0.55, css(colour, amount * 0.65))
    cloud.addColorStop(1, css(colour, 0))
    ctx.fillStyle = cloud
    ctx.beginPath()
    ctx.arc(at.x, at.y, radius, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/* ------------------------------------------------------------------ light */

/** The way of one photon as a polyline, from above the film to where it ends. */
export function photonPath(p: Photon, s: Pick<Scene, 'layout' | 'width' | 'grains'>): Point[] {
  const { layout } = s
  const bands = emulsionBands(layout)
  const base = layout.bands.find(b => b.kind === 'base')!
  const remjet = layout.bands.find(b => b.kind === 'remjet')
  const k = layout.pxPerUm
  const x0 = p.xUm * k
  const xAt = (y: number) => x0 + p.slope * y
  const end = (band: Band): Point => {
    const y = band.y + p.depth * band.h
    // Light ends on the nearest crystal of that layer.
    let best: Point = { x: xAt(y), y }, distance = 40 * 40
    for (const g of s.grains) {
      if (g.layer !== band.layer) continue
      const c = grainCentre(g, band, k)
      const d = (c.x - xAt(c.y)) ** 2 + (c.y - y) ** 2 * 0.25
      if (d < distance) { distance = d; best = c }
    }
    return best
  }
  const start = { x: x0, y: 0 }
  if (p.fate === 'caught') return [start, end(bands[p.caught!])]
  const bottom = base.y + base.h
  if (p.fate === 'absorbed') {
    const y = remjet ? remjet.y + p.depth * remjet.h : base.y + p.depth * base.h * 0.4
    return [start, { x: xAt(y), y }]
  }
  if (p.fate === 'lost') return [start, { x: xAt(layout.height), y: layout.height }]
  // Reflected at the back: in the real film it lands a few hundred µm away, here as far as the drawing allows.
  const bounce = { x: xAt(bottom), y: bottom }
  const sideways = (p.slope >= 0 ? 1 : -1) * (60 + p.depth * 90)
  if (p.caught === undefined) return [start, bounce, { x: bounce.x + sideways * 2, y: 0 }]
  const target = bands[p.caught]
  const y = target.y + p.depth * target.h
  return [start, bounce, { x: bounce.x + sideways, y }]
}

function drawLight(ctx: CanvasRenderingContext2D, s: Scene) {
  const paths = s.photons.map(p => ({ p, points: photonPath(p, s) }))
  const reach = s.flight * (s.layout.height * 2.2)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  for (const { p, points } of paths) {
    const rgb = wavelengthRgb(p.nm)
    let left = reach - ((p.xUm * 7919) % 1) * 120
    let tip = points[0]
    ctx.beginPath()
    ctx.moveTo(points[0].x, points[0].y)
    for (let i = 1; i < points.length && left > 0; i++) {
      const a = points[i - 1], b = points[i]
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
      const share = Math.min(1, left / length)
      tip = { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share }
      ctx.lineTo(tip.x, tip.y)
      left -= length
    }
    ctx.lineWidth = p.returned ? 1.3 : 1
    // Once it has arrived the direct light steps back behind the crystals; light coming back stays, it is what makes halos.
    ctx.strokeStyle = css(rgb, s.flight < 1 ? 0.7 : p.returned ? 0.5 : 0.16)
    ctx.stroke()
    ctx.fillStyle = css(rgb)
    ctx.beginPath()
    ctx.arc(tip.x, tip.y, p.fate === 'caught' || p.returned ? 2.2 : 1.4, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

export function drawSection(ctx: CanvasRenderingContext2D, s: Scene) {
  drawLayers(ctx, s)
  if (s.view === 'developed') {
    drawImage(ctx, s)
    return
  }
  if (s.view === 'exposed') drawLight(ctx, s)
  drawCrystals(ctx, s)
}
