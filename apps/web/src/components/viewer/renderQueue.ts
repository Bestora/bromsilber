/**
 * One engine call at a time. The engine replaces preview calls that have not started yet, so the viewer must never have two waiting:
 * here every slot holds only its newest job, and the next one starts when the running one is back.
 */

export interface RenderJob<T> {
  /** Two jobs with the same key produce the same picture: the second one is dropped. */
  key: string
  /** Resolves to undefined when the engine replaced the call. */
  run(): Promise<T | undefined>
  apply(result: T): void
  /** Called for a result nobody will see (the photo changed meanwhile). */
  discard?(result: T): void
}

export interface RenderQueue<S extends string> {
  request<T>(slot: S, job: RenderJob<T>): void
  /** Forget everything: another photo. Running calls finish, their results are discarded. */
  reset(): void
  /** Forget what has been rendered (in one slot or all) so that the same keys render again. */
  invalidate(slot?: S): void
  /** Which slot goes first when several wait. */
  prioritise(order: readonly S[]): void
  readonly busy: boolean
}

export const RETRIES = 3

export function createRenderQueue<S extends string>(options: {
  order: readonly S[]
  onBusy?(busy: boolean): void
  onError?(error: unknown, slot: S): void
  /** Waits before a replaced call is tried again. */
  delay?(): Promise<void>
}): RenderQueue<S> {
  const waiting = new Map<S, { job: RenderJob<never>; tries: number }>()
  const done = new Map<S, string>()
  const delay = options.delay ?? (() => new Promise<void>(resolve => setTimeout(resolve, 80)))
  let order = options.order
  let running: { slot: S; key: string } | undefined
  let generation = 0
  let busy = false

  const setBusy = (value: boolean) => {
    if (value === busy) return
    busy = value
    options.onBusy?.(value)
  }

  async function pump() {
    if (running) return
    const slot = order.find(s => waiting.has(s))
    if (slot === undefined) return setBusy(false)
    const { job, tries } = waiting.get(slot)!
    waiting.delete(slot)
    running = { slot, key: job.key }
    const born = generation
    setBusy(true)
    try {
      const result = await job.run()
      if (born !== generation) {
        if (result !== undefined) job.discard?.(result)
      } else if (result === undefined) {
        if (tries < RETRIES && !waiting.has(slot)) {
          await delay()
          if (born === generation && !waiting.has(slot)) waiting.set(slot, { job, tries: tries + 1 })
        }
      } else {
        done.set(slot, job.key)
        job.apply(result)
      }
    } catch (error) {
      if (born === generation) options.onError?.(error, slot)
    }
    running = undefined
    void pump()
  }

  return {
    request(slot, job) {
      if (running?.slot === slot && running.key === job.key) return void waiting.delete(slot)
      if (done.get(slot) === job.key) return void waiting.delete(slot)
      waiting.set(slot, { job: job as unknown as RenderJob<never>, tries: 0 })
      void pump()
    },
    reset() {
      generation++
      waiting.clear()
      done.clear()
    },
    invalidate: slot => void (slot === undefined ? done.clear() : done.delete(slot)),
    prioritise: next => void (order = next),
    get busy() {
      return busy
    },
  }
}
