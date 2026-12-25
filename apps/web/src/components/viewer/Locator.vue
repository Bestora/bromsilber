<script setup lang="ts">
/** Where on the negative you are. Pressing it shows the whole frame again. */
import { useI18n } from 'vue-i18n'

defineProps<{ width: number; height: number; box: { x: number; y: number; width: number; height: number } }>()
defineEmits<{ fit: [] }>()
const { t } = useI18n()
</script>

<template>
  <button type="button" class="locator" :aria-label="t('viewer.locator')" :title="t('viewer.locator')" @click="$emit('fit')">
    <span class="frame" :style="{ width: `${width}px`, height: `${height}px` }" aria-hidden="true">
      <!-- Moved by transform, which needs no layout: it follows every step of a drag. -->
      <i class="here" :style="{ width: `${box.width}px`, height: `${box.height}px`, transform: `translate(${box.x}px, ${box.y}px)` }" />
    </span>
  </button>
</template>

<style scoped>
.locator {
  display: grid;
  place-items: center;
  min-width: var(--target);
  min-height: var(--target);
  padding: var(--s2);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
}
.frame {
  position: relative;
  box-sizing: content-box;
  border: 1px solid var(--ink);
  contain: layout style;
}
.here {
  position: absolute;
  top: 0;
  left: 0;
  background: var(--ink);
}
</style>
