import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Gpu, IDLE_BYTES } from '../src/gpu/gpu.ts'
import { testGpu } from '../src/testing/index.ts'

const MIB = 2 ** 20
let device: GPUDevice
beforeAll(async () => { device = (await testGpu()).device })

/** A Gpu of its own, and the bytes of the buffers it has created and not destroyed. */
function counted(): { gpu: Gpu; live(): number } {
  const alive = new Map<GPUBuffer, number>()
  const make = device.createBuffer.bind(device)
  vi.spyOn(device, 'createBuffer').mockImplementation(descriptor => {
    const buffer = make(descriptor)
    alive.set(buffer, descriptor.size)
    const destroy = buffer.destroy.bind(buffer)
    buffer.destroy = () => { alive.delete(buffer); destroy() }
    return buffer
  })
  return { gpu: new Gpu(device), live: () => [...alive.values()].reduce((a, b) => a + b, 0) }
}

describe('pool of fields', () => {
  // Every zoom step and every window size asks for fields of a new size; kept for good they would fill a phone's memory.
  it('keeps no more than its budget of idle memory', () => {
    const { gpu, live } = counted()
    for (let i = 0; i < 40; i++) {
      const field = gpu.field(1024, 1024 + i)
      gpu.release(field, field)
      gpu.submit(gpu.encoder())
    }
    expect(live()).toBeLessThanOrEqual(IDLE_BYTES)
    expect(live()).toBeGreaterThan(IDLE_BYTES - 20 * MIB)
    vi.restoreAllMocks()
  })

  it('gives the same memory back for the same size, and destroys nothing before the submit that uses it', () => {
    const { gpu } = counted()
    const big = gpu.field(4096, IDLE_BYTES / (4096 * 16) + 64)
    const destroy = vi.spyOn(big.buffer, 'destroy')
    const encoder = gpu.encoder()
    encoder.clearBuffer(big.buffer)
    gpu.release(big)
    expect(destroy).not.toHaveBeenCalled()
    gpu.submit(encoder)
    expect(destroy).toHaveBeenCalled()

    const small = gpu.field(64, 64)
    gpu.release(small)
    gpu.submit(gpu.encoder())
    expect(gpu.field(64, 64).buffer).toBe(small.buffer)
    vi.restoreAllMocks()
  })
})
