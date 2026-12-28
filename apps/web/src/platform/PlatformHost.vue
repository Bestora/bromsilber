<script setup lang="ts">
/**
 * Ties the app to the system around it. Mount once in the app shell, next to `<UiToast />`:
 * files from outside, the offline copy and its updates, the install offer, the screen staying on while the
 * queue develops, and the menu of the desktop shell.
 */
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToasts } from '../components/ui/useToasts.ts'
import { useDarkroom } from '../stores/darkroom.ts'
import { useLibrary } from '../stores/library.ts'
import { useRoll } from '../stores/roll.ts'
import { useSettings } from '../stores/settings.ts'
import { runCommand } from './commands.ts'
import { desktopBridge } from './desktop.ts'
import { onIncomingFiles, startIncoming } from './incoming.ts'
import { useInstall } from './install.ts'
import { chooseNotice } from './notice.ts'
import PlatformNotices from './PlatformNotices.vue'
import { routeIncoming } from './route.ts'
import { registerServiceWorker, useUpdate } from './update.ts'
import { busyWorking, keepAwake } from './wake-lock.ts'

const roll = useRoll()
const library = useLibrary()
const darkroom = useDarkroom()
const settings = useSettings()
const toasts = useToasts()
const { t } = useI18n()
const update = useUpdate()
const install = useInstall()

const say = (key: string, values: Record<string, string | number> = {}) => void toasts.show({ text: t(key, values) })

/* ---- the screen stays on while the queue works ---- */
const developing = computed(() => roll.photos.some(p => p.status === 'developing' || (p.status === 'queued' && !roll.queuePaused)))
let letSleep: (() => void) | undefined
watch(developing, busy => {
  if (busy) letSleep ??= keepAwake()
  else {
    letSleep?.()
    letSleep = undefined
  }
}, { immediate: true })

/* ---- update and install ---- */
const notice = computed(() => chooseNotice({
  needRefresh: update.needRefresh.value,
  // Also an export or a print outside the queue: a reload would lose it just the same.
  developing: developing.value || busyWorking.value,
  installWay: install.way.value,
  installSnoozed: install.snoozed.value,
  photos: roll.photos.length,
  view: darkroom.view,
}))
function accept() {
  if (notice.value === 'install') void install.install()
  else update.apply()
}
function later() {
  if (notice.value === 'update' || notice.value === 'update-busy') update.later()
  else install.snooze()
}
watch(update.offlineReady, ready => ready && say('platform.offlineReady'))

/* ---- files and menu ---- */
const stops: (() => void)[] = []
onMounted(() => {
  stops.push(onIncomingFiles(batch => void routeIncoming(batch, { roll, library, darkroom, say, report: text => void toasts.show({ text }) })))
  startIncoming()
  void registerServiceWorker().catch(error => console.warn('No offline copy', error))

  const desktop = desktopBridge()
  if (!desktop) return
  stops.push(desktop.onCommand(command => runCommand(command, { darkroom, settings })))
  stops.push(watch(() => settings.language, language => desktop.setLanguage(language), { immediate: true }))
})
onBeforeUnmount(() => {
  for (const stop of stops) stop()
  letSleep?.()
})
</script>

<template>
  <PlatformNotices :notice="notice" @accept="accept" @later="later" />
</template>
