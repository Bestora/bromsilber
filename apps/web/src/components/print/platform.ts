/** What the device can do with a finished file, and which printing guide fits it. */
import type { Os } from '@bromsilber/printing/guides'
import type { OutputImage } from '@bromsilber/engine/types/image'

export function detectOs(agent: string = globalThis.navigator?.userAgent ?? '', touchPoints: number = globalThis.navigator?.maxTouchPoints ?? 0): Os {
  if (/android/i.test(agent)) return 'android'
  if (/iphone|ipad|ipod/i.test(agent)) return 'ios'
  // iPadOS calls itself a Mac.
  if (/mac os|macintosh/i.test(agent)) return touchPoints > 1 ? 'ios' : 'macos'
  if (/windows/i.test(agent)) return 'windows'
  return 'linux'
}

export function canShare(): boolean {
  if (typeof navigator === 'undefined' || !navigator.canShare) return false
  try {
    return navigator.canShare({ files: [new File([], 'a.jpg', { type: 'image/jpeg' })] })
  } catch {
    return false
  }
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  // Safari reads the URL after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** `needs-tap`: the browser only shares straight after a tap, and developing took longer than it remembers. */
export type ShareResult = 'shared' | 'cancelled' | 'needs-tap' | 'failed'

export async function share(blob: Blob, name: string): Promise<ShareResult> {
  try {
    await navigator.share({ files: [new File([blob], name, { type: blob.type })] })
    return 'shared'
  } catch (error) {
    const reason = (error as DOMException | undefined)?.name
    return reason === 'AbortError' ? 'cancelled' : reason === 'NotAllowedError' ? 'needs-tap' : 'failed'
  }
}

export function formatBytes(bytes: number, number: (v: number, digits: number) => string): string {
  if (bytes >= 1e9) return `${number(bytes / 1e9, 1)} GB`
  if (bytes >= 1e6) return `${number(bytes / 1e6, bytes >= 1e7 ? 0 : 1)} MB`
  return `${number(Math.max(1, bytes / 1e3), 0)} kB`
}

/** An 8 bit page from the worker, for a canvas. */
export function screenImage({ width, height, channels, data }: OutputImage): ImageData {
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let i = 0, o = 0; i < data.length; i += channels, o += 4) {
    for (let c = 0; c < 3; c++) rgba[o + c] = data[i + c]!
  }
  return new ImageData(rgba, width, height)
}
