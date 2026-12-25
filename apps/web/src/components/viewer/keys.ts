/**
 * Keys of the focused picture. Digits 1 to 5, R, D, L and everything with Ctrl, ⌘ or Shift belong to the app
 * (components/shell/shortcuts.ts), so the viewer uses none of them.
 */
export type KeyCommand =
  | 'in' | 'out' | 'fit' | 'toggle' | 'grain' | 'compare' | 'split' | 'histogram'
  | 'left' | 'right' | 'up' | 'down' | 'previousFrame' | 'nextFrame'

export interface Keys {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
}

const COMMANDS: Record<string, KeyCommand> = {
  '+': 'in', '=': 'in', '-': 'out', '0': 'fit', z: 'toggle', g: 'grain', c: 'compare', s: 'split', h: 'histogram',
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
}

/** `fitted`: the whole frame is in view, so there is nothing to move and left and right step through the roll. */
export function keyCommand(e: Keys, fitted: boolean): KeyCommand | undefined {
  if (e.ctrlKey || e.metaKey || e.altKey) return undefined
  // "+" needs Shift on many keyboards; letters with Shift are the app's.
  if (e.shiftKey && /^[a-z]$/i.test(e.key)) return undefined
  const command = COMMANDS[e.key.length === 1 ? e.key.toLowerCase() : e.key]
  if (!fitted) return command
  if (command === 'left') return 'previousFrame'
  if (command === 'right') return 'nextFrame'
  return command === 'up' || command === 'down' ? undefined : command
}
