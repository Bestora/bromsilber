<script setup lang="ts">
/** Step 1: print the chart, the same way the pictures will be printed. */
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { UiButton, UiIcon, UiProgress, UiSegments } from '../../ui/index.ts'
import { screenImage } from '../platform.ts'
import { run } from '../worker.ts'
import type { Calibration } from './session.ts'

const props = defineProps<{ calibration: Calibration }>()
const c = props.calibration
const { t } = useI18n()

const pageOptions = computed(() => [1, 2].map((value) => ({ value, label: t('paper-station.wizard.chartPages', value) })))
const info = shallowRef<{ patches: number; image: ImageData }>()
const canvas = ref<HTMLCanvasElement>()

let building = 0
async function build() {
  const turn = ++building
  c.tooSmall = false
  info.value = undefined
  try {
    const { preview, patches } = await run('chart', { media: c.paper, pages: c.pages, format: 'preview' })
    if (turn !== building) return
    info.value = { patches, image: screenImage(preview) }
  } catch (problem) {
    if (turn !== building) return
    if (/too small/.test((problem as Error).message)) c.tooSmall = true
    else c.error = t('paper-station.wizard.failed', { reason: (problem as Error).message })
  }
}
watch(() => c.pages, build, { immediate: true })
watch([canvas, info], () => {
  const element = canvas.value
  if (!element || !info.value) return
  element.width = info.value.image.width
  element.height = info.value.image.height
  element.getContext('2d')!.putImageData(info.value.image, 0, 0)
}, { flush: 'post' })
</script>

<template>
  <section class="split">
    <figure class="paper">
      <p v-if="c.tooSmall" class="hint">{{ t('paper-station.wizard.tooSmall') }}</p>
      <canvas v-else-if="info" ref="canvas" role="img" :aria-label="t('paper-station.wizard.chartImage', { patches: info.patches })" />
      <UiProgress v-else :value="-1" :label="t('paper-station.output.making')" />
      <figcaption v-if="info">{{ t('paper-station.wizard.patches', { patches: info.patches }) }}</figcaption>
    </figure>
    <div class="side">
      <p v-if="c.tooBigToScan" class="note"><UiIcon name="info" /><span>{{ t('paper-station.wizard.tooBig') }}</span></p>
      <ul class="rules">
        <li>{{ t('paper-station.wizard.rule.off') }}</li>
        <li>{{ t('paper-station.wizard.rule.same') }}</li>
        <li>{{ t('paper-station.wizard.rule.dry') }}</li>
      </ul>
      <UiSegments v-model="c.pages" :label="t('paper-station.wizard.pagesLabel')" :options="pageOptions" />
      <template v-if="!c.tooSmall">
        <UiButton v-for="i in c.pages" :key="i" icon="printer" :disabled="Boolean(c.busy)" @click="c.chartOutput('print', i - 1)">
          {{ c.pages > 1 ? t('paper-station.wizard.printPage', { page: i }) : t('paper-station.wizard.print') }}
        </UiButton>
        <UiButton icon="download" :disabled="Boolean(c.busy)" @click="c.chartOutput('pdf')">{{ t('paper-station.output.savePdf') }}</UiButton>
        <UiButton icon="download" :disabled="Boolean(c.busy)" @click="c.chartOutput('png')">{{ t('paper-station.wizard.savePng') }}</UiButton>
      </template>
    </div>
  </section>
</template>

<style scoped src="./wizard.css"></style>
<style scoped>
.paper canvas {
  min-height: 0;
  max-width: 100%;
  max-height: calc(100% - var(--s8));
  object-fit: contain;
  box-shadow: var(--print-shadow);
}
@media (max-width: 719px) {
  .paper canvas {
    max-height: 46dvh;
  }
}
</style>
