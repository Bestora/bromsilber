import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { printPage } from '../src/browser-print.ts'

/** How the fake browser behaves; each test changes what it needs. */
let browser: { width: number; height: number; decodes: boolean; readable: boolean; emptyFirst: boolean; print: (frame: FakeFrame) => void }
let frames: FakeFrame[]
let revoked: string[]

class FakeFrame {
  style = { cssText: '', width: '', height: '' }
  attributes: Record<string, string> = {}
  srcdoc = ''
  onload: (() => unknown) | null = null
  attached = false
  css = ''
  prints = 0
  /** True while the frame still shows the empty document some browsers start with. */
  blank = false
  events = new EventTarget()

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value
  }

  remove(): void {
    this.attached = false
  }

  get contentWindow() {
    const image = {
      naturalWidth: browser.readable ? browser.width : 0,
      naturalHeight: browser.readable ? browser.height : 0,
      decode: () => (browser.decodes ? Promise.resolve() : Promise.reject(new Error('EncodingError'))),
    }
    const style = Object.defineProperty({}, 'textContent', { set: (css: string) => (this.css = css) })
    return {
      document: { querySelector: (selector: string) => (selector === 'img' ? (this.blank ? null : image) : style) },
      addEventListener: this.events.addEventListener.bind(this.events),
      focus: () => {},
      print: () => {
        this.prints++
        browser.print(this)
      },
    }
  }
}

const opens = (frame: FakeFrame) => {
  frame.events.dispatchEvent(new Event('beforeprint'))
}
const postcard = { widthMm: 100, heightMm: 148 }
const jpeg = new Blob([new Uint8Array(4)], { type: 'image/jpeg' })

beforeEach(() => {
  vi.useFakeTimers()
  browser = { width: 1181, height: 1748, decodes: true, readable: true, emptyFirst: false, print: opens }
  frames = []
  revoked = []
  let urls = 0
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:test/${++urls}`)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url))
  vi.stubGlobal('document', {
    createElement: () => new FakeFrame(),
    body: {
      append: (frame: FakeFrame) => {
        frame.attached = true
        frames.push(frame)
        frame.blank = browser.emptyFirst
        queueMicrotask(() => {
          void frame.onload?.()
          if (!frame.blank) return
          frame.blank = false
          void frame.onload?.()
        })
      },
    },
  })
})

afterEach(async () => {
  await vi.runAllTimersAsync()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('printPage', () => {
  it('prints the picture alone on a page of the paper size', async () => {
    await printPage(jpeg, postcard)
    const [frame] = frames
    expect(frame!.prints).toBe(1)
    expect(frame!.srcdoc).toContain('src="blob:test/1"')
    expect(frame!.css).toContain('@page { size: 100mm 148mm; margin: 0 }')
    expect(frame!.css).toContain('left: 0mm; top: 0mm; width: 100mm; height: 148mm; object-fit: contain')
    // A frame that is not rendered prints blank in some browsers.
    expect(frame!.style.cssText).not.toMatch(/display:\s*none|visibility:\s*hidden/)
  })

  it('centres the printable size of a bordered paper', async () => {
    await printPage(jpeg, { ...postcard, printWidthMm: 95, printHeightMm: 140.6 })
    expect(frames[0]!.css).toContain('left: 2.5mm; top: 3.7mm; width: 95mm; height: 140.6mm')
  })

  it('puts the picture printTopMm below the top edge', async () => {
    await printPage(jpeg, { widthMm: 210, heightMm: 297, printWidthMm: 204, printHeightMm: 274, printTopMm: 3 })
    expect(frames[0]!.css).toContain('left: 3mm; top: 3mm; width: 204mm; height: 274mm')
  })

  it('turns the page for a landscape picture', async () => {
    browser.width = 1748
    browser.height = 1181
    await printPage(jpeg, { ...postcard, printWidthMm: 95, printHeightMm: 140.6 })
    expect(frames[0]!.css).toContain('size: 148mm 100mm')
    expect(frames[0]!.css).toContain('left: 3.7mm; top: 2.5mm; width: 140.6mm; height: 95mm')
    // The frame turns with the page.
    expect(frames[0]!.style).toMatchObject({ width: '148mm', height: '100mm' })
  })

  it('cleans up some time after printing, not at once', async () => {
    browser.print = (frame) => {
      frame.events.dispatchEvent(new Event('beforeprint'))
      frame.events.dispatchEvent(new Event('afterprint'))
    }
    await printPage(jpeg, postcard)
    // Phones render the document after `afterprint`.
    await vi.advanceTimersByTimeAsync(5_000)
    expect(frames[0]!.attached).toBe(true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(frames[0]!.attached).toBe(false)
    expect(revoked).toEqual(['blob:test/1'])
  })

  it('cleans up without `afterprint`, and before the next print', async () => {
    await printPage(jpeg, postcard)
    await printPage(jpeg, postcard)
    expect(frames.map((frame) => frame.attached)).toEqual([false, true])
    await vi.advanceTimersByTimeAsync(11 * 60_000)
    expect(frames[1]!.attached).toBe(false)
    expect(revoked).toEqual(['blob:test/1', 'blob:test/2'])
  })

  it('accepts a dialog that is announced late', async () => {
    browser.print = (frame) => void setTimeout(() => opens(frame), 1_000)
    const printed = printPage(jpeg, postcard)
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(printed).resolves.toBeUndefined()
  })

  it('says what to do when the browser stays silent', async () => {
    browser.print = () => {}
    const printed = expect(printPage(jpeg, postcard)).rejects.toThrow(/blocks printing.*save the file/s)
    await vi.advanceTimersByTimeAsync(4_000)
    await printed
  })

  it('reports a print call that throws and removes the frame', async () => {
    browser.print = () => {
      throw new Error('not allowed')
    }
    await expect(printPage(jpeg, postcard)).rejects.toThrow(/not allowed/)
    expect(frames[0]!.attached).toBe(false)
    expect(revoked).toEqual(['blob:test/1'])
  })

  it('waits for the picture when the browser announces the empty frame first', async () => {
    browser.emptyFirst = true
    await printPage(jpeg, postcard)
    expect(frames[0]!.prints).toBe(1)
  })

  it('prints a picture that is too large for `decode` but loaded', async () => {
    browser.decodes = false
    await printPage(jpeg, postcard)
    expect(frames[0]!.prints).toBe(1)
  })

  it('takes a second click as a new start, not as a failure', async () => {
    const early = [printPage(jpeg, postcard), printPage(jpeg, postcard)]
    await expect(Promise.all(early)).resolves.toBeDefined()
    expect(frames.map((frame) => frame.prints)).toEqual([0, 1])
    expect(revoked).toEqual(['blob:test/1'])
    // The same while the first call waits for its dialog.
    browser.print = () => {}
    const waiting = printPage(jpeg, postcard)
    await vi.advanceTimersByTimeAsync(100)
    browser.print = opens
    await expect(Promise.all([waiting, printPage(jpeg, postcard)])).resolves.toBeDefined()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(frames.at(-1)!.attached).toBe(true)
  })

  it('reports a picture the browser cannot read', async () => {
    browser.decodes = false
    browser.readable = false
    await expect(printPage(jpeg, postcard)).rejects.toThrow(/could not read the picture/)
    expect(frames[0]!.attached).toBe(false)
  })

  it('refuses what it cannot print', async () => {
    await expect(printPage(new Blob([], { type: 'application/pdf' }), postcard)).rejects.toThrow(/Only pictures/)
    await expect(printPage(jpeg, { widthMm: 0, heightMm: 148 })).rejects.toThrow(/millimetres/)
    vi.stubGlobal('document', undefined)
    await expect(printPage(jpeg, postcard)).rejects.toThrow(/worker/)
    expect(frames).toHaveLength(0)
  })
})
