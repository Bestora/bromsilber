<script setup lang="ts">
/** `value` 0..1; a negative value or NaN means "working, no idea how long". */
import { computed, useId } from 'vue'
import { formatPercent } from '../../i18n.ts'

const props = defineProps<{ value: number; label: string }>()
const id = useId()
const known = computed(() => Number.isFinite(props.value) && props.value >= 0)
const share = computed(() => (known.value ? Math.min(1, props.value) : 0))
</script>

<template>
  <div class="progress">
    <div class="head">
      <span :id="id">{{ label }}</span>
      <span v-if="known" class="share">{{ formatPercent(share) }}</span>
    </div>
    <div class="groove" role="progressbar" :aria-labelledby="id" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="known ? Math.round(share * 100) : undefined">
      <div class="bar" :class="{ unknown: !known }" :style="known ? { transform: `scaleX(${share})` } : undefined" />
    </div>
  </div>
</template>

<style scoped>
.progress {
  min-width: 0;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--s3);
  margin-bottom: var(--s1);
  font-stretch: var(--condensed);
  font-weight: 500;
}
.share {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}
.groove {
  height: 6px;
  overflow: hidden;
  border-radius: 1px;
  background: var(--groove);
}
.bar {
  height: 100%;
  background: var(--ink);
  transform-origin: left;
  transition: transform var(--dur) linear;
}
.unknown {
  width: 30%;
  animation: advance 1.2s var(--ease) infinite;
}
@keyframes advance {
  from { transform: translateX(-100%); }
  to { transform: translateX(340%); }
}
@media (prefers-reduced-motion: reduce) {
  .unknown {
    width: 100%;
    background: repeating-linear-gradient(90deg, var(--ink) 0 8px, transparent 8px 14px);
  }
}
</style>
