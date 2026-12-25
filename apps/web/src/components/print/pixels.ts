import type { OutputImage } from '@bromsilber/engine/types/image'

/** The pixels of a bitmap as they stand, 8 bit sRGB. */
export function pixelsOf(image: ImageBitmap): OutputImage {
  const canvas = new OffscreenCanvas(image.width, image.height)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0)
  const { data } = context.getImageData(0, 0, image.width, image.height)
  return { width: image.width, height: image.height, channels: 4, data, colorSpace: 'srgb' }
}
