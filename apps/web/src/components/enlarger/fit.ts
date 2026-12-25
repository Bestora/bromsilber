/** Sizes of the picture on a test strip or ring-around. */
import type { FrameSettings } from '@bromsilber/engine/types/recipe'
import type { Size } from './areas.ts'

/** Width / height of the picture as printed: upright photo, cropped and turned. 3:2 while nothing is known. */
export function pictureAspect(photo: { width?: number; height?: number } | undefined, frame: FrameSettings): number {
  const width = (photo?.width ?? 3) * (frame.crop?.width ?? 1)
  const height = (photo?.height ?? 2) * (frame.crop?.height ?? 1)
  return (frame.turns ?? 0) % 2 ? height / width : width / height
}

/** The largest picture of this aspect inside a box, in CSS pixels. */
export function fitInside(box: Size, aspect: number): Size {
  const width = Math.max(0, Math.floor(Math.min(box.width, box.height * aspect)))
  return { width, height: Math.floor(width / aspect) }
}

/** Device pixels to ask the engine for: in steps, so that a resize by a few pixels does not render everything again. */
export function renderSize(shown: Size, dpr: number, max = 1024): Size {
  const long = Math.max(shown.width, shown.height)
  const wanted = Math.min(max, Math.ceil((long * dpr) / 64) * 64)
  const k = long ? wanted / long : 0
  return { width: Math.max(1, Math.round(shown.width * k)), height: Math.max(1, Math.round(shown.height * k)) }
}
