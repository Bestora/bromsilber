<script setup lang="ts">
/** The enlarger timer, counted in f-stops: every press changes the time by the same visible step. */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { i18n } from '../../i18n.ts'
import UiButton from '../ui/UiButton.vue'
import UiSegments from '../ui/UiSegments.vue'
import { BASE_SECONDS, EXPOSURE_RANGE, nudge, printSeconds, stepName, stopCount, stopsText, TIMER_STEPS } from './timing.ts'

const props = defineProps<{ stops: number }>()
const emit = defineEmits<{ set: [stops: number] }>()
const { t } = useI18n()

const step = ref<number>(1 / 3)
const seconds = computed(() => {
  const value = printSeconds(props.stops)
  const digits = value < 100 ? 1 : 0
  return new Intl.NumberFormat(i18n.global.locale.value, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false }).format(value)
})
const neutral = computed(() => Math.abs(props.stops) < 0.005)
const meaning = computed(() =>
  neutral.value
    ? t('print-station.exposure.neutral', { base: BASE_SECONDS })
    : t(props.stops > 0 ? 'print-station.exposure.darker' : 'print-station.exposure.lighter', { stops: stopsText(props.stops) }, { plural: stopCount(props.stops) }))

function key(event: KeyboardEvent) {
  const direction = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : 0
  if (!direction) return
  event.preventDefault()
  emit('set', nudge(props.stops, step.value, direction))
}
</script>

<template>
  <div class="timer">
    <div class="face" role="group" :aria-label="t('print-station.exposure.time')" @keydown="key">
      <UiButton icon="minus" :aria-label="t('print-station.exposure.shorter')" :disabled="stops <= EXPOSURE_RANGE.min" @click="emit('set', nudge(stops, step, -1))" />
      <output class="reading" aria-live="polite">
        <span class="seconds t-box">{{ seconds }}<span class="unit"> s</span></span>
        <span class="meaning">{{ meaning }}</span>
      </output>
      <UiButton icon="plus" :aria-label="t('print-station.exposure.longer')" :disabled="stops >= EXPOSURE_RANGE.max" @click="emit('set', nudge(stops, step, 1))" />
    </div>
    <div class="steps">
      <UiSegments v-model="step" class="sizes" :label="t('print-station.exposure.step')" :options="TIMER_STEPS.map(value => ({ value, label: stepName(value) }))" />
      <!-- Always there, so that nothing moves under the thumb after the first press. -->
      <UiButton
        kind="quiet" icon="reset" class="back" :class="{ idle: neutral }" :aria-disabled="neutral"
        :aria-label="t('print-station.exposure.back', { base: BASE_SECONDS })" :title="t('print-station.exposure.back', { base: BASE_SECONDS })"
        @click="neutral || emit('set', 0)"
      />
    </div>
  </div>
</template>

<style scoped>
.timer {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.face {
  display: flex;
  align-items: center;
  gap: var(--s2);
}
.reading {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  min-width: 0;
  text-align: center;
}
.seconds {
  font-size: var(--text-44);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.unit {
  font-size: var(--text-20);
}
.meaning {
  color: var(--ink-soft);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
}
.steps {
  display: flex;
  align-items: flex-end;
  gap: var(--s2);
}
.sizes {
  flex: 1;
}
.back.idle {
  opacity: 0.35;
  cursor: default;
}
</style>
