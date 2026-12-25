// The chart reader's RAW and TIFF routes, with files made up from the simulated printer, camera and scanner.
import { describe, expect, it } from 'vitest'
import { iccProfile } from '@bromsilber/engine/color/icc'
import { SPACES } from '@bromsilber/engine/color/spaces'
import { writeTiff } from '@bromsilber/engine/export/tiff'
import type { ChartCapture } from '@bromsilber/printing/calibration/capture'
import { createChart } from '@bromsilber/printing/calibration/chart'
import { deltaE2000, mulVec, SRGB_TO_XYZ, srgbDecode, srgbEncode, xyzToLab } from '@bromsilber/printing/calibration/color'
import { detectChart, type ChartReading } from '@bromsilber/printing/calibration/detect'
import selphy from '../../../../../data/printers/canon-selphy-cp1500.json' with { type: 'json' }
import { buildDng, pack, SHORT, SRATIONAL, RATIONAL, LONG } from '../../../../../packages/raw/test/dng-writer.ts'
import { photograph, scan } from '../../../../../packages/printing/test/calibration-sim.ts'
import { decodeCapture, OWN_DECODER } from './capture.ts'

const chart = createChart(selphy.media[0]!)

/** Mean ΔE2000 between two readings of the same page. */
function difference(a: ChartReading, b: ChartReading): number {
  const lab = (xyz: [number, number, number]) => xyzToLab(xyz)
  return a.xyz.reduce((sum, v, i) => sum + deltaE2000(lab(v), lab(b.xyz[i]!)), 0) / a.xyz.length
}

/** 3×3 row-major. */
function inverse([a, b, c, d, e, f, g, h, i]: number[]): number[] {
  const det = a! * (e! * i! - f! * h!) - b! * (d! * i! - f! * g!) + c! * (d! * h! - e! * g!)
  return [e! * i! - f! * h!, c! * h! - b! * i!, b! * f! - c! * e!, f! * g! - d! * i!, a! * i! - c! * g!, c! * d! - a! * f!, d! * h! - e! * g!, b! * g! - a! * h!, a! * e! - b! * d!]
    .map((v) => v / det)
}

/** The camera's picture as a 14 bit Bayer DNG (RGGB) with its colour matrix, as a camera would save it. */
function asDng(shot: ChartCapture): File {
  const [black, white] = [512, 16383]
  const { width, height, data } = shot
  const samples = new Uint16Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const channel = (y & 1) + (x & 1)
      samples[y * width + x] = Math.round(black + data[(y * width + x) * 3 + channel]! * (white - black))
    }
  }
  const matrix = inverse(shot.toXyz!)
  // What the camera records for white light (D65), relative to green.
  const neutral = mulVec(matrix as Parameters<typeof mulVec>[0], mulVec(SRGB_TO_XYZ, [1, 1, 1]))
  const bytes = buildDng({
    width,
    height,
    bits: 16,
    chunks: [pack(samples, width, 16)],
    extra: [[50714, SHORT, [black]], [50717, LONG, [white]]],
    ifd0: [
      [50721, SRATIONAL, matrix],
      [50778, SHORT, [21]],
      [50728, RATIONAL, neutral.map((v) => v / neutral[1]!)],
    ],
  })
  return new File([bytes as Uint8Array<ArrayBuffer>], 'chart.dng')
}

describe('a RAW photo of the chart', () => {
  it('reads like the light that reached the camera', async () => {
    const shot = photograph(chart, { width: 1200, height: 1700, corners: [[90, 110], [1110, 80], [1130, 1610], [70, 1580]], noise: 0.003 })
    const file = asDng(shot)
    const capture = await decodeCapture(file, file.name)
    expect(capture.transfer).toBe('linear')
    expect([capture.width, capture.height]).toEqual([600, 850])
    const read = detectChart(capture, chart)
    expect(read.warnings).toEqual([])
    expect(difference(read, detectChart(shot, chart))).toBeLessThan(1)
  })
})

describe('a TIFF scan of the chart', () => {
  const flat = scan(chart, 150, 1.5)
  const reference = detectChart(flat, chart)
  const bytes = flat.data as Uint8Array
  const image = { width: flat.width, height: flat.height, channels: 3 as const }
  const read = async (blob: Blob) => {
    const capture = await decodeCapture(blob, 'scan.tif')
    expect(capture.transfer).toBe('linear')
    return detectChart(capture, chart)
  }

  it('reads 8 and 16 bit, packed or not, like the pixels it holds', async () => {
    const eight = new Uint8ClampedArray(bytes)
    const sixteen = Uint16Array.from(bytes, (v) => v * 257)
    for (const data of [eight, sixteen]) {
      for (const deflate of [false, true]) {
        const file = await writeTiff({ ...image, data }, { deflate, icc: iccProfile('srgb') })
        expect(difference(await read(file), reference)).toBeLessThan(0.1)
      }
    }
  })

  it('takes the colour space from the profile in the file', async () => {
    // The same light written as Display P3 numbers: without the profile they would read as other colours.
    // Both spaces have the same white (D65), so no adaptation is needed between their matrices.
    const srgb = SPACES.srgb.toXyz as Parameters<typeof mulVec>[0]
    const toP3 = inverse([...SPACES['display-p3'].toXyz]) as Parameters<typeof mulVec>[0]
    const data = new Uint16Array(bytes.length)
    for (let i = 0; i < bytes.length; i += 3) {
      const linear = [0, 1, 2].map((c) => srgbDecode(bytes[i + c]! / 255)) as [number, number, number]
      const p3 = mulVec(toP3, mulVec(srgb, linear))
      // Display P3 has the curve of sRGB.
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(65535 * srgbEncode(Math.min(1, Math.max(0, p3[c]!))))
    }
    const file = await writeTiff({ ...image, data }, { deflate: true, icc: iccProfile('display-p3') })
    expect(difference(await read(file), reference)).toBeLessThan(0.2)
  })

  it('says so when a file cannot be read', async () => {
    await expect(decodeCapture(new File([new Uint8Array(40)], 'scan.tif'), 'scan.tif')).rejects.toMatchObject({ code: 'unreadable' })
  })

  it('knows which files it decodes itself', () => {
    expect(['a.TIF', 'a.tiff', 'IMG_1.CR3', 'x.dng'].every((n) => OWN_DECODER.test(n))).toBe(true)
    expect(['a.png', 'a.jpg', 'tif.jpeg'].some((n) => OWN_DECODER.test(n))).toBe(false)
  })
})
