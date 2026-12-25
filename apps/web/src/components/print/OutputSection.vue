<script setup lang="ts">
/** Sending the page to the printer: print dialog, print-ready file or PDF at exact size, and the guide. */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { printPicture } from '../../platform/print.ts'
import { whileAwake } from '../../platform/wake-lock.ts'
import type { IconName } from '../ui/icons.ts'
import { UiButton, UiPanel, UiProgress, UiSegments, useToasts } from '../ui/index.ts'
import GuideSheet from './GuideSheet.vue'
import { fileName } from './files.ts'
import type { PrintFormat } from './jobs.ts'
import { prepare, printFileName } from './output.ts'
import { canShare, download } from './platform.ts'
import { useShare } from './share.ts'
import { usePrintSource } from './source.ts'
import { conversion, medium, outputRequest, page, pageStarts, setup, sheet } from './station.ts'
import { run } from './worker.ts'

type Action = 'print' | 'file' | 'pdf' | 'share'

const { t } = useI18n()
const toasts = useToasts()
const source = usePrintSource()

const formats = [{ value: 'jpeg', label: 'JPEG' }, { value: 'png', label: 'PNG' }, { value: 'tiff', label: 'TIFF' }] as const

/** A browser cannot apply a paper profile: the dialog would convert the colours a second time. */
const profiled = computed(() => conversion.value.kind === 'profile')
const sharing = canShare()

const busy = ref<Action>()
const progress = ref(-1)
/** How many frames of the roll are being developed for the sheet, if it is the roll. */
const frames = ref(0)
const developing = computed(() => {
  if (progress.value < 0) return t('paper-station.output.making')
  const n = frames.value
  return n ? t('paper-station.output.developingFrame', { frame: Math.min(n, Math.floor(progress.value * n) + 1), frames: n }) : t('paper-station.output.developing')
})
const error = ref('')
let abort: AbortController | undefined

const { ready, offer, drop } = useShare()
// A waiting file belongs to the choices it was made with.
watch(() => [JSON.stringify(setup), page.value, source.revision.value].join(), drop)

/* The buttons make way for the progress bar; a keyboard stays where its work is. */
const bar = ref<HTMLElement>()
async function focus(selector: string) {
  await nextTick()
  bar.value?.querySelector<HTMLElement>(selector)?.focus()
}

async function deliver(blob: Blob, name: string) {
  if ((await offer(blob, name)) === 'failed') error.value = t('paper-station.output.shareFailed')
}

function save(blob: Blob, name: string) {
  download(blob, name)
  drop()
  toasts.show({ text: t('paper-station.output.saved', { name }) })
}

async function output(action: Action) {
  abort?.abort()
  drop()
  const held = bar.value?.contains(document.activeElement) ?? false
  const mine = (abort = new AbortController())
  busy.value = action
  progress.value = -1
  frames.value = 0
  error.value = ''
  if (held) void focus('[data-cancel]')
  try {
    await whileAwake(() => make(action, mine.signal))
  } catch (problem) {
    if (mine.signal.aborted) return
    const message = problem instanceof Error ? problem.message : String(problem)
    error.value = message === 'no-picture' ? t('paper-station.stage.noPhoto')
      : message === 'profile-not-rgb' ? t('paper-station.colour.notRgbShort')
      : action === 'print' ? t('paper-station.output.printFailed')
      : t('paper-station.output.failed', { reason: message })
  } finally {
    if (abort === mine) {
      busy.value = undefined
      if (held) void focus(ready.value ? '[data-share]' : `[data-action="${action}"]`)
    }
  }
}

/** Develop what goes on the sheet, make the file and hand it over. */
async function make(action: Action, signal: AbortSignal) {
  const paper = medium.value
  const starts = action === 'pdf' ? pageStarts.value : [pageStarts.value[page.value] ?? 0]
  const { layouts, pictures } = await prepare(source, setup, paper, starts, (share, n) => {
    progress.value = share
    frames.value = n ?? 0
  }, signal)
  progress.value = -1
  const format: PrintFormat = action === 'pdf' ? 'pdf' : action === 'print' ? 'jpeg' : setup.printFormat
  const route = action === 'print' && profiled.value ? ({ kind: 'printer' } as const) : conversion.value
  const blob = await run('file', { layouts, pictures, conversion: route, format, title: source.photo.value?.fileName ?? 'bromsilber' })
  if (signal.aborted) return
  const exported = fileName(source.photo.value?.fileName ?? 'bromsilber', source.filmName.value ?? '', source.pushStops.value, 'jpeg')
  const name = printFileName(exported, paper, format === 'jpeg' ? 'jpg' : format === 'tiff' ? 'tif' : format)
  if (action === 'print') await printPicture(blob, paper)
  else if (action === 'share') await deliver(blob, name)
  else save(blob, name)
}

function cancel() {
  const was = busy.value
  abort?.abort()
  busy.value = undefined
  if (was) void focus(`[data-action="${was}"]`)
}

watch(outputRequest, (request) => {
  if (!request) return
  outputRequest.value = undefined
  // The progress and the cancel button are where the buttons are: bring them into view.
  bar.value?.scrollIntoView({ block: 'nearest' })
  void output(request.action)
})

/** In reading order; the main one first, which is also where it is drawn. */
const actions = computed(() => {
  const all: { id: Action; icon: IconName; label: string }[] = [
    { id: 'print', icon: 'printer', label: t('paper-station.output.print') },
    { id: 'file', icon: 'download', label: t('paper-station.output.saveFile', { format: setup.printFormat.toUpperCase() }) },
    { id: 'pdf', icon: 'download', label: t('paper-station.output.savePdf') },
    ...(sharing ? [{ id: 'share', icon: 'share', label: t('paper-station.output.share') } as const] : []),
  ]
  const main = profiled.value ? 'file' : 'print'
  return all.sort((a, b) => Number(b.id === main) - Number(a.id === main))
})
onBeforeUnmount(() => abort?.abort())

const guide = ref(false)
</script>

<template>
  <UiPanel :title="t('paper-station.output.title')">
    <UiSegments v-model="setup.printFormat" :label="t('paper-station.output.format')" :options="[...formats]" />
    <p v-if="profiled" class="hint">{{ t('paper-station.output.profiled') }}</p>
    <UiButton kind="quiet" icon="info" @click="guide = true">{{ t('paper-station.output.guide') }}</UiButton>
    <GuideSheet v-model:open="guide" />
  </UiPanel>

  <!-- A sibling of the panels, so that on a tall screen it stays in reach while they scroll. -->
  <div ref="bar" class="bar" data-stick>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <template v-if="busy">
      <UiProgress :value="progress" :label="developing" />
      <UiButton data-cancel @click="cancel">{{ t('paper-station.cancel') }}</UiButton>
    </template>
    <template v-else>
      <div v-if="ready" class="ready">
        <p role="status">{{ t('paper-station.output.ready', { name: ready.name }) }}</p>
        <div class="buttons">
          <UiButton data-share kind="primary" icon="share" @click="deliver(ready.blob, ready.name)">{{ t('paper-station.output.shareNow') }}</UiButton>
          <UiButton icon="download" @click="save(ready.blob, ready.name)">{{ t('paper-station.output.saveInstead') }}</UiButton>
        </div>
      </div>
      <div v-else class="buttons">
        <UiButton
          v-for="(action, i) in actions" :key="action.id" :data-action="action.id"
          :kind="i === 0 ? 'primary' : 'plain'" :icon="action.icon" :disabled="!sheet" @click="output(action.id)"
        >{{ action.label }}</UiButton>
      </div>
      <p v-if="pageStarts.length > 1" class="hint">{{ t('paper-station.output.sheets', { pages: pageStarts.length }) }}</p>
    </template>
  </div>
</template>

<style scoped>
.bar {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s3) var(--s4);
  border-top: 2px solid var(--groove);
  background: var(--panel);
}
@media (min-width: 960px) and (min-height: 640px) {
  .bar {
    position: sticky;
    bottom: 0;
    z-index: 1;
  }
}
.buttons {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s2);
}
/* The main action gets the whole width; so does one left alone in the last row. */
/* Two buttons share the panel's width: less padding keeps "JPEG speichern" on one line. */
.buttons > * {
  padding-inline: var(--s2);
}
.buttons > :first-child,
.buttons > :last-child:nth-child(even) {
  grid-column: 1 / -1;
}
.ready {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  overflow-wrap: anywhere;
}
.hint {
  color: var(--ink-soft);
  font-size: var(--text-12);
}
.error {
  font-weight: 700;
}
</style>
