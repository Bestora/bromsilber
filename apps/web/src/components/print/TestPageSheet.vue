<script setup lang="ts">
/** The test page: what it looks like, how to read it, and printing it exactly like a picture. */
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { testRulers } from '@bromsilber/printing/testpage'
import { UiButton, UiProgress, UiSheet } from '../ui/index.ts'
import { formatNumber } from '../../i18n.ts'
import { printPicture } from '../../platform/print.ts'
import { whileAwake } from '../../platform/wake-lock.ts'
import { useLabels } from './labels.ts'
import { canShare, download, screenImage } from './platform.ts'
import { shortName } from './quick.ts'
import { useShare } from './share.ts'
import { medium, printer } from './station.ts'
import { run } from './worker.ts'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
const { t } = useI18n()
const labels = useLabels()
const sharing = canShare()

const name = computed(() => (printer.value.id === 'custom' ? '' : shortName(printer.value.id)))
const rulers = computed(() => testRulers(medium.value))
/** What borderless printing is expected to cut, mm; an estimate from the printer's data. */
const expected = computed(() => {
  const o = medium.value.overscanMm
  return { sides: (o.left + o.right) / 2, ends: (o.top + o.bottom) / 2 }
})

const canvas = ref<HTMLCanvasElement>()
const preview = shallowRef<ImageData>()
const busy = ref(false)
const error = ref('')
const { ready, offer, drop } = useShare()

let turn = 0
watch(() => props.open && `${printer.value.id} ${medium.value.id} ${medium.value.widthMm} ${medium.value.heightMm}`, async (wanted) => {
  drop()
  error.value = ''
  preview.value = undefined
  const mine = ++turn
  if (!wanted) return
  try {
    const found = await run('testPage', { medium: medium.value, name: name.value, format: 'preview' })
    if (mine === turn) preview.value = screenImage(found.preview!)
  } catch (problem) {
    if (mine === turn) error.value = t('paper-station.output.failed', { reason: (problem as Error).message })
  }
}, { immediate: true })
watch([canvas, preview], () => {
  if (!canvas.value || !preview.value) return
  canvas.value.width = preview.value.width
  canvas.value.height = preview.value.height
  canvas.value.getContext('2d')!.putImageData(preview.value, 0, 0)
}, { flush: 'post' })

const fileName = () => `bromsilber test ${printer.value.id} ${medium.value.widthMm}x${medium.value.heightMm}.png`

async function output(how: 'print' | 'save' | 'share') {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const paper = medium.value
  try {
    await whileAwake(async () => {
      const { file } = await run('testPage', { medium: paper, name: name.value, format: 'png' })
      if (how === 'print') await printPicture(file!, paper)
      else if (how === 'save') download(file!, fileName())
      else if ((await offer(file!, fileName())) === 'failed') error.value = t('paper-station.output.shareFailed')
    })
  } catch (problem) {
    error.value = how === 'print' ? t('paper-station.output.printFailed') : t('paper-station.output.failed', { reason: (problem as Error).message })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UiSheet :open="open" :title="t('paper-station.test.title')" @update:open="emit('update:open', $event)">
    <div class="test">
      <figure>
        <canvas v-if="preview" ref="canvas" role="img" :aria-label="t('paper-station.test.image')" />
        <UiProgress v-else-if="!error" :value="-1" :label="t('paper-station.output.making')" />
        <figcaption>{{ labels.medium(medium) }}</figcaption>
      </figure>
      <p>{{ t('paper-station.test.intro') }}</p>
      <dl>
        <template v-if="rulers.across">
          <dt>{{ t('paper-station.test.size') }}</dt>
          <dd>{{ t('paper-station.test.sizeHow', rulers) }}</dd>
        </template>
        <dt>{{ t('paper-station.test.trim') }}</dt>
        <dd>
          {{ t('paper-station.test.trimHow') }}
          <span v-if="medium.borderless && expected.sides + expected.ends > 0">
            {{ t('paper-station.test.expected', { sides: formatNumber(expected.sides, 1), ends: formatNumber(expected.ends, 1) }) }}
          </span>
        </dd>
        <dt>{{ t('paper-station.test.tones') }}</dt>
        <dd>{{ t('paper-station.test.tonesHow') }}</dd>
        <dt>{{ t('paper-station.test.lines') }}</dt>
        <dd>{{ t('paper-station.test.linesHow') }}</dd>
      </dl>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="ready" role="status">{{ t('paper-station.output.ready', { name: ready.name }) }}</p>
    </div>
    <template #actions>
      <UiButton v-if="ready" kind="primary" icon="share" @click="offer(ready.blob, ready.name)">{{ t('paper-station.output.shareNow') }}</UiButton>
      <template v-else>
        <UiButton kind="primary" icon="printer" :busy="busy" @click="output('print')">{{ t('paper-station.test.print') }}</UiButton>
        <UiButton v-if="sharing" icon="share" :busy="busy" @click="output('share')">{{ t('paper-station.output.share') }}</UiButton>
      </template>
      <UiButton icon="download" :busy="busy" @click="output('save')">{{ t('paper-station.test.save') }}</UiButton>
    </template>
  </UiSheet>
</template>

<style scoped>
.test {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}
figure {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--s2);
  padding: var(--s4);
  background: var(--card);
}
figure > :deep(.progress) {
  width: min(220px, 100%);
}
canvas {
  max-width: 100%;
  max-height: 40dvh;
  box-shadow: var(--print-shadow);
}
figcaption {
  font-size: var(--text-12);
}
dt {
  font-weight: 700;
}
dd {
  margin-bottom: var(--s3);
}
.error {
  font-weight: 700;
}
</style>
