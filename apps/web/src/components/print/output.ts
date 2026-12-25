/** Turns the layout on screen into the file for the printer. */
import type { PageLayout } from '@bromsilber/printing/layout'
import { layoutOptions, type PrintSetup } from './options.ts'
import { sheetOf, type Sheet } from './geometry.ts'
import { photoPicture, rollPictures, usesRoll, type Pictures } from './pictures.ts'
import type { PrintSource } from './source.ts'
import type { Medium } from '@bromsilber/printing/printers'

/** Pixels the longer side of the picture needs so that the print file is made from it without enlarging. */
export function neededSide(layouts: PageLayout[]): number {
  let need = 0
  for (const layout of layouts) {
    for (const element of layout.elements) {
      if (element.type === 'picture') need = Math.max(need, (Math.max(element.full.width, element.full.height) / 25.4) * layout.medium.dpi)
    }
  }
  return Math.ceil(need)
}

export interface Prepared {
  layouts: PageLayout[]
  pictures: Pictures['images']
}

/** The pictures that appear on these pages, by index. */
const placed = (layouts: PageLayout[]): number[] =>
  [...new Set(layouts.flatMap((l) => l.elements.flatMap((e) => (e.type === 'picture' ? [e.picture] : []))))].sort((a, b) => a - b)

/**
 * The pages to output (`starts`: index of the first picture of each) with pictures developed for them.
 * `onProgress` also says how many frames of the roll are being developed, if it is the roll.
 */
export async function prepare(
  source: PrintSource, setup: PrintSetup, medium: Medium, starts: number[],
  onProgress: (share: number, frames?: number) => void, signal: AbortSignal,
): Promise<Prepared> {
  // Developing a roll takes a while: the sheet keeps the choices it was asked for with.
  const chosen = { ...setup }
  const roll = usesRoll(chosen)
  const have = roll ? await rollPictures(source.frames.value) : await photoPicture(source, 600)
  if (!have?.sizes.length) throw new Error('no-picture')
  const film = { name: source.filmName.value, format: source.format.value, firstNumber: have.firstNumber }
  const compose = (sizes: Pictures['sizes']) => starts.map((first) => sheetOf(layoutOptions(chosen, medium, sizes, film, first)).layout)
  const layouts = compose(have.sizes)
  signal.throwIfAborted()
  if (!roll) {
    const full = Math.max(have.sizes[0]!.width, have.sizes[0]!.height)
    const image = await source.full(Math.min(full, neededSide(layouts)), (share) => onProgress(share), signal)
    return { layouts, pictures: [image] }
  }
  if (!source.developFrames) return { layouts, pictures: have.images }
  // Only what is on these pages, at the size it is printed.
  const used = placed(layouts)
  const developed = await source.developFrames(used.map((i) => have.ids![i]!), neededSide(layouts), (share) => onProgress(share, used.length), signal)
  const pictures = [...have.images]
  const sizes = [...have.sizes]
  used.forEach((i, n) => {
    pictures[i] = developed[n]!
    sizes[i] = { width: developed[n]!.width, height: developed[n]!.height }
  })
  // The developed frame's shape counts: the picture shown before may be the camera's preview with another one.
  return { layouts: compose(sizes), pictures }
}

/** "IMG_1234 Portra 400 100x148.pdf": the paper size keeps print files apart from exports. */
export function printFileName(exported: string, medium: Medium, extension: string): string {
  const stem = exported.replace(/\.[^.]*$/, '')
  return `${stem} ${medium.widthMm}x${medium.heightMm}.${extension}`
}
