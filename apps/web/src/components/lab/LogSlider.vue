<script setup lang="ts">
/**
 * A slider for quantities that span orders of magnitude (crystal sizes, counts, lifetimes): equal travel doubles the value,
 * and the number field takes the value itself. Looks and behaves like `UiSlider`.
 */
import { computed, ref, useId } from 'vue'
import { formatNumber } from '@/i18n.ts'

const props = defineProps<{ label: string; modelValue: number; min: number; max: number; unit?: string; digits?: number }>()
const emit = defineEmits<{ preview: [value: number]; 'update:modelValue': [value: number] }>()
const id = useId()

const STEPS = 1000
const lo = computed(() => Math.min(props.min, props.modelValue))
const hi = computed(() => Math.max(props.max, props.modelValue))
const position = computed(() => Math.round((Math.log(props.modelValue / lo.value) / Math.log(hi.value / lo.value)) * STEPS))
const valueAt = (p: number) => +(lo.value * (hi.value / lo.value) ** (p / STEPS)).toPrecision(3)
const write = (v: number) => formatNumber(v, v >= 100 ? 0 : v >= 10 ? 1 : (props.digits ?? 2) + (v < 0.1 ? 2 : 0))
const typed = ref<string>()

function commitTyped() {
  if (typed.value === undefined) return
  const v = Number(typed.value.trim().replace(',', '.'))
  typed.value = undefined
  if (Number.isFinite(v) && v > 0) emit('update:modelValue', Math.min(props.max * 4, Math.max(props.min / 4, v)))
}
const onRange = (event: Event, commit: boolean) => {
  const v = valueAt(Number((event.target as HTMLInputElement).value))
  if (commit) emit('update:modelValue', v)
  else emit('preview', v)
}
</script>

<template>
  <div class="log">
    <div class="head">
      <label :for="id" class="name">{{ label }}</label>
      <span class="readout">
        <input
          class="value"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          :aria-label="unit ? `${label} (${unit})` : label"
          :value="typed ?? write(modelValue)"
          @input="typed = ($event.target as HTMLInputElement).value"
          @change="commitTyped"
          @blur="commitTyped"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
        <span v-if="unit" class="unit">{{ unit }}</span>
      </span>
    </div>
    <input
      :id="id"
      class="range"
      type="range"
      min="0"
      :max="STEPS"
      step="1"
      :value="position"
      :aria-valuetext="unit ? `${write(modelValue)} ${unit}` : write(modelValue)"
      @input="onRange($event, false)"
      @change="onRange($event, true)"
    />
  </div>
</template>

<style scoped>
.log {
  --head: max(28px, calc(var(--target) - 12px));
  min-width: 0;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
  min-height: var(--head);
}
.name {
  font-stretch: var(--condensed);
  font-weight: 500;
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.readout {
  display: flex;
  align-items: baseline;
  flex: none;
  font-stretch: var(--condensed);
  font-variant-numeric: tabular-nums;
}
.value {
  width: 7ch;
  height: var(--head);
  padding: 0 var(--s1);
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  font-size: var(--text-16);
  font-weight: 700;
  text-align: right;
}
.value:hover {
  background: color-mix(in srgb, var(--panel-raised) 60%, transparent);
}
.value:focus {
  background: var(--panel-raised);
}
.unit {
  margin-left: 2px;
  color: var(--ink-soft);
}
.range {
  appearance: none;
  width: 100%;
  height: max(28px, var(--target));
  margin: 0;
  background: transparent;
  cursor: pointer;
  touch-action: pan-y;
}
.range::-webkit-slider-runnable-track {
  height: 4px;
  background: var(--groove);
}
.range::-moz-range-track {
  height: 4px;
  background: var(--groove);
}
.range::-webkit-slider-thumb {
  appearance: none;
  width: 10px;
  height: 22px;
  margin-top: -9px;
  border: 4px solid var(--ink);
  border-radius: var(--radius);
  background: var(--ink-inverse);
}
.range::-moz-range-thumb {
  width: 2px;
  height: 14px;
  border: 4px solid var(--ink);
  border-radius: var(--radius);
  background: var(--ink-inverse);
}
</style>
