<script setup lang="ts">
/** Tones of the whole frame, floating over the picture. */
import HistogramGraph from '../graphs/HistogramGraph.vue'
import type { Histogram } from './useLayers.ts'

defineProps<{ data?: Histogram; compact?: boolean }>()
</script>

<template>
  <div class="histogram" :class="{ compact }">
    <HistogramGraph :histogram="data" :height="compact ? 72 : 96" />
  </div>
</template>

<style scoped>
.histogram {
  width: 264px;
  max-width: 100%;
  padding: var(--s2);
  border-radius: var(--radius);
  background: var(--panel-raised);
}
.compact {
  width: 200px;
}
</style>
