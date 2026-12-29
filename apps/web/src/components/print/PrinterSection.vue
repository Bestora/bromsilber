<script setup lang="ts">
/** Which printer and which paper is loaded. */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { PRINTERS } from '@bromsilber/printing/printers'
import { vCommitted } from '../ui/committed.ts'
import { UiButton, UiField, UiPanel, UiSelect } from '../ui/index.ts'
import { useLabels } from './labels.ts'
import { OTHER } from './options.ts'
import QuickSetup from './QuickSetup.vue'
import TestPageSheet from './TestPageSheet.vue'
import { medium, printer, setup } from './station.ts'

const { t } = useI18n()
const labels = useLabels()

const choice = (p: (typeof PRINTERS)[number]) => ({ value: p.id, label: p.name.replace(/\s*\(.*\)$/, '') })
const printers = computed(() => PRINTERS.filter((p) => !p.id.startsWith('xiaomi')).map(choice))
const groups = computed(() => [
  { label: 'Xiaomi', options: PRINTERS.filter((p) => p.id.startsWith('xiaomi')).map(choice) },
  { label: t('paper-station.printer.otherGroup'), options: [{ value: OTHER, label: t('paper-station.printer.other') }] },
])

const media = computed(() => printer.value.media.map((m) => ({ value: m.id, label: labels.medium(m) })))
const paper = computed({
  get: () => medium.value.id,
  set: (id: string) => (setup.media = { ...setup.media, [setup.printerId]: id }),
})

/** The maker's paper codes, which is what one buys. */
const codes = computed(() => (setup.printerId === OTHER ? undefined : /\(([^)]*[A-Z]{2}-?\d[^)]*)\)/.exec(medium.value.name)?.[1]))

const testing = ref(false)

const FIELDS = ['widthMm', 'heightMm', 'marginMm', 'dpi'] as const
function number(key: (typeof FIELDS)[number], event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber
  if (Number.isFinite(value)) setup.custom = { ...setup.custom, [key]: value }
}
</script>

<template>
  <UiPanel :title="t('paper-station.printer.title')">
    <QuickSetup />
    <UiSelect v-model="setup.printerId" :label="t('paper-station.printer.printer')" :options="printers" :groups="groups" />
    <div v-if="setup.printerId === OTHER" class="custom">
      <UiField v-for="key in FIELDS" :key="key" v-slot="field" :label="t(`paper-station.printer.${key}`)">
        <input v-bind="field" type="number" inputmode="decimal" min="0" v-committed="setup.custom[key]" @change="number(key, $event)" />
      </UiField>
    </div>
    <UiSelect v-else v-model="paper" :label="t('paper-station.printer.paper')" :options="media" />
    <p v-if="codes" class="hint">{{ t('paper-station.printer.codes', { codes }) }}</p>
    <p v-if="printer.unverified.length" class="hint">{{ t('paper-station.printer.estimates') }}</p>
    <UiButton icon="printer" @click="testing = true">{{ t('paper-station.test.open') }}</UiButton>
    <TestPageSheet v-model:open="testing" />
  </UiPanel>
</template>

<style scoped>
.custom {
  display: grid;
  grid-template-columns: 1fr 1fr;
  align-items: end;
  gap: var(--s2);
}
.hint {
  color: var(--ink-soft);
  font-size: var(--text-12);
}
</style>
