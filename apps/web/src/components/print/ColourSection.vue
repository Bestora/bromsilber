<script setup lang="ts">
/** Who converts the colours: the printer, a paper profile or an own calibration; and what the preview shows of it. */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { profileId, useDataText } from '../../data-text.ts'
import { UiButton, UiDialog, UiPanel, UiSegments, UiSelect, UiToggle } from '../ui/index.ts'
import { formatNumber } from '../../i18n.ts'
import CalibrationWizard from './CalibrationWizard.vue'
import { profileName } from './library.ts'
import { OTHER } from './options.ts'
import { addProfile, calibrations, conversion, medium, printer, profiles, removeColour, setup } from './station.ts'

const { t } = useI18n()
const data = useDataText()

const value = computed({
  get: () => (conversion.value.kind === 'printer' ? 'printer' : setup.colour),
  set: (next: string) => (setup.colour = next),
})
const options = computed(() => [{ value: 'printer', label: t('paper-station.colour.printer') }])
const groups = computed(() => [
  { label: t('paper-station.colour.profiles'), options: profiles.value.map((p) => ({ value: `profile:${p.id}`, label: p.name })) },
  { label: t('paper-station.colour.calibrations'), options: calibrations.value.map((c) => ({ value: `calibration:${c.id}`, label: c.name })) },
].filter((g) => g.options.length))

const chosen = computed(() => {
  const c = conversion.value
  return c.kind === 'calibration' ? calibrations.value.find((x) => x.id === c.id) : undefined
})
/** A calibration only holds for the printer and paper it was measured on. */
const elsewhere = computed(() => {
  const found = chosen.value?.calibration
  if (!found) return false
  // Another size of the same kind of paper prints the same colours.
  const measuredOn = printer.value.media.find((m) => m.id === found.medium)
  return found.printer !== printer.value.id || measuredOn?.surface !== medium.value.surface
})

const intents = computed(() => (['relative', 'perceptual'] as const).map((v) => ({ value: v, label: t(`paper-station.colour.intent.${v}`) })))

const input = ref<HTMLInputElement>()
const fileError = ref('')
async function load(event: Event) {
  const field = event.target as HTMLInputElement
  const picked = field.files?.[0]
  field.value = ''
  if (!picked) return
  fileError.value = ''
  const bytes = new Uint8Array(await picked.arrayBuffer())
  // Header check only; the colour engine reads the whole file when it converts.
  const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (bytes.length < 132 || text(36) !== 'acsp') fileError.value = t('paper-station.colour.notProfile', { name: picked.name })
  else if (text(16) !== 'RGB ') fileError.value = t('paper-station.colour.notRgb', { name: picked.name })
  else await addProfile({ id: crypto.randomUUID(), name: profileName(bytes, picked.name), bytes, addedAt: Date.now() })
}

/* Asked in the app's own dialog: a system prompt would light up the room under the safelight. */
const doomed = ref<{ kind: 'profile' | 'calibration'; id: string; name: string }>()
function remove() {
  const c = conversion.value
  if (c.kind === 'printer') return
  const name = c.kind === 'profile' ? profiles.value.find((p) => p.id === c.id)?.name : chosen.value?.name
  doomed.value = { kind: c.kind, id: c.id, name: name ?? '' }
}
function removeNow() {
  const gone = doomed.value
  doomed.value = undefined
  if (gone) void removeColour(gone.kind, gone.id)
}

const wizard = ref(false)
</script>

<template>
  <UiPanel :title="t('paper-station.colour.title')">
    <UiSelect v-model="value" :label="t('paper-station.colour.source')" :options="options" :groups="groups" />
    <p v-if="conversion.kind === 'printer'" class="hint">{{ t('paper-station.colour.printerHint') }}</p>
    <p v-if="elsewhere" class="warn" role="status">{{ t('paper-station.colour.elsewhere') }}</p>
    <p v-if="chosen" class="hint">
      {{ t('paper-station.colour.quality', {
        after: formatNumber(chosen.calibration.quality.predictedCorrected, 1),
        before: formatNumber(chosen.calibration.quality.predictedUncorrected, 1),
      }) }}
    </p>
    <template v-if="conversion.kind !== 'printer'">
      <UiSegments v-if="conversion.kind === 'profile'" v-model="setup.intent" :label="t('paper-station.colour.intent.label')" :options="intents" />
      <UiToggle v-model="setup.softProof" :label="t('paper-station.colour.softProof')" />
      <UiToggle v-if="conversion.kind === 'profile' && setup.softProof" v-model="setup.paperSim" :label="t('paper-station.colour.paperSim')" />
      <UiToggle v-model="setup.gamut" :label="t('paper-station.colour.gamut')" />
    </template>

    <div class="actions">
      <UiButton v-if="setup.printerId !== OTHER" icon="printer" @click="wizard = true">{{ t('paper-station.colour.calibrate') }}</UiButton>
      <UiButton icon="upload" @click="input?.click()">{{ t('paper-station.colour.load') }}</UiButton>
      <UiButton v-if="conversion.kind !== 'printer'" kind="quiet" icon="trash" @click="remove">{{ t('paper-station.colour.remove') }}</UiButton>
      <input ref="input" class="visually-hidden" type="file" accept=".icc,.icm" tabindex="-1" aria-hidden="true" @change="load" />
    </div>
    <p v-if="fileError" class="warn" role="alert">{{ fileError }}</p>

    <details v-if="printer.colour.iccProfiles.length" class="links">
      <summary>{{ t('paper-station.colour.where') }}</summary>
      <p class="hint">{{ t('paper-station.colour.whereHint') }}</p>
      <ul role="list">
        <li v-for="link in printer.colour.iccProfiles" :key="link.url">
          <a :href="link.url" target="_blank" rel="noopener noreferrer">{{ data.name('profiles', { id: profileId(link.name), name: link.name }) }}</a>
        </li>
      </ul>
    </details>

    <CalibrationWizard v-if="wizard" @close="wizard = false" />
    <UiDialog :open="Boolean(doomed)" :title="t('paper-station.colour.removeTitle')" @close="doomed = undefined">
      <p>{{ t('paper-station.colour.confirmRemove', { name: doomed?.name }) }}</p>
      <template #actions>
        <UiButton autofocus @click="doomed = undefined">{{ t('paper-station.cancel') }}</UiButton>
        <UiButton kind="primary" icon="trash" @click="removeNow">{{ t('paper-station.colour.remove') }}</UiButton>
      </template>
    </UiDialog>
  </UiPanel>
</template>

<style scoped>
.hint,
.links {
  color: var(--ink-soft);
  font-size: var(--text-12);
}
.warn {
  font-size: var(--text-12);
  font-weight: 700;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
summary {
  display: list-item;
  min-height: var(--target);
  align-content: center;
  color: var(--ink);
  cursor: pointer;
}
.links li {
  display: flex;
  align-items: center;
  min-height: var(--target);
  overflow-wrap: anywhere;
}
/* A translated note runs over several lines: without room the next link reads as part of it. */
.links li + li {
  margin-top: var(--s3);
}
</style>
