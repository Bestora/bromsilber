<script setup lang="ts">
/** The roll cannot be kept on this device: what that means, and the way to take the pictures along. */
import { useI18n } from 'vue-i18n'
import type { SaveProblem } from '../../contracts.ts'
import UiButton from '../ui/UiButton.vue'
import UiIcon from '../ui/UiIcon.vue'

defineProps<{ problem: SaveProblem; /** There are pictures that could be exported. */ exportable: boolean }>()
const emit = defineEmits<{ export: []; close: [] }>()
const { t } = useI18n()
</script>

<template>
  <section class="notice" role="alert">
    <UiIcon name="warning" class="mark" />
    <div class="words">
      <h2>{{ t(`roll.unsaved.${problem}.title`) }}</h2>
      <p>{{ t(`roll.unsaved.${problem}.text`) }}</p>
    </div>
    <UiButton v-if="exportable && problem !== 'blocked'" class="export" kind="primary" icon="download" @click="emit('export')">{{ t('roll.unsaved.export') }}</UiButton>
    <UiButton class="close" kind="quiet" icon="close" :aria-label="t('roll.action.close')" :title="t('roll.action.close')" @click="emit('close')" />
  </section>
</template>

<style scoped>
.notice {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--s2) var(--s3);
  padding: var(--s3) max(var(--s3), env(safe-area-inset-right)) var(--s3) max(var(--s3), env(safe-area-inset-left));
  background: var(--panel-raised);
  border-block: 1px solid var(--groove);
}
.mark {
  --icon-size: 24px;
  align-self: start;
}
h2 {
  font-size: var(--text-16);
}
.words p {
  max-width: 72ch;
  text-wrap: pretty;
}
.close {
  grid-column: 4;
  align-self: start;
}
@media (max-width: 719px) {
  .notice {
    grid-template-columns: auto minmax(0, 1fr) auto;
  }
  .close {
    grid-column: 3;
    grid-row: 1;
  }
  .export {
    grid-column: 1 / -1;
  }
}
</style>
