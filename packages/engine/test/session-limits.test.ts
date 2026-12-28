import { describe, expect, it, vi } from 'vitest'
import { bayerSource, gpu, rgbSource, session } from './session.helpers.ts'

describe('a graphics processor with small buffers', () => {
  // A phone allows 128 MiB per binding; a microscope view of its whole screen needs more.
  it('gets a microscope view of the size asked for from buffers it can take', async () => {
    const s = await session(bayerSource())
    const limit = 2 ** 20
    const real = gpu.device.limits
    vi.spyOn(gpu.device, 'limits', 'get').mockReturnValue({ maxBufferSize: limit, maxStorageBufferBindingSize: limit } as GPUSupportedLimits)
    const make = vi.spyOn(gpu.device, 'createBuffer')
    const view = { centerXUm: 2000, centerYUm: 1500, widthUm: 60, outputWidth: 320, outputHeight: 240, seed: 7, show: 'crystals', lanes: [true, true, true, true] } as const
    const { image } = await s.microscope({ ...view, lanes: [...view.lanes] })
    expect([image.width, image.height, image.data.length]).toEqual([320, 240, 320 * 240 * 4])
    // The linear picture itself is smaller than the planes and is read back whole.
    for (const [descriptor] of make.mock.calls) expect(descriptor.size).toBeLessThanOrEqual(limit)
    expect(image.data.some((v, i) => i % 4 < 3 && v > 0)).toBe(true)
    expect(real.maxStorageBufferBindingSize).toBeGreaterThan(limit)
  })
})

describe('a graphics processor that runs out', () => {
  // WebGPU only reports such a failure on the side; without a word the picture would simply be black.
  it('fails the picture instead of showing it black, and renders the next one', async () => {
    const s = await session(rgbSource())
    // The errors are the point here: the test device must not count them against the run.
    const exit = process.exitCode
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const make = gpu.device.createBuffer.bind(gpu.device)
    // Refused like an allocation that does not fit: the buffer handed out is unusable.
    vi.spyOn(gpu.device, 'createBuffer').mockImplementationOnce(descriptor => make({ ...descriptor, size: 2 ** 40 }))
    await expect(s.preview({ maxWidth: 96, maxHeight: 64 })).rejects.toThrow(/memory|buffer/i)
    const { image } = await s.preview({ maxWidth: 96, maxHeight: 64 })
    expect(image.data.some((v, i) => i % 4 < 3 && v > 0)).toBe(true)
    process.exitCode = exit
  })

  // The photo and the test pictures share the processor: whoever reads first hears of the failure, and it may be the other one.
  it('fails the picture it spoiled even when another session has been told of it', async () => {
    const s = await session(rgbSource())
    const exit = process.exitCode
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const make = gpu.device.createBuffer.bind(gpu.device)
    vi.spyOn(gpu.device, 'createBuffer').mockImplementationOnce(descriptor => make({ ...descriptor, size: 2 ** 40 }))
    const read = gpu.readBuffer.bind(gpu)
    vi.spyOn(gpu, 'readBuffer').mockImplementationOnce(async (source, size) => {
      await gpu.device.queue.onSubmittedWorkDone()
      await new Promise(resolve => setTimeout(resolve, 100))
      // What a read of the other session does with the news.
      ;(gpu as unknown as { failure?: GPUError }).failure = undefined
      return read(source, size)
    })
    await expect(s.preview({ maxWidth: 96, maxHeight: 64 })).rejects.toThrow(/memory|buffer/i)
    process.exitCode = exit
  })
})
