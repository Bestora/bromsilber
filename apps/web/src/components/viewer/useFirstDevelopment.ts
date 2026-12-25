/** The one special moment: a photo's first picture comes up as in the tray. Once per photo and visit. */
import { ref, watch } from 'vue'

const seen = new Set<string>()

export function useFirstDevelopment(picture: () => unknown, photo: () => { id: string; developed: boolean } | undefined) {
  const developing = ref(false)
  watch(picture, value => {
    const current = photo()
    if (!value || !current || current.developed || seen.has(current.id)) return
    seen.add(current.id)
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) developing.value = true
  })
  watch(() => photo()?.id, () => (developing.value = false))
  return developing
}
