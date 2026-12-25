<script setup lang="ts">
/** Above the table: add pictures and switch the view; once something is marked, what can be done with it. */
import { useI18n } from 'vue-i18n'
import UiButton from '../ui/UiButton.vue'
import UiSegments from '../ui/UiSegments.vue'
import RollIcon from './RollIcon.vue'
import SelectionActions, { type SelectionCommand } from './SelectionActions.vue'
import type { TableMode } from './table.ts'

defineProps<{
  count: number
  /** "312 MB on this device". */
  storage?: string
  /** Storage is nearly full. */
  full?: boolean
  selected: number
  selecting: boolean
}>()
const mode = defineModel<TableMode>('mode', { required: true })

const emit = defineEmits<{
  add: []
  folder: []
  selecting: []
  clear: []
  all: []
  none: []
  command: [command: SelectionCommand]
}>()

const { t } = useI18n()
</script>

<template>
  <div class="toolbar" role="group" :aria-label="t('roll.toolbar.label')">
    <template v-if="selected || selecting">
      <UiButton kind="quiet" icon="close" :aria-label="t('roll.action.clear')" :title="t('roll.action.clear')" @click="emit('clear')" />
      <p class="count marked" aria-live="polite">{{ t('roll.selected', selected) }}</p>
      <!-- One button for both, so that it keeps the keyboard focus. -->
      <UiButton class="all" kind="quiet" @click="selected < count ? emit('all') : emit('none')">{{ t(selected < count ? 'roll.action.all' : 'roll.action.none') }}</UiButton>
      <SelectionActions v-if="selected" class="wide" :selected="selected" @command="emit('command', $event)" />
    </template>
    <template v-else>
      <p class="count">
        {{ t('roll.count', count) }}
        <span v-if="storage" class="storage" :class="{ full }">{{ storage }}</span>
      </p>
      <UiSegments
        v-model="mode"
        class="modes"
        :label="t('roll.view.label')"
        :options="[{ value: 'strips', label: t('roll.view.strips') }, { value: 'prints', label: t('roll.view.prints') }]"
      />
      <UiButton kind="quiet" class="choose" :aria-label="t('roll.action.select')" :title="t('roll.action.select')" @click="emit('selecting')">
        <RollIcon name="select" />
      </UiButton>
      <UiButton class="folder" @click="emit('folder')">
        <span class="with-icon"><RollIcon name="folder" />{{ t('roll.action.folder') }}</span>
      </UiButton>
      <UiButton class="add" kind="primary" icon="plus" :aria-label="t('roll.action.add')" @click="emit('add')">
        <span class="add-label">{{ t('roll.action.add') }}</span>
      </UiButton>
    </template>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-height: 56px;
  padding: var(--s2) max(var(--s3), env(safe-area-inset-right)) var(--s2) max(var(--s3), env(safe-area-inset-left));
  background: var(--panel);
}
.count {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: var(--s3);
  margin-right: auto;
  min-width: 0;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.marked {
  flex-wrap: nowrap;
  margin-right: var(--s2);
  white-space: nowrap;
}
/* Full ink: the soft one is too faint for small type under the safelight. */
.storage {
  color: var(--ink);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  font-weight: 500;
}
.storage.full {
  font-weight: 700;
}
.all {
  flex: none;
}
.modes {
  flex: none;
}
.modes :deep(legend) {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.with-icon {
  display: flex;
  align-items: center;
  gap: var(--s2);
}
.choose {
  padding: 0;
  width: var(--target);
}
.wide {
  margin-left: auto;
}

@media (max-width: 859px) {
  .folder,
  .storage {
    display: none;
  }
}
/* A computer has Ctrl, Shift and the mark in the corner of each frame; only fingers need a selection mode. */
@media (hover: hover) and (pointer: fine) {
  .choose {
    display: none;
  }
}
@media (pointer: coarse) {
  .folder {
    display: none;
  }
}
@media (max-width: 719px) {
  .add {
    width: var(--target);
    padding: 0;
  }
  .add-label {
    display: none;
  }
}
@media (max-width: 1099px) {
  .wide {
    display: none;
  }
}
@media (max-width: 439px) {
  .toolbar {
    gap: var(--s1);
  }
  .count {
    white-space: nowrap;
  }
  .modes :deep(.segment span) {
    padding-inline: var(--s2);
  }
}
@media (max-width: 379px) {
  .toolbar {
    padding-inline: var(--s2);
  }
  .count {
    font-size: var(--text-12);
  }
}
</style>
