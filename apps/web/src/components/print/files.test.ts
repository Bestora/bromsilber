import { describe, expect, it } from 'vitest'
import { defaultFileSetup, estimateBytes, exportOptions, fileName, normalise, outputSize } from './files.ts'
import { detectOs } from './platform.ts'
import { printFileName, neededSide } from './output.ts'
import { mediumOf, defaultSetup } from './options.ts'
import { layoutPage } from '@bromsilber/printing/layout'

describe('save file choices', () => {
  it('keeps depth and colour space possible for the format', () => {
    const jpeg = normalise({ ...defaultFileSetup(), bits: 32, colorSpace: 'xyz-d50' })
    expect(jpeg).toMatchObject({ bits: 8, colorSpace: 'srgb' })
    const tiff = normalise({ ...defaultFileSetup(), format: 'tiff', colorSpace: 'srgb' })
    expect(tiff.bits).toBe(16)
    expect(normalise({ ...tiff, bits: 32, colorSpace: 'linear-rec2020' }).colorSpace).toBe('linear-rec2020')
    expect(normalise({ ...tiff, bits: 16, colorSpace: 'linear-rec2020' }).colorSpace).toBe('prophoto')
  })

  it('asks the engine only for what matters', () => {
    expect(exportOptions(defaultFileSetup())).toEqual({ format: 'jpeg', bits: 8, colorSpace: 'srgb', quality: 0.92, dpi: 300 })
    expect(exportOptions({ ...defaultFileSetup(), format: 'png', maxSide: 2048 })).toEqual({ format: 'png', bits: 8, colorSpace: 'srgb', maxSide: 2048, dpi: 300 })
  })

  it('never enlarges and estimates larger files for more bits', () => {
    expect(outputSize({ width: 6000, height: 4000 }, 3000)).toEqual({ width: 3000, height: 2000 })
    expect(outputSize({ width: 600, height: 400 }, 3000)).toEqual({ width: 600, height: 400 })
    const size = { width: 1000, height: 1000 }
    const tiff = (bits: 16 | 32) => estimateBytes(size, { ...defaultFileSetup(), format: 'tiff', bits })
    expect(tiff(32)).toBeGreaterThan(tiff(16))
    expect(estimateBytes(size, defaultFileSetup())).toBeLessThan(tiff(16))
  })

  it('names files after photo, film, push and paper', () => {
    expect(fileName('IMG_1.CR3', 'Portra 400', 1, 'tiff')).toBe('IMG_1 Portra 400 push1.tif')
    expect(printFileName('IMG_1 Portra 400.jpg', mediumOf(defaultSetup()), 'pdf')).toBe('IMG_1 Portra 400 100x148.pdf')
  })

  it('develops as many pixels as the paper needs', () => {
    const paper = mediumOf(defaultSetup())
    const layout = layoutPage({ medium: paper, pictures: [{ width: 6000, height: 4000 }], border: { style: 'none' }, fit: 'fill' })
    expect(neededSide([layout])).toBeGreaterThan(1600)
    expect(neededSide([layout])).toBeLessThan(2000)
  })

  it('knows the system it runs on', () => {
    expect(detectOs('Mozilla/5.0 (Linux; Android 15; Pixel 9)', 5)).toBe('android')
    expect(detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('macos')
    expect(detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios')
    expect(detectOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0)).toBe('windows')
    expect(detectOs('Mozilla/5.0 (X11; Linux x86_64)', 0)).toBe('linux')
  })
})
