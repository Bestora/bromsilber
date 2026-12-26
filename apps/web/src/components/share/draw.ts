/**
 * Paints a picture for Instagram: photo and negative as film on a light table. The light comes from below, through the perforations and
 * through the negative. What the maker prints on the edge of a film is exposed onto it like the photo. Title and address lie on the table.
 */
import { FILM, STORY_COVERED, type Edge, type Piece, type Place, type Rect, type SharePlan } from './layout.ts'

/** Where to find the app, in full and as it has to be typed. */
export const ADDRESS = { host: 'bestora.github.io/', name: 'bromsilber' }

export interface ShareText {
  /** Given by the person, may be empty. */
  title: string
  /** Name of the film. */
  film: string
  frame: number
}

export interface ShareStyle {
  /** Colour of the unexposed negative: the orange mask, or grey. */
  base: string
  monochrome: boolean
}

export interface SharePictures {
  final?: CanvasImageSource
  negative?: CanvasImageSource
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

function width(ctx: Ctx, text: string, style: Style): number {
  font(ctx, style)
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
  const narrow = parts(place.size, false).total > place.width
  const size = Math.min(place.size, (place.size * place.width) / parts(place.size, narrow).total)
  const { mark, address, total } = parts(size, narrow)
  const [host, name] = styles(size, narrow)
  const x = place.align === 'right' ? place.x + place.width - total : place.x
  const middle = place.y + place.height / 2
  crystal(ctx, x, middle, size * 1.1, ink, speck)
  ctx.fillStyle = ink
  write(ctx, ADDRESS.host, x + mark, middle, host)
  write(ctx, ADDRESS.name, x + mark + address, middle, name)
}

const heading = (ctx: Ctx, text: string, place: Place): void => {
  write(ctx, text, place.x, place.y + place.height / 2, fit(ctx, text, { size: place.size, weight: 800, stretch: 'expanded', spacing: 0 }, place.width))
}

/* ------------------------------------------------------------------ film */

/** Outline of a piece of film, its perforations left out (`evenodd`). */
function outline(ctx: Ctx, { body, holes, scale }: Piece): void {
  ctx.beginPath()
  ctx.roundRect(body.x, body.y, body.width, body.height, 3)
  for (const { x, y, width: w, height: h } of holes) ctx.roundRect(x, y, w, h, FILM.radius * scale)
}

/** Print of the maker along the edge: small, spaced, exposed onto the film. */
function edgePrint(ctx: Ctx, edge: Edge, scale: number, [first, name, last]: [string, string, string], ink: string): void {
  const [long, short] = edge.turned ? [edge.height, edge.width] : [edge.width, edge.height]
  const style: Style = { size: 0.92 * scale, weight: 600, spacing: 0.1 }
  ctx.save()
  ctx.translate(edge.x, edge.turned ? edge.y + edge.height : edge.y)
  if (edge.turned) ctx.rotate(-Math.PI / 2)
  ctx.fillStyle = ink
  write(ctx, first, 0.3 * scale, short / 2, style)
  const [middle, end] = [width(ctx, name, style), width(ctx, last, style)]
  // A short edge has no room for all three: there the name stands at the end.
  const crowded = name && middle + 2 * end + 3 * scale > long
  if (name) write(ctx, name, crowded ? long - 0.3 * scale - middle : (long - middle) / 2, short / 2, style)
  if (!crowded) write(ctx, last, long - 0.3 * scale - end, short / 2, style)
  ctx.restore()
}

function film(ctx: Ctx, plan: SharePlan, piece: Piece, pictures: SharePictures, text: ShareText, style: ShareStyle): void {
  const negative = piece.content === 'negative'
  const { body, image, scale } = piece
  ctx.save()
  outline(ctx, piece)
  ctx.shadowColor = negative && !style.monochrome ? 'rgba(120, 70, 40, 0.35)' : 'rgba(0, 0, 0, 0.4)'
  ctx.shadowBlur = 16
  ctx.fillStyle = negative ? style.base : style.monochrome ? '#0d0d0e' : '#0e0a09'
  ctx.fill('evenodd')
  ctx.restore()

  ctx.save()
  outline(ctx, piece)
  ctx.clip('evenodd')
  // Light of the table creeps into the film at every perforation.
  ctx.strokeStyle = negative ? (style.monochrome ? 'rgba(255, 255, 255, 0.9)' : 'rgba(255, 236, 214, 0.9)') : style.monochrome ? 'rgba(210, 210, 215, 0.55)' : 'rgba(255, 158, 96, 0.6)'
  ctx.shadowColor = negative ? (style.monochrome ? 'rgba(255, 255, 255, 0.95)' : 'rgba(255, 226, 196, 0.95)') : style.monochrome ? 'rgba(200, 200, 210, 0.7)' : 'rgba(255, 96, 32, 0.85)'
  ctx.shadowBlur = 0.62 * scale
  ctx.lineWidth = 2.5
  for (const { x, y, width: w, height: h } of piece.holes) { ctx.beginPath(); ctx.roundRect(x, y, w, h, FILM.radius * scale); ctx.stroke() }
  ctx.shadowColor = 'transparent'

  // Bright lights shine beyond the frame, inside the film.
  if (!negative && pictures.glow) {
    const reach = GLOW_REACH * scale
    ctx.globalCompositeOperation = 'lighter'
    ctx.drawImage(pictures.glow, image.x - reach, image.y - reach, image.width + 2 * reach, image.height + 2 * reach)
    ctx.globalCompositeOperation = 'source-over'
  }
  // A strip is never quite flat: it catches a little light along its length.
  const shine = ctx.createLinearGradient(body.x, body.y, body.width < body.height ? body.x + body.width : body.x, body.width < body.height ? body.y : body.y + body.height)
  const peak = negative ? 0.16 : 0.085
  for (const [at, alpha] of [[0, 0.02], [0.1, peak], [0.24, 0.01], [0.8, 0], [0.93, peak * 0.6], [1, 0]] as const) shine.addColorStop(at, `rgba(255, 255, 255, ${alpha})`)
  ctx.fillStyle = shine
  ctx.fillRect(body.x, body.y, body.width, body.height)

  const source = pictures[piece.content]
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(image.x, image.y, image.width, image.height, 0.32 * scale)
  if (!negative) { ctx.fillStyle = '#000000'; ctx.fill() }
  ctx.clip()
  if (source) ctx.drawImage(source, image.x, image.y, image.width, image.height)
  // The edge of the camera's gate is not quite sharp.
  ctx.strokeStyle = negative ? style.base : 'rgba(8, 5, 4, 0.75)'
  ctx.globalAlpha = negative ? 0.6 : 1
  ctx.lineWidth = 3
  ctx.shadowColor = ctx.strokeStyle
  ctx.shadowBlur = 5
  ctx.stroke()
  ctx.restore()

  if (pictures.grain) {
    ctx.save()
    ctx.globalCompositeOperation = 'overlay'
    ctx.globalAlpha = negative ? 0.16 : 0.3
    ctx.fillStyle = ctx.createPattern(pictures.grain, 'repeat')!
    ctx.fillRect(Math.max(0, body.x), Math.max(0, body.y), Math.min(plan.width, body.width), Math.min(plan.height, body.height))
    ctx.restore()
  }
  if (negative) {
    // It lets through what light there is: less towards the corners of the table. A camera exposes for the film, not for the table: ×1.13.
    ctx.globalCompositeOperation = 'multiply'
    ctx.fillStyle = falloff(ctx, plan)
    ctx.fillRect(0, 0, plan.width, plan.height)
    ctx.globalCompositeOperation = 'color-dodge'
    ctx.fillStyle = '#1e1e1e'
    ctx.fillRect(Math.max(0, body.x), Math.max(0, body.y), Math.min(plan.width, body.width), Math.min(plan.height, body.height))
  }
  ctx.restore()

  const ink = negative ? (style.monochrome ? '#2c2c2c' : '#5a2510') : style.monochrome ? '#e9e8e4' : '#ffb84f'
  const number = `▸ ${text.frame}`
  const covered = plan.height === 1920 ? STORY_COVERED : { top: 0, bottom: 0 }
  piece.edges.forEach((edge, i) => {
    // Half a line of print at the border, or one below the controls of Instagram, would look like a mistake.
    if (!edge.turned && (edge.y < covered.top || edge.y + edge.height > plan.height - covered.bottom)) return
    edgePrint(ctx, edge, scale, [number, i ? '' : text.film.toLocaleUpperCase(), `${number}A`], ink)
  })
}

/** The light of the table, weaker towards the corners. */
function falloff(ctx: Ctx, plan: SharePlan): CanvasGradient {
  const light = ctx.createRadialGradient(plan.width / 2, plan.height * 0.48, plan.width * 0.35, plan.width / 2, plan.height * 0.5, plan.height * 0.68)
  light.addColorStop(0, '#ffffff')
  light.addColorStop(1, '#d9dde2')
  return light
}

/* ------------------------------------------------------------------ print */

/** Smooth noise between −1 and 1, the same every time: one value per whole number, eased in between. */
function noise(x: number): number {
  const value = (i: number) => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return 2 * (v - Math.floor(v)) - 1 }
  const i = Math.floor(x), t = x - i
  return value(i) + (value(i + 1) - value(i)) * t * t * (3 - 2 * t)
}

/** The black edge of a negative carrier that was filed out by hand: long uneven strokes of the file, a few nicks, corners not quite square. */
function carrier(ctx: Ctx, { x, y, width: w, height: h }: Rect): void {
  const round = 2 * (w + h)
  const points: [number, number][] = []
  for (let at = 0; at < round; at += 3) {
    const reach = 6.5 + 2.4 * noise(at / 170) + 1.1 * noise(at / 38 + 50) + 0.6 * noise(at / 7 + 90)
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

export function drawShare(ctx: Ctx, plan: SharePlan, pictures: SharePictures, text: ShareText, style: ShareStyle): void {
  const { image } = plan
  ctx.imageSmoothingQuality = 'high'
  if (plan.look === 'strip') {
    ctx.fillStyle = falloff(ctx, plan)
    ctx.fillRect(0, 0, plan.width, plan.height)
    for (const piece of plan.pieces) film(ctx, plan, piece, pictures, text, style)
  } else if (plan.look === 'print') {
    ctx.fillStyle = '#f6f6f4'
    ctx.fillRect(0, 0, plan.width, plan.height)
    if (pictures.grain) {
      ctx.save()
      ctx.globalAlpha = 0.045
      ctx.globalCompositeOperation = 'multiply'
      ctx.fillStyle = ctx.createPattern(pictures.grain, 'repeat')!
      ctx.fillRect(0, 0, plan.width, plan.height)
      ctx.restore()
    }
    carrier(ctx, image)
    if (pictures.final) ctx.drawImage(pictures.final, image.x, image.y, image.width, image.height)
  } else {
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, plan.width, plan.height)
    if (pictures.final) ctx.drawImage(pictures.final, image.x, image.y, image.width, image.height)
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
  const [ink, speck] = plan.look === 'full' ? ['#ffffff', '#000000'] : [INK, '#ffffff']
  ctx.fillStyle = ink
  if (plan.title) heading(ctx, text.title || text.film, plan.title)
  if (plan.film) {
    ctx.fillStyle = '#5c5c5c'
    write(ctx, text.film, plan.film.x, plan.film.y + plan.film.height / 2, fit(ctx, text.film, { size: plan.film.size, weight: 500 }, plan.film.width))
  }
  if (plan.address) signature(ctx, plan.address, ink, speck)
}
