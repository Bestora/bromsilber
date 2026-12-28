/** What people do most: their own JPEG, a film, a picture for Instagram or as a file, also without a network and in German. */
import type { Page } from '@playwright/test'
import { addFiles, changed, choose, controls, download, enter, expect, goTo, openSample, settled, stage, start, test } from './app.ts'
import { jpeg, jpegSize, tiffTags } from './files.ts'

async function openJpeg(page: Page) {
  await start(page)
  await addFiles(page, [await jpeg(page, 'holiday.jpg')])
  await page.getByRole('button', { name: /^Frame 1, holiday\.jpg/ }).click()
  await expect(stage(page)).toBeVisible()
  return settled(page)
}

/** The Paper station, set to one of its three ways out. */
async function output(page: Page, way: 'Instagram' | 'Save file') {
  await goTo(page, 'Paper')
  await choose(page, 'Output', way)
}

test('opens a JPEG, loads a film and shows the picture on it', async ({ page }) => {
  const opened = await openJpeg(page)
  expect(opened.spread).toBeGreaterThan(20)

  await goTo(page, 'Film')
  await controls(page).getByRole('button', { name: /^Load Fomapan 400 Action/ }).click()
  const black = await changed(page, opened, [[0.5, 0.1]])
  const sky = black.spots[0]!
  expect(Math.max(...sky) - Math.min(...sky), 'the blue sky is grey on black and white film').toBeLessThan(3)
})

test('the light sources of a JPEG are estimated, can be set and are kept', async ({ page }) => {
  await openJpeg(page)
  await goTo(page, 'Expose')
  const lamps = controls(page).getByRole('textbox', { name: /^Brighter than white/ })
  await expect(lamps).toHaveValue(/^4(\.0)?$/)

  await enter(lamps, '6')
  await expect(lamps).toHaveValue(/^6(\.0)?$/)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()
  // The thumbnail is written last: once it is there, the recipe is too.
  await page.waitForTimeout(1500)
  await page.reload()
  await expect(controls(page).getByRole('textbox', { name: /^Brighter than white/ })).toHaveValue(/^6(\.0)?$/)
})

test('a scene with measured light has no light sources to set', async ({ page }) => {
  await start(page)
  await openSample(page)
  await goTo(page, 'Expose')
  await expect(controls(page).getByRole('textbox', { name: /^Exposure compensation/ })).toBeVisible()
  await expect(controls(page).getByRole('textbox', { name: /^Brighter than white/ })).toHaveCount(0)
})

/** The finished picture for Instagram in the picture area. */
const shared = (page: Page, size: string) => page.getByRole('img', { name: `Picture for Instagram, ${size} pixels` })

async function savePicture(page: Page) {
  // The message about the file saved before lies over the button on a phone.
  const dismiss = page.getByRole('button', { name: 'Dismiss message' })
  while (await dismiss.count()) await dismiss.first().click()
  return download(page, 'Save picture')
}

test('Instagram: every format and look is saved in its size', async ({ page }) => {
  test.slow()
  await openJpeg(page)
  await output(page, 'Instagram')

  const saved = new Set<string>()
  for (const [format, height] of [['Story', 1920], ['Post', 1350], ['Square', 1080]] as const) {
    await choose(page, 'Format', format)
    await expect(shared(page, `1080 × ${height}`)).toBeVisible()
    const file = await savePicture(page)
    expect(file.name).toBe(`holiday Kodak Portra 400 ${format.toLowerCase()}.jpg`)
    expect(jpegSize(file.bytes)).toEqual([1080, height])
    saved.add(file.bytes.toString('base64'))
  }
  for (const look of ['Light table', 'Print', 'Photo only']) {
    await choose(page, 'Look', look)
    const file = await savePicture(page)
    expect(jpegSize(file.bytes), look).toEqual([1080, 1080])
    saved.add(file.bytes.toString('base64'))
  }
  expect(saved.size, 'every choice gives another picture').toBe(6)
})

test('Instagram: the crop moves, and title, look and watermark survive a reload', async ({ page }) => {
  await openJpeg(page)
  await output(page, 'Instagram')
  const picture = shared(page, '1080 × 1920')
  await expect(picture).toBeVisible()
  const address = () => picture.getAttribute('src')
  const another = async (act: () => Promise<unknown>) => {
    const before = await address()
    await act()
    await expect.poll(address).not.toBe(before)
  }

  // A wide photo in a tall story loses its sides: the slider says which.
  await another(() => controls(page).getByRole('slider', { name: 'Crop' }).press('End'))
  await expect(controls(page).getByRole('textbox', { name: /^Crop/ })).toHaveValue('+100')
  const title = controls(page).getByRole('textbox', { name: 'Title' })
  await another(() => title.fill('Summer in Hanover'))
  const watermark = controls(page).getByRole('switch', { name: 'Watermark' })
  await expect(watermark).toBeChecked()
  await another(() => watermark.click())
  await expect(watermark).not.toBeChecked()
  await choose(page, 'Format', 'Post')
  await page.waitForTimeout(1500)

  await page.reload()
  await output(page, 'Instagram')
  await expect(title).toHaveValue('Summer in Hanover')
  await expect(watermark).not.toBeChecked()
  await expect(controls(page).getByRole('textbox', { name: /^Crop/ })).toHaveValue('+100')
  await expect(shared(page, '1080 × 1350')).toBeVisible()
})

test('exports a TIFF with 16 bits in the size of the photo', async ({ page }) => {
  await openJpeg(page)
  await output(page, 'Save file')
  await choose(page, 'Format', 'TIFF')
  await choose(page, 'Bits per channel', '16 bit')
  const file = await download(page, 'Save as TIFF')
  expect(file.name).toBe('holiday Kodak Portra 400.tif')
  const tags = tiffTags(file.bytes)
  expect([tags.get(256), tags.get(257), tags.get(258), tags.get(277)]).toEqual([1200, 800, 16, 3])
})

test('starts and develops without a network after the first visit', async ({ page, context }) => {
  await start(page)
  // Active means installed: every file of the app is in the cache.
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)
  const again = await page.reload()
  expect(again!.fromServiceWorker(), 'answered by the offline copy').toBe(true)
  expect((await openSample(page)).spread).toBeGreaterThan(20)
})

test.describe('on a German phone or computer', () => {
  test.use({ locale: 'de-DE' })

  test('speaks German from the first visit', async ({ page }) => {
    await start(page)
    await expect(page.locator('html')).toHaveAttribute('lang', 'de')
    await page.getByRole('button', { name: 'Beispielmotiv ausprobieren' }).click()
    await page.getByRole('navigation', { name: 'Stationen' }).getByRole('button').last().click()
    const panel = page.getByRole('region', { name: 'Regler' })
    await panel.getByRole('group', { name: 'Ausgabe', exact: true }).getByText('Instagram', { exact: true }).click()
    await expect(panel.getByRole('button', { name: 'Bild speichern' })).toBeEnabled()
    await expect(page.getByRole('img', { name: /^Bild für Instagram, 1080 × 1920/ })).toBeVisible()
  })
})
