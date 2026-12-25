<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import UiDialog from '../ui/UiDialog.vue'
import { keyLabel, SHORTCUT_GROUPS } from './shortcuts.ts'

const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const mac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '')
</script>

<template>
  <UiDialog v-model:open="open" class="keys-dialog" :title="t('shell.shortcuts.title')">
    <div class="groups">
      <section v-for="group in SHORTCUT_GROUPS" :key="group.id" class="group">
        <h3>{{ t(`shell.shortcuts.group.${group.id}`) }}</h3>
        <dl>
          <div v-for="row in group.rows" :key="row.id" class="row">
            <dt>{{ t(`shell.shortcuts.${row.id}`) }}</dt>
            <dd>
              <template v-for="(combination, i) in row.keys" :key="i">
                <span v-if="i" class="to">{{ t(row.range ? 'shell.shortcuts.to' : 'shell.shortcuts.or') }}</span>
                <kbd v-for="key in combination" :key="key">{{ key === 'Shift' && !mac ? t('shell.shortcuts.shift') : keyLabel(key, mac) }}</kbd>
              </template>
            </dd>
          </div>
        </dl>
      </section>
    </div>
  </UiDialog>
</template>

<style scoped>
.group {
  break-inside: avoid;
}
.group + .group {
  margin-top: var(--s5);
}
/* Two columns where there is room, so that the whole list is seen at once. */
@media (min-width: 800px) {
  .keys-dialog.keys-dialog {
    width: 760px;
  }
  .groups {
    columns: 2;
    column-gap: var(--s8);
  }
  .group + .group {
    margin-top: 0;
  }
  .group {
    padding-bottom: var(--s5);
  }
}
h3 {
  margin-bottom: var(--s2);
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  min-height: 32px;
  border-top: 1px solid var(--groove);
}
dt {
  min-width: 0;
  padding-block: var(--s1);
  overflow-wrap: anywhere;
  hyphens: auto;
}
dd {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--s1);
  margin: 0;
}
kbd {
  --h: 24px;
  display: grid;
  place-items: center;
  min-width: var(--h);
  height: var(--h);
  padding: 0 var(--s2);
  border-radius: var(--radius-perf);
  background: var(--panel-raised);
  font: inherit;
  font-stretch: var(--condensed);
  font-weight: 600;
}
.to {
  color: var(--ink-soft);
}
</style>
