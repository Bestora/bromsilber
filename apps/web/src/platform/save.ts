// Getting a finished file off the app: native dialog (desktop shell), file picker, share sheet or download.
//
// Picker and share sheet only open right after a click or tap, and developing takes longer than that permission
// lasts. So ask for the destination first:
//
//   const target = await prepareSave('frame-12.jpg', 'image/jpeg')   // in the click handler
//   if (!target) return                                              // cancelled
//   await target.write(await engine.develop(…))

import { desktopBridge } from './desktop.ts'
import { systemOf } from './features.ts'

export type SaveResult = 'saved' | 'shared' | 'downloaded' | 'cancelled'

export interface SaveTarget {
  kind: 'desktop' | 'picker' | 'share' | 'download'
  write(blob: Blob): Promise<SaveResult>
}

const errorName = (error: unknown) => (error as { name?: string } | undefined)?.name
/** The browser no longer counts the last click as permission. */
const needsGesture = (error: unknown) => errorName(error) === 'NotAllowedError' || errorName(error) === 'SecurityError'

/** Characters no file system takes are replaced; the ending survives. */
export function safeFileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+/, '').trim()
  return clean || 'bromsilber'
}

interface PickerHandle {
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>
}
type Picker = (options: { suggestedName: string; types?: { accept: Record<string, string[]> }[] }) => Promise<PickerHandle>

export function download(blob: Blob, name: string): SaveResult {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = safeFileName(name)
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  // Safari and Android read the address after the click has returned.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return 'downloaded'
}

export function canShareFile(name: string, type: string): boolean {
  try {
    return Boolean(navigator.canShare?.({ files: [new File([], safeFileName(name), { type })] }))
  } catch {
    return false
  }
}

/** Offers the file to other apps (printer apps, Photos, messengers). Call directly from a click or tap. */
export async function shareFile(blob: Blob, name: string): Promise<'shared' | 'cancelled' | 'unsupported'> {
  const file = new File([blob], safeFileName(name), { type: blob.type })
  if (!navigator.canShare?.({ files: [file] })) return 'unsupported'
  try {
    await navigator.share({ files: [file] })
    return 'shared'
  } catch (error) {
    if (errorName(error) === 'AbortError') return 'cancelled'
    if (needsGesture(error)) return 'unsupported'
    throw error
  }
}

const downloadTarget = (name: string): SaveTarget => ({ kind: 'download', write: async blob => download(blob, name) })

export async function prepareSave(name: string, mimeType: string): Promise<SaveTarget | undefined> {
  const fileName = safeFileName(name)

  const desktop = desktopBridge()
  if (desktop) {
    const ticket = await desktop.chooseSaveTarget(fileName)
    if (!ticket) return undefined
    return { kind: 'desktop', write: async blob => (await desktop.writeSaveTarget(ticket, await blob.arrayBuffer()), 'saved') }
  }

  // iPhone and iPad: only the share sheet reaches Photos and Files.
  if (systemOf(navigator.userAgent, navigator.maxTouchPoints) === 'ios' && canShareFile(fileName, mimeType)) {
    return {
      kind: 'share',
      write: async blob => {
        const result = await shareFile(blob, fileName)
        return result === 'unsupported' ? download(blob, fileName) : result
      },
    }
  }

  const picker = (globalThis as { showSaveFilePicker?: Picker }).showSaveFilePicker
  if (picker) {
    const dot = fileName.lastIndexOf('.')
    try {
      const handle = await picker({
        suggestedName: fileName,
        types: mimeType && dot > 0 ? [{ accept: { [mimeType]: [fileName.slice(dot)] } }] : undefined,
      })
      return {
        kind: 'picker',
        write: async blob => {
          const stream = await handle.createWritable()
          try {
            await stream.write(blob)
            await stream.close()
          } catch (error) {
            await stream.abort().catch(() => {})
            throw error
          }
          return 'saved'
        },
      }
    } catch (error) {
      if (errorName(error) === 'AbortError') return undefined
      // Not allowed here (no click, embedded page, a type the picker rejects): download instead.
      if (!needsGesture(error) && errorName(error) !== 'TypeError') throw error
    }
  }
  return downloadTarget(fileName)
}

/** For files that exist already: choose and write in one go. */
export async function saveFile(blob: Blob, name: string): Promise<SaveResult> {
  const target = await prepareSave(name, blob.type)
  return target ? target.write(blob) : 'cancelled'
}
