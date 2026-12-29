/** An own film: from a template in the emulsion lab to the shelf and onto a photo. */
import { changed, controls, expect, loadedFilm, openSample, start, test } from './app.ts'

test('builds a film from a template, saves it and develops the photo on it', async ({ page }) => {
  await start(page)
  const portra = await openSample(page)

  await controls(page).getByRole('button', { name: 'Make a variation' }).click()
  await expect(page).toHaveURL(/#\/lab$/)
  await page.getByRole('button', { name: 'New film' }).click()
  const templates = page.getByRole('dialog', { name: 'Start a new film' })
  await templates.getByRole('button', { name: /^Two-colour film/ }).click()
  await expect(templates).toBeHidden()
  await expect(page.getByRole('list', { name: 'Layers, top to bottom' }).getByRole('button', { name: /layer, \d+ µm thick/ })).toHaveCount(2)

  const name = page.getByRole('textbox', { name: 'Name of the film' })
  // As slowly as a person: the first results of the new film come in meanwhile, and must not take the letters away.
  await name.fill('')
  await name.pressSequentially('Test emulsion 7', { delay: 60 })
  await expect(name).toHaveValue('Test emulsion 7')
  await name.press('Enter')
  await page.getByRole('button', { name: /^Save( film)?$/ }).click()
  await page.getByRole('button', { name: /^(Use on my photo|Use it)$/ }).click()

  await expect(page).toHaveURL(/#\/darkroom\//)
  await changed(page, portra)
  const camera = controls(page).getByRole('region', { name: 'In the camera' })
  await expect(camera.or(loadedFilm(page, 'Test emulsion 7'))).toContainText('Test emulsion 7')

  await page.reload()
  await expect(camera.or(loadedFilm(page, 'Test emulsion 7'))).toContainText('Test emulsion 7')
})
