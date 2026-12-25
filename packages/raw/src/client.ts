// Decoding off the main thread: one worker, one file at a time. Decoding cannot be interrupted from outside, so
// abort and timeout end the worker and the next file gets a new one. A worker that has nothing to do is ended too:
// that is the surest way to give back all the memory it took.
import type { DecodedImage, FileInput } from './decode.ts'
import { DecodeError } from './errors.ts'
import type { DecodeRequest, DecodeResponse } from './worker.ts'

/** The part of `Worker` that is used; tests and Node supply their own. */
export interface WorkerLike {
  postMessage(message: DecodeRequest, transfer: ArrayBuffer[]): void
  terminate(): void
  onmessage: ((event: { data: DecodeResponse }) => void) | null
  onerror: ((event: unknown) => void) | null
}

export interface RawDecoderOptions {
  createWorker?: () => WorkerLike
  /** Per file, counted from when its turn comes. X-Trans files of 24 megapixels take over half a minute. */
  timeoutMs?: number
  /** The worker is ended this long after the last file. `Infinity` keeps it. */
  idleMs?: number
}

interface Job {
  file: FileInput
  timeoutMs: number
  signal?: AbortSignal
  resolve(image: DecodedImage): void
  reject(error: unknown): void
}

const newWorker = (): WorkerLike => {
  if (typeof Worker !== 'function') throw new DecodeError('worker', 'no Web Workers here: use decode() or pass createWorker')
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike
}

const aborted = () => new DOMException('Decoding was aborted', 'AbortError')

export class RawDecoder {
  private createWorker: () => WorkerLike
  private timeoutMs: number
  private idleMs: number
  private idle: ReturnType<typeof setTimeout> | undefined
  private worker: WorkerLike | undefined
  private queue: Job[] = []
  private running: { id: number; job: Job; timer: ReturnType<typeof setTimeout> } | undefined
  private lastId = 0

  constructor({ createWorker = newWorker, timeoutMs = 180_000, idleMs = 10_000 }: RawDecoderOptions = {}) {
    this.createWorker = createWorker
    this.timeoutMs = timeoutMs
    this.idleMs = idleMs
  }

  decode(file: FileInput, { signal, timeoutMs = this.timeoutMs }: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<DecodedImage> {
    if (signal?.aborted) return Promise.reject(aborted())
    return new Promise((resolve, reject) => {
      const abort = () => this.drop(job, aborted())
      const settle = <T>(done: (value: T) => void) => (value: T) => {
        signal?.removeEventListener('abort', abort)
        done(value)
      }
      const job: Job = { file, timeoutMs, signal, resolve: settle(resolve), reject: settle(reject) }
      signal?.addEventListener('abort', abort)
      this.queue.push(job)
      this.next()
    })
  }

  /** Rejects everything that is waiting and frees the worker with its memory. The next `decode` starts a new one. */
  dispose(): void {
    const jobs = [...(this.running ? [this.running.job] : []), ...this.queue]
    this.queue = []
    this.finish()
    this.stopWorker()
    for (const job of jobs) job.reject(aborted())
  }

  private next(): void {
    if (this.running) return
    const job = this.queue.shift()
    if (!job) {
      this.rest()
      return
    }
    clearTimeout(this.idle)
    const id = ++this.lastId
    const timer = setTimeout(() => this.drop(job, new DecodeError('timeout')), job.timeoutMs)
    this.running = { id, job, timer }
    try {
      const worker = this.worker ?? this.startWorker()
      // A Blob is passed by reference. Bytes are copied and the copy is moved, so that the caller keeps its array.
      if (job.file instanceof Blob) worker.postMessage({ id, file: job.file }, [])
      else {
        const copy = job.file instanceof Uint8Array ? new Uint8Array(job.file) : new Uint8Array(job.file.slice(0))
        worker.postMessage({ id, file: copy }, [copy.buffer])
      }
    } catch (error) {
      this.drop(job, error instanceof DecodeError ? error : new DecodeError('worker', String(error), { cause: error }))
    }
  }

  /** Nothing is waiting: end the worker after a while. */
  private rest(): void {
    clearTimeout(this.idle)
    if (!this.worker || !Number.isFinite(this.idleMs)) return
    this.idle = setTimeout(() => this.stopWorker(), this.idleMs)
    // In Node the timer alone should not keep a finished program running.
    ;(this.idle as { unref?: () => void }).unref?.()
  }

  private startWorker(): WorkerLike {
    const worker = this.createWorker()
    worker.onmessage = ({ data }) => {
      const running = this.running
      if (!running || data.id !== running.id) return
      this.finish()
      if ('image' in data) running.job.resolve(data.image)
      else {
        // A failure can leave a WebAssembly decoder broken or its memory full, and neither can be reset from inside:
        // the next file starts in a fresh worker.
        this.stopWorker()
        running.job.reject(new DecodeError(data.code, data.detail))
      }
      this.next()
    }
    // The worker itself failed (not loadable, out of memory): it cannot be trusted any more.
    worker.onerror = (event) => {
      // A late event of a worker that was already given up must not hit the next file.
      if (this.worker !== worker) return
      const detail = (event as { message?: string }).message ?? ''
      if (this.running) this.drop(this.running.job, new DecodeError('worker', detail))
      else this.stopWorker()
    }
    this.worker = worker
    return worker
  }

  /** Gives up on one job, running or waiting. */
  private drop(job: Job, error: unknown): void {
    if (this.running?.job === job) {
      this.finish()
      this.stopWorker()
    } else {
      const at = this.queue.indexOf(job)
      if (at < 0) return
      this.queue.splice(at, 1)
    }
    job.reject(error)
    this.next()
  }

  private finish(): void {
    if (this.running) clearTimeout(this.running.timer)
    this.running = undefined
  }

  private stopWorker(): void {
    clearTimeout(this.idle)
    this.worker?.terminate()
    this.worker = undefined
  }
}
