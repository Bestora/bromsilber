/**
 * Paints a picture for Instagram. The watermark is what film has always carried: the print along its edge. It was exposed onto the
 * film like the photo, so it glows a little.
 */
import { visible, type Content, type Piece, type Rect, type SharePlan } from './layout.ts'

export interface ShareText {
  /** Name of the film. */
  film: string
  /** e.g. "24 billion crystals" */
  crystals: string
  negative: string
  crystalsLabel: string
  /** How much of the photo the crystals show, e.g. "0.07 mm of this photo". */
  detail: string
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
  ctx.font = `${weight} ${size}px ${FAMILY}`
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

/** Writes one line, vertically centred on `middle`, never wider than `room`. Returns its width. */
function write(ctx: Ctx, text: string, x: number, middle: number, ink: Ink, style: Style, room = Infinity): number {
  const wide = width(ctx, text, style)
  const fitted = wide > room ? { ...style, size: (style.size * room) / wide } : style
  font(ctx, fitted)
  // Capitals and figures of Archivo are 0.69 em tall.
  expose(ctx, ink, fitted.size, () => ctx.fillText(text, x, middle + fitted.size * 0.345))
  return Math.min(wide, room)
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

/** Fills `to` with the middle of a picture, without distorting it. */
function cover(ctx: Ctx, source: CanvasImageSource, to: Rect): void {
  const { width, height } = source as ImageBitmap
  if (!to.width || !to.height || !width) return
  const k = Math.min(width / to.width, height / to.height)
  const [w, h] = [to.width * k, to.height * k]
  ctx.drawImage(source, (width - w) / 2, (height - h) / 2, w, h, to.x, to.y, to.width, to.height)
}

/** Name and mark on the left, number of crystals on the right. */
function signature(ctx: Ctx, room: Rect, ink: Ink, ground: string, text: ShareText): void {
  const crystals = text.crystals.toLocaleUpperCase()
  // An upright picture is narrow, but has room for two lines.
  const stacked = room.width < 860 && room.height > 80
  const middle = room.y + room.height * (stacked ? 0.36 : 0.5)
  const size = Math.min(46, room.height * 0.82)
  const mark = crystal(ctx, room.x + 4, middle, size * 1.02, ink, ground)
  const name = write(ctx, 'BROMSILBER', room.x + 4 + mark + size * 0.35, middle, ink, { size, weight: 800, stretch: 'expanded' })
  if (stacked) write(ctx, crystals, room.x + 4, room.y + room.height * 0.79, ink, { size: size * 0.66, weight: 600 }, room.width - 8)
  else write(ctx, crystals, room.x + room.width - 4, middle, ink, { size: size * 0.86, weight: 600, align: 'right' }, room.width - mark - name - size * 1.6)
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
  if (source) {
    // The crystals are rendered only as large as they can be seen.
    if (film.content === 'crystals') cover(ctx, source, visible(image, plan))
    else ctx.drawImage(source, image.x, image.y, image.width, image.height)
  }
  ctx.restore()

  // On the negative the edge print is dark: it was exposed, too.
  const ink: Ink = negative ? { color: style.monochrome ? '#262626' : '#4d1d08' } : style.monochrome ? silver : amber
  const [before, after] = film.edges
  const size = Math.min(42, before.height * 0.72)
  const small: Style = { size, weight: 600 }
  const line = (edge: Rect, left: string, strong: string, right: string, optional = true) => {
    // Half a line of print at the border of the picture would look like a mistake.
    if (edge.y < 0 || edge.y + edge.height > plan.height) return
    const middle = edge.y + edge.height / 2
    const bold: Style = { size, weight: 800, stretch: 'expanded' }
    let x = edge.x + 4
    x += write(ctx, left, x, middle, ink, small) + size * 0.8
    const room = edge.x + edge.width - 4 - x
    // On a narrow strip the name is worth more than the second frame number.
    const crowded = optional && width(ctx, strong, bold) + size + width(ctx, right, small) > room
    const end = crowded ? 0 : write(ctx, right, edge.x + edge.width - 4, middle, ink, { ...small, align: 'right' }, edge.width * 0.46) + size
    write(ctx, strong, x, middle, ink, bold, room - end)
  }
  const { frame } = text
  if (film.content === 'final') {
    line(before, `▸ ${frame}`, text.film.toLocaleUpperCase(), `▸ ${frame}A`)
    if (style.watermark) signature(ctx, after, ink, black, text)
  } else if (negative) {
    line(after, `▸ ${frame - 1}`, text.negative.toLocaleUpperCase(), `▸ ${frame - 1}A`)
  } else {
    line(before, `▸ ${frame + 1}`, text.crystalsLabel.toLocaleUpperCase(), text.detail.toLocaleUpperCase(), false)
  }
}

export function drawShare(ctx: Ctx, plan: SharePlan, pictures: SharePictures, text: ShareText, style: ShareStyle): void {
  const { image, signature: room } = plan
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
  if (!style.watermark) return
  const [first, second] = [room.y + 24, room.y + 72]
  if (plan.look === 'print') {
    const black: Ink = { color: '#0a0a0a' }
    const [name, brand]: Style[] = [{ size: 38, weight: 800, stretch: 'expanded', spacing: 0 }, { size: 30, weight: 700, align: 'right' }]
    const mark = width(ctx, 'Bromsilber', brand!) + 48
    write(ctx, text.film, room.x, first, black, name!, room.width)
    if (room.height > 96) {
      crystal(ctx, room.x, room.y + 120, 34, black, PAPER)
      write(ctx, 'Bromsilber', room.x + 48, room.y + 120, black, { ...brand!, align: 'left' })
    } else {
      // A long name keeps its size, and the mark moves down.
      const line = width(ctx, text.film, name!) > room.width - mark - 40 ? second : first
      crystal(ctx, room.x + room.width - mark, line, 34, black, PAPER)
      write(ctx, 'Bromsilber', room.x + room.width, line, black, brand!)
    }
    write(ctx, text.crystals, room.x, second, { color: '#555555' }, { size: 28, weight: 500, spacing: 0.01 })
    return
  }
  // Light areas would swallow the glowing print.
  const shade = ctx.createLinearGradient(0, room.y - 110, 0, room.y + room.height + 60)
  shade.addColorStop(0, 'rgba(0, 0, 0, 0)')
  shade.addColorStop(0.5, 'rgba(0, 0, 0, 0.42)')
  shade.addColorStop(1, 'rgba(0, 0, 0, 0.42)')
  ctx.fillStyle = shade
  ctx.fillRect(0, room.y - 110, plan.width, plan.height - room.y + 110)
  const ink = style.monochrome ? silver : amber
  const mark = crystal(ctx, room.x, first, 46, ink, '#000000')
  write(ctx, 'BROMSILBER', room.x + mark + 16, first, ink, { size: 44, weight: 800, stretch: 'expanded' })
  write(ctx, `${text.film}   ${text.crystals}`.toLocaleUpperCase(), room.x, second, ink, { size: 30, weight: 600 }, room.width)
}
