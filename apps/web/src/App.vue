<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AboutDialog from './components/shell/AboutDialog.vue'
import AppTopBar from './components/shell/AppTopBar.vue'
import ErrorBoundary from './components/shell/ErrorBoundary.vue'
import NoWebgpu from './components/shell/NoWebgpu.vue'
import SettingsDialog from './components/shell/SettingsDialog.vue'
import ShortcutsDialog from './components/shell/ShortcutsDialog.vue'
import { isCancelled, reasonOf } from './components/shell/errors.ts'
import { part } from './components/shell/part.ts'
import { pickFiles } from './components/shell/pickFiles.ts'
import type { Action } from './components/shell/shortcuts.ts'
import { gpuIsMissing } from './components/shell/webgpu.ts'
import { useAppearance } from './components/shell/useAppearance.ts'
import { useHashRoute } from './components/shell/useHashRoute.ts'
import { useShortcuts } from './components/shell/useShortcuts.ts'
import UiToast from './components/ui/UiToast.vue'
import { useToasts } from './components/ui/useToasts.ts'
import type { Station } from './contracts.ts'
import { engine } from './engine/client.ts'
import PlatformHost from './platform/PlatformHost.vue'
import { useDarkroom } from './stores/darkroom.ts'
import { useLibrary } from './stores/library.ts'
import { useRoll } from './stores/roll.ts'
import { useSettings } from './stores/settings.ts'
import DarkroomView from './views/DarkroomView.vue'

const darkroom = useDarkroom()
const roll = useRoll()
const library = useLibrary()
const settings = useSettings()
const toasts = useToasts()
const { t } = useI18n()

const views = import.meta.glob('./views/*.vue')
const RollView = part(views, 'RollView')
const LabView = part(views, 'LabView')

useHashRoute(darkroom)
useAppearance({ language: () => settings.language, theme: () => settings.theme, filmColour: () => darkroom.film?.packaging?.colors[0] })

const main = ref<HTMLElement>()
const stripMedia = matchMedia('(min-width: 600px) and (min-height: 900px)')
const stripOpen = ref(stripMedia.matches)
const dialog = ref<'settings' | 'shortcuts' | 'about'>()
const show = (name: 'settings' | 'shortcuts' | 'about') => ({
  open: dialog.value === name,
  'onUpdate:open': (open: boolean) => (dialog.value = open ? name : dialog.value === name ? undefined : dialog.value),
})

watch(
  () => [darkroom.view, darkroom.station, roll.current?.fileName] as const,
  ([view, station, file]) => {
    const where = view === 'darkroom' ? t(`shell.station.${station}`) : view === 'lab' ? t('shell.nav.lab') : t('shell.nav.roll')
    document.title = [view === 'darkroom' ? file : undefined, where, 'bromsilber'].filter(Boolean).join(' – ')
  },
  { immediate: true },
)

/* ---- graphics processor ---- */
const noGpu = ref<string>()
// Other start-up errors are told by the viewer, which gets them from the darkroom store.
engine.ready.catch((error: unknown) => {
  if (gpuIsMissing(error, 'gpu' in navigator)) noGpu.value = reasonOf(error)
})
onMounted(() => {
  window.addEventListener('unhandledrejection', event => {
    if (noGpu.value || isCancelled(event.reason)) return
    toasts.show({ text: t('shell.error.action', { detail: reasonOf(event.reason) }) })
  })
})

/* ---- moving around ---- */
function goStation(station: Station) {
  darkroom.station = station
  darkroom.view = 'darkroom'
}
const goRoll = () => (darkroom.view = 'roll')
/** Export is the Paper station with "Save file" chosen. */
async function exportPicture() {
  goStation('paper')
  const { setup } = await import('./components/print/station.ts')
  setup.mode = 'file'
}

function step(by: number) {
  const frames = [...roll.photos].sort((a, b) => a.frame - b.frame || a.addedAt - b.addedAt)
  const next = frames[frames.findIndex(p => p.id === roll.currentId) + by]
  if (!next) return false
  void roll.open(next.id)
  return true
}

useShortcuts((action: Action) => {
  if (noGpu.value !== undefined) return false
  const inDarkroom = darkroom.view === 'darkroom'
  switch (action.type) {
    case 'station':
      return goStation(action.station)
    case 'roll':
      return void goRoll()
    case 'darkroom':
      return void (darkroom.view = 'darkroom')
    case 'lab':
      return void (darkroom.view = 'lab')
    // Views with their own history (the lab) listen for these keys themselves.
    case 'undo':
      return inDarkroom ? darkroom.undo() : false
    case 'redo':
      return inDarkroom ? darkroom.redo() : false
    case 'previousFrame':
      return inDarkroom ? step(-1) : false
    case 'nextFrame':
      return inDarkroom ? step(1) : false
    case 'copyRecipe':
      if (!inDarkroom || !darkroom.recipe) return false
      darkroom.copyRecipe()
      return void toasts.show({ text: t('shell.toast.recipeCopied') })
    case 'pasteRecipe':
      if (!inDarkroom || !roll.currentId) return false
      return darkroom.pasteRecipe([roll.currentId])
    case 'addFiles':
      return pickFiles()
    case 'toggleSafelight':
      return void (settings.theme = document.documentElement.dataset.theme === 'safelight' ? 'grey-card' : 'safelight')
    case 'settings':
      return void (dialog.value = 'settings')
    case 'shortcuts':
      return void (dialog.value = 'shortcuts')
  }
})
</script>

<template>
  <NoWebgpu v-if="noGpu !== undefined" :detail="noGpu" />
  <div v-else class="app">
    <a class="skip" href="#main" @click.prevent="main?.focus()">{{ t('shell.nav.skip') }}</a>
    <AppTopBar
      v-if="darkroom.view !== 'lab'"
      v-model:strip-open="stripOpen"
      :view="darkroom.view"
      :station="darkroom.station"
      :can-undo="darkroom.canUndo"
      :can-redo="darkroom.canRedo"
      :frame="roll.current?.frame"
      :film-kind="darkroom.film?.kind"
      @roll="goRoll"
      @station="goStation"
      @undo="darkroom.undo()"
      @redo="darkroom.redo()"
      @export="exportPicture"
      @settings="dialog = 'settings'"
      @shortcuts="dialog = 'shortcuts'"
    />
    <main id="main" ref="main" tabindex="-1">
      <ErrorBoundary :reset-key="darkroom.view" @home="goRoll">
        <DarkroomView v-if="darkroom.view === 'darkroom'" :strip-open="stripOpen" />
        <LabView v-else-if="darkroom.view === 'lab'" />
        <RollView v-else />
      </ErrorBoundary>
    </main>
  </div>

  <!-- files from outside, offline copy, updates, install offer, desktop menu -->
  <PlatformHost v-if="noGpu === undefined" />
  <SettingsDialog
    v-bind="show('settings')"
    v-model:language="settings.language"
    v-model:theme="settings.theme"
    v-model:drag-quality="settings.dragQuality"
    v-model:display-p3="settings.displayP3"
    v-model:default-film-id="settings.defaultFilmId"
    :films="library.films"
    @about="dialog = 'about'"
    @shortcuts="dialog = 'shortcuts'"
  />
  <ShortcutsDialog v-bind="show('shortcuts')" />
  <AboutDialog v-bind="show('about')" />
  <UiToast />
</template>

<style scoped>
.app {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr);
  height: 100dvh;
  overflow: hidden;
}
main {
  grid-row: 2;
  min-height: 0;
  overflow: auto;
}
main:focus {
  outline: none;
}
.skip {
  position: fixed;
  top: var(--s1);
  left: var(--s1);
  z-index: 10;
  padding: var(--s3) var(--s4);
  border-radius: var(--radius);
  background: var(--ink);
  color: var(--ink-inverse);
}
.skip:not(:focus) {
  clip-path: inset(50%);
  pointer-events: none;
}
</style>
