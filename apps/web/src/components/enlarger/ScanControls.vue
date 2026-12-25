<script setup lang="ts">
/** The negative on a scanner: which machine, how it is turned into a positive, tone and colour. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { ScanSettings } from '@bromsilber/engine/types/recipe'
import { useDataText } from '../../data-text.ts'
import { formatStops, i18n } from '../../i18n.ts'
import UiPanel from '../ui/UiPanel.vue'
import UiSegments from '../ui/UiSegments.vue'
import UiSelect from '../ui/UiSelect.vue'
import UiSlider from '../ui/UiSlider.vue'
import FilterDial, { type Hue } from './FilterDial.vue'
import { useOutput } from './usePrint.ts'

const props = defineProps<{ film: FilmStock }>()
const { t } = useI18n()
const { station, output, preview, set } = useOutput<ScanSettings>()

const monochrome = computed(() => props.film.kind.startsWith('bw'))
/** What "inversion" means differs: a colour negative has to be unmasked, black and white has one curve, a slide is positive. */
const family = computed(() => (props.film.kind.endsWith('reversal') ? 'slide' : monochrome.value ? 'bw' : 'negative'))
const scanners = computed(() => station.library.scanners)
const scanner = computed(() => scanners.value.find(s => s.id === output.value.scannerId))
const { describe, name } = useDataText()

const CHANNELS: [name: 'red' | 'green' | 'blue', ends: [Hue, Hue]][] = [['red', ['cyan', 'red']], ['green', ['magenta', 'green']], ['blue', ['yellow', 'blue']]]
const balanced = (index: number, value: number) => ({ balance: output.value.balance.map((v, i) => (i === index ? value : v)) as ScanSettings['balance'] })

const clipped = computed(() => {
  const data = station.darkroom.histogram
  if (!data) return undefined
  const format = new Intl.NumberFormat(i18n.global.locale.value, { style: 'percent', maximumFractionDigits: 1 })
  return { black: format.format(data.clippedLow), white: format.format(data.clippedHigh) }
})
</script>

<template>
  <div class="scan">
    <div class="machine">
      <UiSelect
        :model-value="output.scannerId" :label="t('print-station.scan.scanner')" :options="scanners.map(s => ({ value: s.id, label: name('scanners', s) }))"
        @update:model-value="set({ scannerId: $event })"
      />
      <p v-if="scanner" class="about">{{ describe('scanners', scanner) }}</p>
      <UiSegments
        :model-value="output.inversion" :label="t(`print-station.scan.${family}.title`)"
        :options="(['profiled', 'basic'] as const).map(value => ({ value, label: t(`print-station.scan.${family}.${value}`) }))"
        @update:model-value="set({ inversion: $event })"
      />
      <p class="about">{{ t(`print-station.scan.${family}.${output.inversion}About`) }}</p>
    </div>

    <UiPanel :title="t('print-station.tone.title')">
      <UiSlider
        :model-value="output.brightness" :label="t('print-station.tone.brightness')" :min="-3" :max="3" :step="0.05" :default="0"
        :unit="t('print-station.stops')" :format="formatStops"
        @preview="preview({ brightness: $event })" @update:model-value="set({ brightness: $event })"
      />
      <UiSlider
        :model-value="output.contrast" :label="t('print-station.tone.contrast')" :min="0.5" :max="2" :step="0.05" :default="1"
        @preview="preview({ contrast: $event })" @update:model-value="set({ contrast: $event })"
      />
      <UiSlider
        :model-value="output.black" :label="t('print-station.tone.black')" :min="0" :max="0.4" :step="0.01" :default="0"
        :help="t('print-station.tone.blackHelp')"
        @preview="preview({ black: $event })" @update:model-value="set({ black: $event })"
      />
      <UiSlider
        :model-value="output.white" :label="t('print-station.tone.white')" :min="0.6" :max="1" :step="0.01" :default="1"
        :help="t('print-station.tone.whiteHelp')"
        @preview="preview({ white: $event })" @update:model-value="set({ white: $event })"
      />
      <dl v-if="clipped" class="clipped">
        <div><dt>{{ t('print-station.tone.pureBlack') }}</dt><dd>{{ clipped.black }}</dd></div>
        <div><dt>{{ t('print-station.tone.pureWhite') }}</dt><dd>{{ clipped.white }}</dd></div>
      </dl>
    </UiPanel>

    <UiPanel v-if="!monochrome" :title="t('print-station.scan.colour')">
      <FilterDial
        v-for="([name, ends], i) in CHANNELS" :key="name" :label="t(`print-station.scan.${name}`)" :value="output.balance[i]"
        :min="-1" :max="1" :step="0.05" :unit="t('print-station.stops')" :format="formatStops" :ends="ends"
        @preview="preview(balanced(i, $event))" @set="set(balanced(i, $event))"
      />
      <UiSlider
        :model-value="output.saturation ?? 1" :label="t('print-station.scan.saturation')" :min="0" :max="2" :step="0.05" :default="1"
        @preview="preview({ saturation: $event })" @update:model-value="set({ saturation: $event })"
      />
    </UiPanel>
  </div>
</template>

<style scoped>
.machine {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s2) var(--s4) var(--s4);
  border-bottom: 1px solid var(--groove);
}
.about {
  margin-top: calc(var(--s1) * -1);
  color: var(--ink-soft);
  font-size: var(--text-12);
}
.clipped {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1) var(--s4);
  color: var(--ink-soft);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  font-variant-numeric: tabular-nums;
}
.clipped div {
  display: flex;
  gap: var(--s1);
}
.clipped dd {
  color: var(--ink);
  font-weight: 700;
}
</style>
