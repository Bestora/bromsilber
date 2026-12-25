/** Undo and redo over whole film descriptions. A gesture (dragging a layer edge, a slider) is one step. */
import { shallowRef, computed } from 'vue'

export const HISTORY_LIMIT = 100

export function createHistory<T>(initial: T) {
  const past = shallowRef<T[]>([])
  const future = shallowRef<T[]>([])
  const present = shallowRef<T>(initial)
  /** State before the running gesture. */
  let gesture: T | undefined

  const push = (before: T) => {
    past.value = [...past.value.slice(-(HISTORY_LIMIT - 1)), before]
    future.value = []
  }
  return {
    present,
    canUndo: computed(() => past.value.length > 0),
    canRedo: computed(() => future.value.length > 0),
    /** `commit: false` while dragging; the next committing call closes the gesture. */
    set(next: T, commit = true) {
      if (!commit) {
        gesture ??= present.value
        present.value = next
        return
      }
      const before = gesture ?? present.value
      gesture = undefined
      if (JSON.stringify(before) !== JSON.stringify(next)) push(before)
      present.value = next
    },
    /** Close a gesture with the value it ended on. */
    commit() {
      if (gesture === undefined) return
      this.set(present.value)
    },
    undo() {
      this.commit()
      const previous = past.value.at(-1)
      if (previous === undefined) return
      past.value = past.value.slice(0, -1)
      future.value = [present.value, ...future.value]
      present.value = previous
    },
    redo() {
      const [next, ...rest] = future.value
      if (next === undefined) return
      future.value = rest
      past.value = [...past.value, present.value]
      present.value = next
    },
  }
}
