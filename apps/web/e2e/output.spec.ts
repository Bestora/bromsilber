/** Getting the picture out: as a file, and on paper through the printer. The bytes are checked, not only the buttons. */
import { inflateSync } from 'node:zlib'
import { addFiles, controls, download, expect, settled, start, test } from './app.ts'
import { jpeg, jpegSize } from './files.ts'

// A photo of our own: which sample scene the app offers, and how large it is, may change.
test.beforeEach(async ({ page }) => {
  await start(page)
  await addFiles(page, [await jpeg(page, 'holiday.jpg', 1500, 1000)])
  await page.getByRole('button', { name: /^Frame 1, holiday\.jpg/ }).click()
  await settled(page)
  await page.getByRole('button', { name: 'Export' }).click()
  await expect(page).toHaveURL(/#\/darkroom\/paper$/)
})

/** The PDF as text, with its compressed object streams unpacked: that is where the page dictionary lies. */
function pdfText(bytes: Buffer): string {
  const text = bytes.toString('latin1')
  const unpacked = [...text.matchAll(/\bstream\r?\n/g)].map(start => {
    const from = start.index + start[0].length
    try {
      return inflateSync(bytes.subarray(from, text.indexOf('endstream', from))).toString('latin1')
    } catch {
      return ''
    }
  })
  return [text, ...unpacked].join('\n')
}

test('saves the developed picture as a JPEG of the chosen size', async ({ page }) => {
  await expect(controls(page).getByRole('radio', { name: 'Save file' })).toBeChecked()
  await expect(controls(page).getByText('holiday Kodak Portra 400.jpg')).toBeVisible()

  const full = await download(page, 'Save as JPEG')
  expect(full.name).toBe('holiday Kodak Portra 400.jpg')
  expect([...full.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
  expect([...full.bytes.subarray(-2)]).toEqual([0xff, 0xd9])
  expect(jpegSize(full.bytes)).toEqual([1500, 1000])

  // On a phone the message "Saved …" lies over the button until it is gone.
  const dismiss = page.getByRole('button', { name: 'Dismiss message' })
  while (await dismiss.count()) await dismiss.first().click()
  await controls(page).getByRole('combobox', { name: 'Size' }).selectOption({ label: '1080 × 720 px' })
  const small = await download(page, 'Save as JPEG')
  expect(jpegSize(small.bytes)).toEqual([1080, 720])
  expect(small.bytes.length).toBeLessThan(full.bytes.length)
})

test('paper station: a SELPHY sheet as PDF', async ({ page }) => {
  await controls(page).getByRole('group', { name: 'Output' }).getByText('Print', { exact: true }).click()
  await expect(controls(page).getByRole('combobox', { name: 'Printer', exact: true })).toHaveValue(/selphy/i)
  await expect(controls(page).getByRole('combobox', { name: 'Paper in the printer' }).locator('option:checked')).toHaveText('100 × 148 mm, glossy, borderless')
  await expect(page.getByRole('img', { name: /^Preview of the print\. 148 × 100 mm, file 1748 × 1181 px at 300 dpi/ })).toBeVisible()

  const sheet = await download(page, 'Save PDF')
  expect(sheet.name).toMatch(/\.pdf$/)
  const text = pdfText(sheet.bytes)
  expect(text.startsWith('%PDF-1.')).toBe(true)
  expect(sheet.bytes.toString('latin1').trimEnd().endsWith('%%EOF')).toBe(true)
  // The page is the sheet, in points of 1/72 inch: 100 × 148 mm.
  const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/.exec(text)!
  // Upright, as the paper goes into the printer.
  expect(Number(box[1])).toBeCloseTo((100 / 25.4) * 72, 0)
  expect(Number(box[2])).toBeCloseTo((148 / 25.4) * 72, 0)
  expect(sheet.bytes.length).toBeGreaterThan(50_000)
})

// Export leads here. On a desktop the settings are taller than the panel, so the button has to stay at its edge.
test('the button that saves is in sight without scrolling', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has no room to pin it')
  await expect(controls(page).getByRole('button', { name: 'Save as JPEG' })).toBeInViewport({ ratio: 1 })
  await controls(page).getByRole('group', { name: 'Output' }).getByText('Instagram', { exact: true }).click()
  await expect(controls(page).getByRole('button', { name: 'Save picture' })).toBeInViewport({ ratio: 1 })
})

// A short window has the smallest pieces of film, 95.53 px: rounded to whole pixels they end before the window does.
test('the film strip runs to the end of a wide window', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has its strip elsewhere')
  await page.setViewportSize({ width: 1920, height: 480 })
  const film = page.getByRole('list', { name: 'Frames on this roll' })
  await expect.poll(async () => (await film.boundingBox())!.width).toBeGreaterThanOrEqual(1920)
})
