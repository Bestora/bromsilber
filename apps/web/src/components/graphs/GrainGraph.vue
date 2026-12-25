<!--
  Sizes of the silver halide crystals: how much of the film each diameter covers, and below the axis one crystal per
  population, drawn at the same scale in µm, from above and from the side.
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { CrystalPopulation, Emulsion } from '@bromsilber/engine/types/film'
import GrainPlot from './GrainPlot.vue'
import './graphs.css'
import { areaShare, diameterLimit } from './grain.ts'
import { formatNumber } from './scale.ts'
import { useWidth } from './useWidth.ts'

const props = defineProps<{
  /** One emulsion layer (emulsion lab) … */
  populations?: CrystalPopulation[]
  /** … or every layer of a film, one plot each on a shared scale. */
  emulsions?: Emulsion[]
  label?: string
}>()

const { t, locale } = useI18n()
const root = ref<HTMLElement | null>(null)
const width = useWidth(root)
const num = (v: number, digits: number) => formatNumber(v, locale.value, digits)

const groups = computed(() =>
  (props.emulsions?.map(e => ({ id: e.id, title: e.label, populations: e.crystals }))
  ?? [{ id: 'layer', title: '', populations: props.populations ?? [] }]).filter(g => g.populations.length))
const limit = computed(() => diameterLimit(groups.value.flatMap(g => g.populations)))

const description = computed(() => {
  if (!groups.value.length) return t('graphs.grain.empty')
  return groups.value.map(g => [g.title ? `${g.title}.` : '', ...g.populations.map(p => t('graphs.grain.describe', {
    name: p.label, diameter: num(p.diameterUm, 2), count: num(p.coveragePerUm2, 1), share: num(areaShare(p), 1),
    habit: t(`graphs.grain.habit.${p.habit}`), ratio: num(p.aspectRatio, p.aspectRatio % 1 ? 1 : 0),
  }))].filter(Boolean).join(' ')).join(' ')
})
</script>

<template>
  <figure ref="root" class="g-graph" :aria-label="label ?? t('graphs.grain.title')">
    <figcaption class="g-sr">{{ description }}</figcaption>
    <p v-if="!groups.length" class="empty" aria-hidden="true">{{ t('graphs.grain.empty') }}</p>
    <GrainPlot v-for="g in groups" :key="g.id" :title="g.title" :populations="g.populations" :limit="limit" :width="width" />
    <p v-if="groups.length" class="note" aria-hidden="true">{{ t('graphs.grain.views') }}</p>
  </figure>
</template>

<style scoped>
figure { margin: 0; gap: 16px; }
.note { margin: -12px 0 0; font-size: 12px; color: var(--ink-soft); }
.empty { margin: 0; padding: 24px 0; font-size: 14px; color: var(--ink-soft); }
</style>
