/**
 * The film simulation itself, on the software rasteriser: slow, and only in the `real` project. What is asked of the
 * pictures is what any photograph on film must satisfy, not exact numbers: those change with the physics.
 */
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { addFiles, controls, expect, openSample, picture, settled, stage, start, test, type Look } from './app.ts'
import { dng, WEDGE_STOPS } from './files.ts'

const FILMS = [
  { name: 'Kodak Portra 400', kind: 'colour negative', monochrome: false, cast: 12 },
  // Slides keep the grey of their published curves, and that of Velvia 50 is cool (docs/PHYSICS.md, section 7): 125, 137, 145 on the scan.
  { name: 'Fuji Velvia 50', kind: 'slide', monochrome: false, cast: 24 },
  { name: 'Ilford HP5 Plus', kind: 'black and white', monochrome: true, cast: 3 },
]

/** The middles of the neutral patches in the upper half of the test chart, then of the colour patches below. */
const WEDGE = WEDGE_STOPS.map((_, i): [number, number] => [(i + 0.5) / WEDGE_STOPS.length, 0.25])
const COLOURS = WEDGE.map(([x]): [number, number] => [x, 0.75])

/** New photos get the film chosen in the settings: cheaper than developing the whole shelf. */
async function startOn(page: Page, film: string) {
  await start(page, 'real')
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('combobox', { name: 'Film loaded for new photos' }).selectOption({ label: film })
  await settings.getByRole('button', { name: 'Done' }).click()
}

async function openChart(page: Page): Promise<Look> {
  await addFiles(page, [dng('chart.dng')])
  await page.getByRole('button', { name: /^Frame 1, chart\.dng/ }).click()
  return settled(page, [...WEDGE, ...COLOURS])
}

const colourCast = (rgb: [number, number, number]) => Math.max(...rgb) - Math.min(...rgb)

test.describe('@real', () => {
  for (const film of FILMS) {
    test(`the sample scene on ${film.kind} film (${film.name})`, async ({ page }) => {
      await startOn(page, film.name)
      const developed = await openSample(page)
      await expect(controls(page).getByRole('region', { name: 'In the camera' })).toContainText(film.name)
      // A street at night: on slide film most of it is black.
      expect(developed.mean, 'not black').toBeGreaterThan(15)
      expect(developed.mean, 'not white').toBeLessThan(220)
      expect(developed.spread, 'not flat').toBeGreaterThan(20)
      await test.info().attach(film.name, { body: await stage(page).screenshot(), contentType: 'image/png' })
    })

    test(`the neutral wedge on ${film.kind} film (${film.name})`, async ({ page }) => {
      await startOn(page, film.name)
      const chart = await openChart(page)
      await test.info().attach(film.name, { body: await stage(page).screenshot(), contentType: 'image/png' })
      const wedge = chart.spots.slice(0, WEDGE.length)
      const table = wedge.map((rgb, i) => `${WEDGE_STOPS[i]} stops: ${rgb.map(Math.round).join(' ')}`).join('; ')
      const brightness = wedge.map(rgb => (rgb[0] + rgb[1] + rgb[2]) / 3)
      for (let i = 1; i < brightness.length; i++) expect(brightness[i]!, `more light, never darker: ${table}`).toBeGreaterThanOrEqual(brightness[i - 1]! - 2)
      expect(brightness.at(-1)! - brightness[0]!, `from shadow to light: ${table}`).toBeGreaterThan(120)
      // Grain is averaged away; a cast that the eye sees at once is what fails here.
      for (const rgb of wedge) expect.soft(colourCast(rgb), `neutral: ${table}`).toBeLessThanOrEqual(film.cast)
      // The last patch of the lower half is grey, the others are coloured.
      const coloured = chart.spots.slice(WEDGE.length, -1)
      if (film.monochrome) for (const rgb of coloured) expect(colourCast(rgb)).toBeLessThanOrEqual(3)
      else expect(Math.max(...coloured.map(colourCast)), 'colour film keeps colour').toBeGreaterThan(60)
    })
  }

  test('the microscope shows crystals', async ({ page }) => {
    await start(page, 'real')
    await openSample(page)
    await picture(page).getByRole('button', { name: /^Zoom, / }).click()
    await page.getByRole('menuitem', { name: 'Single crystals' }).click()
    await expect(stage(page).getByRole('region', { name: 'Microscope' })).toContainText(/[1-9][\d.,]* crystals in view/)
    expect((await settled(page)).spread, 'crystals against the light').toBeGreaterThan(20)
    await test.info().attach('crystals', { body: await stage(page).screenshot(), contentType: 'image/png' })
  })

  test('the exported file shows what the preview shows', async ({ page }) => {
    await start(page, 'real')
    const places = [...WEDGE, ...COLOURS]
    const preview = await openChart(page)
    await page.getByRole('button', { name: 'Export' }).click()
    const coming = page.waitForEvent('download', { timeout: 420_000 })
    await controls(page).getByRole('button', { name: 'Save as JPEG' }).click()
    const jpeg = await readFile(await (await coming).path())

    const file = await page.evaluate(async ({ data, places }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob())
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
      context.drawImage(bitmap, 0, 0)
      const spots = places.map(([x, y]) => {
        const patch = context.getImageData(Math.round(x * bitmap.width) - 4, Math.round(y * bitmap.height) - 4, 9, 9).data
        return [0, 1, 2].map(c => patch.reduce((sum, v, i) => (i % 4 === c ? sum + v : sum), 0) / 81)
      })
      return { width: bitmap.width, height: bitmap.height, spots }
    }, { data: jpeg.toString('base64'), places })

    expect([file.width, file.height]).toEqual([420, 280])
    for (const [i, rgb] of file.spots.entries()) {
      const shown = preview.spots[i]!
      const off = Math.max(...rgb.map((v, c) => Math.abs(v - shown[c]!)))
      expect.soft(off, `place ${i}: file ${rgb.map(Math.round)}, preview ${shown.map(Math.round)}`).toBeLessThanOrEqual(10)
    }
  })
})
