<script setup lang="ts">
/** The light table: every picture of the roll, and everything that can be done with many of them at once. */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import DevelopSheet from '../components/roll/DevelopSheet.vue'
import EmptyTable from '../components/roll/EmptyTable.vue'
import LightTable, { type TableCommand } from '../components/roll/LightTable.vue'
import QueueBar from '../components/roll/QueueBar.vue'
import RollToolbar from '../components/roll/RollToolbar.vue'
import SaveNotice from '../components/roll/SaveNotice.vue'
import SelectionActions, { type SelectionCommand } from '../components/roll/SelectionActions.vue'
import { useDeveloping } from '../components/roll/developing.ts'
import { filesFromDrop, pickFolder } from '../components/roll/folders.ts'
import { planImport, type Rejected } from '../components/roll/import.ts'
import { findSample, sceneFile } from '../components/roll/scenes.ts'
import { frameNames, prune } from '../components/roll/selection.ts'
import { useTable } from '../components/roll/table.ts'
import { pickFiles } from '../components/shell/pickFiles.ts'
import UiButton from '../components/ui/UiButton.vue'
import UiDialog from '../components/ui/UiDialog.vue'
import { useToasts } from '../components/ui/useToasts.ts'
import { formatNumber } from '../i18n.ts'
import { useDarkroom } from '../stores/darkroom.ts'
import { useLibrary } from '../stores/library.ts'
import { chooseOriginal } from '../stores/missing.ts'
import { readsHeic } from '../stores/pairing.ts'
import { useRoll } from '../stores/roll.ts'
import { useSettings } from '../stores/settings.ts'

const { t } = useI18n()
const roll = useRoll()
const darkroom = useDarkroom()
const library = useLibrary()
const settings = useSettings()
const table = useTable()
const developing = useDeveloping()
const toasts = useToasts()
const say = (text: string) => void toasts.show({ text })
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

const names = computed(() => frameNames(roll.photos))
const order = computed(() => roll.photos.map(p => p.id))
watch(order, ids => (table.selected = prune(table.selected, ids)))

const storage = computed(() => {
  const { usedBytes, quotaBytes } = roll.storage
  if (usedBytes < 1e6) return undefined
  const size = (bytes: number) => (bytes >= 1e9 ? `${formatNumber(bytes / 1e9, 1)} GB` : `${formatNumber(bytes / 1e6, 0)} MB`)
  const full = quotaBytes > 0 && usedBytes / quotaBytes > 0.9
  return { full, text: full ? t('roll.storage.full', { used: size(usedBytes), quota: size(quotaBytes) }) : t('roll.storage.used', { size: size(usedBytes) }) }
})

/* ---- adding ---- */
const rejected = ref<Rejected[]>([])
const heic = readsHeic()

async function addPictures(files: File[]): Promise<string[]> {
  if (!files.length) return []
  try {
    return await roll.add(files)
  } catch (error) {
    say(reason(error))
    return []
  }
}

async function take(files: File[], folder = false): Promise<void> {
  const plan = await planImport(files, { folder, heic })
  for (const film of plan.films) {
    try {
      const id = await library.importFilm(film)
      say(t('roll.import.filmAdded', { name: library.film(id)?.name ?? film.name }))
    } catch (error) {
      say(reason(error))
    }
  }
  if (folder && !plan.pictures.length && !plan.films.length && !plan.rejected.length) say(t('roll.import.emptyFolder'))
  rejected.value = plan.rejected
  await addPictures(plan.pictures)
  if (plan.twins.length)
    toasts.show({ text: t('roll.import.twins', plan.twins.length), action: { label: t('roll.import.twinsAdd'), run: () => void addPictures(plan.twins) } })
}

const choose = () => pickFiles(files => void take(files))
const chooseFolder = () => pickFolder(files => void take(files, true), () => say(t('roll.import.folderFailed')))

/* ---- sample scene ---- */
const scene = ref<Awaited<ReturnType<typeof findSample>>>()
const loadingSample = ref(false)

async function sample(): Promise<void> {
  loadingSample.value = true
  try {
    const [id] = await addPictures([await sceneFile(scene.value!)])
    if (id) await roll.open(id)
  } catch (error) {
    console.warn('The sample scene could not be loaded', error)
    say(t('roll.empty.sampleFailed'))
  } finally {
    loadingSample.value = false
  }
}

/* ---- drop, paste and keys ---- */
const dragging = ref(false)
const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false
let leaving: ReturnType<typeof setTimeout> | undefined
function dragOver(event: DragEvent) {
  if (!carriesFiles(event)) return
  event.preventDefault()
  event.dataTransfer!.dropEffect = 'copy'
  dragging.value = true
  // In case the leaving is never reported. Some browsers repeat `dragover` only every third of a second while nothing moves.
  clearTimeout(leaving)
  leaving = setTimeout(() => (dragging.value = false), 700)
}
/** `dragleave` also fires between children: only leaving the table counts. */
function dragLeave(event: DragEvent) {
  if (!(event.currentTarget as Node).contains(event.relatedTarget as Node | null)) dragging.value = false
}
async function drop(event: DragEvent) {
  if (!carriesFiles(event)) return
  event.preventDefault()
  dragging.value = false
  const { files, folder } = await filesFromDrop(event.dataTransfer!)
  await take(files, folder)
}
function paste(event: ClipboardEvent) {
  if (event.defaultPrevented || document.querySelector('dialog:modal')) return
  if ((event.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable]')) return
  const files = [...(event.clipboardData?.files ?? [])]
  if (files.length) {
    event.preventDefault()
    void take(files)
  } else if (table.copiedFrom && targets().length) {
    event.preventDefault()
    run('paste')
  }
}

/* ---- doing things with pictures ---- */
const lightTable = ref<InstanceType<typeof LightTable>>()

/** The marked pictures in the order they lie, or else the one the keyboard is on. */
function targets(focused = lightTable.value?.focused): string[] {
  if (table.selected.size) return order.value.filter(id => table.selected.has(id))
  return focused && order.value.includes(focused) ? [focused] : []
}

function select(selected: Set<string>) {
  table.selected = selected
  if (!selected.size) table.selecting = false
}

const troubled = ref<string>()
const troubledPhoto = computed(() => roll.photos.find(p => p.id === troubled.value))
function open(id: string) {
  if (roll.photos.find(p => p.id === id)?.status === 'error') troubled.value = id
  else void roll.open(id)
}

const deleting = ref<string[]>([])
const sheetOpen = ref(false)
const developIds = ref<string[]>([])
const toDevelop = computed(() => roll.photos.filter(p => developIds.value.includes(p.id)))

function copy(ids: string[]) {
  if (ids.length !== 1) return say(t('roll.recipe.one'))
  // The darkroom copies the open photo's recipe, so this one becomes the current one.
  roll.currentId = ids[0]
  darkroom.copyRecipe()
  table.copiedFrom = names.value.get(ids[0])
  say(t('roll.recipe.copied', { frame: table.copiedFrom }))
}

function pasteOnto(ids: string[]) {
  const recipes = () => roll.photos.filter(p => ids.includes(p.id)).map(p => JSON.stringify(p.recipe))
  const before = recipes()
  darkroom.pasteRecipe(ids)
  const changed = recipes().filter((recipe, i) => recipe !== before[i]).length
  if (changed) say(t('roll.recipe.pasted', changed))
  else say(t(table.copiedFrom ? 'roll.recipe.same' : 'roll.recipe.none'))
}

async function duplicate(ids: string[]) {
  const copies: string[] = []
  try {
    for (const id of ids) copies.push(await roll.duplicate(id))
  } catch (error) {
    return say(reason(error))
  }
  // The new ones stay marked, ready for a recipe of their own.
  if (table.selected.size) table.selected = new Set(copies)
  say(t('roll.duplicated', copies.length))
  await nextTick()
  if (!table.selected.size) void lightTable.value?.focusFrame(copies[0])
}

async function remove() {
  const ids = deleting.value
  const first = order.value.findIndex(id => ids.includes(id))
  deleting.value = []
  troubled.value = undefined
  await roll.remove(ids)
  table.clear()
  await nextTick()
  void lightTable.value?.focusFrame(order.value[Math.min(first, order.value.length - 1)])
}

function run(command: SelectionCommand | TableCommand, focused?: string) {
  const ids = targets(focused)
  if (!ids.length) return
  if (command === 'open') open(ids[0])
  else if (command === 'copy') copy(ids)
  else if (command === 'paste') pasteOnto(ids)
  else if (command === 'duplicate') void duplicate(ids)
  else if (command === 'delete') deleting.value = ids
  else {
    developIds.value = ids
    sheetOpen.value = true
  }
}

/** Keys that also work when the focus is not on a picture; the table handles its own first. */
function keys(event: KeyboardEvent) {
  if (event.defaultPrevented || document.querySelector('dialog:modal')) return
  if ((event.target as HTMLElement | null)?.closest?.('input:not([type="radio"]), textarea, select, [contenteditable]')) return
  if (event.key === 'Escape' && (table.selected.size || table.selecting)) table.clear()
  else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'a' && roll.photos.length) table.selected = new Set(order.value)
  else if (event.key === 'Delete' && table.selected.size) run('delete')
  else return
  event.preventDefault()
}

/** After a button that had the keyboard focus has left the page. */
async function backToTable() {
  await nextTick()
  lightTable.value?.focusTable()
}
function endSelection() {
  table.clear()
  void backToTable()
}
function selectNone() {
  table.selected = new Set()
  if (!table.selecting) void backToTable()
}
function started() {
  table.clear()
  void backToTable()
}

/* ---- what the decoder said about a file ---- */
const noted = ref<string>()
const notedPhoto = computed(() => roll.photos.find(p => p.id === noted.value))

/* ---- nothing can be saved ---- */
const unsaved = computed(() => (roll.saveProblem === table.closedNotice ? undefined : roll.saveProblem))
const exportable = computed(() => roll.photos.filter(p => p.status !== 'error').map(p => p.id))
function exportAll() {
  developIds.value = exportable.value
  sheetOpen.value = true
}

/* ---- a picture with a problem ---- */
const trouble = computed(() => troubledPhoto.value?.problem ?? 'file')
const TROUBLE_TITLES = { file: 'roll.trouble.title', development: 'roll.trouble.failed', missing: 'roll.trouble.missing' }
function chooseAgain() {
  chooseOriginal(roll, troubled.value!)
  troubled.value = undefined
}
function openAnyway() {
  const id = troubled.value!
  troubled.value = undefined
  void roll.open(id)
}
function developAgain() {
  developIds.value = [troubled.value!]
  troubled.value = undefined
  sheetOpen.value = true
}
function showFailed(ids: string[]) {
  table.selected = new Set(ids)
  table.selecting = true
  void lightTable.value?.focusFrame(ids[0])
}

onMounted(() => {
  addEventListener('paste', paste)
  addEventListener('keydown', keys)
  void findSample().then(found => (scene.value = found))
})
onBeforeUnmount(() => {
  removeEventListener('paste', paste)
  removeEventListener('keydown', keys)
  clearTimeout(leaving)
})
</script>

<template>
  <div class="roll" @dragover="dragOver" @dragleave="dragLeave" @drop="drop">
    <h1 class="visually-hidden">{{ t('roll.title') }}</h1>

    <RollToolbar
      v-if="roll.photos.length"
      v-model:mode="table.mode"
      :count="roll.photos.length"
      :storage="storage?.text"
      :full="storage?.full"
      :selected="table.selected.size"
      :selecting="table.selecting"
      @add="choose"
      @folder="chooseFolder"
      @selecting="table.selecting = true"
      @clear="endSelection"
      @all="table.selected = new Set(order)"
      @none="selectNone"
      @command="run"
    />

    <SaveNotice v-if="unsaved" :problem="unsaved" :exportable="exportable.length > 0" @export="exportAll" @close="table.closedNotice = unsaved" />

    <LightTable
      v-if="roll.photos.length"
      ref="lightTable"
      v-model:scroll="table.scroll"
      class="table"
      :photos="roll.photos"
      :mode="table.mode"
      :selected="table.selected"
      :selecting="table.selecting"
      :current-id="roll.currentId"
      @open="open"
      @select="select"
      @command="run"
      @notes="noted = $event"
    />
    <EmptyTable v-else class="table empty-table" :film-id="settings.defaultFilmId" :sample="scene !== undefined" :busy="loadingSample" @add="choose" @folder="chooseFolder" @sample="sample" />

    <SelectionActions v-if="table.selected.size" class="thumb" bar :selected="table.selected.size" @command="run" />
    <QueueBar @show-failed="showFailed" @dismissed="backToTable" />

    <div v-if="dragging" class="drop" aria-hidden="true">
      <p>{{ t('roll.drop') }}</p>
    </div>

    <DevelopSheet v-model:open="sheetOpen" :photos="toDevelop" @started="started" />

    <UiDialog :open="deleting.length > 0" :title="t('roll.delete.title', deleting.length)" @update:open="open => open || (deleting = [])">
      <p>{{ t('roll.delete.text', deleting.length) }}</p>
      <template #actions>
        <UiButton kind="quiet" @click="deleting = []">{{ t('roll.action.cancel') }}</UiButton>
        <UiButton kind="primary" icon="trash" @click="remove">{{ t('roll.delete.confirm', deleting.length) }}</UiButton>
      </template>
    </UiDialog>

    <UiDialog
      :open="Boolean(troubledPhoto)"
      :title="t(TROUBLE_TITLES[trouble], { file: troubledPhoto?.fileName ?? '' })"
      @update:open="open => open || (troubled = undefined)"
    >
      <p class="words">{{ troubledPhoto?.error }}</p>
      <template #actions>
        <UiButton kind="quiet" icon="trash" @click="deleting = [troubled!]">{{ t('roll.trouble.remove') }}</UiButton>
        <UiButton v-if="trouble === 'missing'" kind="primary" icon="upload" @click="chooseAgain">{{ t('roll.trouble.choose') }}</UiButton>
        <template v-else-if="trouble === 'development'">
          <UiButton @click="openAnyway">{{ t('roll.action.open') }}</UiButton>
          <UiButton kind="primary" @click="developAgain">{{ t('roll.trouble.again') }}</UiButton>
        </template>
        <UiButton v-else kind="primary" @click="troubled = undefined">{{ t('roll.action.close') }}</UiButton>
      </template>
    </UiDialog>

    <UiDialog :open="Boolean(notedPhoto)" :title="t('roll.notes.title', { file: notedPhoto?.fileName ?? '' })" @update:open="open => open || (noted = undefined)">
      <ul class="notes" role="list">
        <li v-for="warning in notedPhoto?.warnings" :key="warning">{{ t(`state.warning.${warning}`) }}</li>
      </ul>
      <template #actions>
        <UiButton kind="primary" @click="noted = undefined">{{ t('roll.action.ok') }}</UiButton>
      </template>
    </UiDialog>

    <UiDialog :open="rejected.length > 0" :title="t('roll.import.rejected', rejected.length)" @update:open="open => open || (rejected = [])">
      <ul class="rejected" role="list">
        <li v-for="(file, i) in rejected.slice(0, 50)" :key="i">
          <b>{{ file.name }}</b>
          <span>{{ t(`roll.reason.${file.reason}`) }}</span>
        </li>
      </ul>
      <p v-if="rejected.length > 50">{{ t('roll.import.more', rejected.length - 50) }}</p>
      <template #actions>
        <UiButton kind="primary" @click="rejected = []">{{ t('roll.action.ok') }}</UiButton>
      </template>
    </UiDialog>
  </div>
</template>

<style scoped>
.roll {
  /* Film base: black, as developed film held over a light table looks. */
  --strip: color-mix(in srgb, var(--groove) 25%, black);
  --on-table: var(--ink);
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
/* Under the safelight the table glows red and writing on it is black. */
:global([data-theme='safelight'] .roll) {
  --on-table: var(--card);
}
.table {
  flex: 1;
  margin: 0 var(--s3) var(--s3);
}
/* The roll is read from storage in a moment: do not greet someone with 500 pictures as a newcomer meanwhile. */
.empty-table {
  /* A delay rather than a duration: it also holds with reduced motion. */
  animation: wait 1ms 250ms backwards;
}
@keyframes wait {
  from { visibility: hidden; }
}
/* The toolbar shows the actions itself where there is room; otherwise they lie here (see RollToolbar). */
.thumb {
  display: none;
}
@media (max-width: 1099px) {
  .thumb {
    display: grid;
  }
}
.drop {
  position: absolute;
  inset: var(--s3);
  z-index: 2;
  display: grid;
  place-items: center;
  padding: var(--s6);
  border: 3px solid var(--on-table);
  border-radius: var(--s8);
  background: color-mix(in srgb, var(--paper) 90%, transparent);
  color: var(--on-table);
  /* The drop goes to the view underneath. */
  pointer-events: none;
}
.drop p {
  font-size: var(--text-28);
  font-stretch: var(--wide);
  font-weight: 800;
  line-height: 1.15;
  text-align: center;
}
.words {
  overflow-wrap: anywhere;
}
.notes,
.rejected {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.rejected li {
  display: flex;
  flex-direction: column;
  overflow-wrap: anywhere;
}
@media (max-width: 719px) {
  .table {
    margin: 0;
  }
}
</style>
