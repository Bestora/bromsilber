import { describe, expect, it } from 'vitest'
import { shareBatch, writeInto, type Folder } from './saving.ts'
import { blend, megapixels, roughly, secondsLeft } from './estimate.ts'

function folder(existing: string[] = []): Folder & { files: string[] } {
  const files = [...existing]
  return {
    name: 'out',
    files,
    async getFileHandle(name, options) {
      if (!files.includes(name)) {
        if (!options?.create) throw Object.assign(new Error('no'), { name: 'NotFoundError' })
        files.push(name)
      }
      return { createWritable: async () => ({ write: async () => {}, close: async () => {} }) }
    },
  }
}

describe('saving results', () => {
  it('never replaces a file in the folder', async () => {
    const out = folder(['a.jpg', 'a (2).jpg'])
    expect(await writeInto(out, 'a.jpg', new Blob(['x']))).toBe('a (3).jpg')
    expect(await writeInto(out, 'b.jpg', new Blob(['x']))).toBe('b.jpg')
  })
  it('cuts shares to what the system takes', () => {
    const mb = (n: number) => ({ size: n * 1024 * 1024 })
    expect(shareBatch(Array.from({ length: 14 }, () => mb(1)))).toHaveLength(10)
    expect(shareBatch([mb(30), mb(15), mb(30)])).toHaveLength(2)
    expect(shareBatch([mb(80), mb(1)])).toHaveLength(1)
    expect(shareBatch([])).toEqual([])
  })
})

describe('time estimate', () => {
  it('counts the pixels of the result', () => {
    expect(megapixels({ width: 4000, height: 3000 })).toBe(12)
    expect(megapixels({ width: 4000, height: 3000 }, 2000)).toBe(3)
    expect(megapixels({})).toBe(12)
  })
  it('knows nothing before the first measurement, then learns from the running one', () => {
    expect(secondsLeft([{ megapixels: 12 }], undefined)).toBeUndefined()
    expect(secondsLeft([{ megapixels: 12, progress: 0.5, elapsed: 12 }, { megapixels: 12 }], undefined)).toBeCloseTo(36)
    expect(secondsLeft([{ megapixels: 10 }, { megapixels: 20 }], 2)).toBe(60)
    expect(blend(undefined, 3)).toBe(3)
    expect(blend(2, 3)).toBeCloseTo(2.4)
  })
  it('speaks roughly', () => {
    expect(roughly(2)).toEqual({ unit: 'seconds', value: 5 })
    expect(roughly(200)).toEqual({ unit: 'minutes', value: 3 })
    expect(roughly(5400)).toEqual({ unit: 'hours', value: 1.5 })
  })
})
