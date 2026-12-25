<script setup lang="ts">
import { useSlots } from 'vue'
import UiIcon from './UiIcon.vue'
import type { IconName } from './icons.ts'

/** Icon-only buttons (no slot content) need an `aria-label`. */
const props = withDefaults(defineProps<{ kind?: 'primary' | 'plain' | 'quiet'; icon?: IconName; busy?: boolean; disabled?: boolean }>(), {
  kind: 'plain',
  icon: undefined,
})
const slots = useSlots()
/* A busy button ignores presses but is not `disabled`: that would throw keyboard users back to the top of the page. */
function guard(event: Event) {
  if (!props.busy) return
  event.preventDefault()
  event.stopImmediatePropagation()
}
</script>

<template>
  <button type="button" class="button" :class="[kind, { square: !slots.default, busy }]" :disabled="disabled" :aria-disabled="busy || undefined" :aria-busy="busy || undefined" @click.capture="guard">
    <span v-if="busy" class="winding" aria-hidden="true"><i /><i /><i /></span>
    <UiIcon v-else-if="icon" :name="icon" />
    <span v-if="slots.default" class="text"><slot /></span>
  </button>
</template>

<style scoped>
.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--s2);
  min-height: var(--target);
  min-width: var(--target);
  max-width: 100%;
  padding: var(--s1) var(--s4);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
  color: var(--ink);
  font-weight: 600;
  line-height: 1.2;
  text-align: center;
  user-select: none;
  transition: background-color var(--dur) var(--ease), transform var(--dur) var(--ease);
}
.square {
  padding: 0;
  width: var(--target);
}
.text {
  min-width: 0;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.primary {
  background: var(--ink);
  color: var(--ink-inverse);
}
.quiet {
  background: transparent;
}
/* only where there is a pointer: on touch screens hover sticks after a tap */
@media (hover: hover) {
  .plain:hover:not(:disabled, .busy) {
    background: color-mix(in srgb, var(--panel-raised) 78%, var(--paper));
  }
  .primary:hover:not(:disabled, .busy) {
    background: color-mix(in srgb, var(--ink) 82%, var(--panel-raised));
  }
  .quiet:hover:not(:disabled, .busy) {
    background: color-mix(in srgb, var(--ink) 12%, transparent);
  }
}
.busy {
  cursor: progress;
}
.button:active:not(:disabled, .busy) {
  transform: translateY(1px);
}
/* Not available: an outline instead of a filled key, so that it does not rely on faded text alone. */
.button:disabled {
  background: transparent;
  color: var(--ink);
  box-shadow: inset 0 0 0 1px var(--groove);
  opacity: 0.5;
}
.button.quiet:disabled {
  box-shadow: none;
  opacity: 0.4;
}
/* Film being wound on: three perforations light up one after the other. */
.winding {
  display: inline-grid;
  grid-auto-flow: column;
  gap: 2px;
  width: 20px;
  justify-content: center;
}
.winding i {
  width: 4px;
  height: 8px;
  border-radius: 1px;
  background: currentColor;
  animation: wind 0.9s steps(1) infinite;
}
.winding i:nth-child(2) { animation-delay: 0.3s; }
.winding i:nth-child(3) { animation-delay: 0.6s; }
@keyframes wind {
  0% { opacity: 1; }
  33%, 100% { opacity: 0.3; }
}
</style>
