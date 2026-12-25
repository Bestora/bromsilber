// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { KeyCommand } from './keys.ts'
import { useViewerKeys } from './useViewerKeys.ts'

function setup() {
  const stage = document.createElement('div')
  stage.innerHTML = '<section data-viewer-keys><button></button></section><div data-viewer-own><button></button></div>'
  const done: string[] = []
  const commands = new Proxy({} as Record<KeyCommand, () => void>, { get: (_, command: string) => () => done.push(command) })
  const { onKey } = useViewerKeys({ stage: () => stage, fitted: () => false, commands, interrupt: () => done.push('interrupt'), escape: () => false, releaseCompare: () => {} })
  stage.addEventListener('keydown', onKey)
  const press = (on: Element, key: string) => on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  return { stage, done, press }
}

describe('keys of the focused picture', () => {
  it('work on the picture and on the card of the guided zoom, which they interrupt', () => {
    const { stage, done, press } = setup()
    press(stage, '-')
    press(stage.querySelector('[data-viewer-keys] button')!, '0')
    expect(done).toEqual(['interrupt', 'out', 'interrupt', 'fit'])
  })

  it('are left to other controls lying on the picture', () => {
    const { stage, done, press } = setup()
    press(stage.querySelector('[data-viewer-own] button')!, '0')
    expect(done).toEqual([])
  })
})
