/** A camera file or picture from disk. */
import { readFile } from 'node:fs/promises'
import { decode, DecodeError, sniff, type DecodedImage, type FileType } from '@bromsilber/raw'
import { CliError, messageOf } from './io.ts'

export async function readPhoto(path: string): Promise<{ source: DecodedImage; type: FileType; bytes: number }> {
  let data: Uint8Array
  try {
    data = await readFile(path)
  } catch (error) {
    throw new CliError(`Cannot read "${path}": ${messageOf(error)}`)
  }
  const type = sniff(data)
  try {
    return { source: await decode(data), type, bytes: data.length }
  } catch (error) {
    // These need the decoders of a browser, which Node does not have.
    if (error instanceof DecodeError && ['jpeg', 'webp', 'avif', 'heic', 'gif'].includes(type)) {
      throw new CliError(`${path}: ${type.toUpperCase()} pictures cannot be read on the command line. Use a RAW file, DNG, TIFF or PNG.`)
    }
    throw new CliError(`${path}: ${messageOf(error)}`)
  }
}
