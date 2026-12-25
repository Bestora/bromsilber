/** Runs the print jobs off the main thread: composing, colour conversion and chart fitting take seconds. */
import wasmUrl from 'lcms-wasm/dist/lcms.wasm?url'
import { decodeCapture } from './capture.ts'
import { createJobs, type Jobs } from './jobs.ts'

const jobs = createJobs({
  wasmUrl,
  decode: decodeCapture,
  async encodeJpeg(image, quality) {
    const rgba = new Uint8ClampedArray(image.width * image.height * 4).fill(255)
    const data = image.data as Uint8ClampedArray
    for (let i = 0, o = 0; i < data.length; i += image.channels, o += 4) {
      rgba[o] = data[i]!
      rgba[o + 1] = data[i + 1]!
      rgba[o + 2] = data[i + 2]!
    }
    const canvas = new OffscreenCanvas(image.width, image.height)
    canvas.getContext('2d')!.putImageData(new ImageData(rgba, image.width, image.height), 0, 0)
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
    return new Uint8Array(await blob.arrayBuffer())
  },
})

interface Request {
  id: number
  method: keyof Jobs
  job: never
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const { id, method, job } = data
  try {
    self.postMessage({ id, result: await jobs[method](job) })
  } catch (error) {
    const { message, problem, code } = error as { message?: string; problem?: string; code?: string }
    self.postMessage({ id, error: { message: message ?? String(error), problem, code } })
  }
}
