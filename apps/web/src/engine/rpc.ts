/** Typed calls across a message port: results, errors, progress, abort and events. Used between the page and the engine worker. */
import { abortError, classify, EngineError, isAbort, type ErrorCode } from './errors.ts'

export interface Port {
  postMessage(message: unknown, transfer?: Transferable[]): void
  onmessage: ((event: { data: any }) => void) | null
}

export interface Context {
  signal: AbortSignal
  progress(share: number): void
  /** Hand these buffers or bitmaps over with the result instead of copying them. */
  transfer(...objects: Transferable[]): void
}

export type Handlers = Record<string, (context: Context, ...args: any[]) => unknown>

type FromCaller = { type: 'call'; id: number; method: string; args: unknown[] } | { type: 'abort'; id: number }
type FromServer =
  | { type: 'result'; id: number; value: unknown }
  | { type: 'error'; id: number; code: ErrorCode | 'abort'; detail: string }
  | { type: 'progress'; id: number; share: number }
  | { type: 'event'; name: string; data: unknown }

export function serve(port: Port, handlers: Handlers): { emit(name: string, data?: unknown): void } {
  const aborts = new Map<number, AbortController>()
  const send = (message: FromServer, transfer?: Transferable[]) => port.postMessage(message, transfer)

  port.onmessage = async ({ data }: { data: FromCaller }) => {
    if (data.type === 'abort') return aborts.get(data.id)?.abort()
    const { id, method, args } = data
    const abort = new AbortController()
    aborts.set(id, abort)
    const transfer: Transferable[] = []
    try {
      const context: Context = {
        signal: abort.signal,
        progress: share => send({ type: 'progress', id, share }),
        transfer: (...objects) => void transfer.push(...objects),
      }
      // Called without await first, so that handlers see calls in the order they were made.
      const value = await handlers[method](context, ...args)
      send({ type: 'result', id, value }, transfer)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      const code = abort.signal.aborted || isAbort(error) ? 'abort' : error instanceof EngineError ? error.code : classify(detail)
      send({ type: 'error', id, code, detail: error instanceof EngineError ? error.detail : detail })
    } finally {
      aborts.delete(id)
    }
  }
  return { emit: (name, data) => send({ type: 'event', name, data }) }
}

export interface Caller {
  call<T>(method: string, args?: unknown[], options?: { signal?: AbortSignal; onProgress?: (share: number) => void; name?: string }): Promise<T>
  /** Fail every open call, e.g. when the worker has to be replaced. */
  fail(error: Error): void
  /** Calls that have not been answered yet. */
  pending(): number
}

export function connect(port: Port, onEvent: (name: string, data: any) => void = () => {}): Caller {
  interface Open { resolve(value: any): void; reject(error: Error): void; onProgress?: (share: number) => void; name?: string }
  const open = new Map<number, Open>()
  let next = 0

  port.onmessage = ({ data }: { data: FromServer }) => {
    if (data.type === 'event') return onEvent(data.name, data.data)
    const call = open.get(data.id)
    if (!call) return
    if (data.type === 'progress') return call.onProgress?.(data.share)
    open.delete(data.id)
    if (data.type === 'result') call.resolve(data.value)
    else call.reject(data.code === 'abort' ? abortError() : new EngineError(data.code, data.detail, call.name))
  }

  return {
    pending: () => open.size,
    call(method, args = [], { signal, onProgress, name } = {}) {
      if (signal?.aborted) return Promise.reject(abortError())
      const id = ++next
      return new Promise((resolve, reject) => {
        const stop = () => {
          open.delete(id)
          port.postMessage({ type: 'abort', id } satisfies FromCaller)
          reject(abortError())
        }
        signal?.addEventListener('abort', stop, { once: true })
        const done = () => signal?.removeEventListener('abort', stop)
        open.set(id, { resolve: v => { done(); resolve(v) }, reject: e => { done(); reject(e) }, onProgress, name })
        try {
          port.postMessage({ type: 'call', id, method, args } satisfies FromCaller)
        } catch (error) {
          open.delete(id)
          done()
          reject(new EngineError('unknown', String(error), name))
        }
      })
    },
    fail(error) {
      const calls = [...open.values()]
      open.clear()
      for (const call of calls) call.reject(error)
    },
  }
}
