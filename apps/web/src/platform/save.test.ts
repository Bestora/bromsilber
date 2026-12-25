import { afterEach, describe, expect, it, vi } from 'vitest'
import { prepareSave, safeFileName, saveFile } from './save.ts'

afterEach(() => vi.unstubAllGlobals())

const desktopUser = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140', maxTouchPoints: 0 }
const gesture = () => Promise.reject(new DOMException('no click', 'NotAllowedError'))

function fakeDownload() {
  const links: { href: string; download: string }[] = []
  vi.stubGlobal('document', {
    createElement: () => { const link = { href: '', download: '', rel: '', click() {}, remove() {} }; links.push(link); return link },
    body: { append() {} },
  })
  return links
}

describe('saving', () => {
  it('keeps names usable', () => {
    expect(safeFileName('a/b:c?.jpg')).toBe('a-b-c-.jpg')
    expect(safeFileName('..')).toBe('bromsilber')
  })

  it('writes into the file the person picked before developing', async () => {
    const written: string[] = []
    vi.stubGlobal('navigator', desktopUser)
    vi.stubGlobal('showSaveFilePicker', async () => ({
      createWritable: async () => ({ write: async (blob: Blob) => void written.push(await blob.text()), close: async () => {}, abort: async () => {} }),
    }))
    const target = await prepareSave('a.jpg', 'image/jpeg')
    expect(target?.kind).toBe('picker')
    expect(await target!.write(new Blob(['pixels']))).toBe('saved')
    expect(written).toEqual(['pixels'])
  })

  it('does nothing when the picker is closed', async () => {
    vi.stubGlobal('navigator', desktopUser)
    vi.stubGlobal('showSaveFilePicker', () => Promise.reject(new DOMException('closed', 'AbortError')))
    expect(await saveFile(new Blob(['x']), 'a.jpg')).toBe('cancelled')
  })

  it('downloads when the click is too long ago for a picker', async () => {
    const links = fakeDownload()
    vi.stubGlobal('navigator', desktopUser)
    vi.stubGlobal('showSaveFilePicker', gesture)
    expect(await saveFile(new Blob(['x']), 'a.jpg')).toBe('downloaded')
    expect(links[0].download).toBe('a.jpg')
  })

  it('uses the share sheet on the iPhone and downloads if it is refused', async () => {
    const links = fakeDownload()
    const share = vi.fn(gesture)
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone)', maxTouchPoints: 5, canShare: () => true, share })
    const target = await prepareSave('a.jpg', 'image/jpeg')
    expect(target?.kind).toBe('share')
    expect(await target!.write(new Blob(['x'], { type: 'image/jpeg' }))).toBe('downloaded')
    expect(share).toHaveBeenCalledOnce()
    expect(links).toHaveLength(1)
  })

  it('asks the desktop shell for a place and hands it the bytes', async () => {
    const write = vi.fn(async () => {})
    vi.stubGlobal('bromsilberDesktop', { chooseSaveTarget: async () => 'ticket-1', writeSaveTarget: write })
    expect(await saveFile(new Blob(['abc']), '../x.tif')).toBe('saved')
    expect(write).toHaveBeenCalledWith('ticket-1', expect.any(ArrayBuffer))
  })
})
