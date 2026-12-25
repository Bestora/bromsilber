import { describe, expect, it } from 'vitest'
import { actionFor, SHORTCUT_GROUPS } from '../shell/shortcuts.ts'
import { keyCommand } from './keys.ts'

describe('keys of the picture', () => {
  it('zooms, fits and compares', () => {
    expect(keyCommand({ key: '+', shiftKey: true }, true)).toBe('in')
    expect(keyCommand({ key: '-' }, true)).toBe('out')
    expect(keyCommand({ key: '0' }, false)).toBe('fit')
    expect(keyCommand({ key: 'c' }, true)).toBe('compare')
  })

  it('moves the picture when zoomed and steps through the roll when fitted', () => {
    expect(keyCommand({ key: 'ArrowLeft' }, false)).toBe('left')
    expect(keyCommand({ key: 'ArrowLeft' }, true)).toBe('previousFrame')
    expect(keyCommand({ key: 'ArrowUp' }, true)).toBeUndefined()
  })

  it('takes no key from the app', () => {
    for (const key of ['1', '2', '3', '4', '5', 'r', 'd', 'l', '?']) {
      expect(actionFor({ key })).toBeDefined()
      expect(keyCommand({ key }, false)).toBeUndefined()
    }
    for (const e of [{ key: 'C', shiftKey: true }, { key: 'S', shiftKey: true }, { key: 'z', ctrlKey: true }, { key: '0', metaKey: true }]) expect(keyCommand(e, false)).toBeUndefined()
  })
})

describe('the overview of shortcuts', () => {
  it('lists every key of the picture', () => {
    const listed = SHORTCUT_GROUPS.find(group => group.id === 'picture')!.rows.flatMap(row => row.keys.flat())
    for (const key of ['+', '-', '0', 'Z', 'G', 'C', 'S', 'H']) {
      expect(listed).toContain(key)
      expect(keyCommand({ key: key.toLowerCase() }, false)).toBeDefined()
    }
  })
})
