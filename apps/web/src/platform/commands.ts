// Commands from the menu of the desktop shell, carried out as if they came from inside the app.
import type { Station, ViewName } from '../contracts.ts'
import type { DesktopCommand } from './desktop.ts'

export interface CommandTargets {
  darkroom: { view: ViewName; station: Station }
  settings: { theme: 'grey-card' | 'safelight' | 'auto' }
}

const isTextEntry = (element: Element | null) => Boolean(element?.matches('input:not([type=range],[type=checkbox],[type=radio],[type=button]), textarea, [contenteditable=""], [contenteditable="true"]'))

export function runCommand(command: DesktopCommand, { darkroom, settings }: CommandTargets, page: Document = document): void {
  switch (command) {
    case 'undo':
    case 'redo':
      // In a text field the field's own history; elsewhere the same key the keyboard would send, which the
      // darkroom and the emulsion lab already answer.
      if (isTextEntry(page.activeElement)) page.execCommand(command)
      else page.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: command === 'redo', bubbles: true, cancelable: true }))
      return
    case 'safelight':
      settings.theme = page.documentElement.dataset.theme === 'safelight' ? 'grey-card' : 'safelight'
      return
    case 'roll':
    case 'lab':
      darkroom.view = command
      return
    default:
      darkroom.station = command
      darkroom.view = 'darkroom'
  }
}
