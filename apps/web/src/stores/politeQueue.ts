/** Small jobs nobody waits for: one at a time, a breath before each, and only when `ready` says that nothing else is going on. */
export interface PoliteQueue {
  /** There may be work: look again in a moment. */
  poke(): void
  stop(): void
}

export function politeQueue(hooks: {
  /** The next job; `undefined` when there is none or the queue is to rest. */
  next(): string | undefined
  ready(): boolean
  /** A job that fails must not be offered again, or it is tried for ever. */
  run(id: string): Promise<void>
  breathMs: number
}): PoliteQueue {
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let stopped = false

  function poke(): void {
    if (timer !== undefined || running || stopped || hooks.next() === undefined) return
    timer = setTimeout(turn, hooks.breathMs)
  }

  async function turn(): Promise<void> {
    timer = undefined
    const id = hooks.next()
    if (id === undefined) return
    if (!hooks.ready()) return poke()
    running = true
    try {
      await hooks.run(id)
    } catch (error) {
      console.warn('background job failed:', error)
    }
    running = false
    poke()
  }

  return {
    poke,
    stop() {
      stopped = true
      clearTimeout(timer)
    },
  }
}
