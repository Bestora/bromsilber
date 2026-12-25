<script setup lang="ts">
/** A question or a short task in front of everything. Put the buttons in slot `actions`, the main one last. */
import { ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import UiButton from './UiButton.vue'
import { useModal } from './useModal.ts'

const props = defineProps<{ open: boolean; title: string }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; close: [] }>()
const { t } = useI18n()
const id = useId()
const dialog = ref<HTMLDialogElement>()
function close() {
  emit('update:open', false)
  emit('close')
}
const modal = useModal(dialog, () => props.open, close)
</script>

<template>
  <dialog ref="dialog" class="dialog" :aria-labelledby="`${id}-title`" @pointerdown="modal.pointerdown" @click="modal.click" @cancel="modal.cancel" @close="modal.closed">
    <div class="inner">
      <header class="head">
        <h2 :id="`${id}-title`">{{ title }}</h2>
        <UiButton kind="quiet" icon="close" :aria-label="t('kit.close')" @click="close" />
      </header>
      <div class="body"><slot /></div>
      <footer v-if="$slots.actions" class="actions"><slot name="actions" /></footer>
    </div>
  </dialog>
</template>

<style scoped>
.dialog {
  width: min(440px, calc(100% - var(--s8)));
  max-height: calc(100dvh - var(--s8));
  margin: auto;
  padding: 0;
  border: 1px solid var(--overlay-line);
  border-radius: var(--radius);
  background: var(--panel);
  color: var(--ink);
}
.dialog::backdrop {
  background: var(--scrim);
}
.inner {
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - var(--s8));
}
.head {
  display: flex;
  align-items: flex-start;
  gap: var(--s3);
  padding: var(--s2) var(--s2) 0 var(--s5);
}
.head h2 {
  flex: 1;
  min-width: 0;
  padding-top: var(--s3);
  font-size: var(--text-20);
}
.body {
  min-height: 0;
  overflow: auto;
  padding: var(--s3) var(--s5) var(--s5);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--s2);
  padding: 0 var(--s5) var(--s5);
}
/* On a phone the answers take the full width instead of forming a staircase. */
@media (max-width: 719px) {
  .inner > .actions :slotted(*) {
    flex: 1 1 auto;
  }
}
.dialog[open] {
  transition: opacity var(--dur) var(--ease), transform var(--dur) var(--ease);
}
@starting-style {
  .dialog[open] {
    opacity: 0;
    transform: translateY(8px);
  }
}
</style>
