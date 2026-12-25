import { describe, expect, it } from 'vitest'
import { actionFor, keyBelongsTo, keyLabel, SHORTCUT_GROUPS } from './shortcuts.ts'

describe('shortcuts', () => {
  it('maps digits to the stations in their order', () => {
    expect(actionFor({ key: '1' })).toEqual({ type: 'station', station: 'film' })
    expect(actionFor({ key: '5' })).toEqual({ type: 'station', station: 'paper' })
    expect(actionFor({ key: '6' })).toBeUndefined()
  })
  it('handles undo and redo on both platforms', () => {
    expect(actionFor({ key: 'z', ctrlKey: true })).toEqual({ type: 'undo' })
    expect(actionFor({ key: 'Z', metaKey: true, shiftKey: true })).toEqual({ type: 'redo' })
    expect(actionFor({ key: 'y', ctrlKey: true })).toEqual({ type: 'redo' })
  })
  it('leaves the browser’s own combinations alone', () => {
    expect(actionFor({ key: 'c', ctrlKey: true })).toBeUndefined()
    expect(actionFor({ key: 'r', ctrlKey: true })).toBeUndefined()
    expect(actionFor({ key: 'ArrowLeft', altKey: true })).toBeUndefined()
  })
  it('does not steal keys from fields and sliders', () => {
    const field = { tagName: 'INPUT', type: 'text' }
    const slider = { tagName: 'DIV', closest: (s: string) => (s.includes('slider') ? {} : null) }
    expect(keyBelongsTo(field, { key: 'r' })).toBe(true)
    expect(keyBelongsTo(field, { key: 'z', ctrlKey: true })).toBe(true)
    expect(keyBelongsTo(slider, { key: 'ArrowLeft' })).toBe(true)
    expect(keyBelongsTo(slider, { key: '2' })).toBe(false)
    expect(keyBelongsTo({ tagName: 'BUTTON', closest: () => null }, { key: 'ArrowLeft' })).toBe(false)
  })
  it('names the modifier of the platform', () => {
    expect(keyLabel('Mod', true)).toBe('⌘')
    expect(keyLabel('Mod', false)).toBe('Ctrl')
  })
  it('lists every shortcut once', () => {
    const ids = SHORTCUT_GROUPS.flatMap(g => g.rows.map(r => r.id))
    expect(new Set(ids).size).toBe(ids.length)
  })
})
