<script setup lang="ts">
/**
 * The one place where toasts appear. Mount once; show them with `useToasts().show({ text, action })`.
 * While a dialog or sheet is open they move into it, so that their buttons can still be pressed.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import UiButton from './UiButton.vue'
import { openModals } from './useModal.ts'
import { useToasts, type Toast } from './useToasts.ts'

const { toasts, dismiss, hold, release } = useToasts()
const { t } = useI18n()
const region = ref<HTMLElement>()
const host = computed(() => openModals.value.at(-1) ?? document.body)
const latest = computed(() => toasts.value.at(-1))

/* A popover lives in the top layer, above open sheets and dialogs. */
/* Moving the element closes the popover, so it is opened again after a move as well. */
watch(
  [() => latest.value?.id, host],
  () =>
    nextTick(() => {
      const element = region.value
      if (!element?.showPopover) return
      if (element.matches(':popover-open')) element.hidePopover()
      if (toasts.value.length) element.showPopover()
    }),
  { immediate: true, flush: 'post' },
)

function act(toast: Toast) {
  toast.action?.run()
  dismiss(toast.id)
}
</script>

<template>
  <Teleport :to="host">
    <!-- A live region has to be there before its text arrives; the popover is not rendered while it is closed. -->
    <div class="visually-hidden" role="status">
      <p v-if="latest" :key="latest.id">{{ latest.text }}</p>
    </div>
    <div ref="region" class="toasts" popover="manual">
      <div v-for="toast in toasts" :key="toast.id" class="toast" @pointerenter="hold(toast.id)" @pointerleave="release(toast.id)" @focusin="hold(toast.id)" @focusout="release(toast.id)">
        <p>{{ toast.text }}</p>
        <UiButton v-if="toast.action" class="act" @click="act(toast as Toast)">{{ toast.action.label }}</UiButton>
        <UiButton kind="quiet" icon="close" class="dismiss" :aria-label="t('kit.dismiss')" @click="dismiss(toast.id)" />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.toasts {
  position: fixed;
  inset: auto auto max(var(--s4), env(safe-area-inset-bottom)) 50%;
  transform: translateX(-50%);
  width: min(440px, calc(100% - var(--s6)));
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--toast-ink);
  overflow: visible;
}
/* On an upright phone the stations are along the bottom edge; messages stay above them. */
@media (max-width: 959px) and (orientation: portrait) {
  .toasts {
    bottom: calc(env(safe-area-inset-bottom) + var(--s12) + var(--s4));
  }
}
.toasts:popover-open {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.toast {
  display: flex;
  align-items: center;
  gap: var(--s2);
  padding: var(--s2) var(--s2) var(--s2) var(--s4);
  border: 1px solid var(--overlay-line);
  border-radius: var(--radius);
  background: var(--toast);
  color: var(--toast-ink);
  transition: opacity var(--dur) var(--ease), transform var(--dur) var(--ease);
}
@starting-style {
  .toast {
    opacity: 0;
    transform: translateY(8px);
  }
}
.toast p {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.act {
  flex: none;
  max-width: 45%;
}
/* turned around: the one thing to press stands out from the message */
.toast .act {
  background: var(--toast-ink);
  color: var(--toast);
}
.dismiss {
  flex: none;
  color: var(--toast-ink);
}
@media (hover: hover) {
  .dismiss:hover:not(:disabled) {
    background: color-mix(in srgb, var(--toast-ink) 20%, transparent);
  }
}
</style>
