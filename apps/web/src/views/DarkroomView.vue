<script setup lang="ts">
/** The darkroom: the picture, the controls of one station, and the strip. */
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import FilmStrip from '../components/shell/FilmStrip.vue'
import LoadedFilm from '../components/shell/LoadedFilm.vue'
import StationNav from '../components/shell/StationNav.vue'
import { part } from '../components/shell/part.ts'
import { pickFiles } from '../components/shell/pickFiles.ts'
import { useDarkroom } from '../stores/darkroom.ts'
import { useRoll } from '../stores/roll.ts'
import type { OverlayApi } from '../components/viewer/types.ts'
import type { Station } from '../contracts.ts'

const props = defineProps<{ stripOpen: boolean }>()
const darkroom = useDarkroom()
const roll = useRoll()
const { t } = useI18n()

const panelFiles = import.meta.glob('../components/panels/*Panel.vue')
const PANELS: Record<Station, ReturnType<typeof part>> = {
  film: part(panelFiles, 'FilmPanel'),
  expose: part(panelFiles, 'ExposePanel'),
  develop: part(panelFiles, 'DevelopPanel'),
  print: part(panelFiles, 'PrintPanel'),
  paper: part(panelFiles, 'PaperPanel'),
}
const PhotoViewer = part(import.meta.glob('../components/viewer/PhotoViewer.vue'), 'PhotoViewer')
/* The Paper station lays the sheet where the picture was; the darkroom print draws its dodge and burn areas on it. */
const PaperStage = part(import.meta.glob('../components/print/PaperStage.vue'), 'PaperStage')
const PrintOverlay = part(import.meta.glob('../components/enlarger/PrintOverlay.vue'), 'PrintOverlay')
const dodging = computed(() => darkroom.station === 'print' && darkroom.recipe?.output.mode === 'print')

/** The box of the whole frame inside the viewer's overlay. */
function frameBox(toScreen: OverlayApi['toScreen']) {
  const from = toScreen(0, 0)
  const to = toScreen(1, 1)
  return { left: `${from.x}px`, top: `${from.y}px`, width: `${to.x - from.x}px`, height: `${to.y - from.y}px` }
}

const panel = computed(() => PANELS[darkroom.station])
const scroll = ref<HTMLElement>()
watch(
  () => darkroom.station,
  () => nextTick(() => scroll.value && (scroll.value.scrollTop = 0)),
)
</script>

<template>
  <!-- With no picture open the strip stays: its first free frame is the way to add one. -->
  <div class="darkroom" :class="{ 'strip-open': props.stripOpen || !roll.current }">
    <h1 class="visually-hidden">{{ t(`shell.station.${darkroom.station}`) }}</h1>
    <section class="picture" :aria-label="t('shell.region.picture')">
      <PaperStage v-if="darkroom.station === 'paper'">
        <PhotoViewer />
      </PaperStage>
      <PhotoViewer v-else>
        <template v-if="dodging" #overlay="{ toScreen }">
          <div class="on-frame" data-viewer-own :style="frameBox(toScreen)">
            <PrintOverlay />
          </div>
        </template>
      </PhotoViewer>
    </section>
    <section class="controls" :aria-label="t('shell.region.controls')">
      <div ref="scroll" class="scroll">
        <LoadedFilm v-if="darkroom.film && darkroom.station !== 'film'" :film="darkroom.film" @change="darkroom.station = 'film'" />
        <component :is="panel" />
      </div>
    </section>
    <FilmStrip id="film-strip" class="strip" :photos="roll.photos" :current-id="roll.currentId" :film="darkroom.film" :format="darkroom.recipe?.frame.format" @open="roll.open($event)" @add="pickFiles" />
    <StationNav class="dock" layout="dock" :current="darkroom.station" @select="darkroom.station = $event" />
    <StationNav class="rail" layout="rail" :current="darkroom.station" @select="darkroom.station = $event" />
  </div>
</template>

<style scoped>
.darkroom {
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--panel-width);
  grid-template-rows: minmax(0, 1fr) auto;
  grid-template-areas:
    'picture controls'
    'strip strip';
  height: 100%;
  min-height: 0;
  /* Held sideways, the notch of a phone lies beside the picture. */
  padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
}
.picture {
  grid-area: picture;
  position: relative;
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.on-frame {
  position: absolute;
}
.controls {
  grid-area: controls;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--panel);
  border-left: 1px solid var(--groove);
}
.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.strip {
  grid-area: strip;
  border-top: 1px solid var(--groove);
}
/* Where the strip is the lowest thing, its frames stay clear of the home indicator. */
.darkroom > .strip {
  padding-bottom: env(safe-area-inset-bottom);
}
.dock,
.rail {
  display: none;
}

/* Phone and small tablet, upright: picture, controls, stations under the thumb. */
@media (max-width: 959px) {
  .darkroom {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1.1fr) auto minmax(0, 1fr) auto;
    grid-template-areas:
      'picture'
      'strip'
      'controls'
      'dock';
  }
  .controls {
    border-left: 0;
    border-top: 1px solid var(--groove);
  }
  .strip {
    display: none;
    border-top: 0;
  }
  /* The stations lie below the strip and keep clear themselves. */
  .darkroom > .strip {
    padding-bottom: 0;
  }
  .strip-open .strip {
    display: block;
  }
  .dock {
    display: block;
    grid-area: dock;
  }
}

/* Phone held sideways: the height belongs to the picture. */
@media (max-width: 959px) and (orientation: landscape) {
  .darkroom {
    grid-template-columns: minmax(0, 1fr) minmax(232px, 38vw) auto;
    grid-template-rows: minmax(0, 1fr) auto;
    grid-template-areas:
      'picture controls rail'
      'strip controls rail';
    /* The rail keeps clear of the right edge itself. */
    padding-right: 0;
  }
  .picture,
  .scroll,
  .darkroom > .strip {
    padding-bottom: env(safe-area-inset-bottom);
  }
  .strip-open .picture {
    padding-bottom: 0;
  }
  .controls {
    border-top: 0;
    border-left: 1px solid var(--groove);
  }
  .dock {
    display: none;
  }
  .rail {
    display: block;
    grid-area: rail;
    min-height: 0;
  }
}
</style>
