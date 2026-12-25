// Decodes in a worker: one request, one answer, the large arrays moved rather than copied.
import { decode, type DecodedImage, type FileInput } from './decode.ts'
import { DecodeError, type DecodeErrorCode } from './errors.ts'

export interface DecodeRequest {
  id: number
  file: FileInput
}

export type DecodeResponse =
  | { id: number; image: DecodedImage }
  | { id: number; code: DecodeErrorCode; detail: string }

async function handle({ id, file }: DecodeRequest, post: (response: DecodeResponse, transfer: ArrayBuffer[]) => void): Promise<void> {
  try {
    const image = await decode(file)
    const arrays = [image.data, image.preview, ...(image.gainMaps ?? []).map((map) => map.gains)]
    // A set, because maps may share their gains and a buffer can only be moved once.
    const buffers = new Set(arrays.flatMap((array) => (array ? [array.buffer as ArrayBuffer] : [])))
    post({ id, image }, [...buffers])
  } catch (error) {
    // Error objects lose their class and fields between threads.
    const known = error instanceof DecodeError ? error : new DecodeError('worker', String(error))
    post({ id, code: known.code, detail: known.detail }, [])
  }
}

// Node has no `self`; there the worker is a worker thread.
const parent = globalThis.process?.getBuiltinModule?.('node:worker_threads').parentPort
if (parent) {
  parent.on('message', (request: DecodeRequest) => handle(request, (response, transfer) => parent.postMessage(response, transfer)))
} else {
  const scope = globalThis as unknown as DedicatedWorkerGlobalScope
  scope.onmessage = ({ data }: MessageEvent<DecodeRequest>) => handle(data, (response, transfer) => scope.postMessage(response, transfer))
}
