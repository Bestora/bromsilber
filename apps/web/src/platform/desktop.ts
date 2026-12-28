// The bridge the Electron shell (apps/desktop) puts on `window`. In a browser there is none.
import type { Language } from '../i18n.ts'

export interface DesktopFile {
  name: string
  lastModified: number
  data: ArrayBuffer
}

export type DesktopCommand = 'undo' | 'redo' | 'roll' | 'lab' | 'film' | 'expose' | 'develop' | 'print' | 'paper' | 'safelight'

export interface PrintJob {
  data: ArrayBuffer
  mimeType: string
  /** Paper size. */
  widthMm: number
  heightMm: number
  /** Picture size, centred; default: the whole sheet. */
  printWidthMm?: number
  printHeightMm?: number
  /** White above the printed area; default: centred. */
  printTopMm?: number
}

export interface DesktopBridge {
  /** process.platform: 'win32', 'darwin', 'linux'. */
  platform: string
  /** Files opened through the system or the menu, including those that arrived before anyone listened. */
  onFiles(listener: (files: DesktopFile[]) => void): () => void
  onCommand(listener: (command: DesktopCommand) => void): () => void
  /** Native save dialog. Resolves to a one-time ticket, not a path; undefined when cancelled. */
  chooseSaveTarget(name: string): Promise<string | undefined>
  writeSaveTarget(ticket: string, data: ArrayBuffer): Promise<void>
  /** System print dialog on exactly this paper. Resolves to false when cancelled. */
  print(job: PrintJob): Promise<boolean>
  /** The menu speaks the language of the app. */
  setLanguage(language: Language): void
}

export function desktopBridge(): DesktopBridge | undefined {
  return (globalThis as { bromsilberDesktop?: DesktopBridge }).bromsilberDesktop
}
