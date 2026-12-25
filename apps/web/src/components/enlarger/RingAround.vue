<script setup lang="ts">
/**
 * A ring-around: the print in the middle and the same print with one filter moved around it, arranged as the colour circle.
 */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PrintSettings } from '@bromsilber/engine/types/recipe'
import UiButton from '../ui/UiButton.vue'
import UiSegments from '../ui/UiSegments.vue'
import BitmapSlice from './BitmapSlice.vue'
import { fitInside, pictureAspect, renderSize } from './fit.ts'
import { useElementSize } from './useElementSize.ts'
import { useOutput } from './usePrint.ts'
import { useVariants } from './useVariants.ts'
import { RING_ROWS, ringVariants, signed, type RingVariant } from './variants.ts'

const emit = defineEmits<{ done: [] }>()
const { t } = useI18n()
const { station, output, set } = useOutput<PrintSettings>()

const step = ref(10)
const variants = computed(() => ringVariants(output.value, step.value))
const rows = computed(() => {
  let index = 0
  return RING_ROWS.map(row => row.map(() => ({ index, variant: variants.value[index++] })))
})

const stage = ref<HTMLElement>()
const room = useElementSize(stage)
/** On a small screen the borders give way to the pictures, and the note keeps to one line when height is what is missing. */
const layout = computed(() => {
  const low = room.value.height < 400
  const tight = low || room.value.width < 420
  return { border: tight ? 3 : 5, gap: tight ? 4 : 8, note: low ? 20 : 34, low }
})
/** Three patches side by side and three rows of patch plus note have to fit. */
const shown = computed(() => {
  const { border, gap, note } = layout.value
  return fitInside(
    { width: (room.value.width - 2 * gap) / 3 - 2 * border, height: (room.value.height - 2 * gap) / 3 - note - border },
    pictureAspect(station.roll.current, station.darkroom.recipe!.frame))
})
const { bitmaps, failure, done, total, retry } = useVariants(() =>
  shown.value.width ? { outputs: variants.value.map(v => v.output), size: renderSize(shown.value, window.devicePixelRatio || 1) } : undefined)

const filterNote = (v: RingVariant) => v.changes.map(c => `${signed(c.delta)} ${t(`print-station.ring.short.${c.channel}`)}`).join(' ')

function take(v: RingVariant) {
  if (!v.current) set({ filters: v.output.filters }, t('print-station.ring.title'))
  emit('done')
}
</script>

<template>
  <div class="ring-around">
    <div class="controls">
      <UiSegments v-model="step" :label="t('print-station.ring.step')" :options="[5, 10, 20].map(value => ({ value, label: String(value) }))" />
    </div>

    <div ref="stage" class="stage">
      <div v-if="shown.width" class="ring" :class="{ low: layout.low }" :style="{ '--gap': `${layout.gap}px`, '--border': `${layout.border}px`, '--note': `${layout.note}px` }">
        <ul v-for="(row, r) in rows" :key="r" class="row" role="list">
          <li v-for="{ index, variant: v } in row" :key="`${step}-${v.shift}`">
            <button
              type="button" class="patch" :class="{ current: v.current }" :aria-current="v.current || undefined"
              :style="{ width: `${shown.width + 2 * layout.border}px` }" :disabled="!bitmaps[index]"
              :aria-label="v.current ? t('print-station.ring.keep') : t('print-station.ring.use', { look: t(`print-station.look.${v.shift}`), filter: filterNote(v) })"
              @click="take(v)"
            >
              <span class="picture" :style="{ height: `${shown.height}px` }"><BitmapSlice :bitmap="bitmaps[index]" /></span>
              <span class="caption">
                <span class="main">{{ v.current ? t('print-station.ring.now') : t(`print-station.look.${v.shift}`) }}</span>
                <span v-if="!v.current" class="sub">{{ filterNote(v) }}</span>
              </span>
            </button>
          </li>
        </ul>
      </div>
    </div>

    <div v-if="failure !== undefined" class="failure" role="alert">
      <p>{{ t('print-station.ring.failed') }} {{ failure }}</p>
      <UiButton icon="reset" @click="retry">{{ t('print-station.strip.retry') }}</UiButton>
    </div>
    <p v-else class="status" aria-live="polite">
      {{ done < total ? t('print-station.strip.developing', { done: done + 1, total }) : t('print-station.ring.tap') }}
    </p>
  </div>
</template>

<style src="./sheet.css" scoped></style>
<style scoped>
.ring {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--gap);
}
.row {
  display: flex;
  justify-content: center;
  gap: var(--gap);
}
.patch {
  display: block;
  padding: var(--border) var(--border) 0;
  border: 0;
  background: var(--paper);
  color: var(--pencil);
}
.patch.current {
  outline: 3px solid var(--ink);
}
.picture {
  display: block;
}
.caption {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-content: center;
  column-gap: var(--s2);
  height: var(--note);
  overflow: hidden;
  line-height: 1.15;
}
/* The filter values stay in the button's name for screen readers. */
.low .sub {
  display: none;
}
</style>
