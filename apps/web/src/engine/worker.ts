/** The engine worker: owns the WebGPU device, the film sessions and the RAW decoder. The logic is in host.ts. */
import { requestGpu } from '@bromsilber/engine/gpu/gpu'
import { createSession } from '@bromsilber/engine/render/session'
import { readInfo } from '@bromsilber/raw/info'
import { sniff } from '@bromsilber/raw/sniff'
import { decodeScene, loadScene } from '../../../../tools/scenes/load.ts'
import { decodeCode, EngineError } from './errors.ts'
import { createHost, type ReadSource } from './host.ts'
import { encode, neutralBitmap, pictureExif, smallJpeg, thumbnailJpeg, toBitmap, toJpeg } from './pictures.ts'
import { serve, type Port } from './rpc.ts'
import { isScene, shrinkSource } from './source.ts'
import type { Inspection } from './types.ts'
import { warningCodes } from './warnings.ts'

const PREVIEW_SIDE = 480

/** The decoder and its WebAssembly are loaded when the first file arrives. */
const decoder = () => import('@bromsilber/raw')

const failure = (error: unknown, name: string): EngineError => {
  const { code, detail, message } = error as { code?: string; detail?: string; message?: string }
  return new EngineError(decodeCode(code), detail || message, name)
}

/** Camera files and ordinary pictures alike, and the sample scenes, which keep their full range of light this way. */
async function read(file: Blob, name: string): Promise<ReadSource> {
  try {
    if (await isScene(file)) return { ...(await decodeScene(await file.arrayBuffer())), fixedExposure: true }
    const { decode } = await decoder()
    // The camera's preview would only take up memory beside the data.
    const { preview, warnings, ...source } = await decode(file)
    if (warnings.length) console.warn(name, warnings.join('; '))
    return { ...source, warnings: warningCodes(warnings) }
  } catch (error) {
    throw failure(error, name)
  }
}

/** What the file says about itself; the size is that of the upright picture. */
async function cameraData(file: Blob): Promise<Inspection> {
  const info = await readInfo(file)
  if (!info) return {}
  const { width, height, orientation, exif } = info
  const turned = orientation >= 5
  return { width: turned ? height : width, height: turned ? width : height, exif }
}

/** A small picture of a file that was just added, without decoding more than needed. */
async function inspect(file: Blob, name: string): Promise<Inspection> {
  // A file that cannot be read is of no known type; the decoder below says what is wrong with it.
  const type = sniff(new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer().catch(() => new ArrayBuffer(0))))
  if (type === 'jpeg' || type === 'png' || type === 'webp' || type === 'avif' || type === 'gif' || type === 'heic') {
    try {
      const { blob, width, height } = await smallJpeg(file, PREVIEW_SIDE)
      return { width, height, preview: blob, exif: await pictureExif(file) }
    } catch {
      // HEIC outside Safari, or a broken file: the decoder has the last word.
    }
  }
  // The camera's own JPEG, and size and camera data from the container alone: milliseconds, nothing is decoded.
  try {
    const embedded = await (await decoder()).preview(file)
    if (embedded) return { ...(await cameraData(file)), preview: (await smallJpeg(embedded, PREVIEW_SIDE)).blob }
  } catch {
    // A preview that cannot be read: decode the file instead.
  }
  const source = await read(file, name)
  const bitmap = await neutralBitmap(source, undefined, 0, PREVIEW_SIDE, PREVIEW_SIDE, 'srgb')
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  const turned = source.orientation >= 5
  return {
    width: turned ? source.height : source.width,
    height: turned ? source.width : source.height,
    exif: source.exif,
    preview: await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 }),
    warnings: source.warnings,
  }
}

const scope = self as unknown as Port
const server = serve(
  scope,
  createHost({
    async gpu() {
      const gpu = await requestGpu()
      void gpu.device.lost.then(info => {
        if (info.reason !== 'destroyed') server.emit('lost', info.message)
      })
      const info = (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }))?.info
      return { gpu, adapter: [info?.vendor, info?.architecture].filter(Boolean).join(' ') || info?.description || 'WebGPU' }
    },
    createSession,
    read,
    inspect,
    scene: (name, large) => loadScene(name, { base: import.meta.env.BASE_URL, large }),
    shrink: shrinkSource,
    neutral: neutralBitmap,
    bitmap: toBitmap,
    jpeg: toJpeg,
    thumbnail: thumbnailJpeg,
    encode,
  }),
)
