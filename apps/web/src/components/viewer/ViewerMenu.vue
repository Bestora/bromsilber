<script setup lang="ts">
/**
 * A button that opens a short list above itself. Arrow keys, Home, End and Escape work as in a native menu. The list lies in the
 * browser's top layer: on a phone the box around the picture is shorter than the list and would cut it off.
 */
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue'
import UiButton from '../ui/UiButton.vue'
import UiIcon from '../ui/UiIcon.vue'

export interface MenuItem {
  id: string
  label: string
  /** Keyboard shortcut, shown on devices with a keyboard. */
  key?: string
  /** Set for items that can be on or off. */
  checked?: boolean
  role?: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox'
  /** A line above this item. */
  separated?: boolean
}

const props = defineProps<{ items: MenuItem[]; label: string; pressed?: boolean }>()
const emit = defineEmits<{ select: [id: string] }>()

const open = ref(false)
const root = ref<HTMLElement>()
const list = ref<HTMLElement>()
const id = useId()

/** Room for a check mark only in lists that have one. */
const checkable = computed(() => props.items.some(item => item.checked !== undefined))

const entries = () => [...(list.value?.querySelectorAll<HTMLButtonElement>('button') ?? [])]

function outside(e: Event) {
  if (!root.value?.contains(e.target as Node)) close(false)
}

/* Android's back gesture closes dialogs by itself, but not a list like this one: without a watcher it leaves the view. */
type Watcher = { onclose: (() => void) | null; destroy(): void }
let watcher: Watcher | undefined

function watchBack() {
  const CloseWatcher = (globalThis as { CloseWatcher?: new () => Watcher }).CloseWatcher
  watcher?.destroy()
  watcher = CloseWatcher && new CloseWatcher()
  if (watcher) watcher.onclose = () => close(true)
}

async function show(at: 'current' | 'first' | 'last' = 'current') {
  open.value = true
  // Now, while the tap still counts: only then does Back close this list and nothing under it.
  watchBack()
  document.addEventListener('pointerdown', outside, true)
  await nextTick()
  place()
  window.addEventListener('resize', dismiss)
  const all = entries()
  const checked = props.items.findIndex(item => item.role === 'menuitemradio' && item.checked)
  all[at === 'last' ? all.length - 1 : at === 'first' || checked < 0 ? 0 : checked]?.focus()
}

/** Above the button; where that is not enough room, down over it, so that every entry stays on screen. */
function place() {
  const node = list.value
  if (!node || !root.value) return
  node.showPopover?.()
  const button = root.value.getBoundingClientRect()
  const { offsetWidth: width, offsetHeight: height } = node
  const edge = 8
  node.style.top = `${Math.max(edge, Math.min(button.top - 4 - height, window.innerHeight - edge - height))}px`
  node.style.left = `${Math.max(edge, Math.min(button.right - width, window.innerWidth - edge - width))}px`
}

const dismiss = () => close(false)

function unlisten() {
  watcher?.destroy()
  watcher = undefined
  document.removeEventListener('pointerdown', outside, true)
  window.removeEventListener('resize', dismiss)
}

function close(refocus: boolean) {
  if (!open.value) return
  open.value = false
  unlisten()
  if (refocus) root.value?.querySelector<HTMLButtonElement>('button')?.focus()
}

function pick(item: MenuItem) {
  close(true)
  emit('select', item.id)
}

function onKey(e: KeyboardEvent) {
  const all = entries()
  const at = all.indexOf(document.activeElement as HTMLButtonElement)
  const step = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key]
  if (e.key === 'Escape') close(true)
  else if (e.key === 'Tab') return close(false)
  else if (step !== undefined) all[(step + all.length) % all.length]?.focus()
  // Letters and digits belong to nobody while a menu is open.
  e.stopPropagation()
  if (e.key === 'Escape' || step !== undefined) e.preventDefault()
}

onBeforeUnmount(unlisten)
</script>

<template>
  <div ref="root" class="menu">
    <UiButton
      kind="quiet" class="trigger" aria-haspopup="menu" :aria-expanded="open" :aria-controls="open ? id : undefined" :aria-label="label" :data-on="pressed || undefined"
      @click="open ? close(true) : show()" @keydown.down.prevent="show('first')" @keydown.up.prevent="show('last')"
    >
      <span class="face"><slot /><UiIcon name="chevron-up" class="chevron" /></span>
    </UiButton>
    <ul v-if="open" :id="id" ref="list" class="list" popover="manual" role="menu" :aria-label="label" @keydown="onKey">
      <li v-for="item in items" :key="item.id" role="none" :class="{ separated: item.separated }">
        <button type="button" class="item" tabindex="-1" :role="item.role ?? 'menuitem'" :aria-checked="item.role && item.role !== 'menuitem' ? !!item.checked : undefined" @click="pick(item)">
          <span v-if="checkable" class="mark"><UiIcon v-if="item.checked" name="check" /></span>
          <span class="words">{{ item.label }}</span>
          <kbd v-if="item.key" aria-hidden="true">{{ item.key }}</kbd>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.menu {
  position: relative;
}
.trigger {
  padding-inline: var(--s2);
  font-stretch: var(--condensed);
  font-variant-numeric: tabular-nums;
}
.trigger[data-on] {
  background: var(--panel-raised);
}
.face {
  display: inline-flex;
  align-items: center;
  gap: var(--s1);
  white-space: nowrap;
}
.chevron {
  --icon-size: 14px;
}
.list {
  position: fixed;
  inset: auto;
  z-index: 20;
  width: max-content;
  max-width: min(320px, calc(100vw - var(--s4)));
  max-height: calc(100dvh - var(--s4));
  margin: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--s1);
  list-style: none;
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
  color: var(--ink);
  box-shadow: 0 0 0 1px var(--groove);
}
.separated {
  margin-top: var(--s1);
  padding-top: var(--s1);
  border-top: 1px solid var(--groove);
}
.item {
  display: flex;
  align-items: center;
  gap: var(--s2);
  width: 100%;
  min-height: var(--target);
  padding: var(--s1) var(--s3);
  border: 0;
  border-radius: 1px;
  background: transparent;
  text-align: left;
}
.item:focus-visible {
  background: var(--ink);
  color: var(--ink-inverse);
}
/* only with a pointer: after a tap the list may open under the finger, which is not a choice */
@media (hover: hover) {
  .item:hover {
    background: var(--ink);
    color: var(--ink-inverse);
  }
}
.item:focus-visible {
  outline-offset: -2px;
  box-shadow: none;
}
.mark {
  width: 20px;
  flex: none;
}
.words {
  flex: 1;
}
kbd {
  margin-left: var(--s3);
  font: inherit;
  font-size: var(--text-12);
  font-stretch: var(--condensed);
}
@media (hover: none) {
  kbd {
    display: none;
  }
}
</style>
