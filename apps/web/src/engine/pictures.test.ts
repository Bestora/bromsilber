import { afterEach, describe, expect, it, vi } from 'vitest'
import { toBitmap } from './pictures.ts'

afterEach(() => vi.unstubAllGlobals())

describe('pixels → bitmap', () => {
  // A 50 megapixel export is 200 MB of pixels; a copy of them on the way is what a phone's tab cannot spare.
  it('hands 8 bit RGBA over without copying it', async () => {
    vi.stubGlobal('ImageData', class { data: Uint8ClampedArray; constructor(data: Uint8ClampedArray) { this.data = data } })
    vi.stubGlobal('createImageBitmap', async (image: unknown) => image)
    const data = new Uint8ClampedArray([1, 2, 3, 255])
    const made = (await toBitmap({ width: 1, height: 1, channels: 4, data, colorSpace: 'srgb' })) as unknown as ImageData
    expect(made.data).toBe(data)
  })
})
