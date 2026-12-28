import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createDraft } from './draft.ts'
import { TEMPLATES } from './templates.ts'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the film on the bench', () => {
  it('is written down when the page is closed right after a change', async () => {
    vi.useFakeTimers()
    const saved = new Map<string, string>()
    const page = new EventTarget()
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) })
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page))
    const draft = createDraft(TEMPLATES['colour-negative']())
    draft.set({ ...draft.film.value, name: 'Changed just now' })
    await nextTick()
    page.dispatchEvent(new Event('pagehide'))
    expect(saved.get('bromsilber.lab.draft')).toContain('Changed just now')
  })
})
