/** Puts the layers on the canvas. Only the part of a bitmap that lies on the stage is drawn, so any zoom stays exact. */
import { fieldRadius, screenBox, type Box, type Stage, type View } from './geometry.ts'
import type { Layer, MicroLayer } from './useLayers.ts'

export interface Picture {
  base?: Layer
  detail?: Layer
  micro: MicroLayer[]
  /** How far the microscope field has opened over the picture, 0..1. */
  reveal: number
  original?: Layer
  /** `full`: only the picture without film. A number: it covers the stage left of this x (CSS px). */
  compare?: 'full' | number
}

/** Coarse and old below, sharp and new on top. */
export const stackOrder = (layers: (Layer | undefined)[]): Layer[] =>
  layers.filter((l): l is Layer => l !== undefined).sort((a, b) => a.stamp - b.stamp || a.bitmap.width / a.box.width - b.bitmap.width / b.box.width)

/** Source and destination of the visible part of `bitmap` shown at `on` (device px) on a canvas of the given size. */
export function clipBlit(bitmap: { width: number; height: number }, on: Box, canvas: { width: number; height: number }): { from: Box; to: Box } | undefined {
  const x0 = Math.max(0, on.x)
  const y0 = Math.max(0, on.y)
  const x1 = Math.min(canvas.width, on.x + on.width)
  const y1 = Math.min(canvas.height, on.y + on.height)
  if (x1 <= x0 || y1 <= y0) return undefined
  const kx = bitmap.width / on.width
  const ky = bitmap.height / on.height
  return { from: { x: (x0 - on.x) * kx, y: (y0 - on.y) * ky, width: (x1 - x0) * kx, height: (y1 - y0) * ky }, to: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } }
}

export function drawPicture(ctx: CanvasRenderingContext2D, stage: Stage, view: View, picture: Picture) {
  const { canvas } = ctx
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  const blit = (layer: Layer) => {
    const s = screenBox(view, stage, layer.box)
    const on = { x: s.x * stage.dpr, y: s.y * stage.dpr, width: s.width * stage.dpr, height: s.height * stage.dpr }
    const part = clipBlit(layer.bitmap, on, canvas)
    if (part) ctx.drawImage(layer.bitmap, part.from.x, part.from.y, part.from.width, part.from.height, part.to.x, part.to.y, part.to.width, part.to.height)
  }

  if (picture.compare === 'full' && picture.original) return blit(picture.original)

  stackOrder([picture.base, picture.detail]).forEach(blit)
  if (picture.reveal > 0 && picture.micro.length) microscopeField(ctx, stage, picture.reveal, () => stackOrder(picture.micro).forEach(blit))
  if (typeof picture.compare === 'number' && picture.original) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, picture.compare * stage.dpr, canvas.height)
    ctx.clip()
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    blit(picture.original)
    ctx.restore()
  }
}

/** The crystals inside a round field in the middle of the stage, with the rim of an eyepiece while it is still opening. */
function microscopeField(ctx: CanvasRenderingContext2D, stage: Stage, reveal: number, crystals: () => void) {
  if (reveal >= 1) return crystals()
  const { width, height } = ctx.canvas
  const radius = fieldRadius(reveal, stage) * stage.dpr
  const circle = (r: number) => {
    ctx.beginPath()
    ctx.arc(width / 2, height / 2, r, 0, 2 * Math.PI)
  }
  ctx.save()
  circle(radius)
  ctx.clip()
  crystals()
  ctx.restore()
  // Black with a white line outside: visible on any picture.
  for (const [colour, line, at] of [['#000', 3, 0], ['#fff', 1, 2]] as const) {
    circle(radius + at * stage.dpr)
    ctx.strokeStyle = colour
    ctx.lineWidth = line * stage.dpr
    ctx.stroke()
  }
}
