/** Picture files. Nothing is ever overwritten. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { iccProfile } from '@bromsilber/engine/color/icc'
import type { ExifData } from '@bromsilber/engine/export/exif'
import { writeJpeg } from '@bromsilber/engine/export/jpeg'
import { writePng } from '@bromsilber/engine/export/png'
import { writeTiff } from '@bromsilber/engine/export/tiff'
import type { OutputImage } from '@bromsilber/engine/types/image'
import { encodeJpeg } from './jpeg.ts'
import { CliError, messageOf } from './io.ts'

export type FileKind = 'tiff' | 'png' | 'jpeg'
export const EXTENSION = { tiff: 'tif', png: 'png', jpeg: 'jpg' } as const

export async function encodeImage(image: OutputImage, type: FileKind, exif: ExifData, quality = 92): Promise<Uint8Array> {
  const meta = { icc: iccProfile(image.colorSpace), exif: { ...exif, software: 'bromsilber' } }
  const blob = type === 'tiff'
    ? await writeTiff(image, { ...meta, deflate: true })
    : type === 'png' ? await writePng(image, meta) : writeJpeg(encodeJpeg(image, quality), meta)
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * Writes `name` into `directory`, as "name 2", "name 3" … if it is taken. Returns the path written. Synchronous, so that Ctrl-C
 * never leaves half a file.
 */
export function writeNew(directory: string, name: string, data: Uint8Array | string): string {
  const dot = name.lastIndexOf('.')
  try {
    mkdirSync(directory, { recursive: true })
    for (let n = 1; ; n++) {
      const path = join(directory, n === 1 ? name : `${name.slice(0, dot)} ${n}${name.slice(dot)}`)
      try {
        writeFileSync(path, data, { flag: 'wx' })
        return path
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  } catch (error) {
    throw new CliError(`Cannot write "${name}" into "${directory}": ${messageOf(error)}`)
  }
}
