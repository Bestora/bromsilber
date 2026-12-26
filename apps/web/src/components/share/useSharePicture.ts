/** Develops the parts of a shared picture and puts them together, again whenever the photo or a setting changes. */
import { onBeforeUnmount, watch } from 'vue'
import { baseColour } from '../film/box.ts'
import { fileName } from '../print/files.ts'
import type { PrintSource } from '../print/source.ts'
import { drawShare, GLOW_REACH, type SharePictures } from './draw.ts'
import { planShare } from './layout.ts'
import { failed, settings, show } from './state.ts'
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

export function useSharePicture(source: PrintSource): { retry(): void } {
  let turn = 0
  /** Parts of the current photo, also those still being developed: another look or watermark must not develop them again. */
  let parts = new Map<string, Promise<ImageBitmap | undefined>>()
  let revision = ''

  function forget() {
    for (const developing of parts.values()) void developing.then(bitmap => bitmap?.close(), () => {})
    parts = new Map()
  }

  function part(key: string, ask: () => Promise<ImageBitmap | undefined>): Promise<ImageBitmap | undefined> {
    const known = parts.get(key)
    if (known) return known
    const mine = parts
    const developing = insist(ask, () => mine === parts)
    mine.set(key, developing)
    // Not made: the next attempt starts afresh.
    const drop = () => void mine.delete(key)
    developing.then(bitmap => bitmap ?? drop(), drop)
    return developing
  }

  async function make() {
    const mine = ++turn
    const current = () => mine === turn
    failed.value = false
    const photo = source.photo.value, stock = source.film?.value, negative = source.negative?.value
    if (revision !== source.revision.value) { forget(); show(undefined); revision = source.revision.value }
    if (!photo || photo.loading || !stock || !negative || !source.view) return
    const { view } = source
    const title = photo.title?.trim() ?? ''
    try {
      const { format, look, watermark } = settings
      const plan = planShare(format, look, negative.width / negative.height, { title, watermark })
      await Promise.all([500, 600, 800].map(weight => document.fonts.load(`${weight} 40px "Archivo Variable"`)))
      const canvas = Object.assign(document.createElement('canvas'), { width: plan.width, height: plan.height })
      const context = canvas.getContext('2d')!
      const pictures: SharePictures = { grain: grain() }
      const [width, height] = [Math.round(plan.image.width), Math.round(plan.image.height)]
      const name = fileName(photo.fileName, stock.name, source.pushStops.value, 'jpeg').replace(/\.jpg$/, ` ${format}.jpg`)
      const publish = async (complete: boolean) => {
        drawShare(context, plan, pictures, { title, film: stock.name, frame: photo.frame }, { base: baseColour(stock), monochrome: stock.kind.startsWith('bw') })
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95))
        if (blob && current()) show({ blob, url: URL.createObjectURL(blob), name, width: plan.width, height: plan.height, complete })
      }

      const final = await part(`final ${width}`, () => view('final', width, height))
      if (!current()) return
      if (!final) throw new Error('no picture')
      pictures.final = final
      if (look === 'strip' && !stock.kind.startsWith('bw') && Math.max(...stock.halation.gain) > GLOWS_FROM) {
        pictures.glow = glowOf(final, (GLOW_REACH * plan.pieces[0]!.scale) / Math.max(plan.image.width, plan.image.height))
      }
      if (look !== 'strip') return await publish(true)
      await publish(false)
      pictures.negative = await part(`negative ${width}`, () => view('negative', width, height))
      if (current()) await publish(true)
    } catch (error) {
      console.error(error)
      if (current()) failed.value = true
    }
  }

  // As text: the roll renews its photos after every preview, which changes nothing here.
  watch(() => JSON.stringify([settings, source.revision.value, source.negative?.value, source.photo.value?.title]), () => void make(), { immediate: true })
  onBeforeUnmount(() => { turn++; forget(); show(undefined) })
  return { retry: () => void make() }
}
