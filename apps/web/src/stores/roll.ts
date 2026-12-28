import { exportName } from '@bromsilber/engine/export/names'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { SourceExif } from '@bromsilber/engine/types/image'
import type { Recipe } from '@bromsilber/engine/types/recipe'
import { defineStore, getActivePinia, storeToRefs } from 'pinia'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { useToasts } from '../components/ui/useToasts.ts'
import type { ExportOptions, Photo, PhotoProblem, PhotoWarning } from '../contracts.ts'
import { EngineError, isAbort, type ErrorCode } from '../engine/errors.ts'
import { kindOf } from '../platform/formats.ts'
import { setupFor } from './data.ts'
import { useDarkroom } from './darkroom.ts'
import { libraryReady, useLibrary } from './library.ts'
import { byName, pairUp, readsHeic } from './pairing.ts'
import { createQueue, type DevelopQueue, type Job, type QueueState } from './queue.ts'
import { copy, defaultRecipe, roundEv, seedFrom } from './recipe.ts'
import { recipeKey, resultKey, thumbKey, useRollFiles, type PhotoExtra } from './rollFiles.ts'
import { local, services } from './services.ts'
import { useSettings } from './settings.ts'
import { message, notice, Said } from './text.ts'

/** A photo as it is saved. */
interface PhotoRecord extends PhotoExtra {
  id: string
  frame: number
  fileName: string
  title?: string
  shift?: number
  addedAt: number
  width?: number
  height?: number
  exif?: SourceExif
  recipe: Recipe
  developed: boolean
  error?: string
  problem?: PhotoProblem
  warnings?: PhotoWarning[]
}

const CURRENT_KEY = 'bromsilber.current'
const SAVE_DELAY_MS = 300
const EXTENSION = { jpeg: 'jpg', png: 'png', tiff: 'tif' } as const
/** With these there is no engine left until the page is loaded again. */
const ENGINE_GONE: ReadonlySet<ErrorCode> = new Set(['noWebgpu', 'noAdapter', 'lostForGood'])

/** `crypto.randomUUID` needs a secure page; a phone on the local network does not have one. */
const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('')
/** Where a photo stands when nothing is being done to it. */
const atRest = (photo: Photo): 'ready' | 'new' => (photo.developed ? 'ready' : 'new')

/**
 * Two tabs that both restore the queue would develop every job twice, side by side. The first one holds a lock as long as it is
 * open. `first` resolves to false in any tab after it; browsers without locks count every tab as the first.
 */
function claimQueue(): { first: Promise<boolean>; release(): void } {
  let release = () => {}
  const closed = new Promise<void>(resolve => (release = resolve))
  const locks = globalThis.navigator?.locks
  const first = !locks
    ? Promise.resolve(true)
    : new Promise<boolean>(resolve => {
        locks
          .request('bromsilber-queue', { ifAvailable: true }, lock => (resolve(lock !== null), lock ? closed : undefined))
          .catch(() => resolve(true))
      })
  return { first, release }
}

export const useRoll = defineStore('roll', () => {
  // What this store was made with; tests replace the services for the next one.
  const { storage: disk, engine } = services
  // Taken now: later calls come from timers and events, outside of any component.
  const pinia = getActivePinia()!
  const library = useLibrary()
  const libraryLoaded = libraryReady()
  const settings = useSettings()
  const files = useRollFiles()

  const photos = ref<Photo[]>([])
  const currentId = ref<string | undefined>()
  const current = computed(() => photos.value.find(p => p.id === currentId.value))
  const find = (id: string) => photos.value.find(p => p.id === id)

  /* ---- saving ---- */
  /** Photos whose original is stored; only these are written down. */
  const kept = new Set<string>()
  const written = new Map<string, string>()
  let saveTimer: ReturnType<typeof setTimeout> | undefined

  function recordOf(photo: Photo): PhotoRecord {
    const { id, frame, fileName, title, shift, addedAt, width, height, exif, recipe, developed, status, error, problem, warnings } = photo
    const failed = status === 'error'
    return {
      id, frame, fileName, title, shift, addedAt, width, height, exif, recipe, developed, warnings,
      error: failed ? error : undefined,
      problem: failed ? problem : undefined,
      ...files.extras.get(id)!,
    }
  }

  async function save(): Promise<void> {
    clearTimeout(saveTimer)
    saveTimer = undefined
    const writes: Promise<void>[] = []
    let refused = false
    for (const photo of photos.value) {
      if (!kept.has(photo.id)) continue
      const text = JSON.stringify(recordOf(photo))
      if (written.get(photo.id) === text) continue
      written.set(photo.id, text)
      writes.push(disk.put('photos', photo.id, JSON.parse(text)).catch(error => {
        written.delete(photo.id)
        refused = true
        files.cannotSave(error)
      }))
    }
    await Promise.all(writes)
    // Writing works again. A full device is another matter: small records fit where pictures do not.
    if (writes.length && !refused && files.saveProblem === 'failed') files.saveProblem = undefined
  }

  watch(photos, () => (saveTimer ??= setTimeout(save, SAVE_DELAY_MS)), { deep: true })
  const flush = () => void save()
  const flushWhenHidden = () => document.visibilityState === 'hidden' && void save()
  globalThis.addEventListener?.('pagehide', flush)
  globalThis.document?.addEventListener('visibilitychange', flushWhenHidden)
  onScopeDispose(() => {
    clearTimeout(saveTimer)
    globalThis.removeEventListener?.('pagehide', flush)
    globalThis.document?.removeEventListener('visibilitychange', flushWhenHidden)
  })

  watch(currentId, id => local.set(CURRENT_KEY, id), { flush: 'sync' })

  /* Sentences already on photos follow the language. */
  watch(() => settings.language, () => {
    for (const photo of photos.value) {
      const said = files.extras.get(photo.id)?.said
      if (said && photo.status === 'error') photo.error = message(said.key, said.values)
    }
  })

  /* ---- storage estimate ---- */
  const estimate = ref({ usedBytes: 0, quotaBytes: 0 })
  const storage = computed(() => estimate.value)
  async function measure(): Promise<void> {
    const found = await globalThis.navigator?.storage?.estimate?.().catch(() => undefined)
    if (found) estimate.value = { usedBytes: found.usage ?? 0, quotaBytes: found.quota ?? 0 }
  }
  let askedToPersist = false
  function askToPersist(): void {
    if (askedToPersist) return
    askedToPersist = true
    // Without this the browser may throw the roll away when space runs short.
    void globalThis.navigator?.storage?.persist?.().catch(() => false)
  }

  /* ---- the queue ---- */
  const queuePaused = ref(false)
  let developQueue: DevelopQueue | undefined
  const claim = claimQueue()
  onScopeDispose(claim.release)

  async function developOne({ id, options }: Job, signal: AbortSignal): Promise<void> {
    const photo = find(id)
    const extra = files.extras.get(id)
    if (!photo || !extra) return
    const file = await files.original(id)
    if (!file) throw new Said('missingFile', { name: photo.fileName })
    const film = library.film(photo.recipe.filmId)
    if (!film) throw new Said('unknownFilm', { detail: photo.recipe.filmId })
    // Taken off the queue while the file was being fetched.
    signal.throwIfAborted()

    photo.status = 'developing'
    photo.progress = 0
    files.clearError(photo)
    try {
      const recipe = copy(photo.recipe)
      const result = await engine.developPhoto(
        { photoId: id, file: new File([file], photo.fileName), setup: copy(setupFor(film, recipe)), meter: !extra.metered, options: copy(options) },
        // Negative: an export is in the tray first.
        share => void (photo.progress = share < 0 ? undefined : share),
        signal,
      )
      signal.throwIfAborted()
      if (!extra.metered) {
        extra.metered = true
        recipe.exposure.ev = roundEv(result.suggestedEv)
        photo.recipe = { ...photo.recipe, exposure: { ...photo.recipe.exposure, ev: recipe.exposure.ev } }
      }
      extra.suggestedEv = result.suggestedEv
      photo.exif ??= result.exif
      photo.warnings = result.warnings
      const fileName = exportName(photo.fileName, film.name, recipe.development.pushStops, EXTENSION[options.format])
      // A result that cannot be kept is still handed over.
      await disk.putBlob(resultKey(id), result.blob).then(
        () => void (extra.resultName = fileName),
        error => files.cannotSave(error),
      )
      signal.throwIfAborted()
      services.saveFile(result.blob, fileName, id)
      if (find(id)) await files.setThumbnail(photo, result.thumbnail, recipe)
      photo.developed = true
      photo.status = 'ready'
      photo.progress = undefined
      void measure()
    } catch (error) {
      photo.progress = undefined
      // None of the others would fare better: they all wait, paused, for a page that has a graphics processor.
      if (error instanceof EngineError && ENGINE_GONE.has(error.code)) developQueue!.pause()
      // Paused jobs stay on the list; cancelled ones are gone from it.
      if (signal.aborted || isAbort(error)) photo.status = developQueue!.state.jobs.some(j => j.id === id) ? 'queued' : atRest(photo)
      throw error
    }
  }

  function startQueue(restored: QueueState): DevelopQueue {
    queuePaused.value = restored.paused
    /** What this tab last read or wrote. */
    let saved = JSON.stringify(restored)
    return createQueue(
      {
        run: developOne,
        changed(state) {
          queuePaused.value = state.paused
          // Only real changes: a tab with an older list must not write it over another tab's without cause.
          const text = JSON.stringify(state)
          if (text === saved) return
          saved = text
          void disk.put('meta', 'queue', copy(state)).catch(error => {
            saved = ''
            files.cannotSave(error)
          })
        },
        failed({ id }, error) {
          const photo = find(id)
          if (photo) files.fail(photo, error, 'development')
        },
      },
      restored,
    )
  }

  /* ---- loading ---- */
  async function hydrate(): Promise<void> {
    const [records, queued, firstTab] = await Promise.all([
      disk.all<PhotoRecord>('photos'),
      disk.get<QueueState>('meta', 'queue'),
      claim.first,
      libraryLoaded,
    ])
    const jobs = (queued?.jobs ?? []).filter(job => records.some(r => r.id === job.id))
    for (const record of records.sort((a, b) => a.frame - b.frame || a.addedAt - b.addedAt)) {
      const { fileKey, metered, suggestedEv, resultName, shows, said, error, problem, ...shown } = record
      files.extras.set(record.id, { fileKey, metered, suggestedEv, resultName, shows, said })
      kept.add(record.id)
      written.set(record.id, JSON.stringify(record))
      const status = jobs.some(j => j.id === record.id) ? 'queued' : error ? 'error' : record.developed ? 'ready' : 'new'
      const sentence = said ? message(said.key, said.values) : error
      photos.value.push({ ...shown, status, error: sentence, problem })
    }
    const before = local.get(CURRENT_KEY)
    if (!currentId.value && before && find(before)) currentId.value = before
    // In a second tab the jobs wait: the first one may be at them.
    developQueue = startQueue({ jobs, paused: (queued?.paused ?? false) || (!firstTab && jobs.length > 0) })
    await Promise.all(
      photos.value.map(async photo => {
        const thumbnail = await disk.getBlob(thumbKey(photo.id))
        if (thumbnail) files.show(photo, thumbnail)
        // Added just before the page was closed: look at the file now.
        else if (photo.status === 'new') void inspect(photo.id)
      }),
    )
    void measure()
  }

  const hydrated = hydrate().catch(error => {
    files.cannotSave(error)
    developQueue ??= startQueue({ jobs: [], paused: false })
  })

  /* ---- adding ---- */

  /** Size, camera data and the camera's own preview, in the background. */
  async function inspect(id: string): Promise<void> {
    const photo = find(id)
    if (!photo) return
    const file = await files.original(id)
    if (!file) return files.fail(photo, new Said('missingFile', { name: photo.fileName }), 'file')
    // A photo in the queue says so; looking at its file meanwhile is nobody's business.
    const queued = () => photo.status === 'queued' || photo.status === 'developing'
    if (!queued()) photo.status = 'decoding'
    try {
      const found = await engine.inspect(new File([file], photo.fileName), photo.fileName)
      if (!find(id)) return
      photo.width ??= found.width
      photo.height ??= found.height
      photo.exif ??= found.exif
      photo.warnings ??= found.warnings
      if (found.exif?.shutterS && photo.recipe.exposure.shutterS === undefined)
        photo.recipe = { ...photo.recipe, exposure: { ...photo.recipe.exposure, shutterS: found.exif.shutterS } }
      // A developed thumbnail is better than the camera's.
      if (found.preview && !photo.developed) await files.setThumbnail(photo, found.preview)
      if (photo.status === 'decoding') photo.status = atRest(photo)
    } catch (error) {
      if (!find(id) || queued()) return
      // Says nothing about the file: it is looked at again after a reload.
      if (error instanceof EngineError && ENGINE_GONE.has(error.code)) photo.status = atRest(photo)
      else files.fail(photo, error, 'file')
    }
  }

  /** The film new photos get: the chosen one, else an everyday colour negative, else whatever there is. */
  function startFilm(): FilmStock {
    const film = library.film(settings.defaultFilmId) ?? library.films.find(f => f.kind === 'color-negative' && f.iso === 400) ?? library.films[0]
    if (!film) throw new Error(message('unknownFilm', { detail: settings.defaultFilmId }))
    return film
  }

  const nextFrame = () => photos.value.reduce((n, p) => Math.max(n, p.frame), 0) + 1

  /** Say what of a batch was left aside, wherever the person is; the light table has sorted its own files before. */
  function report(twins: File[], unreadable: File[]): void {
    const toasts = useToasts()
    if (unreadable.length)
      toasts.show({ text: unreadable.length === 1 ? notice('heic', { name: unreadable[0].name }) : notice('heicMany', { count: String(unreadable.length) }) })
    if (twins.length)
      toasts.show({
        text: twins.length === 1 ? notice('twinOne', { name: twins[0].name }) : notice('twinMany', { count: String(twins.length) }),
        // Alone they are no longer copies of anything.
        action: { label: notice('twinAdd'), run: () => void add(twins) },
      })
  }

  async function add(list: File[]): Promise<string[]> {
    await hydrated
    const film = startFilm()
    const { pictures, twins, unreadable } = pairUp([...list].sort(byName), readsHeic())
    report(twins, unreadable)
    if (pictures.length) askToPersist()
    const ids: string[] = []
    for (const file of pictures) {
      const id = newId()
      ids.push(id)
      files.extras.set(id, { fileKey: `file:${id}`, metered: false })
      photos.value.push({
        id,
        frame: nextFrame(),
        fileName: file.name,
        addedAt: Date.now(),
        recipe: defaultRecipe(film, { seed: seedFrom(id), papers: library.papers }),
        developed: false,
        status: 'decoding',
      })
      const fileKey = `file:${id}`
      // What the device does not take is worked on all the same, and not written down.
      const stored = await files.keepOriginal(fileKey, file)
      // While it was being written the frame may have been duplicated, or taken off the roll.
      const users = photos.value.filter(p => files.extras.get(p.id)?.fileKey === fileKey)
      if (!users.length) {
        files.held.delete(fileKey)
        await disk.deleteBlob(fileKey)
        continue
      }
      if (stored) for (const photo of users) kept.add(photo.id)
      void inspect(id)
    }
    await save()
    void measure()
    return ids
  }

  /* ---- the rest of the contract ---- */

  async function open(id: string): Promise<void> {
    await hydrated
    const photo = find(id)
    if (!photo) return
    // Opening the failed frame that is already open is a second try.
    if (currentId.value === id && photo.status === 'error') files.retries++
    currentId.value = id
    useDarkroom(pinia).view = 'darkroom'
  }

  async function remove(ids: string[]): Promise<void> {
    await hydrated
    developQueue!.remove(ids)
    // Stay at the same place on the roll.
    if (currentId.value && ids.includes(currentId.value)) {
      const at = photos.value.findIndex(p => p.id === currentId.value)
      const stays = (p: Photo) => !ids.includes(p.id)
      currentId.value = (photos.value.slice(at).find(stays) ?? photos.value.slice(0, at).reverse().find(stays))?.id
      if (!currentId.value) useDarkroom(pinia).view = 'roll'
    }
    const gone = photos.value.filter(p => ids.includes(p.id))
    // Room has been made; the next refusal says so again.
    if (files.saveProblem === 'full') files.saveProblem = undefined
    photos.value = photos.value.filter(p => !ids.includes(p.id))
    const blobs: string[] = []
    for (const photo of gone) {
      files.show(photo, undefined)
      const extra = files.extras.get(photo.id)
      files.extras.delete(photo.id)
      kept.delete(photo.id)
      written.delete(photo.id)
      blobs.push(thumbKey(photo.id), resultKey(photo.id))
      if (extra && ![...files.extras.values()].some(e => e.fileKey === extra.fileKey)) {
        files.held.delete(extra.fileKey)
        blobs.push(extra.fileKey)
      }
    }
    // The records first, all at once: a removal cut short by closing the page must not bring photos back.
    await Promise.all(gone.map(photo => disk.delete('photos', photo.id)))
    await Promise.all(blobs.map(key => disk.deleteBlob(key)))
    void measure()
  }

  async function duplicate(id: string): Promise<string> {
    await hydrated
    const original = find(id)
    const extra = files.extras.get(id)
    if (!original || !extra) throw new Error(message('noPhoto'))
    const copyId = newId()
    files.extras.set(copyId, { fileKey: extra.fileKey, metered: extra.metered, suggestedEv: extra.suggestedEv, shows: extra.shows, said: extra.said })
    if (kept.has(id)) kept.add(copyId)
    const { fileName, title, shift, frame, width, height, exif, developed, problem, warnings } = original
    // Same frame of the negative: same number, same seed, its own recipe.
    const photo: Photo = {
      id: copyId, frame, fileName, title, shift, width, height, developed, addedAt: Date.now(),
      exif: exif && { ...exif },
      warnings: warnings && [...warnings],
      recipe: copy(original.recipe),
      status: original.status === 'error' ? 'error' : atRest(original),
      error: original.error,
      problem,
    }
    let at = photos.value.findIndex(p => p.id === id)
    while (photos.value[at + 1]?.frame === frame) at++
    photos.value.splice(at + 1, 0, photo)
    const thumbnail = await disk.getBlob(thumbKey(id))
    if (thumbnail) {
      files.show(find(copyId)!, thumbnail)
      await disk.putBlob(thumbKey(copyId), thumbnail).catch(files.cannotSave)
    }
    await save()
    return copyId
  }

  function queue(ids: string[], options: ExportOptions): void {
    const wanted = copy(options)
    void hydrated.then(() => {
      const jobs = ids.filter(id => files.extras.has(id) && find(id)).map(id => ({ id, options: wanted }))
      for (const { id } of jobs) {
        const photo = find(id)!
        if (photo.status !== 'developing') photo.status = 'queued'
        files.clearError(photo)
      }
      developQueue!.add(jobs)
    })
  }

  const pauseQueue = () => void hydrated.then(() => developQueue!.pause())
  const resumeQueue = () => void hydrated.then(() => developQueue!.resume())

  function unqueue(ids: string[]): void {
    void hydrated.then(() => {
      developQueue!.remove(ids)
      for (const id of ids) {
        const photo = find(id)
        if (photo?.status !== 'queued' && photo?.status !== 'developing') continue
        photo.status = atRest(photo)
        photo.progress = undefined
      }
    })
  }

  async function replaceOriginal(id: string, file: File): Promise<void> {
    await hydrated
    const fileKey = files.extras.get(id)?.fileKey
    if (!fileKey) return
    const kind = kindOf(file)
    if (kind !== 'raw' && kind !== 'image') throw new Said('unsupportedFile', { name: file.name })
    const stored = await files.keepOriginal(fileKey, file)
    // Duplicates of the frame share the file, so they are all mended.
    const frame = photos.value.filter(p => files.extras.get(p.id)?.fileKey === fileKey)
    for (const photo of frame) {
      if (stored) kept.add(photo.id)
      files.clearError(photo)
      // It may be another picture: a developed thumbnail is rendered again.
      files.extras.get(photo.id)!.shows = undefined
      photo.fileName = file.name
      photo.width = photo.height = photo.exif = photo.warnings = undefined
      photo.status = atRest(photo)
    }
    await Promise.all(frame.map(photo => inspect(photo.id)))
    if (frame.some(p => p.id === currentId.value)) files.retries++
    await save()
    void measure()
  }

  const { saveProblem } = storeToRefs(files)

  return { photos, currentId, current, add, open, remove, duplicate, queue, unqueue, replaceOriginal, pauseQueue, resumeQueue, queuePaused, storage, saveProblem }
})
