/**
 * What the roll keeps per photo besides what views see, the files behind it, and what goes wrong with either. Used by the roll and
 * darkroom stores; views use `developedFile` to save a finished development again.
 */
import { defineStore, getActivePinia } from 'pinia'
import { ref } from 'vue'
import type { Photo, PhotoProblem, SaveProblem } from '../contracts.ts'
import type { Recipe } from '@bromsilber/engine/types/recipe'
import { seedFrom } from './recipe.ts'
import { services } from './services.ts'
import { isQuotaError } from './storage.ts'
import { Said, type MessageKey } from './text.ts'

export interface PhotoExtra {
  /** Where the original lies; duplicates of a frame share it. */
  fileKey: string
  /** Exposure compensation has been set from metering (or by hand): do not overwrite it. */
  metered: boolean
  suggestedEv?: number
  /** Name of the last developed file. */
  resultName?: string
  /** The recipe the thumbnail shows; without it the thumbnail is the camera's preview. */
  shows?: number
  /** `photo.error` as a sentence that can be said again in another language. */
  said?: { key: MessageKey; values: Record<string, string> }
}

export const thumbKey = (id: string) => `thumb:${id}`
export const resultKey = (id: string) => `result:${id}`
export const recipeKey = (recipe: Recipe): number => seedFrom(JSON.stringify(recipe))

/** Errors that are about the file itself, wherever they happen. */
const FILE_FAULTS: ReadonlySet<string> = new Set<MessageKey>(['damaged', 'unsupportedCamera', 'unsupportedFile'])

const canMakeUrls = () => typeof URL.createObjectURL === 'function'

export const useRollFiles = defineStore('roll-files', () => {
  const { storage } = services
  const extras = new Map<string, PhotoExtra>()

  /* ---- what cannot be saved ---- */
  const saveProblem = ref<SaveProblem | undefined>()
  storage.watchProblems?.(problem => {
    if (problem) saveProblem.value = problem
    else if (saveProblem.value === 'blocked') saveProblem.value = undefined
  })

  function cannotSave(error: unknown): void {
    console.warn('not saved on this device:', error)
    // Without any storage there is nothing more to say about a single write.
    if (saveProblem.value !== 'unavailable') saveProblem.value = isQuotaError(error) ? 'full' : 'failed'
  }

  /** Originals that are not stored: still on their way there, or refused by the device and kept by the page for this visit. */
  const held = new Map<string, Blob>()

  async function original(id: string): Promise<Blob | undefined> {
    const extra = extras.get(id)
    return extra && (held.get(extra.fileKey) ?? storage.getBlob(extra.fileKey))
  }

  async function keepOriginal(fileKey: string, file: Blob): Promise<boolean> {
    // At hand from the start: writing a large file takes a while, and the photo can be opened meanwhile.
    held.set(fileKey, file)
    try {
      await storage.putBlob(fileKey, file)
      if (held.get(fileKey) === file) held.delete(fileKey)
      return true
    } catch (error) {
      cannotSave(error)
      return false
    }
  }

  /* ---- what is wrong with a photo ---- */
  function fail(photo: Photo, error: unknown, stage: Exclude<PhotoProblem, 'missing'>): void {
    const said = error instanceof Said ? { key: error.key, values: error.values } : undefined
    const extra = extras.get(photo.id)
    if (extra) extra.said = said
    photo.status = 'error'
    photo.error = error instanceof Error ? error.message : String(error)
    photo.problem = said?.key === 'missingFile' ? 'missing' : said && FILE_FAULTS.has(said.key) ? 'file' : stage
  }

  function clearError(photo: Photo): void {
    const extra = extras.get(photo.id)
    if (extra) extra.said = undefined
    photo.error = photo.problem = undefined
  }

  /** Counts requests to read the open photo again after it failed. */
  const retries = ref(0)

  /* ---- thumbnails ---- */
  /** Show `blob` as the photo's thumbnail. */
  function show(photo: Photo, blob: Blob | undefined): void {
    if (photo.thumbnailUrl) URL.revokeObjectURL(photo.thumbnailUrl)
    photo.thumbnailUrl = blob && canMakeUrls() ? URL.createObjectURL(blob) : undefined
  }

  /** `recipe`: what the picture was rendered with; leave it out for the camera's preview. */
  async function setThumbnail(photo: Photo, blob: Blob, recipe?: Recipe): Promise<void> {
    show(photo, blob)
    const extra = extras.get(photo.id)
    if (extra) extra.shows = recipe && recipeKey(recipe)
    await storage.putBlob(thumbKey(photo.id), blob).catch(cannotSave)
  }

  return { extras, held, original, keepOriginal, saveProblem, cannotSave, fail, clearError, retries, show, setThumbnail }
})

/** The last full development of a photo, to save it again. */
export async function developedFile(id: string): Promise<{ blob: Blob; fileName: string } | undefined> {
  const name = useRollFiles(getActivePinia()).extras.get(id)?.resultName
  const blob = name ? await services.storage.getBlob(resultKey(id)) : undefined
  return blob && { blob, fileName: name! }
}
