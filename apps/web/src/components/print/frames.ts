/**
 * Develops frames of the roll for a sheet that shows several of them, one after the other, without opening them.
 * The engine hands out developed files, so each frame goes through a 16 bit PNG.
 */
import { readPng } from '@bromsilber/raw/dng/png'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { OutputImage } from '@bromsilber/engine/types/image'
import type { Photo } from '../../contracts.ts'
import type { AppEngine } from '../../engine/types.ts'
import { setupFor } from '../../stores/data.ts'
import { copy } from '../../stores/recipe.ts'
import { message } from '../../stores/text.ts'
import { pixelsOf } from './pixels.ts'

/** What developing needs to know about the roll. */
export interface FrameRoll {
  photo(id: string): Photo | undefined
  original(id: string): Promise<Blob | undefined>
  /** The exposure has been set from metering, or by hand. */
  metered(id: string): boolean
  film(id: string): FilmStock | undefined
}

export type DevelopFrames = (ids: string[], maxSide: number, onProgress: (share: number) => void, signal: AbortSignal) => Promise<OutputImage[]>

/** Developed frames are kept up to this size, so that printing after saving a PDF does not develop a roll twice. */
const KEEP_BYTES = 128 * 1024 * 1024

async function readDeveloped(blob: Blob): Promise<OutputImage> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    const { width, height, channels, depth, data } = await readPng(bytes)
    return { width, height, channels: channels as 3, data: depth === 16 ? data : Uint8ClampedArray.from(data), colorSpace: 'display-p3' }
  }
  // The stand-in engine of `?fake` answers with a JPEG, whatever was asked.
  const bitmap = await createImageBitmap(blob)
  const pixels = pixelsOf(bitmap)
  bitmap.close()
  return pixels
}

export function frameDeveloper(engine: Pick<AppEngine, 'developPhoto'>, roll: FrameRoll, read = readDeveloped): DevelopFrames {
  /** By frame, size and recipe; the film is compared too, because an own film can be edited under the same id. */
  const kept = new Map<string, { film: FilmStock; image: OutputImage }>()

  function keep(key: string, film: FilmStock, image: OutputImage) {
    kept.set(key, { film, image })
    let bytes = 0
    for (const each of kept.values()) bytes += each.image.data.byteLength
    for (const [old, each] of kept) {
      if (bytes <= KEEP_BYTES || old === key) break
      kept.delete(old)
      bytes -= each.image.data.byteLength
    }
  }

  async function develop(id: string, maxSide: number, onProgress: (share: number) => void, signal: AbortSignal): Promise<OutputImage> {
    const photo = roll.photo(id)
    if (!photo) throw new Error(message('noPhoto'))
    const recipe = copy(photo.recipe)
    const key = JSON.stringify([id, maxSide, recipe])
    const film = roll.film(recipe.filmId)
    if (!film) throw new Error(message('unknownFilm', { detail: recipe.filmId }))
    const known = kept.get(key)
    if (known?.film === film) return known.image
    const file = await roll.original(id)
    if (!file) throw new Error(message('missingFile', { name: photo.fileName }))
    const result = await engine.developPhoto({
      photoId: id,
      file: new File([file], photo.fileName),
      setup: copy(setupFor(film, recipe)),
      // As when the photo is opened: a frame nobody has exposed yet gets the meter's suggestion.
      meter: !roll.metered(id) && recipe.exposure.ev === 0,
      options: { format: 'png', bits: 16, colorSpace: 'display-p3', maxSide },
    }, onProgress, signal)
    const image = await read(result.blob)
    keep(key, film, image)
    return image
  }

  return async (ids, maxSide, onProgress, signal) => {
    const images: OutputImage[] = []
    for (const [i, id] of ids.entries()) {
      signal.throwIfAborted()
      onProgress(i / ids.length)
      try {
        images.push(await develop(id, maxSide, (share) => onProgress((i + share) / ids.length), signal))
      } catch (error) {
        signal.throwIfAborted()
        // A sheet with a frame missing would shift every number after it: say which one failed instead.
        throw new Error(`${roll.photo(id)?.fileName ?? id}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    onProgress(1)
    return images
  }
}
