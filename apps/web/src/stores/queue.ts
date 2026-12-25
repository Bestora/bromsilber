/** Full-size developments, one after the other. Plain logic: who develops and where the list is saved comes from outside. */
import type { ExportOptions } from '../contracts.ts'

export interface Job {
  id: string
  options: ExportOptions
}

export interface QueueState {
  jobs: Job[]
  paused: boolean
}

export interface QueueHooks {
  run(job: Job, signal: AbortSignal): Promise<void>
  /** The list or the pause switch changed: save it. */
  changed(state: QueueState): void
  failed(job: Job, error: unknown): void
}

export interface DevelopQueue {
  readonly state: QueueState
  add(jobs: Job[]): void
  remove(ids: string[]): void
  pause(): void
  resume(): void
  /** Resolves when nothing is running. For tests. */
  idle(): Promise<void>
}

export function createQueue(hooks: QueueHooks, restored: QueueState = { jobs: [], paused: false }): DevelopQueue {
  const state: QueueState = { jobs: [...restored.jobs], paused: restored.paused }
  let running: { job: Job; abort: AbortController } | undefined
  let loop: Promise<void> = Promise.resolve()

  const changed = () => hooks.changed({ jobs: [...state.jobs], paused: state.paused })

  // The first job in the list is the running one, so a reload in the middle of it does it again.
  async function work(): Promise<void> {
    while (!state.paused && state.jobs.length) {
      const job = state.jobs[0]
      const abort = new AbortController()
      running = { job, abort }
      // An interrupted job stays where it is after a pause; a removed or replaced one is already gone from the list.
      let done = true
      try {
        await hooks.run(job, abort.signal)
      } catch (error) {
        done = !abort.signal.aborted
        if (done) hooks.failed(job, error)
      }
      running = undefined
      if (done && state.jobs[0] === job) state.jobs.shift()
      changed()
    }
  }

  let active = false
  const start = () => {
    if (active || state.paused || !state.jobs.length) return
    active = true
    // In a microtask: the caller finishes marking its photos as queued before the first one starts developing.
    loop = Promise.resolve().then(work).finally(() => {
      active = false
      start()
    })
  }

  start()

  return {
    state,
    add(jobs) {
      for (const job of jobs) {
        const at = state.jobs.findIndex(j => j.id === job.id)
        if (at < 0) state.jobs.push(job)
        else {
          if (running?.job === state.jobs[at]) running.abort.abort()
          state.jobs[at] = job
        }
      }
      changed()
      start()
    },
    remove(ids) {
      if (running && ids.includes(running.job.id)) running.abort.abort()
      state.jobs = state.jobs.filter(j => !ids.includes(j.id))
      // A pause of nothing would only hold back whatever comes next.
      if (!state.jobs.length) state.paused = false
      changed()
    },
    pause() {
      state.paused = true
      running?.abort.abort()
      changed()
    },
    resume() {
      state.paused = false
      changed()
      start()
    },
    async idle() {
      let seen
      do {
        seen = loop
        await seen
      } while (seen !== loop || active)
    },
  }
}
