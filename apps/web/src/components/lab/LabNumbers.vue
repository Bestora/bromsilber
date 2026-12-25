<script setup lang="ts">
/** What a film laboratory would measure on this film, and what is coated on it. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmCurves } from '@bromsilber/engine/contracts'
import { describeFilm } from '@bromsilber/engine/film/validate'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { formatFixed, formatNumber, formatUm } from '@/i18n.ts'
import { boxSpeed } from './numbers.ts'

const props = defineProps<{ film: FilmStock; curves?: FilmCurves }>()
const { t } = useI18n()

const content = computed(() => describeFilm(props.film))
const gamma = computed(() => (props.curves?.gamma.length ? props.curves.gamma.reduce((a, b) => a + b, 0) / props.curves.gamma.length : undefined))
const rows = computed(() => [
  { key: 'iso', value: props.curves ? (props.curves.speedIso > 0 ? formatNumber(boxSpeed(props.curves.speedIso), 0) : t('lab.numbers.none')) : '…', unit: 'ISO' },
  { key: 'grain', value: props.curves ? formatNumber(props.curves.rmsGranularity, 1) : '…', unit: 'RMS' },
  { key: 'contrast', value: gamma.value === undefined ? '…' : formatFixed(gamma.value, 2), unit: 'γ' },
  { key: 'crystals', value: formatNumber(content.value.crystalsPerFrame / 1e9, content.value.crystalsPerFrame < 1e10 ? 1 : 0), unit: t('lab.numbers.billion') },
  { key: 'silver', value: formatNumber(content.value.silverGm2, content.value.silverGm2 < 100 ? 1 : 0), unit: 'g/m²' },
  { key: 'thickness', value: formatUm(content.value.emulsionThicknessUm).replace(' µm', ''), unit: 'µm' },
])
</script>

<template>
  <dl class="numbers">
    <div v-for="row in rows" :key="row.key">
      <dt :title="t(`lab.numbers.${row.key}Help`)">{{ t(`lab.numbers.${row.key}`) }}</dt>
      <dd><strong>{{ row.value }}</strong> <span>{{ row.unit }}</span></dd>
    </div>
  </dl>
</template>

<style scoped>
.numbers {
  container-type: inline-size;
  display: grid;
  grid-template-columns: repeat(3, auto);
  justify-content: space-between;
  gap: var(--s3) var(--s2);
}
dt {
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  line-height: 1.2;
  overflow-wrap: anywhere;
  hyphens: auto;
}
dd {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
dd strong {
  font-size: clamp(var(--text-16), 7cqi, var(--text-20));
  font-stretch: var(--wide);
  font-weight: 800;
}
dd span {
  font-size: var(--text-12);
  font-stretch: var(--condensed);
}
</style>
