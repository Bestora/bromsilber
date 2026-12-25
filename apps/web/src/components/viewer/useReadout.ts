/** The numbers of the microscope line, and what a screen reader hears once the view has come to rest. */
import { computed, onScopeDispose, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { formatUm } from '../../i18n.ts'
import { crystalsPerUm2, formatCount, medianDiameter, type Lanes } from './crystals.ts'

export function useReadout(input: {
  film(): FilmStock | undefined
  lanes(): Lanes
  /** Film area in view, µm². */
  area(): number
  /** Crystals per µm² the engine counted in its last microscope picture: all layers, whatever is switched on. */
  density(): number | undefined
  zoomText(): string
  microscope(): boolean
}) {
  const { t, locale } = useI18n()
  const median = computed(() => {
    const film = input.film()
    return film && medianDiameter(film, input.lanes())
  })
  const count = computed(() => {
    const film = input.film()
    if (!film) return 0
    // The engine knows what the developer does to the number of grains; the film's construction knows the share of each layer.
    const chosen = crystalsPerUm2(film, input.lanes())
    const counted = input.density()
    return (counted ? counted * (chosen / crystalsPerUm2(film)) : chosen) * input.area()
  })

  const announcement = ref('')
  let timer: ReturnType<typeof setTimeout> | undefined
  watch([input.zoomText, input.microscope, count], () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const zoom = t('viewer.zoom.announce', { zoom: input.zoomText() })
      const size = median.value === undefined ? '–' : formatUm(median.value)
      announcement.value = input.microscope() ? `${zoom}. ${t('viewer.micro.line', { count: formatCount(count.value, locale.value), size })}` : zoom
    }, 700)
  })
  onScopeDispose(() => clearTimeout(timer))

  return { median, count, announcement }
}
