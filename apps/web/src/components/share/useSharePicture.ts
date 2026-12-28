/** Develops the open photo in the size a shared picture needs and draws it, again whenever the photo or a setting changes. */
import { onBeforeUnmount, watch } from 'vue'
import { fileName } from '../print/files.ts'
import type { PrintSource } from '../print/source.ts'
import { PERFORATED } from '../roll/layout.ts'
import { drawShare, GLOW_REACH } from './draw.ts'
import { planShare } from './layout.ts'
import { developing, failed, settings, show } from './state.ts'
import { glowOf, grain } from './textures.ts'

/** From this share of returned light on, bright lights visibly shine beyond the frame: film without antihalation layer. */
const GLOWS_FROM = 0.1

/** The engine drops a request when a newer one comes in: ask again a few times. */
async function insist(ask: () => Promise<ImageBitmap | undefined>, wanted: () => boolean): Promise<ImageBitmap | undefined> {
  for (let i = 0; i < 8 && wanted(); i++) {
    const got = await ask()
    if (got) return got
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  return undefined
}

export interface SharePicture {
  retry(): void
  /** Resolves when the picture shows the latest settings. */
  settled(): Promise<void>
}

export function useSharePicture(source: PrintSource): SharePicture {
  let turn = 0
  /** The current photo in the sizes asked for so far, also while still being developed: a title must not develop it again. */
  let photos = new Map<string, Promise<ImageBitmap | undefined>>()
  let revision = ''
  /** The file being written. Only one at a time: a drag asks for pictures faster than a phone encodes them. */
  let writing: Promise<unknown> = Promise.resolve()
  const arrived = new WeakSet<Promise<unknown>>()
  /** The size the latest picture needs. */
  let wanted = ''

  function forget() {
    for (const developing of photos.values()) void developing.then(bitmap => bitmap?.close(), () => {})
    photos = new Map()
  }

  function photoOf(width: number, height: number): Promise<ImageBitmap | undefined> {
    const key = (wanted = `${width}×${height}`)
    const known = photos.get(key)
    if (known) return known
    const mine = photos
    // Only the latest size is asked for again: in the engine a newer request takes the place of the one that is waiting.
    const asked = insist(() => source.picture!(width, height), () => mine === photos && key === wanted)
    mine.set(key, asked)
    // Not made: the next attempt starts afresh.
    const drop = () => void mine.delete(key)
    asked.then(bitmap => (bitmap ? arrived.add(asked) : drop()), drop)
    return asked
  }

  async function make(): Promise<void> {
    const mine = ++turn
    const current = () => mine === turn
    let ofPhoto = photos
    /** Overtaken, and not worth showing meanwhile: the photo has changed, or another size of it is on the way. */
    const outdated = () => ofPhoto !== photos || (!current() && (developing.value || failed.value))
    failed.value = false
    const photo = source.photo.value, stock = source.film?.value, negative = source.negative?.value
    if (revision !== source.revision.value) { forget(); show(undefined); revision = source.revision.value }
    if (!photo || photo.loading || !stock || !negative || !source.picture) return void (developing.value = false)
    ofPhoto = photos
    try {
      const { format, look, watermark } = settings
      const title = photo.title?.trim() ?? ''
      const plan = planShare(format, look, negative.width / negative.height, { title, watermark }, photo.shift, PERFORATED.has(source.format.value))
      const { image } = plan
      const asked = photoOf(Math.round(image.width), Math.round(image.height))
      developing.value = !arrived.has(asked)
      // The font comes in parts by alphabet, and only the basic one without saying which letters are needed.
      const letters = `${title} ${stock.name} ${stock.name.toUpperCase()} ${stock.packaging?.edgeText ?? ''}`
      const [developed] = await Promise.all([
        asked,
        // A part that cannot be had (offline) is replaced by another font: better than no picture.
        ...[500, 600, 700, 800].map(weight => document.fonts.load(`${weight} 40px "Archivo Variable"`, letters).catch(() => [])),
      ])
      // Those who wait here for the same file give way to the latest of them.
      await writing
      if (!current()) return
      if (!developed) throw new Error('no picture')
      const monochrome = stock.kind.startsWith('bw')
      const glows = look === 'frame' && !monochrome && Math.max(...stock.halation.gain) > GLOWS_FROM
      const glow = glows ? glowOf(developed, (GLOW_REACH * plan.film!.scale) / Math.max(image.width, image.height)) : undefined
      const canvas = Object.assign(document.createElement('canvas'), { width: plan.width, height: plan.height })
      drawShare(canvas.getContext('2d')!, plan, { photo: developed, grain: grain(), glow }, { title, film: stock.name, frame: photo.frame, edge: stock.packaging?.edgeText, dx: stock.packaging?.dx }, monochrome)
      const written = new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95))
      writing = written
      const blob = await written
      // Safari counts the memory of every canvas until it is collected, and gives no more when there is too much: typing a title makes many.
      for (const used of [canvas, glow]) if (used) used.width = used.height = 0
      if (outdated()) return
      if (!blob) throw new Error('no file')
      const name = fileName(photo.fileName, stock.name, source.pushStops.value, 'jpeg').replace(/\.jpg$/, ` ${format}.jpg`)
      show({ blob, url: URL.createObjectURL(blob), name, width: plan.width, height: plan.height })
      if (current()) developing.value = false
    } catch (error) {
      console.error(error)
      if (!current()) return
      // What is on show was made for other settings.
      show(undefined)
      developing.value = false
      failed.value = true
    }
  }

  let latest = Promise.resolve()
  const run = () => void (latest = make())
  // As text: the roll renews its photos after every preview, which changes nothing here.
  watch(() => { const { title, shift } = source.photo.value ?? {}; return JSON.stringify([settings, source.revision.value, source.negative?.value, title, shift]) }, run, { immediate: true })
  onBeforeUnmount(() => { turn++; forget(); show(undefined); developing.value = false })
  async function settled(): Promise<void> {
    let waited
    do await (waited = latest)
    while (waited !== latest)
  }
  return { retry: run, settled }
}
