<script setup lang="ts">
/**
 * A balance control that shows where the picture goes: the word and colour at each end name the look, not the filter.
 * Used for the colour head of the enlarger and for the scanner's colour balance.
 */
import { useId } from 'vue'
import { useI18n } from 'vue-i18n'
import UiSlider from '../ui/UiSlider.vue'

export type Hue = 'red' | 'green' | 'blue' | 'cyan' | 'magenta' | 'yellow'

defineProps<{
  label: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  format?: (value: number) => string
  /** Look of the picture at the left and right end of the dial. No left colour: the dial starts with the filter out. */
  ends: [Hue | undefined, Hue]
}>()
const emit = defineEmits<{ preview: [value: number]; set: [value: number] }>()
const { t } = useI18n()
const id = useId()
</script>

<template>
  <!-- the group reads out which way the picture goes when focus comes to the dial -->
  <div class="dial" role="group" :aria-label="label" :aria-describedby="id">
    <UiSlider
      :model-value="value" :label="label" :min="min" :max="max" :step="step" :unit="unit" :format="format" :default="0"
      @preview="emit('preview', $event)" @update:model-value="emit('set', $event)"
    />
    <div class="ends" aria-hidden="true">
      <span v-if="ends[0]"><i class="chip" :class="ends[0]" />{{ t(`print-station.look.${ends[0]}`) }}</span>
      <span v-else>{{ t('print-station.look.out') }}</span>
      <span>{{ t(`print-station.look.${ends[1]}`) }}<i class="chip" :class="ends[1]" /></span>
    </div>
    <p :id="id" class="visually-hidden">
      {{ ends[0]
        ? t('print-station.look.direction', { left: t(`print-station.look.${ends[0]}`), right: t(`print-station.look.${ends[1]}`) })
        : t('print-station.look.directionUp', { right: t(`print-station.look.${ends[1]}`) }) }}
    </p>
  </div>
</template>

<style scoped>
.ends {
  display: flex;
  justify-content: space-between;
  gap: var(--s2);
  margin-top: calc(var(--s1) * -1);
  color: var(--ink-soft);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
}
.ends span {
  display: inline-flex;
  align-items: center;
  gap: var(--s1);
}
.chip {
  width: 16px;
  height: 8px;
  border-radius: 2px;
}
/* The colours of light and dye: they belong to the print, so they are the same in every theme. */
.red { background: #d93a2b; }
.green { background: #2f9e44; }
.blue { background: #2b4fd9; }
.cyan { background: #00a6c8; }
.magenta { background: #c92a82; }
.yellow { background: #f2cf00; }
/* Under the safelight nothing but red may light up; the words stay. */
:global([data-theme='safelight'] .dial .chip) {
  display: none;
}
</style>
