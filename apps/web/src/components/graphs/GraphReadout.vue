<!-- The values under the cursor, on a fixed line above the plot so that nothing covers the curves. -->
<script setup lang="ts">
import { paint } from './color.ts'
import type { ReadoutItem } from './types.ts'

defineProps<{ items: ReadoutItem[] }>()
</script>

<template>
  <dl class="readout">
    <div v-for="(item, i) in items" :key="i">
      <dt v-if="item.label">
        <svg v-if="item.color" width="20" height="8" aria-hidden="true">
          <g :class="paint(item.color, item.index).class" :style="paint(item.color, item.index).style">
            <path class="g-casing" d="M2 4H18" /><path class="g-line" d="M2 4H18" />
          </g>
        </svg>
        {{ item.label }}
      </dt>
      <dd v-if="item.value">{{ item.value }}</dd>
    </div>
  </dl>
</template>

<style scoped>
.readout { display: flex; flex-wrap: wrap; align-content: flex-start; gap: 2px 12px; min-height: 16px; margin: 0; font-size: 12px; line-height: 16px; }
.readout > div { display: flex; align-items: baseline; gap: 4px; white-space: nowrap; }
dt { display: flex; align-items: center; gap: 4px; align-self: center; color: var(--ink-soft); }
dd { margin: 0; font-weight: 700; }
</style>
