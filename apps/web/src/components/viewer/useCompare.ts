/** The two ways to see the picture without film: held down, or left of a line across the picture. */
import { onScopeDispose, ref } from 'vue'
import { useI18n } from 'vue-i18n'

/** A shorter press shows nothing to speak of. */
const TAP_MS = 250
const HINT_MS = 2500

export function useCompare() {
  const { t } = useI18n()
  const holding = ref(false)
  const split = ref(false)
  /** Position of the line, 0..1 across the visible picture. */
  const splitAt = ref(0.5)
  const hint = ref<string>()
  let heldSince = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function hold(on: boolean, fromButton = false) {
    if (on === holding.value) return
    holding.value = on
    if (on) {
      heldSince = performance.now()
      hint.value = undefined
    } else if (fromButton && performance.now() - heldSince < TAP_MS) {
      // A short tap on the button: say how it works.
      hint.value = t('viewer.compare.hint')
      clearTimeout(timer)
      timer = setTimeout(() => (hint.value = undefined), HINT_MS)
    }
  }
  onScopeDispose(() => clearTimeout(timer))

  return { holding, split, splitAt, hint, hold }
}
