import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GUIDE_PRINTER_IDS, printGuide, type Os } from '../src/guides.ts'

const folder = new URL('../../../data/printers/', import.meta.url)
const printers = readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => JSON.parse(readFileSync(new URL(name, folder), 'utf8')))
const systems: Os[] = ['android', 'ios', 'windows', 'macos', 'linux']

describe('printGuide', () => {
  it('covers exactly the printers of the database', () => {
    expect([...GUIDE_PRINTER_IDS].sort()).toEqual(printers.map((printer) => printer.id).sort())
    expect(printGuide('no-such-printer', 'ios')).toBeUndefined()
    expect(printGuide('toString', 'ios')).toBeUndefined()
  })

  it('has matching English and German steps for every system', () => {
    for (const { id } of printers) {
      for (const os of systems) {
        const en = printGuide(id, os)!
        const de = printGuide(id, os, 'de')!
        expect(en.steps.length, `${id} ${os}`).toBeGreaterThanOrEqual(4)
        expect(de.steps.length).toBe(en.steps.length)
        for (const [i, step] of en.steps.entries()) expect(de.steps[i], `${id} ${os} step ${i}`).not.toBe(step)
        expect(de.caveat).not.toBe(en.caveat)
      }
    }
  })

  it('agrees with the data on which systems can drive a printer', () => {
    for (const printer of printers) {
      for (const os of systems) {
        const impossible = /^(Not supported|No documented)/.test(printer.howToPrint[os])
        expect(printGuide(printer.id, os)!.supported, `${printer.id} ${os}`).toBe(!impossible)
      }
    }
  })

  it('names a paper size from the data', () => {
    for (const printer of printers) {
      const paper = printGuide(printer.id, 'android')!.steps[0]!
      const sizes: string[] = printer.media.map((medium: { widthMm: number; heightMm: number }) => `${medium.widthMm} × ${medium.heightMm}`)
      expect(sizes.some((size) => paper.includes(size)), `${printer.id}: ${paper}`).toBe(true)
    }
  })

  it('does not let the 1S driver on Windows enlarge the picture', () => {
    const steps = printGuide('xiaomi-instant-photo-printer-1s', 'windows')!.steps.join(' ')
    expect(steps).toMatch(/actual size \(100 %\), not "fill"/)
  })

  it('allows a calibration made on the same route for the SELPHY', () => {
    expect(printGuide('canon-selphy-cp1500', 'ios')!.steps.join(' ')).toMatch(/at most once.*calibration/)
  })

  it('warns about double colour management on the ET-8550', () => {
    expect(printGuide('epson-et-8550', 'windows')!.steps.join(' ')).toMatch(/only once.*No Color Adjustment.*Never both/)
    expect(printGuide('epson-et-8550', 'macos', 'de')!.steps.join(' ')).toMatch(/Nie beides/)
  })
})
