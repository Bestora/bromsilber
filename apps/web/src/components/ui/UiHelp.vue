<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import UiIcon from './UiIcon.vue'

/** The "what is this?" button next to a control name. The text itself is shown by the control, below its name. */
defineProps<{ about: string; controls: string }>()
const open = defineModel<boolean>({ required: true })
const { t } = useI18n()
</script>

<template>
  <button type="button" class="help" :aria-expanded="open" :aria-controls="controls" :aria-label="t('kit.explain', { name: about })" @click.stop="open = !open">
    <UiIcon name="info" />
  </button>
</template>

<style scoped>
.help {
  --icon-size: 14px;
  position: relative;
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  color: var(--ink-soft);
}
/* The finger gets 44 px, the layout keeps 24. */
.help::after {
  content: '';
  position: absolute;
  inset: -10px;
}
.help[aria-expanded='true'] {
  background: var(--ink);
  color: var(--ink-inverse);
}
</style>
