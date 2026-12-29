/** Language, safelight, keyboard and the basics of access. */
import type { Locator, Page } from '@playwright/test'
import { blackAndWhiteTile, controls, expect, goTo, openSample, settled, start, test } from './app.ts'

const settings = async (page: Page) => {
  await page.getByRole('button', { name: /^(Settings|Einstellungen)$/ }).click()
  return page.getByRole('dialog')
}

test('speaks German and keeps speaking it', async ({ page }) => {
  await start(page)
  const dialog = await settings(page)
  await dialog.getByText('Deutsch', { exact: true }).click()
  await expect(dialog).toHaveAccessibleName('Einstellungen')
  await dialog.getByRole('button', { name: 'Fertig' }).click()
  await page.reload()

  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await page.getByRole('button', { name: 'Beispielmotiv ausprobieren' }).click()
  await expect(page).toHaveURL(/#\/darkroom/)
  const stations = page.getByRole('navigation', { name: 'Stationen' }).getByRole('button')
  await expect(stations).toHaveCount(5)
  for (const station of await stations.all()) {
    await station.click()
    await expect(station).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('region', { name: 'Regler' }).getByRole('heading').or(page.getByRole('region', { name: 'Regler' }).getByRole('radio')).first()).toBeVisible()
    // A missing text shows as its key, e.g. "print-station.tone.title".
    expect(await page.locator('body').innerText()).not.toMatch(/\b(shell|roll|film|viewer|develop|print-station|paper-station|graphs|kit|state)\.[a-z]+\.?[a-zA-Z]+\b/)
  }
})

test('safelight turns the room red and dark, and stays', async ({ page }) => {
  await start(page)
  const dialog = await settings(page)
  await dialog.getByText('Safelight', { exact: true }).click()
  await dialog.getByRole('button', { name: 'Done' }).click()
  const dark = async () => {
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'safelight')
    // The build may shorten the colour to #000.
    await expect(page.locator('html')).toHaveCSS('--card', /^#000(000)?$/)
  }
  await dark()
  await page.reload()
  await dark()
})

/** Presses Tab until `target` has the focus: fails when the keyboard cannot get there. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible()
  for (let i = 0; i < 200; i++) {
    if (await target.evaluate(element => element === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`Tab never reaches ${target}`)
}

test('the five stations work with the keyboard alone', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones have no keyboard')
  await start(page)
  const table = page.getByRole('button', { name: 'Try a sample scene' })
  await tabTo(page, table)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/darkroom/)
  await settled(page)

  await page.keyboard.press('1')
  const { tile, name } = await blackAndWhiteTile(page)
  await tabTo(page, tile)
  await page.keyboard.press('Enter')
  await expect(controls(page).getByRole('region', { name: 'In the camera' })).toContainText(name)

  await page.keyboard.press('2')
  await expect(page).toHaveURL(/expose$/)
  const exposure = controls(page).getByRole('slider', { name: 'Exposure compensation' })
  await tabTo(page, exposure)
  await page.keyboard.press('ArrowRight')
  await expect(controls(page).getByRole('textbox', { name: /^Exposure compensation/ })).toHaveValue('+⅓')

  await page.keyboard.press('3')
  await expect(page).toHaveURL(/develop$/)
  await tabTo(page, controls(page).getByRole('slider', { name: 'Push and pull' }))
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()

  await page.keyboard.press('4')
  await expect(page).toHaveURL(/print$/)
  // Black and white film is printed in the darkroom. Tab stops at the chosen radio, the arrows move within the group.
  const way = controls(page).getByRole('group', { name: 'From negative to picture' })
  await expect(way.getByRole('radio', { name: 'Darkroom print' })).toBeChecked()
  await tabTo(page, way.getByRole('radio', { name: 'Darkroom print' }))
  await page.keyboard.press('ArrowLeft')
  await expect(way.getByRole('radio', { name: 'Scan' })).toBeChecked()

  // The arrow keys belong to the radio group, so the digit has to work from there.
  await page.keyboard.press('5')
  await expect(page).toHaveURL(/paper$/)
  await tabTo(page, controls(page).getByRole('button', { name: 'Save PDF' }))
  const coming = page.waitForEvent('download')
  await page.keyboard.press('Enter')
  expect((await coming).suggestedFilename()).toMatch(/\.pdf$/)
})

/** Elements the browser's accessibility tree offers for action without a name. */
async function nameless(page: Page): Promise<string[]> {
  const session = await page.context().newCDPSession(page)
  const { nodes } = await session.send('Accessibility.getFullAXTree')
  const acting = ['application', 'button', 'checkbox', 'combobox', 'link', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'radio', 'searchbox', 'slider', 'spinbutton', 'switch', 'tab', 'textbox']
  const found: string[] = []
  for (const node of nodes) {
    if (node.ignored || !acting.includes(node.role?.value) || String(node.name?.value ?? '').trim()) continue
    const { node: dom } = await session.send('DOM.describeNode', { backendNodeId: node.backendDOMNodeId! })
    found.push(`${node.role?.value}: <${dom.localName} ${dom.attributes?.join(' ')}>`)
  }
  await session.detach()
  return found
}

const duplicateIds = (page: Page) =>
  page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(element => element.id)
    return ids.filter((id, i) => ids.indexOf(id) !== i)
  })

async function audit(page: Page, where: string) {
  expect(await nameless(page), `controls without a name: ${where}`).toEqual([])
  expect(await duplicateIds(page), `ids used twice: ${where}`).toEqual([])
}

test('every control has a name and no id is used twice', async ({ page, isMobile }) => {
  await start(page)
  await audit(page, 'empty roll')
  await openSample(page)
  for (const station of ['Film', 'Expose', 'Develop', 'Print', 'Paper']) {
    await goTo(page, station)
    await expect(controls(page).getByRole('button').or(controls(page).getByRole('radio')).first()).toBeVisible()
    await audit(page, station)
  }
  await goTo(page, 'Print')
  await controls(page).getByRole('group', { name: 'From negative to picture' }).getByText('Darkroom print').click()
  await audit(page, 'darkroom print')
  await goTo(page, 'Film')
  await controls(page).getByRole('button', { name: 'All films' }).click()
  await audit(page, 'film shelf')
  await page.getByRole('dialog', { name: 'Film shelf' }).getByText('Your photo', { exact: true }).click()
  await audit(page, 'film shelf with the photo')
  await page.keyboard.press('Escape')
  await (await settings(page)).waitFor()
  await audit(page, 'settings')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Roll' }).click()
  await audit(page, 'roll')
  // On a phone the roll has no way to the stations but through a picture.
  if (isMobile) await page.getByRole('button', { name: /^Frame \d, / }).first().click()
  await goTo(page, 'Film')
  await controls(page).getByRole('button', { name: 'Make a variation' }).click()
  await expect(page.getByRole('heading', { name: 'Emulsion lab' })).toBeAttached()
  await audit(page, 'emulsion lab')
})

test('the names on top of the film shelf lead from board to board', async ({ page }) => {
  await start(page)
  await openSample(page)
  await goTo(page, 'Film')
  await controls(page).getByRole('button', { name: 'All films' }).click()
  const shelf = page.getByRole('dialog', { name: 'Film shelf' })
  const names = shelf.getByRole('navigation', { name: 'Boards of the shelf' })
  await expect(names.locator('[aria-current]')).toHaveText(/^Classics/)
  for (const name of ['Black and white', 'Slide']) {
    await names.getByRole('button', { name }).click()
    await expect(shelf.getByRole('heading', { name })).toBeInViewport()
    await expect(names.locator('[aria-current]')).toHaveText(new RegExp(`^${name}`))
    // Only the shelf moves: the head of the dialog stays.
    await expect(shelf.getByRole('button', { name: 'Close' })).toBeInViewport()
  }
})

/**
 * Walks through the page with Tab and compares the drawing of each control with and without the focus: outline, shadow,
 * border and fill of the control, its neighbours and its box. A control that looks the same both ways leaves someone
 * without a mouse guessing.
 */
async function invisibleFocus(page: Page): Promise<string[]> {
  await page.evaluate(() => {
    document.querySelectorAll<HTMLElement>('[data-audit]').forEach(element => delete element.dataset.audit)
    ;(document.activeElement as HTMLElement | null)?.blur()
  })
  const found: string[] = []
  let visited = 0
  for (let step = 0; step < 150; step++) {
    await page.keyboard.press('Tab')
    const result = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null
      if (!element || element === document.body) return 'outside'
      if (element.dataset.audit) return 'round'
      element.dataset.audit = 'seen'
      const drawn = () => {
        const near = [element, ...element.querySelectorAll('*'), element.parentElement, element.parentElement?.parentElement, element.previousElementSibling, element.nextElementSibling]
        return near.flatMap(node => !node ? [] : [null, '::before', '::after'].map(part => {
          const style = getComputedStyle(node, part)
          const outline = style.outlineStyle === 'none' ? '' : `${style.outlineWidth} ${style.outlineColor}`
          return [outline, style.boxShadow, style.borderColor, style.borderWidth, style.backgroundColor, style.textDecorationLine, style.opacity, style.clipPath].join()
        })).join(';')
      }
      const focused = drawn()
      element.blur()
      const plain = drawn()
      // Back where it was, so that the next Tab goes on from here.
      element.focus({ focusVisible: true } as FocusOptions)
      const label = element.getAttribute('aria-label') || element.textContent?.trim() || (element as HTMLInputElement).labels?.[0]?.textContent?.trim()
      return focused === plain ? `${element.tagName.toLowerCase()} ${element.getAttribute('type') ?? ''} "${label?.slice(0, 60)}"` : 'visible'
    })
    if (result === 'round') break
    if (result === 'outside') continue
    visited++
    if (result !== 'visible') found.push(result)
  }
  expect(visited, 'Tab moved through the page').toBeGreaterThan(5)
  return found
}

test('the focus can be seen wherever Tab takes it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones have no keyboard')
  test.slow()
  await start(page)
  await openSample(page)
  // Without transitions the styles are final at once.
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important }' })
  for (const station of ['Film', 'Expose', 'Develop', 'Print', 'Paper']) {
    await goTo(page, station)
    await expect(controls(page).getByRole('button').or(controls(page).getByRole('radio')).first()).toBeVisible()
    // Panels fill in as their data arrives.
    await page.waitForTimeout(1500)
    expect(await invisibleFocus(page), `focus not visible: ${station}`).toEqual([])
  }
})
