/**
 * Undo and redo of one photo. One step per gesture: while a control is dragged (`commit: false`) the step taken at the start of
 * the gesture grows; the commit closes it.
 */
export interface History<T> {
  past: { value: T; label?: string }[]
  future: { value: T; label?: string }[]
  /** Key of the open gesture: what is being changed. */
  gesture?: string
  /** What could be redone before the open gesture, in case it changes nothing after all. */
  undone?: { value: T; label?: string }[]
}

export const LIMIT = 100

export const createHistory = <T>(): History<T> => ({ past: [], future: [] })

/** Names the parts a patch touches, e.g. "exposure.ev": a change of something else is a new gesture. */
export function gestureKey(patch: object, prefix = ''): string {
  return Object.entries(patch)
    .map(([key, value]) => (value && typeof value === 'object' && !Array.isArray(value) ? gestureKey(value, `${prefix}${key}.`) : `${prefix}${key}`))
    .sort()
    .join(' ')
}

/** Call before the value changes from `before` to `after`. */
export function record<T>(history: History<T>, before: T, after: T, options: { key: string; commit: boolean; label?: string }, same: (a: T, b: T) => boolean): void {
  const open = history.gesture === options.key
  if (!open && !same(before, after)) {
    history.past.push({ value: before, label: options.label })
    if (history.past.length > LIMIT) history.past.shift()
    history.undone = history.future
    history.future = []
    history.gesture = options.key
  }
  if (options.commit) {
    // A gesture that ends where it began leaves no trace.
    const last = history.past.at(-1)
    if (history.gesture === options.key && last && same(last.value, after)) {
      history.past.pop()
      history.future = history.undone ?? []
    }
    history.gesture = undefined
  }
}

/** The value to return to, or undefined when there is nothing to undo. */
export function undo<T>(history: History<T>, current: T): T | undefined {
  history.gesture = undefined
  const step = history.past.pop()
  if (!step) return undefined
  history.future.push({ value: current, label: step.label })
  return step.value
}

export function redo<T>(history: History<T>, current: T): T | undefined {
  history.gesture = undefined
  const step = history.future.pop()
  if (!step) return undefined
  history.past.push({ value: current, label: step.label })
  return step.value
}
