/**
 * Paints a picture for Instagram. Everything written on film is what film has always carried: the print along its edge. It was exposed
 * onto the film like the photo, so it glows a little. The edge of the photo says what it is, the edge of the negative where it was made:
 * that is the watermark, and all it says is where to find the app.
 */
import { type Content, type Piece, type Rect, type SharePlan } from './layout.ts'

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
  watermark: boolean
}

export type SharePictures = Partial<Record<Content, CanvasImageSource>>

const FAMILY = '"Archivo Variable", Archivo, sans-serif'
const FILM_BLACK = { colour: '#1a120d', grey: '#151515' }
const PAPER = '#f7f7f7'

type Ctx = CanvasRenderingContext2D
interface Ink { color: string; glow?: string }
interface Style { size: number; weight: number; stretch?: CanvasFontStretch; align?: 'left' | 'right'; spacing?: number }

const amber: Ink = { color: '#ffbd59', glow: 'rgba(255, 70, 20, 0.95)' }
const silver: Ink = { color: '#f1eee6', glow: 'rgba(255, 255, 255, 0.55)' }

/** The mark: a tabular silver bromide crystal with its latent image speck, as in the app icon. Coordinates of a 512 px drawing. */
const FACE = [[-99, -132], [46, -152], [182, -7], [130, 110], [-84, 139], [-176, 41]] as const
const SIDES = [[[182, -7], [130, 110], [130, 148], [182, 31]], [[130, 110], [-84, 139], [-84, 177], [130, 148]], [[-84, 139], [-176, 41], [-176, 79], [-84, 177]]] as const
const SPECK = [[18, -97, 14], [38, -100, 13], [26, -80, 13], [45, -82, 11]] as const
const CRYSTAL = { left: -176, top: -152, width: 358, height: 329 }

function font(ctx: Ctx, { size, weight, stretch = 'normal', align = 'left', spacing = 0.04 }: Style): void {
  ctx.font = `${weight} ${stretch} ${size}px ${FAMILY}`
  // Not every browser knows these two; the text is then only a little narrower.
  ctx.fontStretch = stretch
  ctx.letterSpacing = `${size * spacing}px`
  ctx.textAlign = align
  ctx.textBaseline = 'alphabetic'
}

/** Runs `paint` with the glow of light that spreads in the emulsion, then once more sharp. */
function expose(ctx: Ctx, ink: Ink, size: number, paint: () => void): void {
  ctx.save()
  ctx.fillStyle = ink.color
  if (ink.glow) {
    ctx.shadowColor = ink.glow
    for (const blur of [size * 0.95, size * 0.4]) { ctx.shadowBlur = blur; paint() }
  }
  ctx.shadowColor = 'transparent'
  paint()
  ctx.restore()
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

/** Writes one line, vertically centred on `middle`. Returns its width. */
function write(ctx: Ctx, text: string, x: number, middle: number, ink: Ink, style: Style): number {
  const wide = width(ctx, text, style)
  // Capitals and figures of Archivo are 0.69 em tall.
  expose(ctx, ink, style.size, () => ctx.fillText(text, x, middle + style.size * 0.345))
  return wide
}

function polygon(ctx: Ctx, points: readonly (readonly [number, number])[]): void {
  ctx.beginPath()
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
  ctx.fill()
}

/** The crystal, `height` pixels tall with its left edge at x. Returns its width. */
function crystal(ctx: Ctx, x: number, middle: number, height: number, ink: Ink, ground: string): number {
  const k = height / CRYSTAL.height
  const place = () => { ctx.translate(x - CRYSTAL.left * k, middle - (CRYSTAL.top + CRYSTAL.height / 2) * k); ctx.scale(k, k) }
  expose(ctx, ink, height * 0.8, () => { ctx.save(); place(); polygon(ctx, FACE); ctx.restore() })
  ctx.save()
  place()
  ctx.fillStyle = ink.color
  SIDES.forEach((side, i) => { ctx.globalAlpha = [0.35, 0.5, 0.75][i]!; polygon(ctx, side) })
  ctx.globalAlpha = 1
  ctx.fillStyle = ground
  for (const [cx, cy, r] of SPECK) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.fill() }
  ctx.restore()
  return CRYSTAL.width * k
}

function rounded(ctx: Ctx, { x, y, width, height }: Rect, radius: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, radius)
}

/** The watermark: mark and address in one line, the name in it stands out. Set narrower, then smaller, to fit into `room`. */
function signature(ctx: Ctx, x: number, middle: number, room: number, size: number, ink: Ink, ground: string, align: 'left' | 'right' = 'left'): void {
  const styles = (at: number, narrow: boolean): [Style, Style] => [
    { size: at, weight: 500, stretch: narrow ? 'condensed' : 'normal', spacing: 0.02 },
    { size: at, weight: 800, stretch: narrow ? 'normal' : 'expanded', spacing: 0.02 },
  ]
  const parts = (at: number, narrow: boolean) => {
    const [host, name] = styles(at, narrow)
    const mark = (at * 1.08 * CRYSTAL.width) / CRYSTAL.height + at * 0.36
    const address = width(ctx, ADDRESS.host, host)
    return { mark, address, total: mark + address + width(ctx, ADDRESS.name, name) }
  }
  const narrow = parts(size, false).total > room
  const fitted = Math.min(size, (size * room) / parts(size, narrow).total)
  const { mark, address, total } = parts(fitted, narrow)
  const [host, name] = styles(fitted, narrow)
  const left = align === 'right' ? x - total : x
  crystal(ctx, left, middle, fitted * 1.08, ink, ground)
  write(ctx, ADDRESS.host, left + mark, middle, ink, host)
  write(ctx, ADDRESS.name, left + mark + address, middle, ink, name)
}

function piece(ctx: Ctx, plan: SharePlan, film: Piece, pictures: SharePictures, text: ShareText, style: ShareStyle): void {
  const negative = film.content === 'negative'
  const { body, image } = film
  const black = style.monochrome ? FILM_BLACK.grey : FILM_BLACK.colour
  ctx.fillStyle = negative ? style.base : black
  ctx.fillRect(body.x, body.y, body.width, body.height)
  ctx.fillStyle = negative ? '#fffaf0' : '#000000'
  ctx.strokeStyle = negative ? 'rgba(80, 30, 10, 0.35)' : 'rgba(255, 255, 255, 0.13)'
  ctx.lineWidth = 1.5
  for (const hole of film.holes) { rounded(ctx, hole, film.holeRadius); ctx.fill(); ctx.stroke() }

  const source = pictures[film.content]
  ctx.save()
  rounded(ctx, image, 7)
  ctx.clip()
  ctx.fillStyle = '#000000'
  ctx.fillRect(image.x, image.y, image.width, image.height)
  if (source) ctx.drawImage(source, image.x, image.y, image.width, image.height)
  ctx.restore()

  // On the negative the edge print is dark: it was exposed, too.
  const ink: Ink = negative ? { color: style.monochrome ? '#262626' : '#4d1d08' } : style.monochrome ? silver : amber
  const [before, after] = film.edges
  const size = Math.min(42, before.height * 0.72)
  const bold: Style = { size, weight: 800, stretch: 'expanded' }
  const small: Style = { size, weight: 600 }
  // Print that is cut off or lies below the controls of Instagram would look like a mistake.
  const clear = (edge: Rect) => edge.y >= plan.readable[0] && edge.y + edge.height <= plan.readable[1]
  const centre = (edge: Rect) => edge.y + edge.height / 2
  const [left, right] = [before.x + 4, before.x + before.width - 4]
  const number = `▸ ${text.frame}`
  const filmName = text.film.toLocaleUpperCase()

  /** Frame numbers at both ends, and the name of the film if there is something to say about it. */
  const numbers = (edge: Rect, name = '') => {
    if (!clear(edge)) return
    const start = left + write(ctx, number, left, centre(edge), ink, small) + size * 0.8
    if (name) {
      const fitted = fit(ctx, name, bold, right - start)
      if (start + write(ctx, name, start, centre(edge), ink, fitted) + size > right - width(ctx, `${number}A`, small)) return
    }
    write(ctx, `${number}A`, right, centre(edge), ink, { ...small, align: 'right' })
  }

  if (negative) {
    if (style.watermark) signature(ctx, left, centre(before), right - left, Math.min(46, size * 1.1), ink, style.base)
    else numbers(before)
    numbers(after)
    return
  }
  const { title } = text
  if (!title) {
    numbers(before)
    numbers(after, filmName)
  } else if (after.height > 80) {
    // Between two upright frames there is room for two lines.
    write(ctx, title, left, after.y + after.height * 0.36, ink, fit(ctx, title, bold, right - left))
    write(ctx, filmName, left, after.y + after.height * 0.79, ink, { ...small, size: size * 0.66 })
  } else {
    const quiet: Style = { ...small, size: size * 0.86, align: 'right' }
    const beside = width(ctx, filmName, quiet) + size
    const together = width(ctx, title, { ...bold, stretch: 'normal' }) + beside <= right - left
    write(ctx, title, left, centre(after), ink, fit(ctx, title, bold, right - left - (together ? beside : 0)))
    if (together) write(ctx, filmName, right, centre(after), ink, quiet)
    numbers(before, together ? '' : filmName)
  }
}

export function drawShare(ctx: Ctx, plan: SharePlan, pictures: SharePictures, text: ShareText, style: ShareStyle): void {
  const { image } = plan
  ctx.imageSmoothingQuality = 'high'
  ctx.fillStyle = plan.look === 'print' ? PAPER : '#000000'
  ctx.fillRect(0, 0, plan.width, plan.height)
  if (plan.look === 'strip') {
    for (const film of plan.pieces) piece(ctx, plan, film, pictures, text, style)
    return
  }
  if (pictures.final) ctx.drawImage(pictures.final, image.x, image.y, image.width, image.height)
  if (plan.look === 'print') {
    // The black line of a negative carrier that was filed out a little too far.
    ctx.strokeStyle = '#0a0a0a'
    ctx.lineWidth = 5
    ctx.strokeRect(image.x - 2.5, image.y - 2.5, image.width + 5, image.height + 5)
  }
  const middle = (line: Rect) => line.y + line.height / 2
  const { lines } = plan
  if (!lines.length) return
  if (plan.look === 'print') {
    const [black, grey]: [Ink, Ink] = [{ color: '#0a0a0a' }, { color: '#555555' }]
    const [first, second, third] = lines as [Rect, Rect, Rect?]
    const head = text.title || text.film
    write(ctx, head, first.x, middle(first), black, fit(ctx, head, { size: 38, weight: 800, stretch: 'expanded', spacing: 0 }, first.width))
    const film: Style = { size: 28, weight: 500, spacing: 0.01 }
    if (text.title) write(ctx, text.film, second.x, middle(second), grey, film)
    if (!style.watermark) return
    const own = third ?? second
    // Next to the name of the film the address moves to the right edge.
    const beside = text.title && !third ? width(ctx, text.film, film) + 40 : 0
    signature(ctx, beside ? own.x + own.width : own.x, middle(own), own.width - beside, 30, black, PAPER, beside ? 'right' : 'left')
    return
  }
  // Light areas would swallow the glowing print.
  const top = lines[0]!.y - 110
  const shade = ctx.createLinearGradient(0, top, 0, lines[0]!.y + 60)
  shade.addColorStop(0, 'rgba(0, 0, 0, 0)')
  shade.addColorStop(1, 'rgba(0, 0, 0, 0.42)')
  ctx.fillStyle = shade
  ctx.fillRect(0, top, plan.width, plan.height - top)
  const ink = style.monochrome ? silver : amber
  if (text.title) write(ctx, text.title, lines[0]!.x, middle(lines[0]!), ink, fit(ctx, text.title, { size: 62, weight: 800, stretch: 'expanded', spacing: 0.02 }, lines[0]!.width))
  if (style.watermark) signature(ctx, lines[0]!.x, middle(lines.at(-1)!), lines[0]!.width, text.title ? 38 : 46, ink, '#000000')
}
