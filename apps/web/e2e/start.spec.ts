/** First start, the sample scene, files from disk and what a reload keeps. */
import { addFiles, controls, enter, expect, goTo, openSample, settled, stage, start, test } from './app.ts'
import { dng, png } from './files.ts'

test('first start explains itself and develops the sample scene', async ({ page }) => {
  await start(page)
  await expect(page).toHaveTitle('Roll – bromsilber')
  await expect(page.getByRole('heading', { name: /developed crystal by crystal/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add photos' })).toBeVisible()

  const developed = await openSample(page)
  await expect(page).toHaveURL(/#\/darkroom\/film$/)
  expect(developed.spread).toBeGreaterThan(20)
  await expect(controls(page).getByRole('region', { name: 'In the camera' })).toContainText('Kodak Portra 400')
})

test('imports a PNG and a DNG onto the roll and opens them', async ({ page }) => {
  await start(page)
  await addFiles(page, [png('gradient.png'), dng('chart.dng')])
  const table = page.getByRole('grid', { name: 'Pictures on the light table' })
  await expect(table.getByRole('button', { name: /^Frame \d, chart\.dng/ })).toBeVisible()
  await expect(table.getByRole('button', { name: /^Frame \d, gradient\.png/ })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Light table tools' })).toContainText('2 pictures')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await table.getByRole('button', { name: /gradient\.png/ }).click()
  await expect(stage(page)).toBeVisible()
  expect((await settled(page)).spread).toBeGreaterThan(10)
})

test('a reload keeps the roll, the open frame and its recipe', async ({ page }) => {
  await start(page)
  await addFiles(page, [png('gradient.png'), dng('chart.dng')])
  await page.getByRole('button', { name: /gradient\.png/ }).click()
  await settled(page)
  await goTo(page, 'Expose')
  const exposure = controls(page).getByRole('textbox', { name: /^Exposure compensation/ })
  await enter(exposure, '1')
  await expect(exposure).toHaveValue('+1')
  // The thumbnail is written last: once it is there, the recipe is too.
  await page.waitForTimeout(1500)

  await page.reload()
  await expect(page).toHaveURL(/#\/darkroom\/expose$/)
  await expect(stage(page)).toBeVisible()
  await expect(controls(page).getByRole('textbox', { name: /^Exposure compensation/ })).toHaveValue('+1')
  await page.getByRole('button', { name: 'Roll' }).click()
  await expect(page.getByRole('button', { name: /^Frame \d, / })).toHaveCount(2)
})

// The POST never leaves the service worker, and Playwright cannot play the system's share sheet.
test.skip('share target: covered by apps/web/src/platform/share-target.test.ts', () => {})
