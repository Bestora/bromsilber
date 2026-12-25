/** Follows the settings where the page itself is concerned: language, browser bars, colour of the loaded film. */
import { onBeforeUnmount, onMounted, watch, watchEffect } from 'vue'
import { setLanguage, type Language } from '../../i18n.ts'
import { inkOn } from './theme.ts'

export function useAppearance(source: { language: () => Language; theme: () => string; filmColour: () => string | undefined }) {
  const root = document.documentElement
  watchEffect(() => setLanguage(source.language()))

  // The settings store sets `data-theme`; the browser's own bars then continue the colour of the top bar.
  const paintBars = () => {
    const panel = getComputedStyle(root).getPropertyValue('--panel').trim()
    if (panel) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', panel)
  }
  const dark = matchMedia('(prefers-color-scheme: dark)')
  const afterSystemChange = () => requestAnimationFrame(paintBars)
  dark.addEventListener('change', afterSystemChange)
  onBeforeUnmount(() => dark.removeEventListener('change', afterSystemChange))
  onMounted(paintBars)
  watch(source.theme, paintBars, { flush: 'post' })

  // `--film` belongs to the box of the loaded film; the safelight overrides it in tokens.css.
  watchEffect(() => {
    const colour = source.filmColour()
    const ink = colour ? inkOn(colour) : undefined
    if (colour && ink) {
      root.style.setProperty('--film', colour)
      root.style.setProperty('--film-ink', ink)
    } else {
      root.style.removeProperty('--film')
      root.style.removeProperty('--film-ink')
    }
  })
}
