// Printing straight from the browser: a hidden iframe holds nothing but the picture, sized in millimetres, and a
// `@page` rule that asks for exactly that paper. The print dialog still has the last word: Safari before 18.2
// ignores the page size, and mobile print services choose the paper themselves (see guides.ts).

import { printOrigin, type PaperSize } from './printers.ts'

export type PrintMedium = PaperSize

const LOAD_TIMEOUT_MS = 15_000
/** `print()` announces a dialog with `beforeprint`; silence for this long means there probably is none. */
const DIALOG_TIMEOUT_MS = 4_000
/** Phones report `afterprint` early and render the document later, so the frame has to outlive the event. */
const KEEP_AFTER_PRINT_MS = 60_000
/** Some browsers never report `afterprint`. */
const KEEP_AT_MOST_MS = 10 * 60_000

const BLOCKED = 'If no print dialog appeared, this browser blocks printing (common inside other apps). '
  + 'Open the page in Chrome or Safari, or save the file and print it from your gallery or printer app.'

let replacePrevious: (() => void) | undefined

/**
 * Opens the print dialog for one picture. Resolves once the browser reports the dialog, or when a newer call
 * takes over.
 */
export async function printPage(blob: Blob, medium: PrintMedium): Promise<void> {
  if (typeof document === 'undefined') throw new Error('Printing needs a browser window; it does not work in a worker or on the command line.')
  if (!blob.type.startsWith('image/')) throw new Error(`Only pictures can be printed this way, not "${blob.type || 'unknown'}". Save the file and open it instead.`)
  const sizes = [medium.widthMm, medium.heightMm, medium.printWidthMm ?? medium.widthMm, medium.printHeightMm ?? medium.heightMm]
  if (!sizes.every((mm) => Number.isFinite(mm) && mm > 0)) throw new Error('The paper size must be given in positive millimetres.')

  replacePrevious?.()
  const url = URL.createObjectURL(blob)
  const frame = document.createElement('iframe')
  let timer: ReturnType<typeof setTimeout> | undefined
  let gone = false
  let replaced = false
  const dispose = () => {
    if (gone) return
    gone = true
    clearTimeout(timer)
    frame.remove()
    URL.revokeObjectURL(url)
    if (replacePrevious === replace) replacePrevious = undefined
  }
  const disposeIn = (ms: number) => {
    clearTimeout(timer)
    timer = setTimeout(dispose, ms)
  }
  // A second click starts over. The newer call reports what happens, so the older one must not fail.
  let replace!: () => void
  const superseded = new Promise<void>((resolve) => {
    replace = () => {
      replaced = true
      dispose()
      resolve()
    }
  })
  replacePrevious = replace

  const print = async () => {
    let view: Window
    try {
      view = await load(frame, url, medium)
    } catch (error) {
      dispose()
      throw error
    }
    if (replaced) return

    disposeIn(KEEP_AT_MOST_MS)
    await new Promise<void>((resolve, reject) => {
      let waiting: ReturnType<typeof setTimeout> | undefined
      const opened = () => {
        clearTimeout(waiting)
        resolve()
      }
      view.addEventListener('beforeprint', opened)
      view.addEventListener('afterprint', () => {
        if (!gone) disposeIn(KEEP_AFTER_PRINT_MS)
        opened()
      })
      try {
        view.focus()
        // Desktop browsers block here while the dialog is open and have fired `beforeprint` before that.
        view.print()
      } catch (error) {
        dispose()
        reject(new Error(`Printing failed: ${error instanceof Error ? error.message : String(error)}. ${BLOCKED}`))
        return
      }
      // The frame stays on a timeout: a slow dialog may still be reading it.
      waiting = setTimeout(() => reject(new Error(BLOCKED)), DIALOG_TIMEOUT_MS)
    })
  }
  await Promise.race([superseded, print()])
}

/** Puts the frame into the page and returns its window once the picture is decoded and laid out. */
function load(frame: HTMLIFrameElement, url: string, medium: PrintMedium): Promise<Window> {
  frame.setAttribute('aria-hidden', 'true')
  frame.setAttribute('tabindex', '-1')
  // Invisible but rendered and inside the viewport: browsers print blank pages for `display: none` frames.
  frame.style.cssText = `position:fixed;left:0;top:0;width:${medium.widthMm}mm;height:${medium.heightMm}mm;border:0;opacity:0;pointer-events:none;z-index:-1`
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>bromsilber print</title><style></style></head><body><img alt="" src="${url}"></body></html>`

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('The picture did not load for printing.')), LOAD_TIMEOUT_MS)
    frame.onload = async () => {
      const win = frame.contentWindow
      const image = win?.document.querySelector('img')
      // Some browsers announce the still empty frame first.
      if (!win || !image) return
      try {
        // `decode` also gives up on very large pictures that would print fine, so ask the element as well.
        await image.decode().catch((error: unknown) => {
          if (!image.naturalWidth) throw error
        })
        // The rules depend on the picture: a landscape photo turns the page.
        const page = pageStyle(medium, image.naturalWidth, image.naturalHeight)
        win.document.querySelector('style')!.textContent = page.css
        frame.style.width = page.width
        frame.style.height = page.height
        resolve(win)
      } catch {
        reject(new Error('The browser could not read the picture for printing. Save the file and print it from another app.'))
      }
      // Only now: a background tab can leave the decoding pending for good.
      clearTimeout(timeout)
    }
    document.body.append(frame)
  })
}

function pageStyle(medium: PrintMedium, imageWidth: number, imageHeight: number): { css: string; width: string; height: string } {
  let { widthMm: width, heightMm: height, printWidthMm: printWidth = width, printHeightMm: printHeight = height } = medium
  let { xMm: x, yMm: y } = printOrigin(medium)
  const turn = imageWidth !== imageHeight && width !== height && (imageWidth > imageHeight) !== (width > height)
  if (turn) [width, height, printWidth, printHeight, x, y] = [height, width, printHeight, printWidth, y, x]
  const mm = (value: number) => `${Math.round(value * 1000) / 1000}mm`
  const css = [
    `@page { size: ${mm(width)} ${mm(height)}; margin: 0 }`,
    `html, body { margin: 0; padding: 0; width: ${mm(width)}; height: ${mm(height)}; overflow: hidden }`,
    // `contain`: a picture with another aspect ratio gets a white edge instead of being stretched.
    `img { position: absolute; left: ${mm(x)}; top: ${mm(y)}; `
      + `width: ${mm(printWidth)}; height: ${mm(printHeight)}; object-fit: contain; -webkit-print-color-adjust: exact; print-color-adjust: exact }`,
  ].join('\n')
  return { css, width: mm(width), height: mm(height) }
}
