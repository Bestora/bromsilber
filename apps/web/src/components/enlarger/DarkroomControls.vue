<script setup lang="ts">
/** At the enlarger: paper, exposure, colour head or contrast grade, pre-flash, dodging and burning. */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { PrintSettings } from '@bromsilber/engine/types/recipe'
import UiButton from '../ui/UiButton.vue'
import UiPanel from '../ui/UiPanel.vue'
import UiSlider from '../ui/UiSlider.vue'
import UiStepper from '../ui/UiStepper.vue'
import DarkroomSheet, { type Sheet } from './DarkroomSheet.vue'
import DodgeBurnList from './DodgeBurnList.vue'
import ExposureTimer from './ExposureTimer.vue'
import FilterDial, { type Hue } from './FilterDial.vue'
import { negativePapers } from './modes.ts'
import PaperPicker from './PaperPicker.vue'
import { useOutput } from './usePrint.ts'
import { DEFAULT_GRADE, FILTER_INDEX, FILTER_MIN, FILTER_RANGE, gradeName, GRADES, signed, withFilter, type Channel, type StripKind } from './variants.ts'

const props = defineProps<{ film: FilmStock }>()
const { t } = useI18n()
const { station, output, preview, set } = useOutput<PrintSettings>()

const papers = computed(() => negativePapers(props.film, station.library.papers))
const paper = computed(() => papers.value.find(p => p.id === output.value.paperId))
const colour = computed(() => !!paper.value && paper.value.kind !== 'bw-paper')
/** Variable-contrast paper has several emulsions of different sensitivity to green. */
const graded = computed(() => paper.value?.kind === 'bw-paper' && paper.value.emulsions.length > 1)

/** The order of the knobs on a colour head; the ends say what the print does. */
const HEAD: [Channel, ends: [Hue | undefined, Hue]][] = [['yellow', ['yellow', 'blue']], ['magenta', ['magenta', 'green']], ['cyan', [undefined, 'red']]]
const filtered = (channel: Channel, value: number) => ({ filters: withFilter(output.value.filters, channel, value) })

const sheet = ref<Sheet>()
const kinds = computed<StripKind[]>(() => ['exposure', ...(colour.value ? (['yellow', 'magenta', 'cyan'] as const) : graded.value ? (['grade'] as const) : [])])
const strip = (start: StripKind) => (sheet.value = { type: 'strip', kinds: kinds.value, start })

function choose(paperId: string) {
  const next = papers.value.find(p => p.id === paperId)
  const needsGrade = next?.kind === 'bw-paper' && next.emulsions.length > 1 && output.value.grade === undefined
  set({ paperId, ...(needsGrade ? { grade: DEFAULT_GRADE } : {}) }, t('print-station.paper.title'))
}

const flash = computed(() => Math.round((output.value.preflash ?? 0) * 100))
</script>

<template>
  <div class="darkroom">
    <UiPanel :title="t('print-station.paper.title')">
      <PaperPicker :papers="papers" :model-value="output.paperId" @update:model-value="choose" />
    </UiPanel>

    <UiPanel :title="t('print-station.exposure.title')">
      <ExposureTimer :stops="output.exposure" @set="set({ exposure: $event }, t('print-station.exposure.title'))" />
      <UiButton @click="strip('exposure')">{{ t('print-station.strip.make') }}</UiButton>
    </UiPanel>

    <UiPanel v-if="colour" :title="t('print-station.head.title')">
      <p class="about">{{ t('print-station.head.about') }}</p>
      <FilterDial
        v-for="[channel, ends] in HEAD" :key="channel" :label="t(`print-station.head.${channel}`)" :value="output.filters[FILTER_INDEX[channel]]"
        :min="FILTER_MIN[channel]" :max="FILTER_RANGE" :step="1" unit="CC" :format="signed" :ends="ends"
        @preview="preview(filtered(channel, $event))" @set="set(filtered(channel, $event), t(`print-station.head.${channel}`))"
      />
      <div class="tries">
        <UiButton @click="sheet = { type: 'ring' }">{{ t('print-station.ring.make') }}</UiButton>
        <UiButton @click="strip('yellow')">{{ t('print-station.strip.makeFilter') }}</UiButton>
      </div>
    </UiPanel>

    <UiPanel v-if="graded" :title="t('print-station.grade.title')">
      <UiStepper
        :model-value="output.grade ?? DEFAULT_GRADE" :label="t('print-station.grade.label')"
        :options="GRADES.map(value => ({ value, label: gradeName(value) }))"
        @update:model-value="set({ grade: $event }, t('print-station.grade.label'))"
      />
      <p class="about">{{ t('print-station.grade.about') }}</p>
      <UiButton @click="strip('grade')">{{ t('print-station.strip.makeGrade') }}</UiButton>
    </UiPanel>

    <UiPanel :title="t('print-station.preflash.title')">
      <UiSlider
        :model-value="flash" :label="t('print-station.preflash.label')" :min="0" :max="100" :step="5" unit="%" :default="0"
        :help="t('print-station.preflash.help')"
        @preview="preview({ preflash: $event / 100 })" @update:model-value="set({ preflash: $event / 100 })"
      />
    </UiPanel>

    <UiPanel :title="t('print-station.local.title')">
      <DodgeBurnList />
    </UiPanel>

    <DarkroomSheet :sheet="sheet" @close="sheet = undefined" />
  </div>
</template>

<style scoped>
.about {
  color: var(--ink-soft);
  font-size: var(--text-12);
}
.tries {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.tries > * {
  flex: 1 1 0;
  min-width: max-content;
}
</style>
