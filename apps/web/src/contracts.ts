/**
 * Contracts between the parts of the web app. Views and panels talk to the stores below, never to the worker directly.
 * Stores are Pinia setup stores in `src/stores/<name>.ts` with exactly these members (refs are unwrapped on the store object).
 */
import type { Ref, ComputedRef } from 'vue'
import type { FilmCurves, FilmIssue, MicroscopeView, PreviewView, RenderStats, Scanner } from '@bromsilber/engine/contracts'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { OutputSpace, SourceExif } from '@bromsilber/engine/types/image'
import type { PaperStock } from '@bromsilber/engine/types/paper'
import type { Developer, Recipe } from '@bromsilber/engine/types/recipe'

export type Station = 'film' | 'expose' | 'develop' | 'print' | 'paper'
export type ViewName = 'roll' | 'darkroom' | 'lab'

/** What went wrong with a photo: the file cannot be read, developing it failed, or the original is gone from this device. */
export type PhotoProblem = 'file' | 'development' | 'missing'

/** Why the picture may differ from what the person expects; texts are `state.warning.<code>`. */
export type PhotoWarning = 'noProfile' | 'brokenProfile' | 'pictureProfile' | 'standInProfile' | 'incomplete' | 'irregular' | 'shading' | 'distortion' | 'correction' | 'crop' | 'other'

/** Why the roll cannot be kept on this device. */
export type SaveProblem = 'unavailable' | 'blocked' | 'full' | 'failed'

/** One picture on the roll. The original file and results live in IndexedDB / OPFS. */
export interface Photo {
  id: string
  /** 1, 2, 3 … as printed on the film edge. */
  frame: number
  fileName: string
  /** Given by the person. */
  title?: string
  /** Which part of it is shared where it fills a format: −1 its left or upper end, 0 or none the middle, 1 the other end. */
  shift?: number
  addedAt: number
  width?: number
  height?: number
  exif?: SourceExif
  recipe: Recipe
  /** Object URL of the developed thumbnail, or of the camera's preview until the photo is developed. */
  thumbnailUrl?: string
  developed: boolean
  status: 'new' | 'decoding' | 'ready' | 'queued' | 'developing' | 'error'
  /** 0..1 while decoding or developing. */
  progress?: number
  error?: string
  /** Set together with `error`. */
  problem?: PhotoProblem
  /** What the decoder had to say about the file. */
  warnings?: PhotoWarning[]
}

/** stores/roll.ts: `useRoll()` */
export interface RollStore {
  photos: Ref<Photo[]>
  currentId: Ref<string | undefined>
  current: ComputedRef<Photo | undefined>
  /**
   * Adds RAW or image files, returns ids. Decodes previews at once and the files on demand. JPEG and HEIC copies of a RAW file in
   * the same call are left out (and offered in a message), as are pictures this browser cannot read.
   */
  add(files: File[]): Promise<string[]>
  open(id: string): Promise<void>
  remove(ids: string[]): Promise<void>
  /** Second development of the same frame with its own recipe. */
  duplicate(id: string): Promise<string>
  /** Develop full size in the background, one after the other. */
  queue(ids: string[], options: ExportOptions): void
  pauseQueue(): void
  resumeQueue(): void
  queuePaused: Ref<boolean>
  storage: ComputedRef<{ usedBytes: number; quotaBytes: number }>
  /** Take photos off the queue, also the one that is developing. */
  unqueue(ids: string[]): void
  /** The original is missing or broken: use this file for the frame (and its duplicates) from now on. */
  replaceOriginal(id: string, file: File): Promise<void>
  /** Set while something cannot be saved on this device. */
  saveProblem: Ref<SaveProblem | undefined>
}

export interface ExportOptions {
  /** `crystals` (default) simulates every crystal, `fast` only the statistics of the grain. */
  grain?: 'crystals' | 'fast'
  format: 'jpeg' | 'png' | 'tiff'
  bits: 8 | 16 | 32
  colorSpace: OutputSpace
  quality?: number
  maxSide?: number
  dpi?: number
}

/** stores/darkroom.ts: `useDarkroom()`: the open photo and everything done to it. */
export interface DarkroomStore {
  view: Ref<ViewName>
  station: Ref<Station>
  /** Recipe of the open photo; change it only through `change`. */
  recipe: ComputedRef<Recipe | undefined>
  film: ComputedRef<FilmStock | undefined>
  paper: ComputedRef<PaperStock | undefined>
  scanner: ComputedRef<Scanner | undefined>
  developer: ComputedRef<Developer | undefined>
  /** Deep-merges the patch, renders, and adds one undo step per gesture (`commit: false` while dragging). */
  change(patch: DeepPartial<Recipe>, options?: { commit?: boolean; label?: string }): void
  undo(): void
  redo(): void
  canUndo: ComputedRef<boolean>
  canRedo: ComputedRef<boolean>
  reset(section?: 'exposure' | 'development' | 'output'): void
  copyRecipe(): void
  pasteRecipe(ids: string[]): void
  curves: Ref<FilmCurves | undefined>
  histogram: Ref<{ bins: number[]; clippedLow: number; clippedHigh: number } | undefined>
  stats: Ref<RenderStats | undefined>
  /** Suggested exposure compensation from metering. */
  suggestedEv: Ref<number>
  /** Finished pictures (JPEG, HEIC …) only: how much brighter than white their light sources probably were, in stops. */
  suggestedLamps: Ref<number | undefined>
  /** Stops above white that the open photo's gain map holds; undefined without one. */
  heldStops: Ref<number | undefined>
  rendering: Ref<boolean>
  engineError: Ref<string | undefined>
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object | undefined ? DeepPartial<T[K]> : T[K] }

/** stores/library.ts: `useLibrary()`: built-in and own films, papers, scanners, developers. */
export interface LibraryStore {
  films: ComputedRef<FilmStock[]>
  papers: ComputedRef<PaperStock[]>
  scanners: ComputedRef<Scanner[]>
  developers: ComputedRef<Developer[]>
  film(id: string): FilmStock | undefined
  isOwn(id: string): boolean
  favourites: Ref<string[]>
  toggleFavourite(id: string): void
  /** Saves an own film (id is made unique) and returns its id. */
  saveFilm(film: FilmStock): Promise<string>
  deleteFilm(id: string): Promise<void>
  /** `.film.json` files, also from other people: validated before saving. */
  importFilm(file: File): Promise<string>
  exportFilm(id: string): Blob
  validate(film: FilmStock): FilmIssue[]
}

/** stores/settings.ts: `useSettings()`, saved in localStorage. */
export interface SettingsStore {
  language: Ref<'en' | 'de'>
  theme: Ref<'dark' | 'grey-card' | 'safelight' | 'auto'>
  /** Switches the red light on, and back to the light there was before. */
  toggleSafelight(): void
  /** Longest side of the preview while dragging a control. */
  dragQuality: Ref<'fast' | 'full'>
  displayP3: Ref<boolean>
  defaultFilmId: Ref<string>
  /** What stands on the film shelf: boxes, or the open photo on every film. */
  shelfView: Ref<'boxes' | 'photo'>
}

/** engine/client.ts: `engine`: typed bridge to the worker that owns the FilmSession and the RAW decoder. */
export interface EngineClient {
  /** Resolves once a WebGPU device exists; rejects with a message for people when there is none. */
  ready: Promise<{ adapter: string }>
  load(photoId: string, file: Blob): Promise<{ width: number; height: number; suggestedEv: number; suggestedLamps?: number; heldStops?: number; exif: SourceExif; warnings?: PhotoWarning[] }>
  configure(setup: { film: FilmStock; recipe: Recipe; paper?: PaperStock; scanner?: Scanner; developer?: Developer }): void
  /** Newer calls replace older ones that have not started; replaced calls resolve to undefined. */
  preview(options: { rect?: { x: number; y: number; width: number; height: number }; maxWidth: number; maxHeight: number; view?: PreviewView; grain?: 'auto' | 'off' }): Promise<{ bitmap: ImageBitmap; stats: RenderStats } | undefined>
  microscope(view: MicroscopeView): Promise<{ bitmap: ImageBitmap; stats: RenderStats } | undefined>
  /** The picture without film: neutral rendering of the RAW file, for comparison. */
  original(maxWidth: number, maxHeight: number): Promise<ImageBitmap>
  /** Render a small test picture with any film, for the shelf and the lab. Does not disturb the open photo. */
  sample(film: FilmStock, options: { scene: 'chart' | 'portrait' | 'night' | 'landscape' | 'current'; width: number; height: number; recipe?: DeepPartial<Recipe> }): Promise<ImageBitmap | undefined>
  curves(film?: FilmStock): Promise<FilmCurves>
  histogram(): Promise<{ bins: number[]; clippedLow: number; clippedHigh: number }>
  /** `onProgress` gets -1 while a development that is already running has to finish first. */
  develop(options: ExportOptions, onProgress: (share: number) => void, signal: AbortSignal): Promise<Blob>
  /** Developed pixels for the print view, in XYZ-safe 16 bit Display P3. */
  developForPrint(maxSide: number, onProgress: (share: number) => void, signal: AbortSignal): Promise<{ width: number; height: number; data: Uint16Array }>
}
