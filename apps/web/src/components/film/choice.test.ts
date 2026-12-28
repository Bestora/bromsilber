// @vitest-environment happy-dom
import { sampleNegative } from '@bromsilber/engine/testing/sample-films'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import { i18n } from '../../i18n.ts'
import { useLibrary } from '../../stores/library.ts'
import { provideServices } from '../../stores/services.ts'
import { memoryStorage } from '../../stores/storage.ts'
import { useDraft } from '../lab/draft.ts'
import { useToasts } from '../ui/useToasts.ts'
import { useFilmChoice } from './useFilmChoice.ts'

let choice: ReturnType<typeof useFilmChoice>
beforeEach(() => {
  provideServices({ storage: memoryStorage() })
  const pinia = createPinia()
  setActivePinia(pinia)
  mount(defineComponent({ setup: () => ((choice = useFilmChoice()), () => h('div')) }), { global: { plugins: [i18n, pinia] } })
})

describe('taking a film from the shelf into the lab', () => {
  it('never lets a second variation replace the saved first one', async () => {
    const library = useLibrary()
    await choice.makeVariation(sampleNegative)
    const first = await library.saveFilm({ ...useDraft().film.value, name: 'First' })
    await choice.makeVariation(sampleNegative)
    const second = await library.saveFilm({ ...useDraft().film.value, name: 'Second' })
    expect(second).not.toBe(first)
    expect(library.film(first)?.name).toBe('First')
  })

  it('offers unsaved work back instead of replacing it without a word', async () => {
    const draft = useDraft()
    const toasts = useToasts()
    draft.set({ ...draft.film.value, name: 'Half done' })
    await choice.makeVariation(sampleNegative)
    const toast = toasts.toasts.value.find(entry => entry.text.includes('Half done'))
    expect(toast?.action).toBeDefined()
    toast!.action!.run()
    expect(draft.film.value.name).toBe('Half done')
  })
})
