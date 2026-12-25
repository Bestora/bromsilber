/** The page's handle on the print worker: same functions as `createJobs`, run elsewhere. */
import type { Jobs } from './jobs.ts'

/** An error from the worker, with the chart reader's reason when it has one. */
export class JobError extends Error {
  readonly problem?: string
  readonly code?: string

  constructor(error: { message: string; problem?: string; code?: string }) {
    super(error.message)
    this.problem = error.problem
    this.code = error.code
  }
}

interface Waiting {
  resolve(value: unknown): void
  reject(error: Error): void
}

let worker: Worker | undefined
const waiting = new Map<number, Waiting>()
let next = 0

function start(): Worker {
  const started = new Worker(new URL('./print.worker.ts', import.meta.url), { type: 'module' })
  started.onmessage = ({ data }) => {
    const call = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.error) call?.reject(new JobError(data.error))
    else call?.resolve(data.result)
  }
  // A worker that died (out of memory, failed to load) is replaced by the next job.
  started.onerror = (event) => {
    const error = new JobError({ message: event.message || 'worker', code: 'worker' })
    for (const call of waiting.values()) call.reject(error)
    waiting.clear()
    started.terminate()
    if (worker === started) worker = undefined
  }
  return started
}

export function run<M extends keyof Jobs>(method: M, job: Parameters<Jobs[M]>[0]): ReturnType<Jobs[M]> {
  worker ??= start()
  const id = ++next
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve: resolve as Waiting['resolve'], reject })
    worker!.postMessage({ id, method, job })
  }) as ReturnType<Jobs[M]>
}
