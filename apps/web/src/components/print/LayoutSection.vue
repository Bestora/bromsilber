<script setup lang="ts">
/** How pictures lie on the sheet. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { UiField, UiPanel, UiSegments, UiSelect, UiSlider, UiToggle } from '../ui/index.ts'
import { formatNumber } from '../../i18n.ts'
import { cellOf, cellsFor, type BorderKind, type LineKind } from './options.ts'
import { usesRoll } from './pictures.ts'
import { usePrintSource } from './source.ts'
import { medium, page, setup } from './station.ts'

const { t } = useI18n()
const source = usePrintSource()

const layouts = computed(() => (['single', 'grid', 'contact'] as const).map((value) => ({ value, label: t(`paper-station.layout.${value}`) })))

const borders = computed(() => {
  const all: BorderKind[] = ['none', 'white', 'wide-bottom', 'passepartout', 'film']
  return all.filter((b) => setup.layout === 'single' || b !== 'film').map((value) => ({ value, label: t(`paper-station.border.${value}`) }))
})
const border = computed({
  get: () => (setup.layout === 'grid' && setup.border === 'film' ? 'none' : setup.border),
  set: (value: BorderKind) => (setup.border = value),
})
const lines = computed(() => (['none', 'keyline', 'carrier'] as LineKind[]).map((value) => ({ value, label: t(`paper-station.line.${value}`) })))
const fits = computed(() => (['fit', 'fill'] as const).map((value) => ({ value, label: t(`paper-station.fit.${value}`) })))

const cells = computed(() => cellsFor(medium.value).map((c) => ({
  value: c.id,
  label: `${formatNumber(c.widthMm / 10, 1)} × ${formatNumber(c.heightMm / 10, 1)} cm${c.id === 'passport' ? `, ${t('paper-station.cell.passport')}` : ''}`,
})))
const cell = computed({
  get: () => cellOf(setup, medium.value)?.id ?? '',
  set: (id: string) => (setup.cellId = id),
})
const sources = computed(() => (['current', 'roll'] as const).map((value) => ({ value, label: t(`paper-station.gridSource.${value}`) })))
const scales = computed(() => (['roll', 'actual'] as const).map((value) => ({ value, label: t(`paper-station.contactScale.${value}`) })))
const orientations = computed(() => (['auto', 'portrait', 'landscape'] as const).map((value) => ({ value, label: t(`paper-station.orientation.${value}`) })))

const margin = computed(() => (setup.border === 'white' || setup.border === 'wide-bottom') && setup.layout !== 'contact')
const perforated = computed(() => source.format.value === '35mm' || source.format.value === 'half-frame')

function choose(value: typeof setup.layout) {
  page.value = 0
  setup.layout = value
}
</script>

<template>
  <UiPanel :title="t('paper-station.layout.title')">
    <UiSegments :model-value="setup.layout" :label="t('paper-station.layout.what')" :options="layouts" @update:model-value="choose" />

    <p v-if="setup.layout === 'grid' && !cells.length" class="hint">{{ t('paper-station.cell.tooSmall') }}</p>
    <template v-if="setup.layout === 'grid' && cells.length">
      <UiSelect v-model="cell" :label="t('paper-station.cell.label')" :options="cells" />
      <UiSegments v-model="setup.gridSource" :label="t('paper-station.gridSource.label')" :options="sources" />
    </template>

    <template v-if="setup.layout !== 'contact'">
      <UiSelect v-model="border" :label="t('paper-station.border.label')" :options="borders" />
      <UiSlider v-if="margin" v-model="setup.borderMm" :label="t('paper-station.border.width')" :min="1" :max="25" :step="0.5" unit="mm" :default="5" />
      <template v-if="border !== 'film'">
        <UiSegments v-model="setup.fit" :label="t('paper-station.fit.label')" :options="fits" />
        <UiSelect v-model="setup.line" :label="t('paper-station.line.label')" :options="lines" />
      </template>
      <UiToggle v-else-if="perforated" v-model="setup.sprockets" :label="t('paper-station.border.sprockets')" />
    </template>

    <template v-else>
      <UiSegments v-model="setup.contactScale" :label="t('paper-station.contactScale.label')" :options="scales" />
      <UiField v-slot="field" :label="t('paper-station.layout.contactTitle')">
        <input v-bind="field" v-model="setup.contactTitle" type="text" maxlength="60" :placeholder="t('paper-station.layout.noTitle')" />
      </UiField>
    </template>
    <UiToggle v-if="setup.layout === 'grid' && cells.length" v-model="setup.cropMarks" :label="t('paper-station.layout.cropMarks')" />

    <UiSegments v-model="setup.orientation" :label="t('paper-station.orientation.label')" :options="orientations" />
    <UiToggle v-if="medium.borderless" v-model="setup.allowTrim" :label="t('paper-station.layout.allowTrim')" :help="t('paper-station.layout.allowTrimHelp')" />
    <p v-if="usesRoll(setup)" class="hint">{{ t('paper-station.layout.rollFrames', source.frames.value.length) }}</p>
  </UiPanel>
</template>

<style scoped>
.hint {
  color: var(--ink-soft);
  font-size: var(--text-12);
}
</style>
