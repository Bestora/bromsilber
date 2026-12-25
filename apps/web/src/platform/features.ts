// What this device can do. Ask before offering something.
import { desktopBridge } from './desktop.ts'

export type System = 'android' | 'ios' | 'windows' | 'mac' | 'linux' | 'other'

export function systemOf(userAgent: string, maxTouchPoints = 0): System {
  // iPads call themselves Macs; touch points give them away.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ios'
  if (/Android/.test(userAgent)) return 'android'
  if (/Windows/.test(userAgent)) return 'windows'
  if (/Macintosh/.test(userAgent)) return 'mac'
  if (/Linux|CrOS/.test(userAgent)) return 'linux'
  return 'other'
}

export interface Features {
  system: System
  /** Runs inside the Electron shell. */
  desktopShell: boolean
  /** Runs as an installed app (or in the desktop shell), not in a browser tab. */
  installed: boolean
  webgpu: boolean
  serviceWorker: boolean
  /** Choose where a file goes (File System Access API). */
  savePicker: boolean
  /** Hand files to other apps through the share sheet. */
  shareFiles: boolean
  wakeLock: boolean
  persistentStorage: boolean
}

export function installedDisplay(): boolean {
  return (globalThis.navigator as { standalone?: boolean } | undefined)?.standalone === true
    || globalThis.matchMedia?.('(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: fullscreen)').matches === true
}

export function features(): Features {
  const nav = globalThis.navigator
  const desktopShell = Boolean(desktopBridge())
  return {
    system: systemOf(nav?.userAgent ?? '', nav?.maxTouchPoints),
    desktopShell,
    installed: desktopShell || installedDisplay(),
    webgpu: Boolean(nav && 'gpu' in nav && nav.gpu),
    serviceWorker: Boolean(nav && 'serviceWorker' in nav),
    savePicker: 'showSaveFilePicker' in globalThis,
    shareFiles: typeof nav?.canShare === 'function' && canShareSample(nav),
    wakeLock: Boolean(nav && 'wakeLock' in nav),
    persistentStorage: typeof nav?.storage?.persist === 'function',
  }
}

function canShareSample(nav: Navigator): boolean {
  try {
    return nav.canShare({ files: [new File([], 'a.jpg', { type: 'image/jpeg' })] })
  } catch {
    return false
  }
}
