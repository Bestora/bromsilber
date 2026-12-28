/** GPU memory of a long working session: many photos, many zoom steps. Phones kill a page that only ever grows. */
import { describe, expect, it } from 'vitest'
import { Gpu, IDLE_BYTES } from '../src/gpu/gpu.ts'
import { emptySession, gpu, rgbSource, setup } from './session.helpers.ts'

/** Bytes of the buffers that exist and have not been destroyed, counted from now on. */
function watch() {
  const live = new Map<GPUBuffer, number>()
  const create = gpu.device.createBuffer.bind(gpu.device)
  gpu.device.createBuffer = descriptor => {
    const buffer = create(descriptor)
    live.set(buffer, descriptor.size)
    const destroy = buffer.destroy.bind(buffer)
    buffer.destroy = () => {
      live.delete(buffer)
      destroy()
    }
    return buffer
  }
  return {
    bytes: () => [...live.values()].reduce((a, b) => a + b, 0),
    stop: () => { gpu.device.createBuffer = create },
  }
}

describe('memory', () => {
  it('does not grow with the number of photos opened, one after the other or each in a session of its own', async () => {
    const memory = watch()
    try {
      const open: number[] = []
      const s = emptySession()
      for (let i = 0; i < 6; i++) {
        await s.load(rgbSource(192, 128))
        open.push(memory.bytes())
      }
      expect(open[5]).toBe(open[0])

      // Test pictures and thumbnails of the roll: a session per photo.
      const own: number[] = []
      for (let i = 0; i < 6; i++) {
        const t = emptySession()
        await t.load(rgbSource(192, 128))
        t.dispose()
        await new Promise(done => setTimeout(done))
        own.push(memory.bytes())
      }
      expect(own[5]).toBe(own[0])
    } finally {
      memory.stop()
    }
  })

  it('keeps only so much idle memory, however many sizes were asked for (zooming asks for a new one at every step)', () => {
    const memory = watch()
    const pool = new Gpu(gpu.device)
    try {
      // 4 Mpx fields, the size of a preview on a large screen, each a little different
      for (let i = 0; i < 40; i++) pool.release(pool.field(2048, 2000 + i))
      pool.submit(pool.encoder())
      expect(memory.bytes()).toBeLessThanOrEqual(IDLE_BYTES)
      // the most recently used sizes are still there to be taken again
      const before = memory.bytes()
      pool.release(pool.field(2048, 2039))
      expect(memory.bytes()).toBe(before)
    } finally {
      pool.trim()
      memory.stop()
    }
  })
})
