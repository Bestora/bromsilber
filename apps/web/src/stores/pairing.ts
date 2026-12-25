/**
 * What belongs together among files that arrive at once, however they arrive: the JPEG or HEIC a camera writes beside its RAW file
 * is left out unless asked for, and HEIC is only readable in Apple's browsers.
 */
import { features } from '../platform/features.ts'
import { extensionOf, kindOf } from '../platform/formats.ts'

/** Name without ending and without what Pixel phones add to the two files of one shot. */
export const stemOf = (name: string): string => name.replace(/\.[^.]+$/, '').replace(/\.raw-\d+(\..+)?$/i, '').toLowerCase()

/** Camera order: IMG_9 before IMG_10. */
export const byName = (a: File, b: File): number => a.name.localeCompare(b.name, undefined, { numeric: true })

/** Only Apple's browsers read HEIC. */
export function readsHeic(): boolean {
  const { system } = features()
  return system === 'ios' || (system === 'mac' && !/Chrome|Firefox/.test(navigator.userAgent))
}

export interface Pairing {
  pictures: File[]
  /** Copies of a RAW file in the same batch. */
  twins: File[]
  /** HEIC where this browser cannot read it, without a RAW file beside it. */
  unreadable: File[]
}

export function pairUp(files: readonly File[], heic: boolean): Pairing {
  const raws = new Set(files.filter(f => kindOf(f) === 'raw').map(f => stemOf(f.name)))
  const result: Pairing = { pictures: [], twins: [], unreadable: [] }
  for (const file of files) {
    const extension = extensionOf(file.name)
    const unreadable = !heic && (extension === 'heic' || extension === 'heif')
    // A TIFF is somebody's edit, not the camera's copy.
    const copy = kindOf(file) === 'image' && extension !== 'tif' && extension !== 'tiff'
    if (copy && raws.has(stemOf(file.name))) {
      if (!unreadable) result.twins.push(file)
    } else if (unreadable) result.unreadable.push(file)
    else result.pictures.push(file)
  }
  return result
}
