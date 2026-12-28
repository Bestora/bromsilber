/** The canvas side of the worker: pixels → bitmaps and files. */
import type { FilmSetup } from '@bromsilber/engine/contracts'
import { iccProfile } from '@bromsilber/engine/color/icc'
import { readJpegExif, writeJpeg } from '@bromsilber/engine/export/jpeg'
import { writePng } from '@bromsilber/engine/export/png'
import { writeTiff } from '@bromsilber/engine/export/tiff'
import { frameGeometry } from '@bromsilber/engine/source/geometry'
import { buildProxy } from '@bromsilber/engine/source/proxy'
import type { OutputImage, SourceExif, SourceImage } from '@bromsilber/engine/types/image'
import type { ExportOptions } from '../contracts.ts'
import { renderNeutral } from './source.ts'
import type { Inspection } from './types.ts'

const context = (canvas: OffscreenCanvas, settings?: CanvasRenderingContext2DSettings) => canvas.getContext('2d', settings) as OffscreenCanvasRenderingContext2D

/** 8 bit RGB or RGBA → RGBA; RGBA is passed on as it is, ImageData only looks at it. */
function rgba({ width, height, channels, data }: OutputImage): Uint8ClampedArray<ArrayBuffer> {
  if (channels === 4) return data as Uint8ClampedArray<ArrayBuffer>
  const out = new Uint8ClampedArray(width * height * 4)
  for (let i = 0, o = 0; o < out.length; i += 3, o += 4) {
    out[o] = data[i]
    out[o + 1] = data[i + 1]
    out[o + 2] = data[i + 2]
    out[o + 3] = 255
  }
  return out
}

export function toBitmap(image: OutputImage): Promise<ImageBitmap> {
  const colorSpace = image.colorSpace === 'display-p3' ? 'display-p3' : 'srgb'
  return createImageBitmap(new ImageData(rgba(image), image.width, image.height, { colorSpace }))
}

/**
 * JPEG of the numbers as they are. The canvas is always sRGB so that nothing converts them; whatever space they are in is
 * declared by the profile put into the file afterwards.
 */
export async function toJpeg(image: OutputImage, quality = 0.92): Promise<Blob> {
  const canvas = new OffscreenCanvas(image.width, image.height)
  context(canvas).putImageData(new ImageData(rgba(image), image.width, image.height), 0, 0)
  return canvas.convertToBlob({ type: 'image/jpeg', quality })
}

/** A small JPEG of a picture as rendered for the screen; wide gamut pixels are converted to sRGB on the way. */
export async function thumbnailJpeg(image: OutputImage, maxSide: number): Promise<Blob> {
  const colorSpace = image.colorSpace === 'display-p3' ? 'display-p3' : 'srgb'
  const k = Math.min(1, maxSide / Math.max(image.width, image.height))
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k)))
  const bitmap = await createImageBitmap(new ImageData(rgba(image), image.width, image.height, { colorSpace }), {
    resizeWidth: canvas.width,
    resizeHeight: canvas.height,
    resizeQuality: 'high',
  })
  context(canvas).drawImage(bitmap, 0, 0)
  bitmap.close()
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
}

export async function encode(image: OutputImage, options: ExportOptions, exif: SourceExif, setup: FilmSetup): Promise<Blob> {
  const push = setup.recipe.development.pushStops
  const description = [setup.film.name, push ? `${push > 0 ? 'push' : 'pull'} ${Math.abs(push)}` : '', setup.paper?.name ?? ''].filter(Boolean).join(', ')
  const meta = { icc: iccProfile(options.colorSpace), dpi: options.dpi, exif: { ...exif, software: 'bromsilber', description } }
  if (options.format === 'png') return writePng(image, meta)
  if (options.format === 'tiff') return writeTiff(image, { ...meta, deflate: true })
  const jpeg = await toJpeg(image, options.quality)
  return writeJpeg(new Uint8Array(await jpeg.arrayBuffer()), meta)
}

/** Camera data of a JPEG, as far as its first segments hold it. */
export async function pictureExif(file: Blob): Promise<SourceExif> {
  try {
    const found = readJpegExif(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()))
    if (!found) return {}
    const { orientation, software, description, ...exif } = found
    return JSON.parse(JSON.stringify(exif)) as SourceExif
  } catch {
    // Not a JPEG, or a damaged header: the picture is still a picture.
    return {}
  }
}

/** A picture as a small upright JPEG, for the roll; with the size of the original. */
export async function smallJpeg(picture: Blob, side: number): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(picture, { imageOrientation: 'from-image' })
  const { width, height } = bitmap
  const k = Math.min(1, side / Math.max(width, height))
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k)))
  context(canvas).drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return { blob: await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 }), width, height }
}

export async function neutralBitmap(source: SourceImage, setup: FilmSetup | undefined, ev: number, maxWidth: number, maxHeight: number, space: 'srgb' | 'display-p3'): Promise<ImageBitmap> {
  const geometry = frameGeometry(source, setup?.recipe.frame ?? { format: '35mm' })
  const k = Math.min(maxWidth / geometry.frameWidth, maxHeight / geometry.frameHeight, 1)
  const width = Math.max(1, Math.round(geometry.frameWidth * k))
  const height = Math.max(1, Math.round(geometry.frameHeight * k))
  // Averaged from blocks at least as fine as asked for, then scaled to the exact size.
  const proxy = buildProxy(source, geometry, Math.max(width, height) * 1.5)
  const pixels = renderNeutral(proxy, source, ev, space) as Uint8ClampedArray<ArrayBuffer>
  const image = new ImageData(pixels, proxy.width, proxy.height, { colorSpace: space })
  return createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' })
}

