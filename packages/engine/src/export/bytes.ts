/** Helpers of the file writers. Like every device that runs a browser they assume a little-endian processor. */
import type { OutputImage } from '../types/image.ts'

/** An `OutputImage` fits. The pixels must already be in the colour space of the profile that goes into the file; alpha is dropped. */
export type ExportImage = Pick<OutputImage, 'width' | 'height' | 'channels' | 'data'>

export function checkImage({ width, height, channels, data }: ExportImage): void {
  if (width < 1 || height < 1 || data.length !== width * height * channels)
    throw new Error(`Image of ${width}×${height}×${channels} does not match ${data.length} samples`)
}

/** Rows `from` to `to` (exclusive) as a new array of interleaved RGB with the sample type of the image. */
export function rgbRows({ width, channels, data }: ExportImage, from: number, to: number): Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer> | Float32Array<ArrayBuffer> {
  // Not the clamped array type: predictors and filters need arithmetic that wraps around.
  const Samples = data instanceof Float32Array ? Float32Array : data instanceof Uint16Array ? Uint16Array : Uint8Array
  const out = new Samples((to - from) * width * 3)
  for (let i = from * width * channels, o = 0; o < out.length; i += channels, o += 3) {
    out[o] = data[i]
    out[o + 1] = data[i + 1]
    out[o + 2] = data[i + 2]
  }
  return out
}

export function concat(parts: ArrayLike<number>[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

export const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text)

/** zlib stream (RFC 1950), what both PNG and TIFF call deflate. */
export async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
