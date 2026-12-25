<script setup lang="ts">
/** Step 2: hand in the scan or the photo of the print. */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { UiButton, UiProgress, UiSegments } from '../../ui/index.ts'
import type { Calibration } from './session.ts'

const props = defineProps<{ calibration: Calibration }>()
const c = props.calibration
const { t } = useI18n()

/* Spelled out beside `image/*`: several systems do not count RAW and TIFF files as images. */
const ACCEPT = 'image/*,.tif,.tiff,.dng,.cr2,.cr3,.crw,.nef,.nrw,.arw,.srf,.sr2,.raf,.rw2,.rwl,.raw,.orf,.pef,.3fr,.fff,.iiq,.x3f'
const methods = computed(() => (['scanner', 'camera'] as const).map((value) => ({ value, label: t(`paper-station.wizard.method.${value}`) })))
const input = ref<HTMLInputElement>()
const dragging = ref(false)

function picked(event: Event) {
  const field = event.target as HTMLInputElement
  void c.read(field.files?.[0])
  field.value = ''
}
function dropped(event: DragEvent) {
  dragging.value = false
  void c.read(event.dataTransfer?.files[0])
}
</script>

<template>
  <section class="split">
    <div
      class="drop" :class="{ over: dragging }"
      @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="dropped"
    >
      <UiProgress v-if="c.busy" :value="-1" :label="c.busy" />
      <template v-else>
        <p class="want">{{ c.pages > 1 && c.nextPage !== undefined ? t('paper-station.wizard.loadPage', { page: c.nextPage + 1, pages: c.pages }) : t('paper-station.wizard.loadOne') }}</p>
        <UiButton kind="primary" icon="upload" @click="input?.click()">{{ t(`paper-station.wizard.choose.${c.method}`) }}</UiButton>
      </template>
      <input ref="input" class="visually-hidden" type="file" tabindex="-1" aria-hidden="true" :accept="ACCEPT" @change="picked" />
    </div>
    <div class="side">
      <UiSegments v-model="c.method" :label="t('paper-station.wizard.method.label')" :options="methods" />
      <ul class="rules">
        <li v-for="i in 3" :key="i">{{ t(`paper-station.wizard.${c.method}.${i}`) }}</li>
      </ul>
    </div>
  </section>
</template>

<style scoped src="./wizard.css"></style>
<style scoped>
.drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--s4);
  min-height: 220px;
  padding: var(--s5);
  border: 2px dashed var(--ink);
  border-radius: var(--radius);
  background: var(--card);
  text-align: center;
}
.drop > :deep(.progress) {
  width: min(280px, 100%);
}
.over {
  background: var(--panel-raised);
}
.want {
  font-size: var(--text-16);
  font-weight: 700;
}
</style>
