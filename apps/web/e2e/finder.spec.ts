/** Looking for a film without knowing any: two pictures, one question, a film at the end. */
import type { Page } from '@playwright/test'
import { controls, expect, openSample, start, test } from './app.ts'

const finder = (page: Page) => page.getByRole('dialog', { name: 'Find a film' })
const first = (page: Page) => finder(page).getByRole('button', { name: 'The first picture is better' })
const second = (page: Page) => finder(page).getByRole('button', { name: 'The second picture is better' })
const result = (page: Page) => finder(page).getByRole('heading', { name: 'Your film' })

test.beforeEach(async ({ page }) => {
  await start(page)
  await openSample(page)
})

/** Both pictures are there: only then does an answer count. */
async function answer(page: Page, which: 'first' | 'second') {
  const button = which === 'first' ? first(page) : second(page)
  await expect(button).not.toHaveAttribute('aria-disabled', 'true')
  await button.click()
}

test('from the shelf to a film, by comparing pictures only', async ({ page }) => {
  await controls(page).getByRole('button', { name: 'All films' }).click()
  await page.getByRole('dialog', { name: 'Film shelf' }).getByRole('button', { name: 'Find a film' }).click()
  await expect(finder(page)).toBeVisible()
  await expect(finder(page).getByText('Question 1')).toBeVisible()
  // Nobody is told what is being compared.
  await expect(finder(page)).not.toContainText(/Kodak|Fuji|ISO/)
  // A word or two say what sets the pictures apart. Later pairs may look alike here: the stand-in engine cannot tell all films apart, and then nothing is said.
  const words = /brighter|darker|contrast|softer|richer|paler|warmer|cooler|redder|greener/
  await expect(first(page)).toContainText(words)
  await expect(second(page)).toContainText(words)

  let asked = 0
  while (!(await result(page).isVisible())) {
    expect(++asked, 'an end after eight questions').toBeLessThanOrEqual(8)
    await answer(page, asked % 2 ? 'second' : 'first')
    await expect(finder(page).getByText(`Question ${asked + 1}`).or(result(page))).toBeVisible()
  }
  expect(asked).toBeGreaterThanOrEqual(3)

  // Any of the finalists can be looked at, and loaded.
  const finalists = finder(page).getByRole('region', { name: 'The finalists' }).getByRole('button')
  expect(await finalists.count()).toBeGreaterThan(1)
  await expect(finalists.first()).toHaveAttribute('aria-pressed', 'true')
  await finalists.nth(1).click()
  await expect(finalists.nth(1)).toHaveAttribute('aria-pressed', 'true')
  const name = (await finalists.nth(1).getAttribute('aria-label'))!.replace(/^Show | large$/g, '')
  await finder(page).getByRole('button', { name: 'Load it' }).click()
  await expect(finder(page)).toBeHidden()
  await expect(controls(page).getByRole('region', { name: 'In the camera' })).toContainText(name)
})

test('shows the film that was found sharp, also where its picture is larger than those of the questions', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the sample scene is as wide in a question as in the result')
  await page.setViewportSize({ width: 1280, height: 520 })
  await controls(page).getByRole('button', { name: 'Find a film' }).click()
  await expect(first(page)).toBeVisible()
  const width = () => finder(page).locator('.picture').first().evaluate(picture => picture.getBoundingClientRect().width)
  const asked = await width()
  while (!(await result(page).isVisible())) {
    const count = await finder(page).getByText(/^Question/).textContent()
    await answer(page, 'first')
    await expect(finder(page).getByText(count!, { exact: true })).toBeHidden()
  }
  expect(await width()).toBeGreaterThan(1.2 * asked)
  await expect.poll(() => finder(page).locator('.picture canvas').first().evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.getBoundingClientRect().width)).toBeGreaterThanOrEqual(1)
})

test('answers with the keys, takes one back, and starts again in black and white', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has no arrow keys')
  await controls(page).getByRole('button', { name: 'Find a film' }).click()
  await expect(first(page)).not.toHaveAttribute('aria-disabled', 'true')
  await expect(first(page)).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(finder(page).getByText('Question 2')).toBeVisible()
  await expect(first(page)).not.toHaveAttribute('aria-disabled', 'true')
  await finder(page).getByRole('button', { name: 'No difference' }).click()
  await expect(finder(page).getByText('Question 3')).toBeVisible()
  await page.keyboard.press('Backspace')
  await expect(finder(page).getByText('Question 2')).toBeVisible()

  await finder(page).getByText('Black and white', { exact: true }).click()
  await expect(finder(page).getByText('Question 1')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(finder(page)).toBeHidden()
})
