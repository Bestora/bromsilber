<script setup lang="ts">
/** The film itself: on the light table, or thrown onto a screen. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DirectSettings } from '@bromsilber/engine/types/recipe'
import UiSegments from '../ui/UiSegments.vue'
import UiSlider from '../ui/UiSlider.vue'
import { useOutput } from './usePrint.ts'
import { formatStops } from '../../i18n.ts'

const props = defineProps<{ negative: boolean }>()
const { t } = useI18n()
const { output, preview, set } = useOutput<DirectSettings>()
const about = computed(() => {
  const view = t(`print-station.direct.${output.value.view}About`)
  return props.negative ? `${view} ${t('print-station.direct.negative')}` : view
})
</script>

<template>
  <div class="direct">
    <UiSegments
      :model-value="output.view" :label="t('print-station.direct.view')"
      :options="[{ value: 'lightbox', label: t('print-station.direct.lightbox') }, { value: 'projection', label: t('print-station.direct.projection') }]"
      @update:model-value="set({ view: $event })"
    />
    <p class="about">{{ about }}</p>
    <UiSlider
      :model-value="output.brightness" :label="t('print-station.tone.brightness')" :min="-2" :max="2" :step="0.05" :default="0"
      :unit="t('print-station.stops')" :format="formatStops"
      @preview="preview({ brightness: $event })" @update:model-value="set({ brightness: $event })"
    />
  </div>
</template>

<style scoped>
.direct {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s2) var(--s4) var(--s4);
}
.about {
  color: var(--ink-soft);
  font-size: var(--text-12);
}
</style>
