/**
 * Latest wins: at most one call runs and at most one waits. A newer call takes the place of the waiting one, which then resolves
 * to undefined. A call that has started is never dropped.
 */
export function latestWins<A, R>(run: (argument: A) => Promise<R>, onBusy?: (busy: boolean) => void): (argument: A) => Promise<R | undefined> {
  interface Waiting { argument: A; resolve: (value: R | undefined) => void; reject: (error: unknown) => void }
  let running = false
  let waiting: Waiting | undefined

  async function start(call: Waiting): Promise<void> {
    running = true
    try {
      call.resolve(await run(call.argument))
    } catch (error) {
      call.reject(error)
    }
    const next = waiting
    waiting = undefined
    if (next) void start(next)
    else {
      running = false
      onBusy?.(false)
    }
  }

  return argument =>
    new Promise<R | undefined>((resolve, reject) => {
      const call = { argument, resolve, reject }
      if (!running) {
        onBusy?.(true)
        void start(call)
      } else {
        waiting?.resolve(undefined)
        waiting = call
      }
    })
}

/** Runs tasks one after the other; `urgent` tasks go before the others that are still waiting. */
export function serial(): <T>(task: () => Promise<T> | T, urgent?: boolean) => Promise<T> {
  const waiting: { start: () => Promise<void>; urgent: boolean }[] = []
  let running = false
  async function work(): Promise<void> {
    running = true
    while (waiting.length) await waiting.shift()!.start()
    running = false
  }
  return <T>(task: () => Promise<T> | T, urgent = false) =>
    new Promise<T>((resolve, reject) => {
      const entry = { urgent, start: async () => { try { resolve(await task()) } catch (error) { reject(error) } } }
      const before = urgent ? waiting.findIndex(w => !w.urgent) : -1
      if (before < 0) waiting.push(entry)
      else waiting.splice(before, 0, entry)
      if (!running) void work()
    })
}
