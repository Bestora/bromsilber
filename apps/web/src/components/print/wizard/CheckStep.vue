<script setup lang="ts">
/** Step 3: see what was found, patch by patch, before anything is calculated from it. */
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { UiIcon } from '../../ui/index.ts'
import { formatNumber } from '../../../i18n.ts'
import { patchMarks } from '../reading.ts'
import type { Calibration } from './session.ts'
import { useWarnings } from './warnings.ts'

const props = defineProps<{ calibration: Calibration }>()
const c = props.calibration
const { t } = useI18n()
const translate = useWarnings()

const canvas = ref<HTMLCanvasElement>()
const marks = computed(() => (c.shown ? patchMarks(c.shown.chart, c.shown.reading, c.shown.preview.scale) : []))
watch([canvas, () => c.shown], () => {
  const element = canvas.value
  if (!element || !c.shown) return
  const { width, height, data } = c.shown.preview
  element.width = width
  element.height = height
  element.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0)
}, { flush: 'post' })
</script>

<template>
  <section v-if="c.shown" class="split">
    <figure>
      <div class="frame">
        <canvas ref="canvas" role="img" :aria-label="t('paper-station.wizard.foundImage', { patches: marks.length })" />
        <svg :viewBox="`0 0 ${c.shown.preview.width} ${c.shown.preview.height}`" aria-hidden="true">
          <polygon v-for="(mark, i) in marks" :key="i" :points="mark.points" :style="{ fill: mark.read }" />
        </svg>
      </div>
      <figcaption>{{ t('paper-station.wizard.foundCaption') }}</figcaption>
    </figure>
    <div class="side">
      <p class="verdict"><UiIcon name="check" /><span>{{ t('paper-station.wizard.found', { patches: marks.length }) }}</span></p>
      <p>{{ t('paper-station.wizard.unevenness', { percent: formatNumber(c.shown.reading.unevenness, 1) }) }}</p>
      <ul v-if="c.shown.reading.warnings.length" class="warnings" role="list">
        <li v-for="w in translate(c.shown.reading.warnings)" :key="w"><UiIcon name="warning" /><span>{{ w }}</span></li>
      </ul>
    </div>
  </section>
</template>

<style scoped src="./wizard.css"></style>
<style scoped>
.frame {
  position: relative;
  min-height: 0;
  max-height: calc(100% - var(--s8));
  display: flex;
  justify-content: center;
}
.frame canvas {
  max-width: 100%;
  max-height: 100%;
}
.frame svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
/* Each square holds the colour that was read; its ring shows where. */
.frame polygon {
  stroke: white;
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}
@media (max-width: 719px) {
  .frame,
  .frame canvas {
    max-height: 46dvh;
  }
}
</style>
