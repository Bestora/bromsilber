<script setup lang="ts">
/** The station that turns the negative into a positive: scan it, print it in the darkroom, or look at the film itself. */
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import UiSegments from '../ui/UiSegments.vue'
import DarkroomControls from '../enlarger/DarkroomControls.vue'
import DirectControls from '../enlarger/DirectControls.vue'
import { dodgeBurn } from '../enlarger/dodgeBurnState.ts'
import { isSlide, modeMemory, modesFor } from '../enlarger/modes.ts'
import ScanControls from '../enlarger/ScanControls.vue'
import { useStation } from '../enlarger/useStation.ts'
import type { OutputMode } from '../../stores/recipe.ts'

const { t } = useI18n()
const station = useStation()

const film = computed(() => station.darkroom.film)
const output = computed(() => station.darkroom.recipe?.output)
const modes = computed(() => (film.value ? modesFor(film.value, station.library.papers) : []))
const negative = computed(() => !!film.value && !isSlide(film.value))
const about = computed(() => {
  const mode = t(`print-station.mode.${output.value?.mode}About`)
  return negative.value ? mode : `${mode} ${t('print-station.mode.slide')}`
})

function choose(mode: OutputMode) {
  if (!output.value || !film.value || mode === output.value.mode) return
  const patch = modeMemory.switchTo(station.roll.currentId ?? '', output.value, mode, film.value, station.library.papers)
  station.darkroom.change({ output: patch }, { label: t(`print-station.mode.${mode}`) })
}

watch(() => station.roll.currentId, () => (dodgeBurn.selected = -1))
</script>

<template>
  <div class="print-panel">
    <p v-if="!output || !film" class="empty">{{ t('print-station.empty') }}</p>
    <template v-else>
      <div class="choice">
        <UiSegments
          :model-value="output.mode" :label="t('print-station.mode.title')"
          :options="modes.map(value => ({ value, label: t(`print-station.mode.${value}`) }))"
          @update:model-value="choose"
        />
        <p class="about">{{ about }}</p>
      </div>
      <ScanControls v-if="output.mode === 'scan'" :film="film" />
      <DarkroomControls v-else-if="output.mode === 'print'" :film="film" />
      <DirectControls v-else :negative="negative" />
    </template>
  </div>
</template>

<style scoped>
.print-panel {
  min-width: 0;
}
.empty {
  padding: var(--s6) var(--s4);
}
.choice {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s3) var(--s4);
  border-bottom: 1px solid var(--groove);
}
.about {
  color: var(--ink-soft);
  font-size: var(--text-12);
}
</style>
