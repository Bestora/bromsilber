/** Getting the picture out: as a file, and on paper through the printer. The bytes are checked, not only the buttons. */
import { readFile } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { controls, expect, openSample, start, test } from './app.ts'

test.beforeEach(async ({ page }) => {
  await start(page)
  await openSample(page)
  await page.getByRole('button', { name: 'Export' }).click()
  await expect(page).toHaveURL(/#\/darkroom\/paper$/)
})

async function download(page: Page, button: string) {
  const coming = page.waitForEvent('download')
  await controls(page).getByRole('button', { name: button }).click()
  const file = await coming
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
}

/** Width and height from the frame header of a JPEG. */
function jpegSize(bytes: Buffer): [number, number] {
  for (let at = 2; at < bytes.length - 9; at += 2 + bytes.readUInt16BE(at + 2)) {
    if (bytes[at] === 0xff && [0xc0, 0xc1, 0xc2].includes(bytes[at + 1]!)) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)]
  }
  throw new Error('no frame header: not a JPEG')
}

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
  await expect(controls(page).getByText('sample-landscape Kodak Portra 400.jpg')).toBeVisible()

  const full = await download(page, 'Save as JPEG')
  expect(full.name).toBe('sample-landscape Kodak Portra 400.jpg')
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
