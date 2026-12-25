import { describe, expect, it } from 'vitest'
import { renderView } from './project.ts'
import { readRadiance } from './radiance.ts'

/** A Radiance picture of 8 × 1 pixels, one run per plane. */
const hdr = (header: string, r: number, g: number, b: number, e: number) =>
  Uint8Array.from([...new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n${header}\n-Y 1 +X 8\n`), 2, 2, 0, 8, 136, r, 136, g, 136, b, 136, e])

describe('readRadiance', () => {
  it('decodes runs of RGBE and undoes the exposure', () => {
    const { width, height, data } = readRadiance(hdr('', 128, 64, 32, 129))
    expect([width, height]).toEqual([8, 1])
    expect([...data.subarray(0, 3)]).toEqual([128.5 / 128, 64.5 / 128, 32.5 / 128])
    expect(readRadiance(hdr('EXPOSURE=2\n', 128, 64, 32, 129)).data[21]).toBeCloseTo(128.5 / 256, 6)
    expect([...readRadiance(hdr('', 9, 9, 9, 0)).data.subarray(0, 3)]).toEqual([0, 0, 0])
  })

  it('refuses other files', () => {
    expect(() => readRadiance(new TextEncoder().encode('P6\n1 1\n255\n'))).toThrow('not a Radiance picture')
    expect(() => readRadiance(hdr('', 1, 1, 1, 1).subarray(0, 8))).toThrow()
  })
})

describe('renderView', () => {
  // Red grows to the right in the panorama, green upwards.
  const [W, H] = [360, 180]
  const data = new Float32Array(W * H * 3)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([x, H - y, 1], (y * W + x) * 3)
  const panorama = { width: W, height: H, data }
  const centre = (yaw: number, pitch: number, shiftMm = 0) => {
    const view = renderView(panorama, { yaw, pitch, shiftMm, focalMm: 36 }, 9, 7)
    return view.data.subarray((3 * 9 + 4) * 3, (3 * 9 + 4) * 3 + 2)
  }

  it('turns right with yaw, up with pitch and with the shift', () => {
    expect(centre(0, 0)[0]).toBeCloseTo(179.5, 0)
    expect(centre(90, 0)[0]).toBeCloseTo(269.5, 0)
    expect(centre(0, 30)[1]).toBeCloseTo(120.5, 0)
    // 36 mm of shift on a 36 mm lens: the middle of the picture looks 45° up.
    expect(centre(0, 0, 36)[1]).toBeCloseTo(135.5, 0)
  })
})
