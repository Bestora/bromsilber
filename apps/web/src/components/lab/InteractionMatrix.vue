<script setup lang="ts">
/**
 * Interimage effects: while one layer develops it releases inhibitor that slows the others. Every cell is one arrow, from the
 * layer of the column to the layer of the row; the heavier the arrow, the stronger the brake.
 */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import UiSlider from '@/components/ui/UiSlider.vue'
import { formatFixed } from '@/i18n.ts'
import { RANGES } from './film.ts'
import { layerName } from './names.ts'
import { css, transmittedRgb } from './spectra.ts'

const props = defineProps<{ film: FilmStock }>()
const emit = defineEmits<{ change: [film: FilmStock, commit: boolean] }>()
const { t } = useI18n()

const layers = computed(() =>
  props.film.emulsions.map(e => ({ lane: e.lane, name: layerName(e, t), colour: e.image.type === 'silver' ? '#000' : css(transmittedRgb(e.image.density, 1.4)) })),
)
const chosen = ref<[number, number]>()
const selected = computed(() => {
  const [i, j] = chosen.value ?? [0, Math.min(1, layers.value.length - 1)]
  return [Math.min(i, layers.value.length - 1), Math.min(j, layers.value.length - 1)] as const
})
const value = (i: number, j: number) => props.film.interimage.inhibition[layers.value[i].lane][layers.value[j].lane]
const sentence = (i: number, j: number) =>
  i === j ? t('lab.matrix.self', { name: layers.value[i].name }) : t('lab.matrix.pair', { from: layers.value[j].name, to: layers.value[i].name })

function set(v: number, commit: boolean) {
  const [i, j] = selected.value
  const to = layers.value[i].lane, from = layers.value[j].lane
  const inhibition = props.film.interimage.inhibition.map((row, a) => row.map((x, b) => (a === to && b === from ? v : x))) as FilmStock['interimage']['inhibition']
  emit('change', { ...props.film, interimage: { ...props.film.interimage, inhibition } }, commit)
}
/** Stroke of the arrow grows with the strength; nothing is drawn for no effect. */
const weight = (v: number) => (v <= 0 ? 0 : 1 + Math.min(1.5, v) * 4)
const direction = (i: number, j: number) => (i === j ? 'self' : i > j ? 'down' : 'up')
</script>

<template>
  <div class="matrix">
    <table :aria-label="t('lab.matrix.title')">
      <thead>
        <tr>
          <th scope="col"><span class="visually-hidden">{{ t('lab.matrix.corner') }}</span></th>
          <th v-for="(l, j) in layers" :key="j" scope="col">
            <i :style="{ background: l.colour }" aria-hidden="true" /><span class="visually-hidden">{{ l.name }}</span><span aria-hidden="true">{{ j + 1 }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, i) in layers" :key="i">
          <th scope="row"><i :style="{ background: row.colour }" aria-hidden="true" /><span>{{ i + 1 }}. {{ row.name }}</span></th>
          <td v-for="(_, j) in layers" :key="j">
            <button type="button" :aria-pressed="selected[0] === i && selected[1] === j" :aria-label="`${sentence(i, j)}: ${formatFixed(value(i, j), 2)}`" @click="chosen = [i, j]">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <g v-if="weight(value(i, j))" :stroke-width="weight(value(i, j))" fill="none" stroke="currentColor">
                  <path v-if="direction(i, j) === 'down'" d="M12 3v15M6.5 13l5.5 6 5.5-6" />
                  <path v-else-if="direction(i, j) === 'up'" d="M12 21V6M6.5 11l5.5-6 5.5 6" />
                  <path v-else d="M8 8a6 6 0 1 0 8 0M8 3v5H3" />
                </g>
                <circle v-else cx="12" cy="12" r="1.5" fill="currentColor" />
              </svg>
            </button>
          </td>
        </tr>
      </tbody>
    </table>
    <UiSlider
      :label="sentence(selected[0], selected[1])"
      :min="RANGES.inhibition.min"
      :max="RANGES.inhibition.max"
      :step="0.05"
      :model-value="value(selected[0], selected[1])"
      @preview="v => set(v, false)"
      @update:model-value="v => set(v, true)"
    />
  </div>
</template>

<style scoped>
.matrix {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
table {
  width: 100%;
  border-collapse: collapse;
}
th {
  padding: 0 var(--s1) var(--s1) 0;
  font-stretch: var(--condensed);
  font-weight: 500;
  font-size: var(--text-12);
  text-align: left;
  line-height: 1.15;
}
thead th {
  text-align: center;
  vertical-align: bottom;
}
th i {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: var(--s1);
  outline: 1px solid var(--ink);
}
td {
  width: var(--target);
  padding: 1px;
}
td button {
  display: grid;
  place-items: center;
  width: 100%;
  min-width: 32px;
  height: var(--target);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
}
td button[aria-pressed='true'] {
  background: var(--ink);
  color: var(--ink-inverse);
}
svg {
  width: 22px;
  height: 22px;
}
</style>
