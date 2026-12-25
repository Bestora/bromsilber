/** The route of the chart reader for RAW photos and TIFF scans, in a module of its own so that it can be loaded late. */
import { decode } from '@bromsilber/raw'
import { captureFromSource, type ChartCapture } from '@bromsilber/printing/calibration/capture'

export async function decodeChartFile(file: Blob): Promise<ChartCapture> {
  const source = await decode(await file.arrayBuffer())
  const { layout, data, width, height, black, white, color } = source
  // A TIFF arrives as linear RGB over the whole 16 bit range: a large scan is not copied into floats for nothing.
  if (layout === 'rgb' && data instanceof Uint16Array && black.every((v) => v === 0) && white.every((v) => v === 65535)) {
    return { width, height, channels: 3, data, transfer: 'linear', toXyz: color.toXyz }
  }
  return captureFromSource(source)
}
