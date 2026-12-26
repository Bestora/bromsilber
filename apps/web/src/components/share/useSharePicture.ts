/** Develops the parts of a shared picture and puts them together, again whenever the photo or a setting changes. */
import { onBeforeUnmount, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatNumber } from '../../i18n.ts'
import { baseColour } from '../film/box.ts'
import { fileName } from '../print/files.ts'
import type { PrintSource } from '../print/source.ts'
import { formatCount } from '../viewer/crystals.ts'
import { drawShare, type SharePictures } from './draw.ts'
import { crystalSpot, planShare, visible } from './layout.ts'
import { failed, settings, show } from './state.ts'

/** Width of the microscope view: single dye clouds and silver grains are clearly visible. */
const DETAIL_UM = 36

/** The engine drops a request when a newer one comes in: ask again a few times. */
async function insist(ask: () => Promise<ImageBitmap | undefined>, wanted: () => boolean): Promise<ImageBitmap | undefined> {
  for (let i = 0; i < 8 && wanted(); i++) {
    const got = await ask()
    if (got) return got
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  return undefined
}

function spotOf(bitmap: ImageBitmap): { x: number; y: number } {
  const [width, height] = [48, Math.max(8, Math.round((48 * bitmap.height) / bitmap.width))]
  const small = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  small.drawImage(bitmap, 0, 0, width, height)
  return crystalSpot(small.getImageData(0, 0, width, height).data, width, height)
}

export function useSharePicture(source: PrintSource): { retry(): void } {
  const { t, locale } = useI18n()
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
    if (!photo || photo.loading || !stock || !negative || !source.view || !source.microscope) return
    const { view, microscope } = source
    try {
      const { format, look, watermark } = settings
      const plan = planShare(format, look, negative.width / negative.height, watermark)
      await Promise.all([600, 700, 800].map(weight => document.fonts.load(`${weight} 40px "Archivo Variable"`)))
      const canvas = Object.assign(document.createElement('canvas'), { width: plan.width, height: plan.height })
      const context = canvas.getContext('2d')!
      const pictures: SharePictures = {}
      const [width, height] = [Math.round(plan.image.width), Math.round(plan.image.height)]
      const text = {
        film: stock.name,
        crystals: t('share.crystals', { count: formatCount(source.crystals?.value ?? 0, locale.value) }),
        negative: t('share.negative'),
        crystalsLabel: t('share.crystalsLabel'),
        detail: t('share.detail', { mm: formatNumber(DETAIL_UM / 1000, 2) }),
        frame: photo.frame,
      }
      const name = fileName(photo.fileName, stock.name, source.pushStops.value, 'jpeg').replace(/\.jpg$/, ` ${format}.jpg`)
      const publish = async (complete: boolean) => {
        drawShare(context, plan, pictures, text, { base: baseColour(stock), monochrome: stock.kind.startsWith('bw'), watermark })
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95))
        if (blob && current()) show({ blob, url: URL.createObjectURL(blob), name, width: plan.width, height: plan.height, complete })
      }

      const final = await part(`final ${width}`, () => view('final', width, height))
      if (!current()) return
      if (!final) throw new Error('no picture')
      pictures.final = final
      if (look !== 'strip') return await publish(true)
      await publish(false)
      pictures.negative = await part(`negative ${width}`, () => view('negative', width, height))
      if (!current()) return
      const seen = visible(plan.pieces[2]!.image, plan)
      // A post has no room for the crystals.
      if (seen.height > 1) {
        await publish(false)
        const size = [Math.round(seen.width), Math.round(seen.height)] as const
        pictures.crystals = await part(`crystals ${size}`, () => microscope(spotOf(final), DETAIL_UM, ...size))
      }
      if (current()) await publish(true)
    } catch (error) {
      console.error(error)
      if (current()) failed.value = true
    }
  }

  // As text: the roll renews its photos after every preview, which changes nothing here.
  watch(() => JSON.stringify([settings, source.revision.value, source.negative?.value, source.crystals?.value, locale.value]), () => void make(), { immediate: true })
  onBeforeUnmount(() => { turn++; forget(); show(undefined) })
  return { retry: () => void make() }
}
