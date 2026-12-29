<script setup lang="ts">
/** The emulsion lab: the film cut open in the middle, what it does on one side, what it is made of on the other. */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmCurves } from '@bromsilber/engine/contracts'
import type { FilmStock } from '@bromsilber/engine/types/film'
import FilmBox from '@/components/film/FilmBox.vue'
import CurveGraph from '@/components/graphs/CurveGraph.vue'
import { vCommitted } from '@/components/ui/committed.ts'
import UiButton from '@/components/ui/UiButton.vue'
import UiSegments from '@/components/ui/UiSegments.vue'
import UiSlider from '@/components/ui/UiSlider.vue'
import { useToasts } from '@/components/ui/useToasts.ts'
import { formatNumber, formatStops } from '@/i18n.ts'
import BigMoves from './BigMoves.vue'
import CrossSection from './CrossSection.vue'
import FilmInspector, { type FilmTab } from './FilmInspector.vue'
import LabNumbers from './LabNumbers.vue'
import LayerInspector from './LayerInspector.vue'
import StartDialog, { type StartSource } from './StartDialog.vue'
import TestPicture from './TestPicture.vue'
import { useDraft, type Draft } from './draft.ts'
import type { SectionView } from './draw.ts'
import { addLayer, asSaved, benchCopy, keepHalation, moveLayer, removeLayer, setThickness } from './film.ts'
import { groupIssues, issueText, WHOLE_FILM } from './issues.ts'
import type { Move, MoveId } from './moves.ts'
import { boxSpeed } from './numbers.ts'
import type { LabServices, Scene } from './services.ts'
import { shareFilm } from './share.ts'
import { useLatest } from './useLatest.ts'

const props = defineProps<{ services: LabServices; draft?: Draft }>()
const { t } = useI18n()
const toasts = useToasts()
const draft = props.draft ?? useDraft()
const film = draft.film

/* ------------------------------------------------------------------ what is on screen */

const view = ref<SectionView>('exposed')
/**
 * Negative film shows its crystals best on a sunlit surface, two stops over mid grey. A slide is nearly clear there,
 * so it starts at mid grey.
 */
const startStops = (kind: FilmStock['kind']) => (kind.endsWith('reversal') ? 0 : 2)
const stops = ref(startStops(film.value.kind))
const selected = ref<number | 'film'>(0)
const filmTab = ref<FilmTab>('film')
const scene = ref<Scene>(props.services.hasPhoto() ? 'current' : 'landscape')
const packed = ref(true)
const startOpen = ref(false)
/** What the last big move did, said once, so it is clear what to look for. */
const told = ref('')
/** The film a big move made and what was measured before it, to say what changed. */
const moved = shallowRef<{ film: FilmStock; before?: FilmCurves }>()

const wideQuery = matchMedia('(min-width: 960px)')
const wide = ref(wideQuery.matches)
const follow = (event: MediaQueryListEvent) => (wide.value = event.matches)
type PhoneTab = 'section' | 'adjust' | 'measure'
const tab = ref<PhoneTab>('section')

const layerIndex = computed(() => (selected.value === 'film' ? undefined : Math.min(selected.value, film.value.emulsions.length - 1)))
const scope = computed({
  get: () => (selected.value === 'film' ? 'film' : 'layer'),
  set: v => (selected.value = v === 'film' ? 'film' : 0),
})

const findings = computed(() => props.services.validate(film.value).map(issue => ({ ...issue, message: issueText(issue, film.value, t) })))
const issues = computed(() => groupIssues(findings.value, film.value))
/** A film with an error cannot be opened by others and cannot be developed. */
const blocker = computed(() => findings.value.find(issue => issue.severity === 'error'))
const physics = computed(() => {
  const { name: _n, packaging: _p, description: _d, maker: _m, ...rest } = film.value
  return JSON.stringify(rest)
})
const curves = useLatest(physics, () => props.services.curves(film.value), 120)

/* ------------------------------------------------------------------ changes */

const change = (next: FilmStock, commit: boolean) => draft.set(keepHalation(film.value, next), commit)
const thickness = (index: number, um: number, commit: boolean) => draft.set(setThickness(film.value, index, um, packed.value), commit)

function select(target: number | 'halation' | 'base') {
  if (typeof target === 'number') selected.value = target
  else {
    selected.value = 'film'
    filmTab.value = target === 'halation' ? 'halo' : 'film'
  }
  if (!wide.value) void openAdjust()
}
const lab = useTemplateRef<HTMLElement>('lab')
const inspector = useTemplateRef<HTMLElement>('inspector')
async function openAdjust() {
  tab.value = 'adjust'
  await nextTick()
  inspector.value?.scrollIntoView({ block: 'start' })
  // The drawing that was tapped is gone from the screen: keyboard and screen reader go on in the settings.
  inspector.value?.focus({ preventScroll: true })
}
/** A tab chosen at the bottom starts at its top, not wherever the last one was scrolled to. */
async function showTab(next: PhoneTab) {
  tab.value = next
  await nextTick()
  lab.value?.scrollIntoView({ block: 'start' })
}

function move(from: number, to: number) {
  const target = Math.max(0, Math.min(film.value.emulsions.length - 1, to))
  draft.set(moveLayer(film.value, from, target))
  if (selected.value === from) selected.value = target
}
function add(at: number) {
  draft.set(addLayer(film.value, at, 'New layer'))
  selected.value = Math.min(at, film.value.emulsions.length - 1)
}
function remove(index: number) {
  draft.set(removeLayer(film.value, index))
  selected.value = Math.max(0, index - 1)
}
/** Where a move shows: the drawing turns there, so that the change is not missed. */
const SHOWN_IN: Partial<Record<MoveId, SectionView>> = { starve: 'developed', slow: 'developed', halo: 'exposed' }

function bigMove(m: Move) {
  const label = m.label(film.value)
  const next = keepHalation(film.value, m.apply(film.value))
  moved.value = { film: next, before: curves.busy.value ? undefined : curves.value.value }
  draft.set(next)
  view.value = SHOWN_IN[m.id] ?? view.value
  told.value = t(`lab.moves.done.${label}`, { iso: next.iso })
}

/** The measured numbers the last move changed noticeably: "Grain 14.6 → 3.1". */
const effect = computed(() => {
  const { before, film: of } = moved.value ?? {}
  const now = curves.value.value
  if (!before || !now || of !== film.value) return ''
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
  const rows = [
    { key: 'grain', from: before.rmsGranularity, to: now.rmsGranularity, digits: 1 },
    { key: 'contrast', from: mean(before.gamma), to: mean(now.gamma), digits: 2 },
  ]
  return rows
    .filter(r => r.from > 0 && Math.abs(r.to / r.from - 1) > 0.07)
    .map(r => t(`lab.moves.effect.${r.key}`, { from: formatNumber(r.from, r.digits), to: formatNumber(r.to, r.digits) }))
    .join(' ')
})

/* ------------------------------------------------------------------ files */

function start(next: FilmStock, source: StartSource) {
  const own = source === 'file' || (source === 'shelf' && props.services.isOwn(next.id))
  // A film from the shelf that is not yours gets a name of its own, so that nobody takes it for the original.
  const named = source === 'shelf' && !own ? t('lab.file.myVersion', { name: next.name }) : undefined
  const left = draft.load(benchCopy(next, { own, named }))
  selected.value = 0
  told.value = ''
  moved.value = undefined
  view.value = 'exposed'
  stops.value = startStops(next.kind)
  // Undo would bring it back too, but nobody looks there for a film that has just disappeared.
  if (left) toasts.show({ text: t('lab.file.left', { name: left.name }), action: { label: t('lab.file.bringBack'), run: () => draft.set(left) } })
}
const picker = useTemplateRef<HTMLInputElement>('picker')
async function openFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    start(await props.services.open(file), 'file')
    startOpen.value = false
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    // The reasons of the film shelf already say which file it was.
    toasts.show({ text: reason.includes(file.name) ? reason : t('lab.file.failed', { file: file.name, reason }) })
  }
}
const saving = ref(false)
async function save(): Promise<string | undefined> {
  saving.value = true
  try {
    const id = await props.services.save(asSaved(film.value))
    draft.markSaved(id)
    toasts.show({
      text: blocker.value
        ? t('lab.file.savedBroken', { name: film.value.name, reason: blocker.value.message })
        : t('lab.file.saved', { name: film.value.name }),
    })
    return id
  } catch (error) {
    toasts.show({ text: t('lab.file.saveFailed', { reason: error instanceof Error ? error.message : String(error) }) })
  } finally {
    saving.value = false
  }
}
async function share() {
  if (blocker.value) return void toasts.show({ text: t('lab.file.blocked', { reason: blocker.value.message }) })
  if ((await shareFilm(film.value)) === 'saved') toasts.show({ text: t('lab.file.downloaded') })
}
async function useOnPhoto() {
  if (blocker.value) return void toasts.show({ text: t('lab.file.blocked', { reason: blocker.value.message }) })
  // Saved is what the shelf holds, not what was once saved: a reload keeps unsaved changes on the bench.
  const saved = props.services.films().find(f => f.id === film.value.id)
  const id = saved && JSON.stringify(saved) === JSON.stringify(asSaved(film.value)) ? saved.id : await save()
  if (id) props.services.useOnPhoto?.(id)
}
const rename = (event: Event) => {
  const name = (event.target as HTMLInputElement).value.trim()
  // A film cannot be nameless: an emptied field gets the old name back.
  if (name) draft.set({ ...film.value, name })
}

/* ------------------------------------------------------------------ keys */

function keys(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return
  if ((event.target as HTMLElement).matches('input[type="text"], textarea')) return
  const key = event.key.toLowerCase()
  if (key !== 'z' && key !== 'y') return
  event.preventDefault()
  event.stopPropagation()
  if (key === 'y' || event.shiftKey) draft.redo()
  else draft.undo()
}
onMounted(() => {
  wideQuery.addEventListener('change', follow)
  window.addEventListener('keydown', keys, true)
})
onBeforeUnmount(() => {
  wideQuery.removeEventListener('change', follow)
  window.removeEventListener('keydown', keys, true)
  draft.commit()
})
const canUse = computed(() => props.services.useOnPhoto !== undefined && props.services.hasPhoto())
watch(film, () => {
  // What a big move said is no longer true once the film has changed again, above all after undo.
  if (moved.value?.film !== film.value) told.value = ''
  if (typeof selected.value === 'number' && selected.value >= film.value.emulsions.length) selected.value = film.value.emulsions.length - 1
})

const exposure = (v: number) => (Math.abs(v) < 0.05 ? t('lab.view.midGrey') : formatStops(v))
const measuredIso = computed(() => (curves.value.value?.speedIso ? curves.value.value.speedIso : undefined))
</script>

<template>
  <div ref="lab" class="lab" :class="{ wide }">
    <header class="bar">
      <UiButton kind="quiet" icon="chevron-left" class="back" :aria-label="t('lab.back')" @click="services.close()">
        <template v-if="wide" #default>{{ t('lab.back') }}</template>
      </UiButton>
      <h1 class="visually-hidden">{{ t('lab.title') }}</h1>
      <input class="filmname t-box" type="text" v-committed="film.name" :aria-label="t('lab.film.name')" maxlength="40" @change="rename" />
      <div class="tools">
        <!-- On a phone the bar is one line: files open from "New film", sharing lives with the box, undo sits under the thumb. -->
        <UiButton kind="plain" icon="flask" :aria-label="t('lab.start.button')" :title="t('lab.start.button')" @click="startOpen = true">
          <template v-if="wide" #default>{{ t('lab.start.button') }}</template>
        </UiButton>
        <template v-if="wide">
          <span class="pair">
            <UiButton kind="quiet" icon="undo" :aria-label="t('lab.undo')" :title="t('lab.undo')" :disabled="!draft.canUndo.value" @click="draft.undo()" />
            <UiButton kind="quiet" icon="redo" :aria-label="t('lab.redo')" :title="t('lab.redo')" :disabled="!draft.canRedo.value" @click="draft.redo()" />
          </span>
          <span class="pair">
            <UiButton kind="quiet" icon="upload" :aria-label="t('lab.file.open')" :title="t('lab.file.open')" @click="picker?.click()" />
            <UiButton kind="quiet" icon="share" :aria-label="t('lab.file.share')" :title="t('lab.file.share')" @click="share" />
          </span>
        </template>
      </div>
      <div class="keep">
        <UiButton :kind="canUse ? 'plain' : 'primary'" :busy="saving" @click="save">{{ t(wide ? 'lab.file.save' : 'lab.file.saveShort') }}</UiButton>
        <UiButton v-if="canUse" kind="primary" @click="useOnPhoto">{{ t(wide ? 'lab.file.use' : 'lab.file.useShort') }}</UiButton>
      </div>
      <input ref="picker" type="file" accept=".json,.film.json,application/json" hidden @change="openFile" />
    </header>

    <!-- what the film does -->
    <aside class="results" :class="{ compact: !wide && tab !== 'measure' }" :aria-label="t('lab.results')">
      <TestPicture v-model:scene="scene" :film="film" :services="services" :problem="blocker?.message" />
      <template v-if="wide || tab === 'measure'">
        <div class="identity">
          <FilmBox class="box" :film="film" label="" />
          <div>
            <p class="t-box speed">ISO {{ film.iso }}</p>
            <p>{{ t(`lab.kind.${film.kind}`) }}</p>
            <p v-if="measuredIso && boxSpeed(measuredIso) !== film.iso" class="off">{{ t('lab.numbers.measuredOff', { iso: boxSpeed(measuredIso) }) }}</p>
            <UiButton v-if="!wide" kind="plain" icon="share" class="give" @click="share">{{ t('lab.file.share') }}</UiButton>
          </div>
        </div>
        <LabNumbers :film="film" :curves="curves.value.value" />
        <p v-if="curves.error.value" class="error" role="alert">{{ t('lab.numbers.failed', { reason: curves.error.value }) }}</p>
        <CurveGraph :curves="curves.value.value" :label="t('lab.curves')" />
      </template>
    </aside>

    <!-- the film itself -->
    <section v-show="wide || tab === 'section'" class="bench" :aria-label="t('lab.bench')">
      <div class="top">
        <BigMoves :film="film" @move="bigMove" />
        <p class="told" :class="{ idle: !told }" role="status">{{ told || t('lab.hint') }} <span v-if="effect">{{ effect }}</span></p>
      </div>
      <CrossSection
        class="section"
        :film="film"
        :view="view"
        :stops="stops"
        :selected="layerIndex"
        :issues="issues"
        @select="select"
        @thickness="thickness"
        @move="move"
      />
      <p v-if="issues.get(WHOLE_FILM)?.length" class="error" role="alert">{{ issues.get(WHOLE_FILM)![0].message }}</p>
      <div class="view">
        <UiSegments
          v-model="view"
          :label="t('lab.view.label')"
          :options="[
            { value: 'crystals', label: t('lab.view.crystals') },
            { value: 'exposed', label: t('lab.view.exposed') },
            { value: 'developed', label: t('lab.view.developed') },
          ]"
        />
        <UiSlider v-if="view !== 'crystals'" v-model="stops" :label="t('lab.view.exposure')" :min="-6" :max="6" :step="0.5" :default="0" :format="exposure" />
        <p v-else class="hint">{{ t('lab.view.crystalsHint') }}</p>
      </div>
    </section>

    <!-- what it is made of -->
    <aside v-show="wide || tab === 'adjust'" ref="inspector" class="inspect" tabindex="-1" :aria-label="t('lab.inspect')">
      <UiSegments
        v-model="scope"
        class="scope"
        :label="t('lab.scope.label')"
        :options="[{ value: 'layer', label: t('lab.scope.layer') }, { value: 'film', label: t('lab.scope.film') }]"
      />
      <div v-if="layerIndex !== undefined && film.emulsions.length > 1" class="which" role="group" :aria-label="t('lab.section.layers')">
        <button v-for="(e, i) in film.emulsions" :key="e.id" type="button" :aria-pressed="layerIndex === i" :aria-label="t('lab.layer.number', { n: i + 1 })" @click="selected = i">
          {{ i + 1 }}
        </button>
      </div>
      <LayerInspector
        v-if="layerIndex !== undefined"
        v-model:packed="packed"
        :film="film"
        :index="layerIndex"
        :issues="issues.get(layerIndex) ?? []"
        @change="change"
        @thickness="thickness"
        @move="move"
        @add="add"
        @remove="remove"
      />
      <FilmInspector v-else v-model:tab="filmTab" :film="film" :issues="issues.get(WHOLE_FILM) ?? []" :measured-iso="measuredIso" @change="change" />
    </aside>

    <div v-if="!wide" class="dock">
      <nav class="tabs" :aria-label="t('lab.phone.label')">
        <UiSegments
          :model-value="tab"
          :label="t('lab.phone.label')"
          :options="[
            { value: 'section', label: t('lab.phone.section') },
            { value: 'adjust', label: t('lab.phone.adjust') },
            { value: 'measure', label: t('lab.phone.measure') },
          ]"
          @update:model-value="v => showTab(v as PhoneTab)"
        />
      </nav>
      <span class="pair">
        <UiButton kind="quiet" icon="undo" :aria-label="t('lab.undo')" :disabled="!draft.canUndo.value" @click="draft.undo()" />
        <UiButton kind="quiet" icon="redo" :aria-label="t('lab.redo')" :disabled="!draft.canRedo.value" @click="draft.redo()" />
      </span>
    </div>

    <StartDialog v-model:open="startOpen" :films="services.films()" @start="start" @file="picker?.click()" />
  </div>
</template>

<style scoped>
.lab {
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
  /* The lab has no top bar of the app above it: it keeps clear of notch and status bar itself. */
  padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);
  background: var(--card);
}
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
  padding: var(--s2);
  background: var(--panel);
}
.filmname {
  flex: 1;
  min-width: 8ch;
  min-height: var(--target);
  padding: 0 var(--s2);
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  font-size: var(--text-20);
  text-overflow: ellipsis;
}
.filmname:hover,
.filmname:focus {
  background: var(--panel-raised);
}
.tools,
.keep {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}
.pair {
  display: flex;
}
.lab:not(.wide) .bar {
  gap: var(--s1);
  padding: var(--s1);
}
.lab:not(.wide) .filmname {
  flex-basis: 0;
  font-size: var(--text-16);
}
.lab:not(.wide) .keep,
.lab:not(.wide) .tools {
  flex-wrap: nowrap;
  gap: var(--s1);
}
.lab:not(.wide) .keep :deep(.button) {
  padding-inline: var(--s3);
}

/* ---- phone: picture stays in sight, the rest takes turns ---- */
.results {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  padding: var(--s2);
  background: var(--card);
}
/* Numbers and graph have small grey text, which needs the panel behind it; the picture keeps its card around it. */
.results:not(.compact) {
  background: var(--panel);
}
.results.compact {
  position: sticky;
  top: 0;
  z-index: 5;
}
/* The scenes stand beside the small picture, in the grey that a 3:2 frame leaves free anyway: the film keeps its height. */
.results.compact :deep(.test) {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px;
}
/* The frame is as high as the column of scenes beside it, and higher where the screen allows. */
.results.compact :deep(.frame) {
  min-height: min(24dvh, 240px);
  aspect-ratio: auto;
}
.results.compact :deep(.frame canvas) {
  position: absolute;
  inset: 0;
}
.results.compact :deep(.scenes) {
  flex-direction: column;
  flex-wrap: nowrap;
  margin: 0;
}
.results.compact :deep(.scenes button) {
  flex: 1 0 auto;
}
/* The three parts switch at the bottom edge, under the thumb. */
.dock {
  position: sticky;
  bottom: 0;
  z-index: 6;
  display: flex;
  align-items: flex-end;
  gap: var(--s1);
  margin-top: auto;
  padding: var(--s2) var(--s2) max(var(--s2), env(safe-area-inset-bottom));
  background: var(--panel);
  border-top: 1px solid var(--groove);
}
.dock .tabs {
  flex: 1;
  min-width: 0;
}
.dock .pair {
  padding-bottom: 2px;
}
.tabs :deep(legend) {
  position: absolute;
  clip-path: inset(50%);
}
.bench {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s3) var(--s2) var(--s6);
  background: var(--panel);
  min-width: 0;
}
/* Hidden text inside a scrolling column must not stretch the page behind it. */
.bench,
.inspect,
.results {
  position: relative;
}
.inspect:focus {
  outline: none;
}
.inspect {
  /* The picture stays above, so a jump to the settings must not slide under it. */
  scroll-margin-top: 45dvh;
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s3) var(--s4) var(--s8);
  background: var(--panel);
  min-width: 0;
}
.scope :deep(legend) {
  position: absolute;
  clip-path: inset(50%);
}
.which {
  display: flex;
  gap: 2px;
}
.which button {
  flex: 1;
  min-height: var(--target);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
  font-variant-numeric: tabular-nums;
}
.which button[aria-pressed='true'] {
  background: var(--ink);
  color: var(--ink-inverse);
  font-weight: 700;
}
/* On a phone the page scrolls: the drawing keeps its height instead of being squeezed by the controls around it. */
.section {
  flex: none;
  height: 460px;
}
.told {
  min-height: 1.4em;
  margin-top: var(--s1);
  max-width: none;
  font-weight: 700;
}
.told.idle {
  font-weight: 450;
}
.give {
  margin-top: var(--s2);
}
.view {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  align-items: end;
  gap: var(--s3) var(--s5);
}
.hint {
  font-size: var(--text-12);
}
.identity {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: var(--s3);
  align-items: end;
}
.speed {
  font-size: var(--text-20);
  white-space: nowrap;
}
.off {
  font-size: var(--text-12);
}
.error {
  padding: var(--s2);
  border-left: 4px solid var(--ink);
  background: var(--panel-raised);
  max-width: none;
}
.results :deep(.graph) {
  min-width: 0;
}

/* ---- desktop: three columns, each scrolls by itself ---- */
.lab.wide {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr) var(--panel-width);
  grid-template-rows: auto minmax(0, 1fr);
  height: 100dvh;
  min-height: 560px;
}
.wide .bar {
  grid-column: 1 / -1;
  flex-wrap: nowrap;
}
.wide .results {
  overflow-y: auto;
  padding: var(--s3);
  background: var(--panel);
  border-right: 1px solid var(--groove);
}
.wide .bench {
  overflow-y: auto;
  padding-bottom: var(--s3);
  background: var(--card);
}
.wide .inspect {
  overflow-y: auto;
  border-left: 1px solid var(--groove);
}
.wide .section {
  flex: 1 0 380px;
  height: auto;
  overflow-y: auto;
}
.wide .view {
  padding: var(--s2) var(--s3) var(--s3);
  background: var(--panel);
}
@media (min-width: 960px) and (max-width: 1140px) {
  .lab.wide {
    grid-template-columns: 250px minmax(0, 1fr) 290px;
  }
}

/* ---- a phone held sideways: picture on the left, the rest beside it, each scrolls by itself ---- */
@media (max-width: 959px) and (orientation: landscape) and (max-height: 540px) {
  .lab {
    display: grid;
    grid-template-columns: minmax(0, 44%) minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
    height: 100dvh;
    min-height: 0;
  }
  .bar,
  .dock {
    grid-column: 1 / -1;
  }
  .dock {
    grid-row: 3;
  }
  .results {
    grid-column: 1 / -1;
    grid-row: 2;
    min-height: 0;
    overflow-y: auto;
  }
  .results.compact {
    position: relative;
    grid-column: 1;
    justify-content: center;
  }
  .bench,
  .inspect {
    grid-column: 2;
    grid-row: 2;
    min-height: 0;
    overflow-y: auto;
  }
}
</style>
