/** Working on one picture: film, exposure, development, print and the look at the grain. */
import { blackAndWhiteTile, changed, choose, controls, enter, expect, goTo, loadedFilm, loadFilm, openSample, picture, settled, stage, start, test } from './app.ts'

test.beforeEach(async ({ page }) => {
  await start(page)
  await openSample(page)
})

test('another film changes the picture', async ({ page }) => {
  // A wall in the light of the street lamps of the night scene.
  const wall: [number, number][] = [[0.8, 0.4]]
  const portra = await settled(page, wall)
  const [red, , blue] = portra.spots[0]!
  expect(red! - blue!, 'lamp light is warm on colour film').toBeGreaterThan(30)

  const { tile, name } = await blackAndWhiteTile(page)
  await tile.click()
  const silver = await changed(page, portra, wall)
  await goTo(page, 'Expose')
  await expect(loadedFilm(page, name)).toBeVisible()
  const grey = silver.spots[0]!
  expect(Math.max(...grey) - Math.min(...grey), 'black and white film has no colour').toBeLessThan(3)

  await loadFilm(page, 'Fuji Velvia 50')
  await changed(page, silver)
  await expect(controls(page).getByRole('region', { name: 'In the camera' })).toContainText('Fuji Velvia 50')
})

test('exposure changes the picture, with undo and redo', async ({ page }) => {
  await goTo(page, 'Expose')
  const metered = await settled(page)
  const exposure = controls(page).getByRole('textbox', { name: /^Exposure compensation/ })
  const undo = page.getByRole('button', { name: 'Undo' })
  const redo = page.getByRole('button', { name: 'Redo' })
  await expect(exposure).toHaveValue('0')
  await expect(undo).toBeDisabled()

  await enter(exposure, '3')
  await expect(exposure).toHaveValue('+3')
  const over = await changed(page, metered)
  expect(over.mean).toBeGreaterThan(metered.mean + 5)

  await undo.click()
  await expect(exposure).toHaveValue('0')
  expect((await changed(page, over)).print).toBe(metered.print)

  await redo.click()
  await expect(exposure).toHaveValue('+3')
  await expect(redo).toBeDisabled()
})

test('pushing develops longer and hardens the picture', async ({ page }) => {
  await goTo(page, 'Develop')
  const normal = await settled(page)
  const process = controls(page).getByRole('region', { name: 'Process' })
  const time = await process.getByRole('status').innerText()

  const push = process.getByRole('slider', { name: 'Push and pull' })
  await push.press('ArrowRight')
  await push.press('ArrowRight')
  await expect(process.getByRole('status')).not.toHaveText(time)
  const pushed = await changed(page, normal)
  expect(pushed.spread).toBeGreaterThan(normal.spread)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()
})

test('scan, darkroom print and the film itself', async ({ page }) => {
  await goTo(page, 'Print')
  const scan = await settled(page)
  await expect(controls(page).getByRole('combobox', { name: 'Scanner' })).toBeVisible()

  await choose(page, 'From negative to picture', 'Darkroom print')
  await expect(controls(page).getByRole('group', { name: 'Enlarger timer' })).toContainText('16.0 s')
  const print = await changed(page, scan)

  await choose(page, 'From negative to picture', 'The film')
  await expect(controls(page).getByRole('group', { name: 'Enlarger timer' })).toHaveCount(0)
  await choose(page, 'From negative to picture', 'Scan')
  await expect(controls(page).getByRole('combobox', { name: 'Scanner' })).toBeVisible()
  expect(print.print).not.toBe(scan.print)
})

test('a test strip sets the printing time', async ({ page }) => {
  await goTo(page, 'Print')
  await choose(page, 'From negative to picture', 'Darkroom print')
  const timer = controls(page).getByRole('group', { name: 'Enlarger timer' })
  await controls(page).getByRole('button', { name: 'Make a test strip' }).click()

  const strip = page.getByRole('dialog', { name: 'Test strip' })
  await expect(strip.getByRole('button', { name: '16 s, the current setting. Keep it.' })).toBeEnabled()
  await strip.getByRole('button', { name: 'Use 20.2 s' }).click()
  await expect(strip).toBeHidden()
  await expect(timer).toContainText('20.2 s')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(timer).toContainText('16.0 s')
})

test('a place can be dodged, moved and taken away again', async ({ page }) => {
  await goTo(page, 'Print')
  await choose(page, 'From negative to picture', 'Darkroom print')
  const list = controls(page).getByRole('region', { name: 'Dodge and burn' })
  await list.getByRole('button', { name: 'Dodge', exact: true }).click()
  await expect(list.getByRole('button', { name: /^Dodge 1/ })).toBeVisible()

  const area = picture(page).getByRole('button', { name: /^Dodge 1, −½ stops/ })
  const before = (await area.boundingBox())!
  await area.press('ArrowRight')
  await expect.poll(async () => (await area.boundingBox())!.x).toBeGreaterThan(before.x)

  await list.getByRole('button', { name: 'Remove Dodge 1' }).click()
  await expect(area).toHaveCount(0)
})

test('zooming in ends at single crystals', async ({ page }) => {
  await picture(page).getByRole('button', { name: /^Zoom, / }).click()
  await page.getByRole('menuitem', { name: 'Single crystals' }).click()

  const microscope = stage(page).getByRole('region', { name: 'Microscope' })
  await expect(microscope).toContainText(/[1-9]\d* crystals in view, median \d\.\d+ µm/)
  await expect(picture(page).getByRole('img', { name: /µm on the film/ })).toBeVisible()
  expect((await settled(page)).spread, 'crystals against the light').toBeGreaterThan(20)

  await stage(page).press('0')
  await expect(microscope).toHaveCount(0)
})
