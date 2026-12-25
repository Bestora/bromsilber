import { describe, expect, it } from 'vitest'
import type { ShareResult } from './platform.ts'
import { useShare } from './share.ts'

const blob = new Blob(['x'])
const answers = (...list: ShareResult[]) => () => Promise.resolve(list.shift()!)

describe('sharing after a long development', () => {
  it('keeps the file for a second tap when the browser has forgotten the first', async () => {
    const { ready, offer } = useShare(answers('needs-tap', 'shared'))
    expect(await offer(blob, 'a.jpg')).toBe('needs-tap')
    expect(ready.value?.name).toBe('a.jpg')
    expect(await offer(ready.value!.blob, ready.value!.name)).toBe('shared')
    expect(ready.value).toBeUndefined()
  })

  it('does not ask for a third tap', async () => {
    const { ready, offer } = useShare(answers('needs-tap', 'needs-tap'))
    await offer(blob, 'a.jpg')
    expect(await offer(blob, 'a.jpg')).toBe('failed')
    expect(ready.value).toBeUndefined()
  })

  it('forgets the file when the share sheet is closed', async () => {
    const { ready, offer } = useShare(answers('cancelled'))
    expect(await offer(blob, 'a.jpg')).toBe('cancelled')
    expect(ready.value).toBeUndefined()
  })
})
