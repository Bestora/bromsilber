<script setup lang="ts">
/**
 * A test strip as in the darkroom: one sheet, each stripe exposed or filtered a step apart. The notes under the stripes say
 * what each one got; tapping a stripe takes its setting.
 */
import { computed, ref, watch } from 'vue'
import { useElementSize } from './useElementSize.ts'
import { useI18n } from 'vue-i18n'
import type { PrintSettings } from '@bromsilber/engine/types/recipe'
import { formatNumber } from '../../i18n.ts'
import UiButton from '../ui/UiButton.vue'
import UiSegments from '../ui/UiSegments.vue'
import BitmapSlice from './BitmapSlice.vue'
import { fitInside, pictureAspect, renderSize } from './fit.ts'
import { printSeconds, stopsText } from './timing.ts'
import { useOutput } from './usePrint.ts'
import { useVariants } from './useVariants.ts'
import { gradeName, signed, stripVariants, type StripKind, type Variant } from './variants.ts'

const props = defineProps<{ kinds: StripKind[]; start: StripKind }>()
const emit = defineEmits<{ done: [] }>()
const { t } = useI18n()
const { station, output, set } = useOutput<PrintSettings>()

const kind = ref<StripKind>(props.start)
const STEPS: Record<StripKind, number[]> = { exposure: [1 / 6, 1 / 3, 1 / 2, 1], yellow: [5, 10, 20], magenta: [5, 10, 20], cyan: [5, 10, 20], grade: [1, 2] }
const step = ref(0)
watch(kind, value => (step.value = value === 'grade' ? 1 : STEPS[value][1]), { immediate: true })

function stepLabel(value: number): string {
  if (kind.value === 'exposure') return value === 1 / 6 ? '⅙' : stopsText(value).replace('+', '')
  if (kind.value === 'grade') return t(value === 1 ? 'print-station.strip.halfGrade' : 'print-station.strip.fullGrade')
  return String(value)
}

const stage = ref<HTMLElement>()
const room = useElementSize(stage)
/** White border of the sheet and the line of notes, CSS px. */
const BORDER = 12
const NOTES = 52 + 24
const shown = computed(() => fitInside(
  { width: room.value.width - 2 * BORDER, height: room.value.height - 2 * BORDER - NOTES },
  pictureAspect(station.roll.current, station.darkroom.recipe!.frame)))
/** A finger needs 44 px per stripe. */
const count = computed(() => Math.max(3, Math.min(7, Math.floor(shown.value.width / 52) | 1)))
const variants = computed(() => stripVariants(output.value, kind.value, step.value, count.value))
const { bitmaps, failure, done, total, retry } = useVariants(() =>
  shown.value.width ? { outputs: variants.value.map(v => v.output), size: renderSize(shown.value, window.devicePixelRatio || 1) } : undefined)

function note(v: Variant): { main: string; sub?: string } {
  if (kind.value === 'exposure') return { main: `${formatNumber(printSeconds(v.value), printSeconds(v.value) < 100 ? 1 : 0)} s`, sub: stopsText(v.value) }
  if (kind.value === 'grade') return { main: gradeName(v.value) }
  return { main: signed(v.value) }
}

/** For screen readers, where the stripe's note alone ("+10") would not say what it is. */
const spoken = (v: Variant) => (kind.value === 'exposure' ? note(v).main : `${t(`print-station.strip.kind.${kind.value}`)} ${note(v).main}`)

function take(v: Variant) {
  if (!v.current) {
    const values: Partial<PrintSettings> = kind.value === 'exposure' ? { exposure: v.value } : kind.value === 'grade' ? { grade: v.value } : { filters: v.output.filters }
    set(values, t('print-station.strip.title'))
  }
  emit('done')
}
</script>

<template>
  <div class="strip">
    <div class="controls">
      <UiSegments
        v-if="kinds.length > 1" v-model="kind" :label="t('print-station.strip.vary')"
        :options="kinds.map(value => ({ value, label: t(`print-station.strip.kind.${value}`) }))"
      />
      <UiSegments v-model="step" :label="t(`print-station.strip.step.${kind === 'exposure' ? 'stops' : kind === 'grade' ? 'grade' : 'filter'}`)" :options="STEPS[kind].map(value => ({ value, label: stepLabel(value) }))" />
    </div>

    <div ref="stage" class="stage">
      <div v-if="shown.width" class="sheet" :style="{ width: `${shown.width + 2 * BORDER}px` }">
        <ul class="stripes" role="list">
          <li v-for="(v, i) in variants" :key="`${kind}-${step}-${v.value}`">
            <button
              type="button" :class="{ current: v.current }" :aria-current="v.current || undefined" :disabled="!bitmaps[i]"
              :aria-label="t(v.current ? 'print-station.strip.keep' : 'print-station.strip.use', { value: spoken(v) })"
              @click="take(v)"
            >
              <span class="picture" :style="{ height: `${shown.height}px` }"><BitmapSlice :bitmap="bitmaps[i]" :from="i / variants.length" :to="(i + 1) / variants.length" /></span>
              <span class="note">
                <span class="ring"><span class="main">{{ note(v).main }}</span><span v-if="note(v).sub" class="sub">{{ note(v).sub }}</span></span>
              </span>
            </button>
          </li>
        </ul>
        <!-- What the print does from the left end to the right end. -->
        <p class="direction"><span>← {{ t(`print-station.strip.ends.${kind}.from`) }}</span><span>{{ t(`print-station.strip.ends.${kind}.to`) }} →</span></p>
      </div>
    </div>

    <div v-if="failure !== undefined" class="failure" role="alert">
      <p>{{ t('print-station.strip.failed') }} {{ failure }}</p>
      <UiButton icon="reset" @click="retry">{{ t('print-station.strip.retry') }}</UiButton>
    </div>
    <p v-else class="status" aria-live="polite">
      {{ done < total ? t('print-station.strip.developing', { done: done + 1, total }) : t('print-station.strip.tap') }}
    </p>
  </div>
</template>

<style src="./sheet.css" scoped></style>
<style scoped>
.stripes {
  display: flex;
}
.stripes li {
  flex: 1;
  min-width: 0;
}
.stripes button {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--pencil);
}
.stripes li + li .picture {
  border-left: 1px solid var(--paper);
}
.picture {
  display: block;
}
@media (hover: hover) {
  .stripes button:not(:disabled):hover .picture {
    outline: 2px solid var(--paper);
    outline-offset: -4px;
  }
}
.note {
  display: flex;
  justify-content: center;
  align-items: flex-start;
  height: 52px;
  padding-top: var(--s2);
}
</style>
