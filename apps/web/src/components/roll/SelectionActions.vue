<script setup lang="ts">
/** What can be done with the marked pictures. In the toolbar on wide screens, a bar at the bottom where the words would not fit there. */
import { useI18n } from 'vue-i18n'
import UiButton from '../ui/UiButton.vue'
import UiIcon from '../ui/UiIcon.vue'
import RollIcon from './RollIcon.vue'

export type SelectionCommand = 'open' | 'copy' | 'paste' | 'duplicate' | 'delete' | 'develop'

defineProps<{ selected: number; bar?: boolean }>()
const emit = defineEmits<{ command: [command: SelectionCommand] }>()
const { t } = useI18n()
</script>

<template>
  <div class="actions" :class="{ bar }" role="group" :aria-label="t('roll.action.group')">
    <UiButton v-if="selected === 1 && !bar" kind="quiet" @click="emit('command', 'open')">{{ t('roll.action.open') }}</UiButton>
    <UiButton kind="quiet" :disabled="selected !== 1" :title="t('roll.action.copyHelp')" @click="emit('command', 'copy')">
      <span class="item"><RollIcon name="copy" /><span>{{ t(bar ? 'roll.action.copyShort' : 'roll.action.copy') }}</span></span>
    </UiButton>
    <UiButton kind="quiet" :title="t('roll.action.pasteHelp')" @click="emit('command', 'paste')">
      <span class="item"><RollIcon name="paste" /><span>{{ t(bar ? 'roll.action.pasteShort' : 'roll.action.paste') }}</span></span>
    </UiButton>
    <UiButton kind="quiet" @click="emit('command', 'duplicate')">
      <span class="item"><RollIcon name="duplicate" /><span>{{ t('roll.action.duplicate') }}</span></span>
    </UiButton>
    <UiButton kind="quiet" @click="emit('command', 'delete')">
      <span class="item"><UiIcon name="trash" /><span>{{ t('roll.action.delete') }}</span></span>
    </UiButton>
    <UiButton kind="primary" @click="emit('command', 'develop')">
      <span class="item"><UiIcon name="developer" /><span>{{ t(bar ? 'roll.action.developShort' : 'roll.action.develop') }}</span></span>
    </UiButton>
  </div>
</template>

<style scoped>
.actions {
  display: flex;
  align-items: center;
  gap: var(--s1);
}
.item {
  display: flex;
  align-items: center;
  gap: var(--s2);
}
.actions :deep(.button) {
  padding-inline: var(--s3);
}
/* Whole words or nothing: the bar below takes over before they would have to break (German needs the most room). */
.actions:not(.bar) :deep(.text) {
  white-space: nowrap;
}
@media (max-width: 1239px) {
  .actions:not(.bar) .item .icon {
    display: none;
  }
}

/* The bar at the bottom: five keys of equal width, sign above word. */
.bar {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  align-items: stretch;
  gap: 2px;
  padding: var(--s1) max(var(--s1), env(safe-area-inset-right)) max(var(--s1), env(safe-area-inset-bottom)) max(var(--s1), env(safe-area-inset-left));
  background: var(--panel);
  border-top: 1px solid var(--groove);
}
.bar :deep(.button) {
  min-height: 56px;
  min-width: 0;
  padding: var(--s1) 0;
}
.bar .item {
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  overflow-wrap: anywhere;
  hyphens: auto;
}
/* A phone on its side has no height to spare: sign beside word. */
@media (max-height: 500px) {
  .bar :deep(.button) {
    min-height: var(--target);
  }
  .bar .item {
    flex-direction: row;
    justify-content: center;
    gap: var(--s2);
  }
}
</style>
