import { onBeforeUnmount } from 'vue'
import { actionFor, keyBelongsTo, type Action } from './shortcuts.ts'

/** `run` returns false when the action means nothing right now, so that the browser keeps the key. */
export function useShortcuts(run: (action: Action) => boolean | void) {
  function onKey(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing) return
    // A modal dialog owns the keyboard; Escape closes it natively.
    if (document.querySelector('dialog:modal')) return
    const action = actionFor(event)
    if (!action || keyBelongsTo(event.target as HTMLElement | null, event)) return
    if (event.repeat && !['undo', 'redo', 'previousFrame', 'nextFrame'].includes(action.type)) return
    if (run(action) !== false) event.preventDefault()
  }
  window.addEventListener('keydown', onKey)
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
}
