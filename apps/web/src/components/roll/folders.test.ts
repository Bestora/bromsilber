import { describe, expect, it, vi } from 'vitest'
import { filesInFolder } from './folders.ts'

type Folder = Parameters<typeof filesInFolder>[0]

const file = (name: string, broken = false) => ({
  kind: 'file' as const,
  name,
  getFile: () => (broken ? Promise.reject(new Error('not readable')) : Promise.resolve(new File(['x'], name))),
})
const folder = (name: string, ...children: unknown[]) =>
  ({
    kind: 'directory' as const,
    name,
    async *values() {
      yield* children
    },
  }) as unknown as Folder

describe('reading a camera card', () => {
  it('goes through subfolders, passes over hidden ones and survives a file it cannot open', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const card = folder('DCIM', file('a.cr3'), file('b.cr3', true), folder('.trash', file('c.cr3')), folder('100CANON', file('d.cr3'), file('.hidden')))
    expect((await filesInFolder(card)).map(f => f.name)).toEqual(['a.cr3', 'd.cr3'])
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})
