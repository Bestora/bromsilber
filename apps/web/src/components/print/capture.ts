/** A loaded picture of a printed chart → the pixels the chart reader works on. */
import type { ChartCapture } from '@bromsilber/printing/calibration/capture'

/** Camera RAW and TIFF files: read by our own decoder, at their full depth and with their colour profile. */
export const OWN_DECODER = /\.(tiff?|cr2|cr3|crw|nef|nrw|arw|srf|sr2|raf|rw2|orf|pef|dng|raw|rwl|3fr|fff|iiq|x3f)$/i

/** JPEG, PNG and whatever else the browser reads, as the numbers stored in the file. */
async function browserCapture(file: Blob): Promise<ChartCapture> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image', colorSpaceConversion: 'none' })
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
  return { width, height, channels: 4, data, transfer: 'srgb' }
}

export async function decodeCapture(file: Blob, fileName: string): Promise<ChartCapture> {
  try {
    if (!OWN_DECODER.test(fileName)) return await browserCapture(file)
    // The decoder is large and most people calibrate with a JPEG or PNG: load it only when it is needed.
    const { decodeChartFile } = await import('./chartFile.ts')
    return await decodeChartFile(file)
  } catch {
    throw Object.assign(new Error('unreadable'), { code: 'unreadable' })
  }
}
