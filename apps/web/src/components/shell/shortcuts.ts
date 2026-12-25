import type { Station } from '../../contracts.ts'
import { STATIONS } from './route.ts'

export type Action =
  | { type: 'station'; station: Station }
  | { type: 'roll' | 'darkroom' | 'lab' | 'previousFrame' | 'nextFrame' | 'undo' | 'redo' | 'copyRecipe' | 'pasteRecipe' | 'addFiles' | 'toggleSafelight' | 'settings' | 'shortcuts' }

export interface KeyLike {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
}

/** One row of the overview. `keys` are shown as printed on keyboards; `Mod` becomes ⌘ or Ctrl. */
export interface ShortcutRow {
  /** Key in the locale files: `shell.shortcuts.<id>`. */
  id: string
  keys: string[][]
  /** The two keys are the ends of a range ("1 to 5"), not either of them. */
  range?: boolean
}

export const SHORTCUT_GROUPS: { id: 'move' | 'edit' | 'picture' | 'app'; rows: ShortcutRow[] }[] = [
  {
    id: 'move',
    rows: [
      { id: 'stations', keys: [['1'], ['5']], range: true },
      { id: 'frames', keys: [['←'], ['→']] },
      { id: 'roll', keys: [['R']] },
      { id: 'darkroom', keys: [['D']] },
      { id: 'lab', keys: [['L']] },
    ],
  },
  {
    id: 'edit',
    rows: [
      { id: 'undo', keys: [['Mod', 'Z']] },
      { id: 'redo', keys: [['Mod', 'Shift', 'Z']] },
      { id: 'copyRecipe', keys: [['Shift', 'C']] },
      { id: 'pasteRecipe', keys: [['Shift', 'V']] },
      { id: 'addFiles', keys: [['Mod', 'O']] },
    ],
  },
  // Handled by the picture itself (components/viewer/keys.ts) while it has the focus.
  {
    id: 'picture',
    rows: [
      { id: 'zoom', keys: [['+'], ['-']] },
      { id: 'fit', keys: [['0']] },
      { id: 'actual', keys: [['Z']] },
      { id: 'compare', keys: [['C']] },
      { id: 'split', keys: [['S']] },
      { id: 'grain', keys: [['G']] },
      { id: 'histogram', keys: [['H']] },
    ],
  },
  {
    id: 'app',
    rows: [
      { id: 'safelight', keys: [['Shift', 'S']] },
      { id: 'settings', keys: [['Mod', ',']] },
      { id: 'shortcuts', keys: [['?']] },
    ],
  },
]

export function keyLabel(key: string, mac: boolean): string {
  if (key === 'Mod') return mac ? '⌘' : 'Ctrl'
  if (key === 'Shift' && mac) return '⇧'
  // A minus sign, as wide as the plus beside it.
  if (key === '-') return '−'
  return key
}

export function actionFor(event: KeyLike): Action | undefined {
  if (event.altKey) return undefined
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  if (event.ctrlKey || event.metaKey) {
    if (key === 'z') return { type: event.shiftKey ? 'redo' : 'undo' }
    if (key === 'y' && !event.shiftKey) return { type: 'redo' }
    if (key === 'o' && !event.shiftKey) return { type: 'addFiles' }
    if (key === ',') return { type: 'settings' }
    return undefined
  }
  if (key === '?') return { type: 'shortcuts' }
  if (event.shiftKey) {
    if (key === 'c') return { type: 'copyRecipe' }
    if (key === 'v') return { type: 'pasteRecipe' }
    if (key === 's') return { type: 'toggleSafelight' }
    return undefined
  }
  const station = STATIONS[Number(key) - 1]
  if (station) return { type: 'station', station }
  if (key === 'r') return { type: 'roll' }
  if (key === 'd') return { type: 'darkroom' }
  if (key === 'l') return { type: 'lab' }
  if (key === 'ArrowLeft') return { type: 'previousFrame' }
  if (key === 'ArrowRight') return { type: 'nextFrame' }
  return undefined
}

interface ElementLike {
  tagName?: string
  isContentEditable?: boolean
  type?: string
  getAttribute?(name: string): string | null
  closest?(selector: string): unknown
}

/** Widgets that use letters, digits or arrows themselves keep them. */
const OWN_KEYS = '[role="slider"],[role="listbox"],[role="radiogroup"],[role="tablist"],[role="menu"],[role="grid"],[role="application"],[data-own-keys]'

/** True when the focused element needs the key for itself, so the app must not act on it. */
export function keyBelongsTo(target: ElementLike | null, event: KeyLike): boolean {
  if (!target?.tagName) return false
  const tag = target.tagName.toUpperCase()
  const textEntry = target.isContentEditable || tag === 'TEXTAREA' || tag === 'SELECT'
    || (tag === 'INPUT' && !['button', 'checkbox', 'radio', 'range'].includes(target.type ?? 'text'))
  // Undo inside a text field is the field's undo.
  if (textEntry) return true
  if (event.ctrlKey || event.metaKey) return false
  if (!event.key.startsWith('Arrow') && event.key !== 'Home' && event.key !== 'End') return false
  return tag === 'INPUT' || Boolean(target.closest?.(OWN_KEYS))
}
