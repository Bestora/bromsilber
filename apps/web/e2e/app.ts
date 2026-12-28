/** What every test shares: the watch over console and network, the way around the app, and a look at the picture. */
import { readFile } from 'node:fs/promises'
import { test as base, expect, type BrowserContext, type Locator, type Page } from '@playwright/test'
import type { TestFile } from './files.ts'

export { expect }

export const test = base.extend<{ problems: string[] }>({
  // Holds for every test: no console errors, no uncaught exceptions, nothing asked from another host.
  problems: [
    async ({ context, baseURL }, use) => {
      const problems: string[] = []
      await watch(context, new URL(baseURL!).host, problems)
      await use(problems)
      expect(problems, 'console errors and requests to other hosts').toEqual([])
    },
    { auto: true },
  ],
})

async function watch(context: BrowserContext, host: string, problems: string[]) {
  const foreign = (url: URL) => ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && url.host !== host
  // Refused as well as noted, so that a test never reaches the internet.
  await context.route(foreign, route => route.abort())
  context.on('request', request => {
    if (foreign(new URL(request.url()))) problems.push(`request to another host: ${request.url()}`)
  })
  context.on('page', page => page.on('websocket', socket => {
    if (foreign(new URL(socket.url()))) problems.push(`socket to another host: ${socket.url()}`)
  }))
  context.on('console', message => {
    if (message.type() === 'error') problems.push(`console: ${message.text()} ${message.location().url}`)
  })
  context.on('weberror', error => problems.push(`uncaught: ${error.error().stack ?? error.error().message}`))
}

/* ---- the way around ---- */

export const controls = (page: Page) => page.getByRole('region', { name: 'Controls' })
export const picture = (page: Page) => page.getByRole('region', { name: 'Picture', exact: true })
export const stage = (page: Page) => page.getByRole('application', { name: /^Picture/ })
/** The bar on a desktop, the dock on a phone: only one of them is there at a time. */
export const goTo = (page: Page, station: string) =>
  page.getByRole('navigation', { name: 'Stations' }).getByRole('button', { name: station, exact: true }).click()
/** The name of the loaded film, shown above the controls of every station but Film. */
export const loadedFilm = (page: Page, name: string) => controls(page).getByRole('button', { name: `${name} is loaded. Choose another film` })

/** Chooses one of a row of segments: the radio itself is covered by its label. */
export async function choose(page: Page, group: string, option: string) {
  const row = controls(page).getByRole('group', { name: group, exact: true })
  await row.getByText(option, { exact: true }).click()
  await expect(row.getByRole('radio', { name: option, exact: true })).toBeChecked()
}

export async function start(page: Page, engine: 'fake' | 'real' = 'fake') {
  await page.goto(engine === 'fake' ? './?fake' : './')
}

export async function openSample(page: Page) {
  await page.getByRole('button', { name: 'Try a sample scene' }).click()
  await expect(page).toHaveURL(/#\/darkroom/)
  return settled(page)
}

/** Waits until the photos on the roll are written to the browser's storage with a change in them. Only then may a test reload the page. */
export async function stored(page: Page, change: RegExp) {
  await expect.poll(() => page.evaluate(() => new Promise<string>((resolve, reject) => {
    const request = indexedDB.open('bromsilber')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const photos = request.result.transaction('photos').objectStore('photos').getAll()
      photos.onerror = () => reject(photos.error)
      photos.onsuccess = () => {
        request.result.close()
        resolve(JSON.stringify(photos.result))
      }
    }
  })), { message: 'the change is not in storage' }).toMatch(change)
}

/** Black and white films that may be among the suggestions: which one is there changes with the library. */
const BLACK_AND_WHITE = /^Load ((?:Agfapan|Fomapan|Ilford|Kentmere|Kodak Tri-X|Kodak T-Max|Fujifilm Neopan|Fuji Neopan)[^,]*), ISO/

/** The tile of the suggested black and white film, and its name. */
export async function blackAndWhiteTile(page: Page) {
  const tile = controls(page).getByRole('button', { name: BLACK_AND_WHITE }).first()
  await expect(tile).toBeVisible()
  const label = (await tile.getAttribute('aria-label')) ?? ''
  return { tile, name: BLACK_AND_WHITE.exec(label)![1]! }
}

/** Types a number into the field of a slider and confirms it. */
export async function enter(field: Locator, value: string) {
  await field.focus()
  // On focus the field rewrites itself as a plain number and selects it one frame later: typing before that would be lost.
  await field.evaluate(() => new Promise(requestAnimationFrame))
  await field.fill(value)
  await field.press('Enter')
}

/** Picks files through the button, as a person does. */
export async function addFiles(page: Page, files: TestFile[]) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Add photos' }).click()
  await (await chooser).setFiles(files)
}

/** Presses a button of the controls and reads the file the browser is handed. */
export async function download(page: Page, button: string) {
  const coming = page.waitForEvent('download')
  await controls(page).getByRole('button', { name: button }).click()
  const file = await coming
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
}

/** Loads a film from the shelf of the Film station. */
export async function loadFilm(page: Page, name: string) {
  await goTo(page, 'Film')
  await controls(page).getByRole('button', { name: 'All films' }).click()
  const shelf = page.getByRole('dialog', { name: 'Film shelf' })
  await shelf.getByRole('searchbox', { name: 'Search films' }).fill(name)
  await shelf.getByRole('button', { name: new RegExp(`^Load ${name}, ISO`) }).click()
  await expect(shelf).toBeHidden()
}

/* ---- the picture ---- */

export interface Look {
  /** Mean of red, green and blue over the whole picture, 0..255. */
  mean: number
  /** Standard deviation of the brightness. */
  spread: number
  /** Changes when any pixel does. */
  print: number
  /** Mean colour around the asked places. */
  spots: [number, number, number][]
}

/** Reads the canvas of the picture. `spots` are places as shares of the picture's width and height. */
export function look(page: Page, spots: [x: number, y: number][] = []): Promise<Look> {
  return stage(page).locator('canvas').evaluate((canvas: HTMLCanvasElement, spots) => {
    const { width, height } = canvas
    const data = width && height ? canvas.getContext('2d')!.getImageData(0, 0, width, height).data : new Uint8ClampedArray()
    let sum = 0, squares = 0, count = 0, print = 0
    let left = width, top = height, right = 0, bottom = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 255) continue
      const x = (i / 4) % width, y = Math.floor(i / 4 / width)
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
      const grey = (data[i]! + data[i + 1]! + data[i + 2]!) / 3
      sum += grey
      squares += grey * grey
      count++
      print = (Math.imul(print, 31) + (data[i]! << 16) + (data[i + 1]! << 8) + data[i + 2]!) | 0
    }
    const colour = ([fx, fy]: [number, number]): [number, number, number] => {
      const cx = Math.round(left + fx * (right - left)), cy = Math.round(top + fy * (bottom - top))
      const total: [number, number, number] = [0, 0, 0]
      // A patch of 17 × 17 px averages the grain away.
      for (let y = cy - 8; y <= cy + 8; y++) for (let x = cx - 8; x <= cx + 8; x++) for (let c = 0; c < 3; c++) total[c]! += data[(y * width + x) * 4 + c]! / 289
      return total
    }
    const mean = count ? sum / count : 0
    return { mean, spread: count ? Math.sqrt(Math.max(0, squares / count - mean * mean)) : 0, print, spots: count ? spots.map(colour) : [] }
  }, spots)
}

/** Waits until there is a picture and it has stopped changing. */
export async function settled(page: Page, spots: [number, number][] = []): Promise<Look> {
  // The simulation draws in passes, seconds apart on the software rasteriser.
  const real = test.info().project.name === 'real'
  let before: Look | undefined
  await expect(async () => {
    const waiting = picture(page).getByRole('progressbar').or(picture(page).locator('.working'))
    expect(await waiting.count(), 'the engine is still at work').toBe(0)
    const now = await look(page, spots)
    const same = before !== undefined && before.print === now.print && now.mean > 0
    before = now
    expect(same, 'the picture is still changing').toBe(true)
  }).toPass({ intervals: [real ? 5000 : 700], timeout: real ? 420_000 : 60_000 })
  return before!
}

/** After a change: waits for another picture than `from`, then until it stands. */
export async function changed(page: Page, from: Look, spots: [number, number][] = []): Promise<Look> {
  await expect.poll(async () => (await look(page)).print, { message: 'the picture did not change' }).not.toBe(from.print)
  return settled(page, spots)
}
