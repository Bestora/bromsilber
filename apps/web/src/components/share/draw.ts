/**
 * Paints a picture for Instagram. Film is looked at on a light table: the light comes from below, through the perforations.
 * Everything written on the film is print along its edge, exposed onto it like the photo.
 */
import { bars, DX_MODULES, dxCode, edgeText, edgeType } from '../shell/filmStrip.ts'
import { FILM, type Film, type Mark, type Place, type Rect, type SharePlan } from './layout.ts'

/** Where to find the app, in full and as it has to be typed. */
export const ADDRESS = { host: 'bestora.github.io/', name: 'bromsilber' }

export interface ShareText {
  /** Given by the person, may be empty. */
  title: string
  /** Name of the film. */
  film: string
  frame: number
  /** What its maker prints along the edge; the name where there is nothing else. */
  edge?: string
  /** DX number, for the barcode along the edge. */
  dx?: string
}

export interface SharePictures {
  photo?: CanvasImageSource
  /** Bright lights of the photo, blurred: on film without antihalation layer they shine beyond the frame. */
  glow?: CanvasImageSource
  /** A tile of fine noise. */
  grain?: CanvasImageSource
}

type Ctx = CanvasRenderingContext2D
interface Style { size: number; weight: number; stretch?: CanvasFontStretch; align?: 'left' | 'right'; spacing?: number }

const FAMILY = '"Archivo Variable", Archivo, sans-serif'
const INK = '#141414'
/** How far bright lights shine beyond the frame, in mm. */
export const GLOW_REACH = 2.2

/** The mark: a tabular silver bromide crystal with its latent image speck, as in the app icon. Coordinates of a 512 px drawing. */
const FACE = [[-99, -132], [46, -152], [182, -7], [130, 110], [-84, 139], [-176, 41]] as const
const SIDES = [[[182, -7], [130, 110], [130, 148], [182, 31]], [[130, 110], [-84, 139], [-84, 177], [130, 148]], [[-84, 139], [-176, 41], [-176, 79], [-84, 177]]] as const
const SPECK = [[18, -97, 14], [38, -100, 13], [26, -80, 13], [45, -82, 11]] as const
const CRYSTAL = { left: -176, top: -152, width: 358, height: 329 }

/* ------------------------------------------------------------------ text */

function font(ctx: Ctx, { size, weight, stretch = 'normal', align = 'left', spacing = 0.01 }: Style): void {
  ctx.font = `${weight} ${stretch} ${size}px ${FAMILY}`
  // Not every browser knows these two; the text is then only a little narrower.
  ctx.fontStretch = stretch
  ctx.letterSpacing = `${size * spacing}px`
  ctx.textAlign = align
  ctx.textBaseline = 'alphabetic'
}

/** The first letter is Hebrew, Arabic or another one that is read from right to left. */
const RIGHT_TO_LEFT = /^\P{L}*[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u

function width(ctx: Ctx, text: string, style: Style): number {
  font(ctx, style)
  // A canvas reads from left to right unless told: punctuation and brackets would end up at the wrong end.
  ctx.direction = RIGHT_TO_LEFT.test(text) ? 'rtl' : 'ltr'
  return ctx.measureText(text).width
}

/** The style in which `text` fits into `room`: first set narrower, as Archivo can, and only then smaller. */
function fit(ctx: Ctx, text: string, style: Style, room: number): Style {
  const widths: CanvasFontStretch[] = ['expanded', 'normal', 'condensed']
  let fitted = style
  for (const stretch of widths.slice(Math.max(0, widths.indexOf(style.stretch ?? 'normal')))) {
    fitted = { ...style, stretch }
    if (width(ctx, text, fitted) <= room) return fitted
  }
  return { ...fitted, size: (style.size * room) / width(ctx, text, fitted) }
}

/** Writes one line in the current fill, vertically centred on `middle`. Returns its width. */
function write(ctx: Ctx, text: string, x: number, middle: number, style: Style): number {
  const wide = width(ctx, text, style)
  // Capitals and figures of Archivo are 0.69 em tall.
  ctx.fillText(text, x, middle + style.size * 0.345)
  return wide
}

function polygon(ctx: Ctx, points: readonly (readonly [number, number])[]): void {
  ctx.beginPath()
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
  ctx.fill()
}

function crystal(ctx: Ctx, x: number, middle: number, height: number, ink: string, speck: string): void {
  const k = height / CRYSTAL.height
  ctx.save()
  ctx.translate(x - CRYSTAL.left * k, middle - (CRYSTAL.top + CRYSTAL.height / 2) * k)
  ctx.scale(k, k)
  ctx.fillStyle = ink
  polygon(ctx, FACE)
  SIDES.forEach((side, i) => { ctx.globalAlpha = [0.35, 0.5, 0.75][i]!; polygon(ctx, side) })
  ctx.globalAlpha = 1
  ctx.fillStyle = speck
  for (const [cx, cy, r] of SPECK) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.fill() }
  ctx.restore()
}

/** Runs `paint` in a place whose line always runs from left to right, `long` × `short`. */
function along(ctx: Ctx, place: Place, paint: (long: number, middle: number) => void): void {
  ctx.save()
  ctx.translate(place.x, place.turned ? place.y + place.height : place.y)
  if (place.turned) ctx.rotate(-Math.PI / 2)
  const [long, short] = place.turned ? [place.height, place.width] : [place.width, place.height]
  paint(long, short / 2)
  ctx.restore()
}

/** The watermark: mark and address in one line, the name in it stands out. */
function signature(ctx: Ctx, place: Place, ink: string, speck: string): void {
  const styles = (at: number, narrow: boolean): [Style, Style] => [
    { size: at, weight: 500, stretch: narrow ? 'condensed' : 'normal' },
    { size: at, weight: 800, stretch: narrow ? 'normal' : 'expanded' },
  ]
  const parts = (at: number, narrow: boolean) => {
    const [host, name] = styles(at, narrow)
    const mark = (at * 1.1 * CRYSTAL.width) / CRYSTAL.height + at * 0.4
    const address = width(ctx, ADDRESS.host, host)
    return { mark, address, total: mark + address + width(ctx, ADDRESS.name, name) }
  }
  along(ctx, place, (long, middle) => {
    const narrow = parts(place.size, false).total > long
    const size = Math.min(place.size, (place.size * long) / parts(place.size, narrow).total)
    const { mark, address, total } = parts(size, narrow)
    const [host, name] = styles(size, narrow)
    const x = place.align === 'right' ? long - total : 0
    crystal(ctx, x, middle, size * 1.1, ink, speck)
    ctx.fillStyle = ink
    write(ctx, ADDRESS.host, x + mark, middle, host)
    write(ctx, ADDRESS.name, x + mark + address, middle, name)
  })
}

const heading = (ctx: Ctx, text: string, place: Place): void => {
  along(ctx, place, (long, middle) => void write(ctx, text, 0, middle, fit(ctx, text, { size: place.size, weight: 800, stretch: 'expanded', spacing: 0 }, long)))
}

/* ------------------------------------------------------------------ film */

const rounded = (ctx: Ctx, { x, y, width: w, height: h }: Rect, radius: number): void => ctx.roundRect(x, y, w, h, radius)

/** Edge print: the maker's lettering, frame numbers, and the DX barcode in its two tracks. */
function edgePrint(ctx: Ctx, { what, step, place }: Mark, text: ShareText): void {
  const frame = text.frame + Math.floor(step / 2), half = step % 2 !== 0
  if (frame < 0) return
  along(ctx, place, (long, middle) => {
    if (what === 'dx') {
      const code = dxCode(text.dx, frame, half)
      if (!code) return
      const [module, high] = [long / DX_MODULES, place.size]
      // Clock track beside the perforations, data track along the very edge.
      for (const [track, top] of [[code.clock, middle - high], [code.data, middle]] as const)
        for (const [at, modules] of bars(track)) ctx.fillRect(at * module, top, modules * module, high)
      return
    }
    const words = what === 'name' ? edgeText({ name: text.film, packaging: { edgeText: text.edge } }) : `${half ? '▸' : ''}${frame}${half ? 'A' : ''}`
    const style = fit(ctx, words, what === 'name' ? { size: place.size, ...edgeType(words) } : { size: place.size, weight: 700, stretch: 'condensed', spacing: 0.03 }, long)
    const rest = long - width(ctx, words, style)
    write(ctx, words, place.align === 'right' ? rest : place.align === 'center' ? rest / 2 : 0, middle, style)
  })
}

/** Holes in the film: the table below, with the shade of the film's thickness, and its light creeping into the film around them. */
function perforations(ctx: Ctx, plan: SharePlan, film: Film, monochrome: boolean): void {
  const { holes, scale } = film
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, plan.width, plan.height)
  for (const hole of holes) rounded(ctx, hole, FILM.radius * scale)
  ctx.clip('evenodd')
  ctx.strokeStyle = monochrome ? 'rgba(210, 210, 215, 0.6)' : 'rgba(255, 158, 96, 0.65)'
  ctx.shadowColor = monochrome ? 'rgba(200, 200, 210, 0.75)' : 'rgba(255, 96, 32, 0.9)'
  ctx.shadowBlur = 0.62 * scale
  ctx.lineWidth = 0.085 * scale
  for (const hole of holes) { ctx.beginPath(); rounded(ctx, hole, FILM.radius * scale); ctx.stroke() }
  ctx.restore()
  ctx.save()
  ctx.fillStyle = falloff(ctx, plan)
  for (const hole of holes) {
    ctx.beginPath()
    rounded(ctx, hole, FILM.radius * scale)
    ctx.fill()
  }
  ctx.beginPath()
  for (const hole of holes) rounded(ctx, hole, FILM.radius * scale)
  ctx.clip()
  ctx.strokeStyle = 'rgba(30, 24, 20, 0.35)'
  ctx.shadowColor = 'rgba(30, 24, 20, 0.5)'
  ctx.shadowBlur = 0.3 * scale
  ctx.lineWidth = 0.06 * scale
  for (const hole of holes) { ctx.beginPath(); rounded(ctx, hole, FILM.radius * scale); ctx.stroke() }
  ctx.restore()
}

function noise(ctx: Ctx, plan: SharePlan, tile: CanvasImageSource | undefined, alpha: number): void {
  if (!tile) return
  ctx.save()
  ctx.globalCompositeOperation = 'overlay'
  ctx.globalAlpha = alpha
  ctx.fillStyle = ctx.createPattern(tile, 'repeat')!
  ctx.fillRect(0, 0, plan.width, plan.height)
  ctx.restore()
}

/** One frame of film with its edges. */
function frame(ctx: Ctx, plan: SharePlan, film: Film, pictures: SharePictures, monochrome: boolean): void {
  const { image } = plan
  const { body, scale } = film
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.4)'
  ctx.shadowBlur = 16
  ctx.fillStyle = monochrome ? '#0d0d0e' : '#0e0a09'
  ctx.fillRect(body.x, body.y, body.width, body.height)
  ctx.restore()
  ctx.save()
  ctx.beginPath()
  ctx.rect(body.x, body.y, body.width, body.height)
  ctx.clip()
  if (pictures.glow) {
    const reach = GLOW_REACH * scale
    ctx.globalCompositeOperation = 'lighter'
    ctx.drawImage(pictures.glow, image.x - reach, image.y - reach, image.width + 2 * reach, image.height + 2 * reach)
    ctx.globalCompositeOperation = 'source-over'
  }
  // A film is never quite flat: it catches a little light along its length.
  const shine = ctx.createLinearGradient(0, body.y, 0, body.y + body.height)
  for (const [at, alpha] of [[0, 0.02], [0.07, 0.085], [0.16, 0.01], [0.86, 0], [0.95, 0.05], [1, 0]] as const) shine.addColorStop(at, `rgba(255, 255, 255, ${alpha})`)
  ctx.fillStyle = shine
  ctx.fillRect(body.x, body.y, body.width, body.height)
  ctx.beginPath()
  rounded(ctx, image, 0.32 * scale)
  ctx.fillStyle = '#000000'
  ctx.fill()
  ctx.clip()
  if (pictures.photo) ctx.drawImage(pictures.photo, image.x, image.y, image.width, image.height)
  // The edge of the camera's gate is not quite sharp.
  ctx.strokeStyle = ctx.shadowColor = 'rgba(8, 5, 4, 0.75)'
  ctx.lineWidth = 3
  ctx.shadowBlur = 5
  ctx.stroke()
  ctx.restore()
}

/** The edges of the film lying over the photo: dark, but not so dark that the photo ends there. */
function overlay(ctx: Ctx, { width: w, height: h }: SharePlan, { band, upright }: Film): void {
  for (const far of [false, true]) {
    const [x0, y0, x1, y1] = upright ? (far ? [w, 0, w - band, 0] : [0, 0, band, 0]) : far ? [0, h, 0, h - band] : [0, 0, 0, band]
    const shade = ctx.createLinearGradient(x0, y0, x1, y1)
    for (const [at, alpha] of [[0, 0.86], [0.45, 0.78], [1, 0.58]] as const) shade.addColorStop(at, `rgba(14, 10, 9, ${alpha})`)
    ctx.fillStyle = shade
    if (upright) ctx.fillRect(far ? w - band : 0, 0, band, h)
    else ctx.fillRect(0, far ? h - band : 0, w, band)
  }
}

/** The light of the table, weaker towards the corners. */
function falloff(ctx: Ctx, plan: SharePlan): CanvasGradient {
  const light = ctx.createRadialGradient(plan.width / 2, plan.height * 0.48, plan.width * 0.35, plan.width / 2, plan.height * 0.5, plan.height * 0.68)
  light.addColorStop(0, '#ffffff')
  light.addColorStop(1, '#d9dde2')
  return light
}

/* ------------------------------------------------------------------ print */

/** A line that wanders between −1 and 1, the same every time: one value per whole number, eased in between. */
function wander(x: number): number {
  const value = (i: number) => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return 2 * (v - Math.floor(v)) - 1 }
  const i = Math.floor(x), t = x - i
  return value(i) + (value(i + 1) - value(i)) * t * t * (3 - 2 * t)
}

/** The black edge of a negative carrier that was filed out by hand: long uneven strokes of the file, a few nicks, corners not quite square. */
function carrier(ctx: Ctx, { x, y, width: w, height: h }: Rect): void {
  const round = 2 * (w + h)
  const points: [number, number][] = []
  for (let at = 0; at < round; at += 3) {
    const reach = 6.5 + 2.4 * wander(at / 170) + 1.1 * wander(at / 38 + 50) + 0.6 * wander(at / 7 + 90)
    if (at < w) points.push([x + at, y - reach])
    else if (at < w + h) points.push([x + w + reach, y + at - w])
    else if (at < 2 * w + h) points.push([x + 2 * w + h - at, y + h + reach])
    else points.push([x - reach, y + round - at])
  }
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.fillStyle = ctx.strokeStyle = '#0b0b0b'
  // Light creeps a little under the paper's edge of the metal.
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
  ctx.shadowBlur = 3
  polygon(ctx, points)
  ctx.stroke()
  ctx.restore()
}

/** `monochrome`: black-and-white film. */
export function drawShare(ctx: Ctx, plan: SharePlan, pictures: SharePictures, text: ShareText, monochrome: boolean): void {
  const { image, film } = plan
  const { photo } = pictures
  ctx.imageSmoothingQuality = 'high'
  ctx.fillStyle = plan.look === 'print' ? '#f6f6f4' : plan.look === 'frame' ? falloff(ctx, plan) : '#000000'
  ctx.fillRect(0, 0, plan.width, plan.height)
  let [ink, speck] = ['#ffffff', '#000000']
  if (film) {
    ;[ink, speck] = [monochrome ? '#efeee9' : '#ffb84f', '#0e0a09']
    if (plan.look === 'frame') frame(ctx, plan, film, pictures, monochrome)
    else {
      if (photo) ctx.drawImage(photo, image.x, image.y, image.width, image.height)
      overlay(ctx, plan, film)
    }
    noise(ctx, plan, pictures.grain, 0.22)
    perforations(ctx, plan, film, monochrome)
    ctx.fillStyle = ink
    for (const mark of film.marks) edgePrint(ctx, mark, text)
  } else if (plan.look === 'print') {
    ;[ink, speck] = [INK, '#ffffff']
    if (pictures.grain) {
      ctx.save()
      ctx.globalAlpha = 0.045
      ctx.globalCompositeOperation = 'multiply'
      ctx.fillStyle = ctx.createPattern(pictures.grain, 'repeat')!
      ctx.fillRect(0, 0, plan.width, plan.height)
      ctx.restore()
    }
    carrier(ctx, image)
    if (photo) ctx.drawImage(photo, image.x, image.y, image.width, image.height)
  } else {
    if (photo) ctx.drawImage(photo, image.x, image.y, image.width, image.height)
    const first = plan.title ?? plan.address
    if (first) {
      // Light areas would swallow the text.
      const shade = ctx.createLinearGradient(0, first.y - 180, 0, first.y + 90)
      shade.addColorStop(0, 'rgba(0, 0, 0, 0)')
      shade.addColorStop(1, 'rgba(0, 0, 0, 0.5)')
      ctx.fillStyle = shade
      ctx.fillRect(0, first.y - 180, plan.width, plan.height - first.y + 180)
    }
  }
  ctx.fillStyle = ink
  if (plan.title) heading(ctx, text.title || text.film, plan.title)
  if (plan.filmName) {
    ctx.fillStyle = '#5c5c5c'
    write(ctx, text.film, plan.filmName.x, plan.filmName.y + plan.filmName.height / 2, fit(ctx, text.film, { size: plan.filmName.size, weight: 500 }, plan.filmName.width))
  }
  if (plan.address) signature(ctx, plan.address, ink, speck)
}
