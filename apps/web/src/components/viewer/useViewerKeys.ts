/** The keys of the focused picture. Which key does what is in keys.ts. */
import { keyCommand, type KeyCommand } from './keys.ts'

export function useViewerKeys(input: {
  /** The focused element: keys pressed in controls on top of the picture are theirs, unless marked `data-viewer-keys`. */
  stage(): HTMLElement | undefined
  fitted(): boolean
  commands: Record<KeyCommand, () => void>
  /** A key is about to act. */
  interrupt(): void
  /** Returns true if there was something to leave. */
  escape(): boolean
  releaseCompare(): void
}) {
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (input.escape()) e.preventDefault(), e.stopPropagation()
      return
    }
    const onPicture = e.target === input.stage() || (e.target instanceof Element && e.target.closest('[data-viewer-keys]') !== null)
    if (!onPicture) return
    const command = keyCommand(e, input.fitted())
    if (!command) return
    e.preventDefault()
    e.stopPropagation()
    input.interrupt()
    input.commands[command]()
  }
  function onKeyUp(e: KeyboardEvent) {
    if (e.key.toLowerCase() === 'c') input.releaseCompare()
  }
  return { onKey, onKeyUp }
}
