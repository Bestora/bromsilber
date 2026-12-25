<script setup lang="ts">
/** Every component of the kit with the words and values they will really carry. Not part of the app. */
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { UiButton, UiDialog, UiField, UiIcon, UiPanel, UiProgress, UiSegments, UiSelect, UiSheet, UiSlider, UiStepper, UiToast, UiToggle, useToasts } from '../src/components/ui/index.ts'
import { ICONS } from '../src/components/ui/icons.ts'
import { formatPercent, formatShutter, formatStops, formatUm, setLanguage, type Language } from '../src/i18n.ts'

const { locale } = useI18n()
const de = computed(() => locale.value === 'de')
const w = (en: string, german: string) => (de.value ? german : en)

const language = ref<Language>(locale.value as Language)
watch(language, setLanguage)
const theme = ref(document.documentElement.dataset.theme ?? 'grey-card')
watch(theme, value => (document.documentElement.dataset.theme = value), { immediate: true })

const ev = ref(2 / 3)
const contrast = ref(1)
const celsius = ref(0)
const thickness = ref(6.5)
const push = ref(1)
const shutter = ref(1 / 125)
const thirds = computed(() => Array.from({ length: 19 }, (_, i) => ({ value: (i - 9) / 3, label: formatStops((i - 9) / 3) })))
const steppedEv = ref(1 / 3)
const pushSteps = computed(() => [-2, -1, 0, 1, 2, 3].map(value => ({ value, label: formatStops(value) })))
const times = computed(() => [1 / 1000, 1 / 500, 1 / 250, 1 / 125, 1 / 60, 1 / 30, 1 / 15, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4].map(value => ({ value, label: formatShutter(value) })))
const white = ref('film')
const agitation = ref('normal')
const format = ref('35mm')
const paper = ref('endura')
const bleach = ref(false)
const quality = ref(0.92)
const vignette = ref(true)
const name = ref('Night train 800')
const iso = ref('')
const sheet = ref(false)
const dialog = ref(false)
const busy = ref(false)
const progress = ref(0.42)
const log = ref<string[]>([])
const note = (text: string) => (log.value = [text, ...log.value].slice(0, 4))
const toasts = useToasts()
const names = Object.keys(ICONS) as (keyof typeof ICONS)[]

function develop() {
  busy.value = true
  progress.value = 0
  const timer = setInterval(() => {
    progress.value += 0.08
    if (progress.value >= 1) {
      clearInterval(timer)
      busy.value = false
      toasts.show({ text: w('Frame 12 developed.', 'Bild 12 ist entwickelt.'), action: { label: w('Save as TIFF', 'Als TIFF speichern'), run: () => note('save') } })
    }
  }, 200)
}
</script>

<template>
  <main class="kit">
    <header class="top">
      <h1>bromsilber kit</h1>
      <UiSegments v-model="language" label="Language" :options="[{ value: 'en', label: 'English' }, { value: 'de', label: 'Deutsch' }]" />
      <UiSegments v-model="theme" label="Theme" :options="[{ value: 'grey-card', label: 'Grey card' }, { value: 'safelight', label: 'Safelight' }]" />
    </header>

    <div class="columns">
      <aside class="column controls">
        <UiPanel :title="w('Exposure', 'Belichtung')">
          <template #actions><UiButton kind="quiet" icon="reset" :aria-label="w('Reset exposure', 'Belichtung zurücksetzen')" /></template>
          <UiSlider
            v-model="ev"
            :label="w('Exposure compensation', 'Belichtungskorrektur')"
            :min="-3"
            :max="3"
            :step="1 / 3"
            :default="0"
            :unit="w('stops', 'Blenden')"
            :format="formatStops"
            :marks="[-3, -2, -1, 1, 2, 3].map(value => ({ value, label: formatStops(value) }))"
            :help="w('Stops more or less light than the meter suggests. Negative film forgives more light, not less.', 'Blenden mehr oder weniger Licht, als der Belichtungsmesser vorschlägt. Negativfilm verzeiht zu viel Licht, nicht zu wenig.')"
            @preview="v => note('preview ' + formatStops(v))"
            @update:model-value="v => note('update ' + formatStops(v))"
          />
          <UiStepper v-model="shutter" :label="w('Time on film', 'Zeit auf dem Film')" :options="times" />
          <UiSegments v-model="white" :label="w('White balance', 'Weißabgleich')" :options="[{ value: 'film', label: w('As the film sees it', 'Wie der Film es sieht') }, { value: 'corrected', label: w('Corrected', 'Korrigiert') }]" />
          <UiSlider v-model="thickness" :label="w('Thickness of the red-sensitive layer', 'Schichtdicke der rotempfindlichen Emulsion')" :min="1" :max="15" :step="0.1" unit="µm" :default="6.5" />
          <UiToggle v-model="vignette" :label="w('Light falloff in the corners', 'Randabschattung des Objektivs')" />
        </UiPanel>
        <UiPanel :title="w('Development', 'Entwicklung')" collapsible>
          <UiStepper v-model="push" :label="w('Push or pull', 'Push oder Pull')" :options="pushSteps" @update:model-value="v => note('push ' + formatStops(v))" />
          <UiSlider v-model="celsius" :label="w('Temperature difference', 'Temperaturabweichung')" :min="-4" :max="4" :step="0.5" unit="°C" :default="0" />
          <UiSegments
            v-model="agitation"
            :label="w('Agitation', 'Bewegung der Dose')"
            :options="[{ value: 'continuous', label: w('Continuous', 'Rotation') }, { value: 'normal', label: w('Normal', 'Normal') }, { value: 'reduced', label: w('Reduced', 'Reduziert') }, { value: 'stand', label: w('Stand', 'Standentwicklung') }]"
          />
          <UiToggle v-model="bleach" :label="w('Skip the bleach', 'Bleichbad überspringen')" :help="w('Leaves the silver in the film: more contrast, less colour.', 'Das Silber bleibt im Film: mehr Kontrast, weniger Farbe.')" />
          <UiProgress :value="progress" :label="w('Developing frame 12', 'Bild 12 wird entwickelt')" />
          <UiButton kind="primary" icon="developer" :busy="busy" @click="develop">{{ w('Develop full size', 'In voller Größe entwickeln') }}</UiButton>
        </UiPanel>
      </aside>

      <section class="column sheetlike">
        <UiPanel :title="w('Print', 'Abzug')">
          <UiSelect
            v-model="paper"
            :label="w('Paper', 'Fotopapier')"
            :options="[]"
            :groups="[
              { label: w('Colour paper', 'Farbpapier'), options: [{ value: 'endura', label: 'Kodak Portra Endura' }, { value: 'dpii', label: 'Fujicolor Crystal Archive DPII' }] },
              { label: w('Black and white', 'Schwarzweiß'), options: [{ value: 'mg', label: 'Ilford Multigrade FB Classic' }] },
            ]"
          />
          <UiSelect v-model="format" :label="w('Film format', 'Filmformat')" :options="[{ value: '35mm', label: '35 mm' }, { value: '6x6', label: '6×6' }, { value: '4x5', label: '4×5 in' }]" />
          <UiSlider v-model="contrast" :label="w('Contrast', 'Kontrast')" :min="0.5" :max="1.6" :step="0.01" :default="1" />
          <p class="numbers">{{ formatStops(-4 / 3) }} {{ formatStops(2 / 3) }} {{ formatShutter(1 / 249) }} {{ formatShutter(2.5) }} {{ formatUm(0.62) }} {{ formatUm(1500) }}</p>
        </UiPanel>
        <UiPanel :title="w('Own film', 'Eigener Film')">
          <UiField v-slot="field" :label="w('Name', 'Name')" :help="w('Printed on the box and along the film edge.', 'Steht auf der Schachtel und am Filmrand.')">
            <input v-bind="field" v-model="name" />
          </UiField>
          <UiField v-slot="field" label="ISO" :error="iso ? undefined : w('Enter the box speed, for example 400.', 'Trag die Nennempfindlichkeit ein, zum Beispiel 400.')">
            <input v-bind="field" v-model="iso" inputmode="numeric" />
          </UiField>
        </UiPanel>
      </section>

      <section class="column">
        <UiPanel :title="w('Buttons', 'Knöpfe')">
          <div class="line">
            <UiButton kind="primary">{{ w('Print test chart', 'Testbild drucken') }}</UiButton>
            <UiButton icon="download">{{ w('Save as TIFF', 'Als TIFF speichern') }}</UiButton>
            <UiButton kind="quiet" icon="compare">{{ w('Compare', 'Vergleichen') }}</UiButton>
            <UiButton disabled icon="redo">{{ w('Redo', 'Wiederholen') }}</UiButton>
            <UiButton kind="primary" busy>{{ w('Developing', 'Entwickelt') }}</UiButton>
            <UiButton icon="undo" aria-label="Undo" />
            <UiButton kind="quiet" icon="trash" aria-label="Delete" />
            <UiButton kind="quiet" icon="star" aria-label="Favourite" disabled />
          </div>
          <div class="line">
            <UiButton @click="sheet = true">{{ w('Open sheet', 'Seitenblatt öffnen') }}</UiButton>
            <UiButton @click="dialog = true">{{ w('Open dialog', 'Dialog öffnen') }}</UiButton>
            <UiButton @click="toasts.show({ text: w('Recipe copied.', 'Rezept kopiert.') })">Toast</UiButton>
          </div>
        </UiPanel>
        <UiPanel :title="w('Icons', 'Symbole')">
          <ul class="icons" role="list">
            <li v-for="icon in names" :key="icon"><UiIcon :name="icon" /><span>{{ icon }}</span></li>
          </ul>
          <ul class="log" role="list">
            <li v-for="(entry, i) in log" :key="i">{{ entry }}</li>
          </ul>
        </UiPanel>
      </section>
    </div>

    <UiSheet v-model:open="sheet" :title="w('Export', 'Exportieren')">
      <div class="stack">
        <UiSegments v-model="white" label="Format" :options="[{ value: 'film', label: 'JPEG' }, { value: 'corrected', label: 'TIFF 16 bit' }]" />
        <UiSlider v-model="quality" :label="w('Quality', 'Qualität')" :min="0.6" :max="1" :step="0.01" :default="0.92" :format="formatPercent" />
        <UiButton @click="toasts.show({ text: w('Recipe copied.', 'Rezept kopiert.'), action: { label: w('Undo', 'Rückgängig'), run: () => note('toast action') } })">{{ w('Copy recipe', 'Rezept kopieren') }}</UiButton>
      </div>
      <template #actions>
        <UiButton @click="sheet = false">{{ w('Cancel', 'Abbrechen') }}</UiButton>
        <UiButton kind="primary" @click="sheet = false">{{ w('Save as TIFF', 'Als TIFF speichern') }}</UiButton>
      </template>
    </UiSheet>

    <UiDialog v-model:open="dialog" :title="w('Delete 3 photos?', '3 Fotos löschen?')">
      <p>{{ w('The originals in your photo library stay. Recipes and developed files of these frames are removed.', 'Die Originale in deiner Mediathek bleiben. Rezepte und entwickelte Dateien dieser Bilder werden entfernt.') }}</p>
      <template #actions>
        <UiButton @click="dialog = false">{{ w('Keep photos', 'Fotos behalten') }}</UiButton>
        <UiButton kind="primary" icon="trash" @click="dialog = false">{{ w('Delete photos', 'Fotos löschen') }}</UiButton>
      </template>
    </UiDialog>

    <UiToast />
  </main>
</template>

<style scoped>
.kit {
  padding: var(--s4);
}
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--s4);
  margin-bottom: var(--s4);
}
.top h1 {
  margin-right: auto;
  font-stretch: var(--wide);
  font-weight: 800;
}
.columns {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--s4);
}
.column {
  width: var(--panel-width);
  max-width: 100%;
  background: var(--panel);
}
.stack {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}
.line {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.icons {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--s3) var(--s1);
}
.icons li {
  display: grid;
  justify-items: center;
  gap: var(--s1);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  text-align: center;
  overflow-wrap: anywhere;
}
.log {
  min-height: 6em;
  color: var(--ink-soft);
  font-size: var(--text-12);
}
@media (max-width: 719px) {
  .kit {
    padding: 0;
  }
  .top {
    padding: var(--s4);
  }
  .column {
    width: 100%;
  }
}
</style>
