/** What gets placed on the page: the open photo, or every frame of the roll, with the sizes the layout reckons with. */
import type { PictureSize } from '@bromsilber/printing/layout'
import type { OutputImage } from '@bromsilber/engine/types/image'
import { pixelsOf } from './pixels.ts'
import type { PrintSource, SourceFrame, SourcePhoto } from './source.ts'
import type { PrintSetup } from './options.ts'

/** The whole roll appears on contact sheets and on sheets of different small prints. */
export const usesRoll = (setup: PrintSetup): boolean => setup.layout === 'contact' || (setup.layout === 'grid' && setup.gridSource === 'roll')

export interface Pictures {
  images: OutputImage[]
  /** Pixel sizes of what would really be printed: they decide the resolution warnings. */
  sizes: PictureSize[]
  /** Frames that show the camera's preview because they are not developed yet. */
  undeveloped: number
  /** Frame number of the first picture. */
  firstNumber: number
  /** For pictures of the roll: which photo each one is. */
  ids?: string[]
}

/** The developed photo has the preview's shape and, on its longer side, the pixels of the original. */
export function photoSize(preview: PictureSize, photo: Pick<SourcePhoto, 'width' | 'height'>): PictureSize {
  const full = Math.max(photo.width ?? 0, photo.height ?? 0)
  const long = Math.max(preview.width, preview.height)
  const k = full > long ? full / long : 1
  return { width: Math.round(preview.width * k), height: Math.round(preview.height * k) }
}

const thumbnails = new Map<string, OutputImage>()

async function thumbnail(frame: SourceFrame): Promise<OutputImage | undefined> {
  if (!frame.thumbnailUrl) return undefined
  const cached = thumbnails.get(frame.thumbnailUrl)
  if (cached) return cached
  const blob = await (await fetch(frame.thumbnailUrl)).blob()
  const bitmap = await createImageBitmap(blob)
  const pixels = pixelsOf(bitmap)
  bitmap.close()
  thumbnails.set(frame.thumbnailUrl, pixels)
  // A roll or two; older ones are decoded again if needed.
  if (thumbnails.size > 80) thumbnails.delete(thumbnails.keys().next().value!)
  return pixels
}

export async function rollPictures(frames: SourceFrame[]): Promise<Pictures> {
  const loaded = await Promise.all(frames.map(async (frame) => ({ frame, image: await thumbnail(frame).catch(() => undefined) })))
  const usable = loaded.filter((l): l is { frame: SourceFrame; image: OutputImage } => l.image !== undefined)
  return {
    images: usable.map((l) => l.image),
    // The print is developed from the original, so its pixels count, not those of the small picture shown here.
    sizes: usable.map((l) => photoSize(l.image, l.frame)),
    undeveloped: usable.filter((l) => !l.frame.developed).length,
    firstNumber: usable[0]?.frame.frame ?? 1,
    ids: usable.map((l) => l.frame.id),
  }
}

export async function photoPicture(source: PrintSource, maxSide: number): Promise<Pictures | undefined> {
  const photo = source.photo.value
  if (!photo) return { images: [], sizes: [], undeveloped: 0, firstNumber: 1 }
  const image = await source.preview(maxSide)
  if (!image) return undefined
  return { images: [image], sizes: [photoSize(image, photo)], undeveloped: 0, firstNumber: photo.frame }
}
