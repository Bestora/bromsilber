import { beforeAll, describe, expect, it } from 'vitest'
import { layoutPage } from '@bromsilber/printing/layout'
import { builtInProfiles, openCms, type Cms } from '@bromsilber/printing/icc'
import { encodeTable } from '@bromsilber/printing/calibration/table'
import type { PrinterCalibration } from '@bromsilber/printing/calibration/fit'
import type { OutputImage } from '@bromsilber/engine/types/image'
import { customOf } from './options.ts'
import { composePreview, previewDpi, proof, renderPrintPage, stripe, type Conversion } from './pipeline.ts'
import { profileName } from './library.ts'
import { screenColour, warningKey } from './reading.ts'

const flat = (rgb: number[], width = 60, height = 40, space: OutputImage['colorSpace'] = 'srgb'): OutputImage => ({
  width, height, channels: 4, colorSpace: space, data: new Uint8ClampedArray(Array.from({ length: width * height }, () => [...rgb, 255]).flat()),
})

const paper = customOf({ widthMm: 60, heightMm: 40, marginMm: 0, dpi: 100 })
const page = (picture: OutputImage) => layoutPage({ medium: paper, pictures: [picture], orientation: 'landscape' })
const centre = (image: OutputImage) => {
  const o = (Math.floor(image.height / 2) * image.width + Math.floor(image.width / 2)) * image.channels
  return Array.from(image.data.slice(o, o + 3))
}

/** A correction that swaps red and blue, so that it is easy to see that it ran. */
function swapping(): PrinterCalibration['table'] {
  const size = 2
  const values = new Uint16Array(size ** 3 * 3)
  for (let r = 0, o = 0; r < size; r++) for (let g = 0; g < size; g++) for (let b = 0; b < size; b++) values.set([b * 65535, g * 65535, r * 65535], (o++) * 3)
  return { size, data: encodeTable(values) }
}

let cms: Cms
beforeAll(async () => {
  cms = await openCms()
})

describe('preview', () => {
  it('composes at about the asked size and never above the printer', () => {
    const layout = page(flat([200, 40, 40]))
    expect(previewDpi(layout, 100000)).toBe(100)
    const preview = composePreview(layout, [flat([200, 40, 40])], 118)
    expect(Math.max(preview.width, preview.height)).toBeGreaterThanOrEqual(115)
    expect(Math.max(preview.width, preview.height)).toBeLessThanOrEqual(121)
    centre(preview).forEach((v, i) => expect(Math.abs(v - [200, 40, 40][i]!)).toBeLessThanOrEqual(1))
  })

  it('stripes what a smaller gamut cannot hold and counts picture pixels only', () => {
    const vivid = flat([0, 255, 0], 60, 40, 'display-p3')
    const preview = composePreview(page(vivid), [vivid], 118)
    const conversion: Conversion = { kind: 'profile', id: 'srgb-as-printer', bytes: builtInProfiles.srgb, intent: 'relative' }
    const result = proof(cms, preview, [vivid], conversion, { softProof: false, gamut: true, paperSim: false })
    expect(result.outOfGamut).toBe(1)
    expect(new Set(Array.from({ length: 8 }, (_, i) => result.image.data[(20 * preview.width + 40 + i) * 4]))).toEqual(new Set([0, 255]))
    // The page handed in stays as it was.
    centre(preview).forEach((v, i) => expect(Math.abs(v - [0, 255, 0][i]!)).toBeLessThanOrEqual(1))
  })

  it('proofs an own calibration from its stored table and stripes what is out of reach', () => {
    // A printer that prints everything as mid grey and reaches no colour with much red.
    const table = new Float32Array(17 ** 3 * 4)
    for (let i = 0; i < table.length; i += 4) table.set([0.5, 0.5, 0.5, i / 4 >= 17 ** 3 / 2 ? 1 : 0], i)
    const conversion: Conversion = { kind: 'calibration', id: 'x', calibration: { table: swapping() } as PrinterCalibration, proof: { table } }
    for (const [colour, share] of [[[250, 10, 10], 1], [[10, 250, 10], 0]] as const) {
      const picture = flat([...colour])
      const preview = composePreview(page(picture), [picture], 100)
      const result = proof(cms, preview, [picture], conversion, { softProof: true, gamut: true, paperSim: false })
      expect(result.outOfGamut).toBe(share)
      expect([0, 127, 128, 255]).toContain(centre(result.image)[0])
    }
  })

  it('leaves the picture alone when the printer converts itself', () => {
    const picture = flat([10, 200, 90])
    const preview = composePreview(page(picture), [picture], 100)
    expect(proof(cms, preview, [picture], { kind: 'printer' }, { softProof: true, gamut: true, paperSim: false }).image).toBe(preview)
  })

  it('stripes in black and white bands', () => {
    const data = new Uint8ClampedArray(8 * 4).fill(100)
    stripe(data, 8, (p) => p !== 3)
    expect(Array.from({ length: 8 }, (_, p) => data[p * 4])).toEqual([0, 0, 0, 100, 255, 255, 255, 255])
  })
})

describe('print page', () => {
  it('has the printer’s own pixel size and converts P3 to sRGB', () => {
    const picture = flat([128, 128, 128], 60, 40, 'display-p3')
    const { image, icc } = renderPrintPage(cms, page(picture), [picture], { kind: 'printer' })
    expect([image.width, image.height, image.channels].sort((a, b) => a - b)).toEqual([3, paper.pxWidth, paper.pxHeight].sort((a, b) => a - b))
    expect(image.data).toBeInstanceOf(Uint8ClampedArray)
    centre(image).forEach((v) => expect(Math.abs(v - 128)).toBeLessThanOrEqual(1))
    expect(icc).toBe(builtInProfiles.srgb)
  })

  it('applies the own calibration to what is sent', () => {
    const picture = flat([255, 0, 0])
    const calibration = { table: swapping() } as PrinterCalibration
    const { image } = renderPrintPage(cms, page(picture), [picture], { kind: 'calibration', id: 'x', calibration, proof: { table: new Float32Array(17 ** 3 * 4) } })
    const [r, g, b] = centre(image)
    expect([r! < 3, g! < 3, b! > 252]).toEqual([true, true, true])
  })

  it('refuses a profile that is not for an RGB printer', () => {
    const picture = flat([1, 2, 3])
    const grey = builtInProfiles.srgb.slice()
    grey.set([...'GRAY'].map((c) => c.charCodeAt(0)), 16)
    expect(() => renderPrintPage(cms, page(picture), [picture], { kind: 'profile', id: 'grey', bytes: grey, intent: 'relative' })).toThrow()
  })
})

describe('reading names and colours', () => {
  it('takes the name from inside the profile', () => {
    expect(profileName(builtInProfiles.srgb, 'x.icc')).toContain('sRGB')
    expect(profileName(new Uint8Array(10), 'My paper.icm')).toBe('My paper')
  })

  it('turns paper white into screen white', () => {
    expect(screenColour([0.9642, 1, 0.8249])).toBe('rgb(255 255 255)')
    expect(screenColour([0, 0, 0])).toBe('rgb(0 0 0)')
  })

  it('knows the chart reader’s sentences', () => {
    expect(warningKey('The light on the page is patchy; reflections reduce the accuracy.')).toBe('patchy')
    expect(warningKey('Something new.')).toBeUndefined()
  })
})
