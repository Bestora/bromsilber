<script setup lang="ts">
/** "Save file": the developed picture as JPEG, PNG or TIFF. */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { UiButton, UiPanel, UiProgress, UiSegments, UiSelect, UiSlider, useToasts } from '../ui/index.ts'
import { formatNumber, formatPercent } from '../../i18n.ts'
import { whileAwake } from '../../platform/wake-lock.ts'
import { DEVELOP_LIMIT } from '@bromsilber/engine/contracts'
import type { OutputSpace } from '@bromsilber/engine/types/image'
import { crystalsOnFrame } from '../film/traits.ts'
import { DEPTHS, estimateBytes, exportOptions, fileName, normalise, outputSize, spacesFor, type Depth, type FileFormat } from './files.ts'
import { canShare, download, formatBytes } from './platform.ts'
import { useShare } from './share.ts'
import { usePrintSource } from './source.ts'
import { file } from './station.ts'

const { t } = useI18n()
const toasts = useToasts()
const source = usePrintSource()

function set<K extends keyof typeof file>(key: K, value: (typeof file)[K]) {
  Object.assign(file, normalise({ ...file, [key]: value }))
}

const formats = [{ value: 'jpeg', label: 'JPEG' }, { value: 'png', label: 'PNG' }, { value: 'tiff', label: 'TIFF' }]
const grains = computed(() => (['crystals', 'fast'] as const).map((value) => ({ value, label: t(`paper-station.file.grains.${value}`) })))
const depths = computed(() => DEPTHS[file.format].map((value) => ({ value, label: t(value === 32 ? 'paper-station.file.float' : 'paper-station.file.bit', { bits: value }) })))
const spaces = computed(() => spacesFor(file.bits).map((value) => ({ value, label: t(`paper-station.space.${value}`) })))

const photo = computed(() => {
  const p = source.photo.value
  return p?.width && p.height ? { width: p.width, height: p.height } : undefined
})
const sizes = computed(() => {
  const full = photo.value
  const long = full ? Math.max(full.width, full.height) : Infinity
  const label = (maxSide: number) => {
    if (!full) return maxSide ? t('paper-station.file.longSide', { px: maxSide }) : t('paper-station.file.full')
    const { width, height } = outputSize(full, maxSide)
    return maxSide ? `${width} × ${height} px` : t('paper-station.file.fullPx', { width, height })
  }
  return [0, 4096, 3000, 2048, 1080].filter((m) => m < long).map((value) => ({ value, label: label(value) }))
})
const maxSide = computed({
  get: () => (sizes.value.some((s) => s.value === file.maxSide) ? file.maxSide : 0),
  set: (v: number) => (file.maxSide = v),
})
/** Crystals on one pixel. On a small photo there are so many that the engine calculates them together. */
const crowd = computed(() => {
  const film = source.film?.value
  return film && photo.value ? crystalsOnFrame(film, source.format.value) / (photo.value.width * photo.value.height) : 0
})
const grainHelp = computed(() =>
  file.grain === 'crystals' && crowd.value > DEVELOP_LIMIT
    ? t('paper-station.file.grainHelp.crowd', { count: formatNumber(Math.round(crowd.value / 1000) * 1000, 0) })
    : t(`paper-station.file.grainHelp.${file.grain}`))
const resolutions = [150, 240, 300, 360, 600].map((value) => ({ value, label: `${value} dpi` }))

const size = computed(() => (photo.value ? outputSize(photo.value, maxSide.value) : undefined))
const printed = computed(() => size.value && t('paper-station.file.printSize', {
  width: formatNumber((size.value.width / file.dpi) * 2.54, 1),
  height: formatNumber((size.value.height / file.dpi) * 2.54, 1),
  dpi: file.dpi,
}))
const bytes = computed(() => size.value && formatBytes(estimateBytes(size.value, file), formatNumber))
const name = computed(() => fileName(source.photo.value?.fileName ?? '', source.filmName.value ?? '', source.pushStops.value, file.format))

/** Saving needs a photo whose camera file has been read. */
const usable = computed(() => Boolean(source.photo.value && !source.photo.value.loading))
const progress = ref<number>()
const error = ref('')
let abort: AbortController | undefined
const sharing = canShare()

const { ready, offer, drop } = useShare()
watch(() => [JSON.stringify(file), source.revision.value].join(), drop)

/* The buttons make way for the progress bar; a keyboard stays where its work is. */
const result = ref<HTMLElement>()
async function focus(selector: string) {
  await nextTick()
  result.value?.querySelector<HTMLElement>(selector)?.focus()
}

async function deliver(blob: Blob, target: string) {
  if ((await offer(blob, target)) === 'failed') error.value = t('paper-station.output.shareFailed')
}

function keep(blob: Blob, target: string) {
  download(blob, target)
  drop()
  toasts.show({ text: t('paper-station.output.saved', { name: target }) })
}

async function save(how: 'download' | 'share') {
  const mine = (abort = new AbortController())
  const held = result.value?.contains(document.activeElement) ?? false
  drop()
  progress.value = 0
  error.value = ''
  const target = name.value
  if (held) void focus('[data-cancel]')
  try {
    const blob = await whileAwake(() => source.exportFile(exportOptions({ ...file, maxSide: maxSide.value }), (p) => (progress.value = p), mine.signal))
    if (mine.signal.aborted) return
    if (how === 'share') await deliver(blob, target)
    else keep(blob, target)
  } catch (problem) {
    if (!mine.signal.aborted) error.value = t('paper-station.output.failed', { reason: problem instanceof Error ? problem.message : String(problem) })
  } finally {
    if (abort === mine) {
      progress.value = undefined
      if (held) void focus(ready.value ? '[data-share]' : `[data-action="${how}"]`)
    }
  }
}

function cancel() {
  abort?.abort()
  progress.value = undefined
  void focus('[data-action="download"]')
}
onBeforeUnmount(() => abort?.abort())
</script>

<template>
  <div>
    <UiPanel :title="t('paper-station.file.title')">
      <UiSegments :model-value="file.format" :label="t('paper-station.file.format')" :options="formats" @update:model-value="set('format', $event as FileFormat)" />
      <UiSegments v-if="depths.length > 1" :model-value="file.bits" :label="t('paper-station.file.depth')" :options="depths" @update:model-value="set('bits', $event as Depth)" />
      <UiSlider v-if="file.format === 'jpeg'" v-model="file.quality" :label="t('paper-station.file.quality')" :min="0.6" :max="1" :step="0.01" :default="0.92" :format="formatPercent" />
      <UiSelect v-model="maxSide" :label="t('paper-station.file.size')" :options="sizes" />
      <UiSegments :model-value="file.grain" :label="t('paper-station.file.grain')" :options="grains" @update:model-value="set('grain', $event as typeof file.grain)" />
      <p class="hint">{{ grainHelp }}</p>
      <UiSelect :model-value="file.colorSpace" :label="t('paper-station.file.space')" :options="spaces" @update:model-value="set('colorSpace', $event as OutputSpace)" />
      <p class="hint">{{ t(`paper-station.spaceHelp.${file.colorSpace}`) }}</p>
      <UiSelect v-model="file.dpi" :label="t('paper-station.file.dpi')" :options="resolutions" />
    </UiPanel>

    <div ref="result" class="result" data-stick>
      <p v-if="source.photo.value" class="name">{{ name }}</p>
      <p v-if="printed">{{ printed }}</p>
      <p v-if="bytes">{{ t('paper-station.file.about', { bytes }) }}</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <template v-if="progress !== undefined">
        <UiProgress :value="progress" :label="t('paper-station.output.developing')" />
        <UiButton data-cancel @click="cancel">{{ t('paper-station.cancel') }}</UiButton>
      </template>
      <template v-else-if="ready">
        <p role="status">{{ t('paper-station.output.ready', { name: ready.name }) }}</p>
        <div class="buttons">
          <UiButton data-share kind="primary" icon="share" @click="deliver(ready.blob, ready.name)">{{ t('paper-station.output.shareNow') }}</UiButton>
          <UiButton icon="download" @click="keep(ready.blob, ready.name)">{{ t('paper-station.output.saveInstead') }}</UiButton>
        </div>
      </template>
      <div v-else class="buttons">
        <UiButton data-action="download" kind="primary" icon="download" :disabled="!usable" @click="save('download')">
          {{ t('paper-station.file.save', { format: file.format.toUpperCase() }) }}
        </UiButton>
        <UiButton v-if="sharing" data-action="share" icon="share" :disabled="!usable" @click="save('share')">{{ t('paper-station.output.share') }}</UiButton>
      </div>
      <p v-if="!source.photo.value">{{ t('paper-station.file.noPhoto') }}</p>
    </div>
  </div>
</template>

<style scoped>
.hint {
  margin-top: calc(-1 * var(--s2));
  color: var(--ink-soft);
  font-size: var(--text-12);
}
.result {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s3) var(--s4) var(--s4);
  border-top: 2px solid var(--groove);
  font-variant-numeric: tabular-nums;
}
/* As on paper: on a tall screen the button that saves stays in reach while the settings scroll. */
@media (min-width: 960px) and (min-height: 640px) {
  .result {
    position: sticky;
    bottom: 0;
    z-index: 1;
    background: var(--panel);
  }
}
.name {
  font-weight: 700;
  overflow-wrap: anywhere;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.buttons > :first-child {
  flex: 1;
}
.error {
  font-weight: 700;
}
</style>
