/** The film shelf as a contact sheet: the open photo on every film instead of its box. */
import type { Page } from '@playwright/test'
import { controls, expect, openSample, start, test } from './app.ts'

async function openShelf(page: Page) {
  await controls(page).getByRole('button', { name: 'All films' }).click()
  const shelf = page.getByRole('dialog', { name: 'Film shelf' })
  await expect(shelf).toBeVisible()
  return { shelf, pictureOn: (film: string) => shelf.locator(`[data-film="${film}"] canvas`) }
}

test('shows the photo on the films in sight, remembers it, and loads the one that is tapped', async ({ page }) => {
  await start(page)
  await openSample(page)
  const { shelf, pictureOn } = await openShelf(page)
  await expect(shelf.locator('canvas')).toHaveCount(0)

  await shelf.getByText('Your photo', { exact: true }).click()
  await expect(pictureOn('kodak-portra-400')).toBeVisible()
  await expect(pictureOn('kodak-tri-x-400')).toBeVisible()
  // Nothing is developed far down before somebody looks.
  await expect(pictureOn('fuji-instax-color')).toHaveCount(0)
  await shelf.getByRole('navigation', { name: 'Boards of the shelf' }).getByRole('button', { name: 'Instant' }).click()
  await expect(pictureOn('fuji-instax-color')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(shelf).toBeHidden()
  const again = await openShelf(page)
  await expect(again.pictureOn('kodak-tri-x-400')).toBeVisible()
  await again.shelf.getByRole('button', { name: /^Load Ilford HP5 Plus, ISO/ }).click()
  await expect(again.shelf).toBeHidden()
  await expect(controls(page).getByRole('region', { name: 'In the camera' })).toContainText('Ilford HP5 Plus')

  await openShelf(page)
  await again.shelf.getByText('Boxes', { exact: true }).click()
  await expect(again.shelf.locator('canvas')).toHaveCount(0)
})

test('a search leaves only pictures of films that fit', async ({ page }) => {
  await start(page)
  await openSample(page)
  const { shelf, pictureOn } = await openShelf(page)
  await shelf.getByText('Your photo', { exact: true }).click()
  await shelf.getByRole('searchbox', { name: 'Search films' }).fill('velvia')
  await expect(pictureOn('fuji-velvia-50')).toBeVisible()
  await expect(pictureOn('fuji-velvia-100')).toBeVisible()
  await expect(pictureOn('kodak-portra-400')).toHaveCount(0)
})
