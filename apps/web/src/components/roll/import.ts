/**
 * Decides what happens to each file that arrives, however it arrives: onto the light table, onto the film shelf, or rejected with a
 * reason a person can act on. No decoding here; a look at the first bytes finds the files that are certainly broken.
 */
import { extensionOf, kindOf } from '../../platform/formats.ts'
import { byName, pairUp } from '../../stores/pairing.ts'

export type RejectReason = 'unsupported' | 'video' | 'heic' | 'empty' | 'damaged'

export interface Rejected {
  name: string
  reason: RejectReason
}

export interface ImportPlan {
  pictures: File[]
  /** `.film.json` files. */
  films: File[]
  rejected: Rejected[]
  /** JPEG or HEIC copies of a RAW file in the same batch; left out unless asked for. */
  twins: File[]
}

export interface PlanOptions {
  /** A whole folder: cameras put all sorts of side files there, which are passed over without a word. */
  folder?: boolean
  /** Safari reads HEIC, other browsers do not. */
  heic?: boolean
}

const VIDEO = new Set(['mp4', 'mov', 'avi', 'mkv', 'm4v', '3gp', 'webm', 'mts', 'crm', 'braw'])
/** Endings whose files start with a signature we know; anything else behind them is broken. */
const CHECKED = new Set(['jpg', 'jpeg', 'png', 'tif', 'tiff', 'dng', 'cr2', 'cr3', 'nef', 'arw', 'raf'])

export function looksLikeAPicture(head: Uint8Array): boolean {
  const ascii = (from: number, to: number) => String.fromCharCode(...head.subarray(from, to))
  return (
    (head[0] === 0xff && head[1] === 0xd8) ||
    ascii(1, 4) === 'PNG' ||
    // TIFF and everything built on it (DNG, CR2, NEF, ARW …), little and big endian.
    ascii(0, 2) === 'II' ||
    ascii(0, 2) === 'MM' ||
    ascii(4, 8) === 'ftyp' ||
    ascii(0, 8) === 'FUJIFILM' ||
    ascii(0, 4) === 'RIFF'
  )
}

export async function planImport(files: readonly File[], { folder = false, heic = false }: PlanOptions = {}): Promise<ImportPlan> {
  const plan: ImportPlan = { pictures: [], films: [], rejected: [], twins: [] }
  const usable: File[] = []

  for (const file of [...files].sort(byName)) {
    const extension = extensionOf(file.name)
    const kind = kindOf(file)
    const reject = (reason: RejectReason) => plan.rejected.push({ name: file.name, reason })
    if (file.name.startsWith('.')) continue
    if (VIDEO.has(extension) || file.type.startsWith('video/')) reject('video')
    else if (kind === 'film') {
      if (!folder || file.name.toLowerCase().endsWith('.film.json')) plan.films.push(file)
    } else if (kind === 'unsupported') {
      if (!folder) reject('unsupported')
    } else if (file.size === 0) reject('empty')
    // HEIC that cannot be read here is not looked into.
    else if ((extension === 'heic' || extension === 'heif') && !heic) usable.push(file)
    else if (CHECKED.has(extension) && !looksLikeAPicture(new Uint8Array(await file.slice(0, 12).arrayBuffer()))) reject('damaged')
    else usable.push(file)
  }

  const { pictures, twins, unreadable } = pairUp(usable, heic)
  plan.pictures = pictures
  plan.twins = twins
  for (const file of unreadable) plan.rejected.push({ name: file.name, reason: 'heic' })
  return plan
}
