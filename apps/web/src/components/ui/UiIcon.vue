<script setup lang="ts">
import { computed } from 'vue'
import { icon, type IconName } from './icons.ts'

const props = defineProps<{ name: IconName }>()
const drawing = computed(() => icon(props.name))
</script>

<template>
  <svg class="icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
    <path v-if="drawing?.fill" :d="drawing.fill" class="fill" />
    <path :d="drawing?.d" />
  </svg>
</template>

<style scoped>
.icon {
  width: var(--icon-size, 20px);
  height: var(--icon-size, 20px);
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: square;
  stroke-linejoin: miter;
}
.fill {
  fill: currentColor;
  stroke: none;
}
</style>
