/**
 * Where the print station gets its pictures from. The app's source reads the stores and the engine; playgrounds and tests
 * provide their own with `provide(PRINT_SOURCE, …)`.
 */
import { computed, inject, type ComputedRef, type InjectionKey } from 'vue'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { SourceExif, OutputImage } from '@bromsilber/engine/types/image'
import type { FilmFormat } from '@bromsilber/engine/types/recipe'
import { engine } from '../../engine/client.ts'
import { useDarkroom } from '../../stores/darkroom.ts'
import { useLibrary } from '../../stores/library.ts'
import { useRoll } from '../../stores/roll.ts'
import { useRollFiles } from '../../stores/rollFiles.ts'
import { services } from '../../stores/services.ts'
import { frameDeveloper, type DevelopFrames } from './frames.ts'
import { frameOf, type Frame } from '../viewer/geometry.ts'
import { pixelsOf } from './pixels.ts'
import type { ExportOptions, Photo } from '../../contracts.ts'

export interface SourcePhoto {
  id: string
  fileName: string
  title?: string
  /** Which part of it is shared where it fills a format, −1 … 1. */
  shift?: number
  frame: number
  /** Full size of the developed picture, if already known. */
  width?: number
  height?: number
  exif?: SourceExif
  /** The camera file is still being read: there is nothing to show yet, which is not an error. */
  loading?: boolean
}

export interface SourceFrame {
  id: string
  frame: number
  thumbnailUrl?: string
  developed: boolean
  /** Full size of the developed picture, if already known. */
  width?: number
  height?: number
}

export interface PrintSource {
  photo: ComputedRef<SourcePhoto | undefined>
  frames: ComputedRef<SourceFrame[]>
  filmName: ComputedRef<string | undefined>
  format: ComputedRef<FilmFormat>
  pushStops: ComputedRef<number>
  /** Changes whenever the picture would look different. */
  revision: ComputedRef<string>
  /** The developed picture for the screen, at most `maxSide` pixels on the longer side; undefined if superseded. */
  preview(maxSide: number): Promise<OutputImage | undefined>
  /** The developed picture for a print file, in Display P3 16 bit. */
  full(maxSide: number, onProgress: (share: number) => void, signal: AbortSignal): Promise<OutputImage>
  /** The same for frames of the roll, open or not. Playgrounds may leave it out: their frame pictures are printed as they are. */
  developFrames?: DevelopFrames
  /** For sharing: the film and the size of the negative. */
  film?: ComputedRef<FilmStock | undefined>
  negative?: ComputedRef<Frame | undefined>
  describe?(change: { title?: string; shift?: number }): void
  /** The developed photo, at most this large; undefined if a newer request replaced this one. */
  picture?(width: number, height: number): Promise<ImageBitmap | undefined>
  exportFile(options: ExportOptions, onProgress: (share: number) => void, signal: AbortSignal): Promise<Blob>
}

export const PRINT_SOURCE: InjectionKey<PrintSource> = Symbol('print-source')

/** One per app: developed frames stay around while the person goes back and forth. */
let developFrames: DevelopFrames | undefined

function storeSource(): PrintSource {
  const roll = useRoll()
  const darkroom = useDarkroom()
  const library = useLibrary()
  const files = useRollFiles()
  developFrames ??= frameDeveloper(services.engine, {
    photo: (id) => (roll.photos as Photo[]).find((p) => p.id === id),
    original: files.original,
    metered: (id) => files.extras.get(id)?.metered ?? false,
    film: library.film,
  })
  const photo = computed(() => {
    const current = roll.current as Photo | undefined
    if (!current) return undefined
    const { id, fileName, title, shift, frame, width, height, exif, status } = current
    return { id, fileName, title, shift, frame, width, height, exif, loading: status === 'new' || status === 'decoding' }
  })
  const negative = computed(() => {
    const { width, height } = photo.value ?? {}
    return width && height && darkroom.recipe ? frameOf(width, height, darkroom.recipe.frame) : undefined
  })
  return {
    photo,
    film: computed(() => darkroom.film as FilmStock | undefined),
    negative,
    describe(change) {
      const current = roll.current as Photo | undefined
      if (!current) return
      if (change.title !== undefined) current.title = change.title || undefined
      if (change.shift !== undefined) current.shift = change.shift || undefined
    },
    async picture(width, height) {
      await engine.ready
      return (await engine.preview({ maxWidth: width, maxHeight: height }))?.bitmap
    },
    frames: computed(() => [...(roll.photos as Photo[])].sort((a, b) => a.frame - b.frame)),
    filmName: computed(() => darkroom.film?.name),
    format: computed(() => darkroom.recipe?.frame.format ?? '35mm'),
    pushStops: computed(() => darkroom.recipe?.development.pushStops ?? 0),
    revision: computed(() => `${roll.currentId} ${photo.value?.loading} ${JSON.stringify(darkroom.recipe)}`),
    async preview(maxSide) {
      await engine.ready
      const shown = await engine.preview({ maxWidth: maxSide, maxHeight: maxSide })
      if (!shown) return undefined
      const pixels = pixelsOf(shown.bitmap)
      shown.bitmap.close()
      return pixels
    },
    async full(maxSide, onProgress, signal) {
      const { width, height, data } = await engine.developForPrint(maxSide, onProgress, signal)
      const channels = data.length === width * height * 4 ? 4 : 3
      return { width, height, channels, data, colorSpace: 'display-p3' }
    },
    developFrames,
    exportFile: (options, onProgress, signal) => engine.develop(options, onProgress, signal),
  }
}

export function usePrintSource(): PrintSource {
  return inject(PRINT_SOURCE, null) ?? storeSource()
}
