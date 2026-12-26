<script setup lang="ts">
/** Controls of the Paper station: put the picture on paper, or save it as a file. The preview is `print/PaperStage.vue`. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { UiSegments } from '../ui/index.ts'
import ColourSection from '../print/ColourSection.vue'
import LayoutSection from '../print/LayoutSection.vue'
import OutputSection from '../print/OutputSection.vue'
import PaperStage from '../print/PaperStage.vue'
import PrinterSection from '../print/PrinterSection.vue'
import SaveFileSection from '../print/SaveFileSection.vue'
import ShareSection from '../share/ShareSection.vue'
import { setup, stages } from '../print/station.ts'

const { t } = useI18n()
/* The output buttons may stay at the bottom edge: a control reached by keyboard must not lie hidden behind them. */
function reveal(event: FocusEvent) {
  const bar = (event.currentTarget as HTMLElement).querySelector('[data-stick]')
  const control = event.target as HTMLElement
  if (!bar || bar.contains(control) || !control.matches(':focus-visible') || getComputedStyle(bar).position !== 'sticky') return
  const shown = control.closest('label') ?? control
  // A frame later: the browser does its own scrolling after this event.
  requestAnimationFrame(() => {
    if (shown.getBoundingClientRect().bottom > bar.getBoundingClientRect().top) shown.scrollIntoView({ block: 'center' })
  })
}
const modes = computed(() => (['print', 'share', 'file'] as const).map((value) => ({ value, label: t(`paper-station.mode.${value}`) })))
</script>

<template>
  <div class="paper-panel" @focusin="reveal">
    <div class="mode">
      <UiSegments v-model="setup.mode" :label="t('paper-station.mode.label')" :options="modes" />
    </div>
    <template v-if="setup.mode === 'print'">
      <PaperStage v-if="!stages" inline />
      <PrinterSection />
      <LayoutSection />
      <ColourSection />
      <OutputSection />
    </template>
    <ShareSection v-else-if="setup.mode === 'share'" />
    <SaveFileSection v-else />
  </div>
</template>

<style scoped>
.paper-panel {
  min-width: 0;
}
.mode {
  padding: var(--s3) var(--s4) var(--s2);
}
</style>
