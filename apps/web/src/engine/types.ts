/** What the stores need from the engine beyond the contract that views use. Implemented by the worker client and by the fake. */
import type { FilmSetup, RenderStats } from '@bromsilber/engine/contracts'
import type { SourceExif } from '@bromsilber/engine/types/image'
import type { EngineClient, ExportOptions, PhotoWarning } from '../contracts.ts'

export interface Inspection {
  width?: number
  height?: number
  exif?: SourceExif
  /** The camera's own preview, upright and small, as JPEG. */
  preview?: Blob
  warnings?: PhotoWarning[]
}

/** One full development of a photo that need not be open. */
export interface DevelopJob {
  photoId: string
  file: Blob
  setup: FilmSetup
  /** The photo has never been metered: take the engine's suggestion as exposure compensation. */
  meter: boolean
  options: ExportOptions
}

export interface DevelopResult {
  blob: Blob
  thumbnail: Blob
  width: number
  height: number
  suggestedEv: number
  exif: SourceExif
  warnings?: PhotoWarning[]
}

/** A new small picture of a photo that need not be open. */
export interface ThumbnailJob {
  file: Blob
  setup: FilmSetup
  maxSide: number
}

export interface DisplaySettings {
  colorSpace: 'srgb' | 'display-p3'
  /** Longest side of previews while a control is being dragged; 0 = full size. */
  dragMaxSide: number
}

export interface AppEngine extends EngineClient {
  /** Forget the open photo: previews resolve to undefined until the next one is loaded. */
  unload(): void
  /** Forget the settings: nothing is rendered until the next `configure`. */
  unconfigure(): void
  inspect(file: Blob, fileName: string): Promise<Inspection>
  /** JPEG of the open photo as it is configured now. */
  thumbnail(maxSide: number): Promise<Blob | undefined>
  developPhoto(job: DevelopJob, onProgress: (share: number) => void, signal: AbortSignal): Promise<DevelopResult>
  /** JPEG of a photo as it would be developed now. Decodes the file: ask only while nothing else is going on. */
  renderThumbnail(job: ThumbnailJob): Promise<Blob>
  /** No call to the engine is waiting for an answer. */
  idle(): boolean
  setDisplay(display: DisplaySettings): void
  /** While true, previews are rendered small (see `DisplaySettings.dragMaxSide`). */
  setDragging(dragging: boolean): void
  /** Each listener returns a function that removes it. */
  onRendered(listener: (result: { stats: RenderStats; draft: boolean }) => void): () => void
  onBusy(listener: (busy: boolean) => void): () => void
  /** A problem the person should know about; `undefined` once it is gone. */
  onError(listener: (message: string | undefined) => void): () => void
  /** The graphics processor was restarted and the open photo is back: render again. */
  onRestored(listener: () => void): () => void
}
