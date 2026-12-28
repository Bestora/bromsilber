import type { FilmCurves, RenderStats } from '@bromsilber/engine/contracts'
import type { Recipe } from '@bromsilber/engine/types/recipe'
import { defineStore } from 'pinia'
import { computed, reactive, ref, watch } from 'vue'
import { useToasts } from '../components/ui/useToasts.ts'
import { EngineError, type ErrorCode } from '../engine/errors.ts'
import type { DeepPartial, Photo, PhotoWarning, Station, ViewName } from '../contracts.ts'
import { setupFor } from './data.ts'
import { createHistory, gestureKey, record, redo as redoStep, undo as undoStep, type History } from './history.ts'
import { useLibrary } from './library.ts'
import { chooseOriginal } from './missing.ts'
import { copy, equal, mergeRecipe, pasteOnto, resetSection, roundEv, type RecipeSection } from './recipe.ts'
import { useRoll } from './roll.ts'
import { useRollFiles } from './rollFiles.ts'
import { services } from './services.ts'
import { useSettings } from './settings.ts'
import { message, notice, Said, warningText } from './text.ts'
import { THUMBNAIL_SIDE, useThumbnailRefresh } from './thumbnails.ts'

/** A control held still this long gets the full picture. */
export const SETTLE_MS = 150
/** Graphs follow a moment later than the picture. */
const CURVES_MS = 200
const HISTOGRAM_MS = 120
/** The thumbnail on the roll follows once the hand is off the controls. */
const THUMBNAIL_MS = 800
/** Failures of the graphics processor, not of the file: the photo is not marked as broken. */
const PROCESSOR_FAULTS: ReadonlySet<ErrorCode> = new Set(['noWebgpu', 'noAdapter', 'lost', 'lostForGood'])

export const useDarkroom = defineStore('darkroom', () => {
  const roll = useRoll()
  const library = useLibrary()
  const files = useRollFiles()
  const settings = useSettings()
  const engine = services.engine

  const view = ref<ViewName>('roll')
  const station = ref<Station>('film')

  const recipe = computed(() => roll.current?.recipe)
  const film = computed(() => (recipe.value ? library.film(recipe.value.filmId) : undefined))
  const paper = computed(() => {
    const output = recipe.value?.output
    return output?.mode === 'print' ? library.papers.find(p => p.id === output.paperId) : undefined
  })
  const scanner = computed(() => {
    const output = recipe.value?.output
    return output?.mode === 'scan' ? library.scanners.find(s => s.id === output.scannerId) : undefined
  })
  const developer = computed(() => library.developers.find(d => d.id === recipe.value?.development.developerId))

  const curves = ref<FilmCurves | undefined>()
  const histogram = ref<{ bins: number[]; clippedLow: number; clippedHigh: number } | undefined>()
  const stats = ref<RenderStats | undefined>()
  const suggestedEv = ref(0)
  const suggestedLamps = ref<number | undefined>()
  const heldStops = ref<number | undefined>()
  const rendering = ref(false)
  const engineError = ref<string | undefined>()

  const context = { film: library.film, get papers() { return library.papers } }
  const describe = (error: unknown) => (error instanceof Error ? error.message : String(error))

  /** Undo and redo per photo, for this visit. */
  const histories = reactive(new Map<string, History<Recipe>>())

  /* ---- timers ---- */
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  function later(name: string, milliseconds: number, task: () => void): void {
    clearTimeout(timers.get(name))
    timers.set(name, setTimeout(() => (timers.delete(name), task()), milliseconds))
  }
  const cancel = (name: string) => (clearTimeout(timers.get(name)), timers.delete(name))

  /* ---- rendering ---- */
  /** Counts photo switches: answers about an earlier photo are dropped. */
  let generation = 0
  /** The engine holds the open photo. */
  let loaded = false

  /** The recipe object the engine was last told about. */
  let configured: Recipe | undefined
  let filmMissing = false

  /** Tell the engine what to render now. Views render when the recipe object changes. */
  function apply(): void {
    const photo = roll.current
    if (!photo) return
    configured = photo.recipe
    if (!film.value) {
      // Better no picture than one made with the film that was there before.
      engine.unconfigure()
      cancel('curves')
      cancel('histogram')
      curves.value = histogram.value = undefined
      filmMissing = true
      engineError.value = message('unknownFilm', { detail: photo.recipe.filmId })
      return
    }
    if (filmMissing) engineError.value = undefined
    filmMissing = false
    engine.configure(copy(setupFor(film.value, photo.recipe)))
    later('curves', CURVES_MS, () => void refreshCurves())
  }

  /** A new object for the same recipe: whoever draws the picture draws it again. */
  function touch(): void {
    const photo = roll.current
    if (!photo) return
    photo.recipe = { ...photo.recipe }
    configured = photo.recipe
  }

  /** A control is being dragged: previews are small until it stops. */
  let dragging = false
  function setDragging(value: boolean): void {
    cancel('settle')
    dragging = value
    engine.setDragging(value)
  }
  /** The control stopped: the picture in full. */
  function settle(): void {
    if (!dragging) return
    setDragging(false)
    touch()
  }

  async function refreshCurves(): Promise<void> {
    if (!loaded) return
    const ticket = generation
    try {
      const found = await engine.curves()
      if (ticket === generation) curves.value = found
    } catch (error) {
      console.warn('no curves:', describe(error))
    }
  }

  async function refreshHistogram(): Promise<void> {
    const ticket = generation
    try {
      const found = await engine.histogram()
      if (ticket === generation) histogram.value = found
    } catch (error) {
      console.warn('no histogram:', describe(error))
    }
  }

  /** A photo whose picture was seen and whose thumbnail is still to come. */
  let unkept: Photo | undefined

  /** The roll shows the photo as it was last rendered. */
  async function keepThumbnail(): Promise<void> {
    const photo = roll.current
    if (!photo || !loaded) return
    try {
      const recipe = copy(photo.recipe)
      const picture = await engine.thumbnail(THUMBNAIL_SIDE)
      if (!picture || roll.current?.id !== photo.id) return
      photo.developed = true
      unkept = undefined
      await files.setThumbnail(photo, picture, recipe)
    } catch (error) {
      console.warn('no thumbnail:', describe(error))
    }
  }

  engine.onBusy(busy => (rendering.value = busy))
  engine.onError(problem => (engineError.value = problem))
  engine.onRendered(result => {
    stats.value = result.stats
    later('histogram', HISTOGRAM_MS, () => void refreshHistogram())
    if (result.draft) return
    if (loaded) unkept = roll.current
    later('thumbnail', THUMBNAIL_MS, () => void keepThumbnail())
  })
  engine.onRestored(() => touch())
  void engine.ready.catch(error => (engineError.value = describe(error)))

  /* ---- the open photo ---- */
  async function openPhoto(id: string | undefined): Promise<void> {
    // A frame left before its thumbnail was made is developed all the same; the thumbnail follows in the background.
    if (unkept) unkept.developed = true
    unkept = undefined
    const ticket = ++generation
    loaded = false
    for (const name of [...timers.keys()]) cancel(name)
    setDragging(false)
    engine.unload()
    curves.value = histogram.value = stats.value = undefined
    engineError.value = undefined
    filmMissing = false
    suggestedEv.value = 0
    suggestedLamps.value = heldStops.value = undefined
    for (const history of histories.values()) history.gesture = undefined

    const photo = id ? roll.photos.find(p => p.id === id) : undefined
    if (!photo) return
    const busy = () => photo.status === 'queued' || photo.status === 'developing'
    const idle = () => (photo.developed ? 'ready' : 'new')
    /** The original is gone: offer the way out wherever the person is looking. */
    const offerFile = () =>
      useToasts().show({ text: notice('missing', { name: photo.fileName }), action: { label: notice('chooseAgain'), run: () => chooseOriginal(roll, photo.id) } })
    /** Another frame was opened before this one arrived. */
    const abandon = () => {
      if (roll.currentId !== photo.id && photo.status === 'decoding') photo.status = idle()
    }
    try {
      const file = await files.original(photo.id)
      if (ticket !== generation) return
      if (!file) throw new Said('missingFile', { name: photo.fileName })
      const extra = files.extras.get(photo.id)!
      suggestedEv.value = extra.suggestedEv ?? 0
      if (!busy()) photo.status = 'decoding'
      // The film goes ahead (metering depends on it). The engine keeps the order, so no old setting reaches the new photo.
      apply()
      const found = await engine.load(photo.id, new File([file], photo.fileName))
      if (ticket !== generation) return abandon()
      loaded = true
      suggestedEv.value = extra.suggestedEv = found.suggestedEv
      suggestedLamps.value = found.suggestedLamps
      heldStops.value = found.heldStops
      photo.width = found.width
      photo.height = found.height
      photo.exif = found.exif
      photo.warnings = found.warnings
      tellWarnings(photo)
      if (!busy()) photo.status = 'ready'
      files.clearError(photo)
      const exposure = { ...photo.recipe.exposure }
      // Metering sets the exposure once, unless the person has already chosen one.
      if (!extra.metered && exposure.ev === 0) exposure.ev = roundEv(found.suggestedEv)
      exposure.shutterS ??= found.exif.shutterS
      if (exposure.shutterS === undefined) delete exposure.shutterS
      // Changes made while the file was still being read were made before metering: undoing one must not undo the metering.
      const history = histories.get(photo.id)
      if (!extra.metered && history)
        for (const { value } of [...history.past, ...history.future]) {
          if (value.exposure.ev === 0) value.exposure.ev = exposure.ev
          if (value.exposure.shutterS === undefined && exposure.shutterS !== undefined) value.exposure.shutterS = exposure.shutterS
        }
      extra.metered = true
      photo.recipe = { ...photo.recipe, exposure }
      apply()
    } catch (error) {
      if (ticket !== generation) return abandon()
      engineError.value = describe(error)
      if (error instanceof EngineError && PROCESSOR_FAULTS.has(error.code)) {
        if (!busy()) photo.status = idle()
        return
      }
      if (busy()) return
      files.fail(photo, error, 'file')
      if (photo.problem === 'missing') offerFile()
    }
  }

  /** What the decoder had to say, once per kind and visit: every photo of one phone says the same. It stays on the frame of the roll. */
  const warned = new Set<PhotoWarning>()
  function tellWarnings(photo: Photo): void {
    const news = photo.warnings?.filter(w => !warned.has(w)) ?? []
    if (!news.length) return
    news.forEach(w => warned.add(w))
    useToasts().show({ text: notice('warned', { name: photo.fileName, text: news.map(warningText).join(' ') }) })
  }

  // `roll.current` appears a moment after `currentId` when the roll is still being read.
  watch(() => roll.current?.id, id => void openPhoto(id), { immediate: true, flush: 'sync' })
  // Asked to try the open photo again, or its file was chosen anew.
  watch(() => files.retries, () => void openPhoto(roll.current?.id))

  // On the light table a banner says that nothing is saved; elsewhere it has to be said once.
  const told = new Set<string>()
  watch(() => (view.value === 'roll' ? undefined : roll.saveProblem), problem => {
    if (!problem || told.has(problem)) return
    told.add(problem)
    useToasts().show({ text: notice('unsaved'), action: { label: notice('show'), run: () => (view.value = 'roll') } })
  })

  useThumbnailRefresh(view)
  // The roll changes recipes too: the queue meters a photo, the camera data arrive.
  watch(() => roll.current?.recipe, next => loaded && next && next !== configured && apply())
  // Pictures on screen are in the screen's colour space.
  watch(() => settings.displayP3, () => loaded && touch())
  // An own film edited in the lab, or own films arriving from storage.
  watch(film, (now, before) => {
    if (!loaded || now === before || (before && now && now.id !== before.id)) return
    // Also when the own film of the open photo is deleted.
    if (!now) return apply()
    apply()
    touch()
  })

  /* ---- changing ---- */
  function historyOf(id: string): History<Recipe> {
    if (!histories.has(id)) histories.set(id, createHistory<Recipe>())
    return histories.get(id)!
  }

  function change(patch: DeepPartial<Recipe>, { commit = true, label }: { commit?: boolean; label?: string } = {}): void {
    const photo = roll.current
    if (!photo) return
    const before = copy(photo.recipe)
    const next = mergeRecipe(before, patch, context)
    record(historyOf(photo.id), before, next, { key: gestureKey(patch), commit, label }, equal)
    const wasDragging = dragging
    setDragging(!commit)
    if (!commit) later('settle', SETTLE_MS, settle)
    // Choosing the exposure by hand ends the automatic one.
    if (patch.exposure?.ev !== undefined) {
      const extra = files.extras.get(photo.id)
      if (extra) extra.metered = true
    }
    // The end of a drag renders in full even when the value is where the last step left it.
    if (equal(before, next) && !(commit && wasDragging)) return
    photo.recipe = next
    apply()
  }

  function step(take: typeof undoStep<Recipe>): void {
    const photo = roll.current
    if (!photo) return
    settle()
    const found = take(historyOf(photo.id), copy(photo.recipe))
    if (!found) return
    photo.recipe = copy(found)
    apply()
  }
  const undo = () => step(undoStep)
  const redo = () => step(redoStep)
  const canUndo = computed(() => Boolean(roll.current && histories.get(roll.current.id)?.past.length))
  const canRedo = computed(() => Boolean(roll.current && histories.get(roll.current.id)?.future.length))

  /** A change of the whole recipe as one step of its own. */
  function replace(id: string, next: Recipe, label: string): void {
    const photo = roll.photos.find(p => p.id === id)
    if (!photo) return
    const before = copy(photo.recipe)
    const history = historyOf(id)
    history.gesture = undefined
    record(history, before, next, { key: label, commit: true, label }, equal)
    if (equal(before, next)) return
    photo.recipe = next
    if (photo.id === roll.currentId) apply()
  }

  function reset(section?: RecipeSection): void {
    const photo = roll.current
    if (!photo || !film.value) return
    settle()
    const next = resetSection(copy(photo.recipe), section, film.value, { ev: suggestedEv.value, exif: photo.exif, papers: library.papers })
    replace(photo.id, next, `reset ${section ?? 'all'}`)
  }

  let clipboard: Recipe | undefined
  function copyRecipe(): void {
    if (roll.current) clipboard = copy(roll.current.recipe)
  }
  function pasteRecipe(ids: string[]): void {
    if (!clipboard) return
    for (const id of ids) {
      const photo = roll.photos.find(p => p.id === id)
      if (!photo) continue
      replace(id, pasteOnto(copy(photo.recipe), clipboard), 'paste')
      const extra = files.extras.get(id)
      if (extra) extra.metered = true
    }
  }

  return {
    view, station, recipe, film, paper, scanner, developer,
    change, undo, redo, canUndo, canRedo, reset, copyRecipe, pasteRecipe,
    curves, histogram, stats, suggestedEv, suggestedLamps, heldStops, rendering, engineError,
  }
})
