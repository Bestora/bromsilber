<script setup lang="ts">
/** A measure laid on the film: its length is exact for the film format and the zoom. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatUm } from '../../i18n.ts'

const props = defineProps<{ um: number; px: number }>()
const { t, locale } = useI18n()
const length = computed(() => (void locale.value, formatUm(props.um)))
</script>

<template>
  <div class="scale" role="img" :aria-label="t('viewer.scale', { length })">
    <svg :width="Math.round(px) + 2" height="12" aria-hidden="true">
      <path :d="`M1 0V12M1 6H${px + 1}M${px + 1} 0V12`" />
    </svg>
    <span class="length" aria-hidden="true">{{ length }}</span>
  </div>
</template>

<style scoped>
.scale {
  display: flex;
  align-items: center;
  gap: var(--s2);
  white-space: nowrap;
}
svg {
  max-width: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
}
.length {
  font-stretch: var(--condensed);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
</style>
