<script setup lang="ts">
/**
 * Side sheet on wide screens, bottom sheet on phones. Slot `actions` stays at the bottom edge.
 * The bottom sheet can also be pulled down by its head to close it.
 */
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

/* pull down to close */
let pull: { id: number; y: number; at: number; by: number } | undefined
function grab(event: PointerEvent) {
  if (event.button !== 0 || (event.target as Element).closest('button') || !matchMedia('(max-width: 719px)').matches) return
  pull = { id: event.pointerId, y: event.clientY, at: event.timeStamp, by: 0 }
  ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
  dialog.value!.style.transition = 'none'
}
function drag(event: PointerEvent) {
  if (!pull || event.pointerId !== pull.id) return
  pull.by = Math.max(0, event.clientY - pull.y)
  dialog.value!.style.transform = `translateY(${pull.by}px)`
}
function drop(event: PointerEvent) {
  if (!pull || event.pointerId !== pull.id) return
  const { by, at } = pull
  pull = undefined
  dialog.value!.style.transition = ''
  dialog.value!.style.transform = ''
  // far enough, or a short quick flick
  if (event.type === 'pointerup' && (by > 96 || (by > 24 && by / (event.timeStamp - at) > 0.5))) close()
}
</script>

<template>
  <dialog ref="dialog" class="sheet" :aria-labelledby="`${id}-title`" @pointerdown="modal.pointerdown" @click="modal.click" @cancel="modal.cancel" @close="modal.closed">
    <div class="inner">
      <header class="head" @pointerdown="grab" @pointermove="drag" @pointerup="drop" @pointercancel="drop">
        <h2 :id="`${id}-title`">{{ title }}</h2>
        <UiButton kind="quiet" icon="close" :aria-label="t('kit.close')" @click="close" />
      </header>
      <div class="body"><slot /></div>
      <footer v-if="$slots.actions" class="actions"><slot name="actions" /></footer>
    </div>
  </dialog>
</template>

<style scoped>
.sheet {
  position: fixed;
  inset: 0 0 0 auto;
  width: min(400px, 100%);
  height: 100%;
  max-width: 100%;
  max-height: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: var(--panel);
  color: var(--ink);
  overflow: hidden;
}
.sheet::backdrop {
  background: var(--scrim);
}
.inner {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: inherit;
}
.head {
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: var(--s2) var(--s2) var(--s2) var(--s4);
  border-bottom: 1px solid var(--groove);
}
.head h2 {
  flex: 1;
  min-width: 0;
  font-size: var(--text-20);
}
.body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: var(--s4);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--s2);
  padding: var(--s3) var(--s4) max(var(--s3), env(safe-area-inset-bottom));
  border-top: 1px solid var(--groove);
}
.sheet[open] {
  transition: transform var(--dur) var(--ease);
}
@starting-style {
  .sheet[open] { transform: translateX(100%); }
}

@media (max-width: 719px) {
  .sheet {
    inset: auto 0 0 0;
    width: 100%;
    height: fit-content;
    max-height: 88dvh;
    border-top: 2px solid var(--ink);
  }
  .inner {
    max-height: 88dvh;
  }
  .body {
    padding-bottom: max(var(--s4), env(safe-area-inset-bottom));
  }
  .head {
    position: relative;
    padding-top: var(--s3);
    touch-action: none;
  }
  /* the grip */
  .head::before {
    content: '';
    position: absolute;
    top: 6px;
    left: calc(50% - 20px);
    width: 40px;
    height: 4px;
    border-radius: var(--radius);
    background: var(--groove);
  }
  .inner > .actions :slotted(*) {
    flex: 1 1 auto;
  }
  @starting-style {
    .sheet[open] { transform: translateY(100%); }
  }
}
</style>
