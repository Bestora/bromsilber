<script setup lang="ts">
/** Dodging (holding light back) and burning (giving more): the areas of this print. They are moved on the picture itself. */
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { LocalExposure, PrintSettings } from '@bromsilber/engine/types/recipe'
import UiButton from '../ui/UiButton.vue'
import UiSegments from '../ui/UiSegments.vue'
import UiSlider from '../ui/UiSlider.vue'
import UiToggle from '../ui/UiToggle.vue'
import { newArea, SIZE_RANGE, STOPS_RANGE, withStops } from './areas.ts'
import { dodgeBurn } from './dodgeBurnState.ts'
import { stopsText } from './timing.ts'
import { useOutput } from './usePrint.ts'

const { t } = useI18n()
const { output, preview, set } = useOutput<PrintSettings>()
const areas = computed(() => output.value.local ?? [])
const shape = ref<LocalExposure['shape']>('circle')
const list = ref<HTMLElement>()
const adding = ref<HTMLElement>()

const replaced = (index: number, area: LocalExposure) => ({ local: areas.value.map((a, i) => (i === index ? area : a)) })
const percent = (v: number) => Math.round(v * 100)
const name = (area: LocalExposure, index: number) =>
  t(area.stops < 0 ? 'print-station.local.dodgeName' : 'print-station.local.burnName', { number: index + 1 })

function add(stops: number) {
  const next = [...areas.value, newArea(shape.value, stops, areas.value.length)]
  set({ local: next }, t(stops < 0 ? 'print-station.local.dodge' : 'print-station.local.burn'))
  dodgeBurn.selected = next.length - 1
  dodgeBurn.outlines = true
  // On a phone the new row and its controls appear below the fold.
  void nextTick(() => list.value?.lastElementChild?.scrollIntoView({ block: 'nearest' }))
}
function remove(index: number) {
  set({ local: areas.value.filter((_, i) => i !== index) }, t('print-station.local.remove'))
  dodgeBurn.selected = -1
  // The button that was pressed is gone: keyboard users go on with the neighbour, or start over.
  void nextTick(() => {
    const rows = list.value?.querySelectorAll<HTMLElement>('.pick')
    const next = rows?.[Math.min(index, rows.length - 1)] ?? adding.value?.querySelector('button')
    next?.focus()
  })
}
</script>

<template>
  <div class="local">
    <p class="about">{{ t('print-station.local.about') }}</p>
    <UiSegments
      v-model="shape" :label="t('print-station.local.shape')"
      :options="(['circle', 'gradient'] as const).map(value => ({ value, label: t(`print-station.local.${value}`) }))"
    />
    <div ref="adding" class="add">
      <UiButton icon="plus" @click="add(-1 / 2)">{{ t('print-station.local.dodge') }}</UiButton>
      <UiButton icon="plus" @click="add(1 / 2)">{{ t('print-station.local.burn') }}</UiButton>
    </div>

    <ol v-if="areas.length" ref="list" class="areas" role="list">
      <li v-for="(area, i) in areas" :key="i" :class="{ open: dodgeBurn.selected === i }">
        <div class="row">
          <button type="button" class="pick" :aria-expanded="dodgeBurn.selected === i" @click="dodgeBurn.selected = dodgeBurn.selected === i ? -1 : i">
            <span class="swatch" :class="area.shape" aria-hidden="true" />
            <span class="label">{{ name(area, i) }}<span class="kind">{{ t(`print-station.local.${area.shape}`) }}</span></span>
            <span class="stops">{{ stopsText(area.stops) }}</span>
          </button>
          <UiButton kind="quiet" icon="trash" :aria-label="t('print-station.local.removeName', { name: name(area, i) })" @click="remove(i)" />
        </div>
        <div v-if="dodgeBurn.selected === i" class="detail">
          <UiSlider
            :model-value="area.stops" :label="t('print-station.local.stops')" :min="STOPS_RANGE.min" :max="STOPS_RANGE.max" :step="STOPS_RANGE.step" :default="0"
            :unit="t('print-station.stops')" :format="stopsText"
            @preview="preview(replaced(i, withStops(area, $event)))" @update:model-value="set(replaced(i, withStops(area, $event)))"
          />
          <UiSlider
            :model-value="percent(area.size)" :label="t(area.shape === 'circle' ? 'print-station.local.radius' : 'print-station.local.length')"
            :min="percent(SIZE_RANGE.min)" :max="percent(SIZE_RANGE.max)" :step="1" unit="%"
            @preview="preview(replaced(i, { ...area, size: $event / 100 }))" @update:model-value="set(replaced(i, { ...area, size: $event / 100 }))"
          />
          <UiSlider
            v-if="area.shape === 'circle'" :model-value="percent(area.feather)" :label="t('print-station.local.softness')" :min="0" :max="100" :step="5" unit="%" :default="50"
            @preview="preview(replaced(i, { ...area, feather: $event / 100 }))" @update:model-value="set(replaced(i, { ...area, feather: $event / 100 }))"
          />
          <UiSlider
            v-else :model-value="area.angle ?? 0" :label="t('print-station.local.angle')" :min="0" :max="359" :step="1" unit="°" :default="0"
            @preview="preview(replaced(i, { ...area, angle: $event }))" @update:model-value="set(replaced(i, { ...area, angle: $event }))"
          />
        </div>
      </li>
    </ol>
    <UiToggle v-if="areas.length" v-model="dodgeBurn.outlines" :label="t('print-station.local.outlines')" />
  </div>
</template>

<style scoped>
.local {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.about {
  color: var(--ink-soft);
  font-size: var(--text-12);
}
.add {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.add > * {
  flex: 1 1 0;
  min-width: max-content;
}
.areas li {
  border-top: 1px solid var(--groove);
}
.areas li:last-child {
  border-bottom: 1px solid var(--groove);
}
.row {
  display: flex;
  align-items: center;
  gap: var(--s1);
}
.pick {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--s2);
  min-width: 0;
  min-height: 44px;
  padding: var(--s1) 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  text-align: left;
}
/* A dodging disc or a graded card, as a small drawing. */
.swatch {
  flex: none;
  width: 16px;
  height: 16px;
  border: 2px solid var(--ink);
}
.swatch.circle {
  border-radius: 50%;
}
.swatch.gradient {
  border-width: 6px 2px 1px;
}
.label {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  font-weight: 650;
  line-height: 1.2;
}
.kind {
  color: var(--ink-soft);
  font-size: var(--text-12);
  font-weight: 450;
}
.stops {
  font-size: var(--text-16);
  font-stretch: var(--condensed);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.open .stops {
  visibility: hidden;
}
.detail {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding-bottom: var(--s3);
}
</style>
