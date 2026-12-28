<script setup lang="ts">
/** The "Expose" station: everything that decides what light reaches the film. */
import { computed, nextTick, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DeepPartial } from '../../contracts.ts'
import type { Recipe } from '@bromsilber/engine/types/recipe'
import { formatNumber, formatShutter, formatStops } from '../../i18n.ts'
import { useDarkroom } from '../../stores/darkroom.ts'
import { useRoll } from '../../stores/roll.ts'
import UiButton from '../ui/UiButton.vue'
import UiPanel from '../ui/UiPanel.vue'
import UiSegments from '../ui/UiSegments.vue'
import UiSlider from '../ui/UiSlider.vue'
import UiStepper from '../ui/UiStepper.vue'
import { exposureTimes, filtersFor, filterStops, isBlackAndWhite, ratedIso, reciprocity, RECIPROCITY_NOTICEABLE, tints } from './parts/exposure.ts'
import FilterDiscs from './parts/FilterDiscs.vue'
import MissingFilm from './parts/MissingFilm.vue'
import PanelNote from './parts/PanelNote.vue'
import RatedSpeed from './parts/RatedSpeed.vue'
import { spokenStops, stopsAmount, stopsPlural, toSixth } from './parts/stops.ts'
import { toneSpan } from './parts/tones.ts'
import ToneCurve from './parts/ToneCurve.vue'
import { useSceneTones } from './parts/useSceneTones.ts'

const { t } = useI18n()
const darkroom = useDarkroom()
const roll = useRoll()
const tones = useSceneTones()

const recipe = computed(() => darkroom.recipe)
const film = computed(() => darkroom.film)
const bw = computed(() => !!film.value && isBlackAndWhite(film.value))
const exposure = computed(() => recipe.value?.exposure)

type UndoName = 'exposure' | 'lamps' | 'light' | 'filter' | 'time' | 'vignette'
/** `commit` false while a control is being dragged: the whole gesture becomes one undo step. */
function set(patch: DeepPartial<Recipe['exposure']>, name: UndoName, commit = true) {
  darkroom.change({ exposure: patch }, { commit, label: t(`develop.undo.${name}`) })
}

/* A remedy or reset button goes away once it has done its work: the focus moves to the control it changed. */
const root = ref<HTMLElement>()
const focus = (selector: string) => nextTick(() => root.value?.querySelector<HTMLElement>(selector)?.focus())
function resetAll() {
  darkroom.reset('exposure')
  void focus('.main [role="slider"]')
}

/* ------------------------------------------------------------------ exposure */
const meter = computed(() => toSixth(darkroom.suggestedEv))
// Numbers and ids of their own: a drag of another control must not rebuild the filters and dials.
const filterId = computed(() => exposure.value?.filterId)
const allFilters = ref(false)
const filters = computed(() => (film.value ? filtersFor(film.value, filterId.value, allFilters.value) : []))
const filter = computed(() => filters.value.find(f => f.id === filterId.value))
const tinting = computed(() => !!film.value && !!filter.value && tints(film.value, filter.value))
const lost = computed(() => (film.value && filter.value ? filterStops(film.value, filter.value) : 0))
/** Stops of light given beyond what the meter asks for. */
const given = computed(() => (exposure.value?.ev ?? 0) - meter.value)
const stopsUnit = computed(() => (stopsPlural(exposure.value?.ev ?? 0) === 1 ? t('develop.expose.stop') : t('develop.corners.stops')))

/* ------------------------------------------------------------------ light sources of finished pictures */
/** A gain map holds this much itself, so the slider starts there. */
const lampFloor = computed(() => Math.floor(2 * (darkroom.heldStops ?? 0)) / 2)
const lamps = computed(() => Math.max(lampFloor.value, exposure.value?.lamps ?? darkroom.suggestedLamps ?? 0))
const lampMarks = computed(() => {
  const estimate = darkroom.suggestedLamps ?? 0
  const held = darkroom.heldStops
  const marks = [{ value: estimate, label: t('develop.lamps.estimate') }]
  if (held !== undefined && estimate - held > 1) marks.unshift({ value: held, label: t('develop.lamps.file') })
  return marks
})
const lampStops = (stops: number) => formatNumber(stops, 1)

/* ------------------------------------------------------------------ light */
const whites = computed(() => [
  { value: 'film' as const, label: t('develop.light.film') },
  { value: 'corrected' as const, label: t('develop.light.corrected') },
])
const lightNote = computed(() => {
  const kelvin = film.value?.balanceKelvin ?? 5500
  const corrected = exposure.value?.white === 'corrected'
  // Black and white knows no colour casts: there the light decides which colours come out light.
  const key = bw.value ? (corrected ? 'correctedBw' : 'filmBw') : corrected ? 'corrected_note' : kelvin >= 4000 ? 'filmDaylight' : 'filmTungsten'
  return t(`develop.light.${key}`, { kelvin })
})
const signed = (v: number) => (v > 0 ? '+' : '') + formatNumber(v, 0).replace('-', '−')

/* ------------------------------------------------------------------ filter */
const isConversion = computed(() => ['f85b', 'f80a', 'f81a'].includes(filter.value?.key ?? ''))
/** Two corrections of the same thing: the scene is already filtered to the film. */
const doubled = computed(() => isConversion.value && filter.value?.key !== 'f81a' && exposure.value?.white === 'corrected')
const filterMadeUp = computed(() => given.value - lost.value > -0.15)
/** Glass that leaves almost nothing (red on orthochromatic film): no number of stops is a remedy. */
const blind = computed(() => lost.value >= 8)
const filterText = computed(() => {
  const glass = filter.value
  if (!glass) return t('develop.filter.about.none')
  const about = [`Wratten ${glass.code}.`, glass.key ? t(`develop.filter.about.${glass.key}`) : `${glass.name}.`]
  if (tinting.value) about.push(t('develop.filter.tints'))
  if (blind.value) return [...about, t('develop.filter.blind')].join(' ')
  const key = tinting.value
    ? filterMadeUp.value ? 'develop.filter.meterMadeUp' : 'develop.filter.meter'
    : filterMadeUp.value ? 'develop.filter.madeUp' : 'develop.filter.swallows'
  return [...about, t(key, { stops: stopsAmount(lost.value) }, stopsPlural(spokenStops(lost.value)))].join(' ')
})
const filterRemedy = computed(() => {
  if (!filter.value || filterMadeUp.value || blind.value) return undefined
  const stops = spokenStops(lost.value - given.value)
  return { stops, label: t('develop.filter.add', { stops: stopsAmount(stops) }, stopsPlural(stops)) }
})
const addLight = (stops: number) => set({ ev: toSixth((exposure.value?.ev ?? 0) + stops) }, 'exposure')
function addForFilter() {
  if (!filterRemedy.value) return
  addLight(filterRemedy.value.stops)
  void focus('.filters input:checked')
}
function keepLight() {
  set({ white: 'film' }, 'light')
  void focus('.filters input:checked')
}
const filterNoteId = useId()

/* ------------------------------------------------------------------ time on film */
const cameraTime = computed(() => roll.current?.exif?.shutterS)
const chosenTime = computed(() => exposure.value?.shutterS)
const shutter = computed(() => chosenTime.value ?? cameraTime.value ?? 1 / 125)
const times = computed(() =>
  exposureTimes(cameraTime.value, chosenTime.value, shutter.value).map(value => ({
    value,
    label: formatShutter(value),
  })),
)
const failure = computed(() => (film.value ? reciprocity(film.value, shutter.value) : { stops: 0, spread: 0 }))
const fails = computed(() => failure.value.stops >= RECIPROCITY_NOTICEABLE)
/** Speed the film loses over this long exposure, once it is worth mentioning. */
const slow = computed(() => (fails.value ? failure.value.stops : 0))
const missing = computed(() => lost.value + slow.value - given.value)
const timeMadeUp = computed(() => missing.value < 0.15)
const timeText = computed(() => {
  if (!fails.value) return t('develop.time.fine')
  const stops = spokenStops(failure.value.stops)
  const parts = [t('develop.time.loses', { stops: stopsAmount(stops) }, stopsPlural(stops))]
  if (failure.value.spread >= 0.2) parts.push(t('develop.time.colour'))
  if (timeMadeUp.value) parts.push(t('develop.time.made'))
  // The button then gives more than this note names: say why.
  else if (filterRemedy.value) {
    const total = spokenStops(missing.value)
    parts.push(t('develop.time.together', { stops: stopsAmount(total) }, stopsPlural(total)))
  }
  return parts.join(' ')
})
const timeRemedy = computed(() => {
  if (!fails.value || timeMadeUp.value || blind.value) return undefined
  const stops = spokenStops(missing.value)
  return { stops, label: t('develop.time.add', { stops: stopsAmount(stops) }, stopsPlural(stops)) }
})
function addForTime() {
  if (!timeRemedy.value) return
  addLight(timeRemedy.value.stops)
  void focus('.time [role="slider"]')
}

/* ------------------------------------------------------------------ the scene under the curve */
/** Where the film gets the scene, in stops from mid grey. */
const shift = computed(() => (exposure.value?.ev ?? 0) - lost.value - slow.value)
const curveNote = computed(() => {
  if (!tones.value) return ''
  const [from, to] = toneSpan(tones.value)
  // Further down than the graph reaches: a range of numbers would only puzzle.
  if (to + shift.value < -8) return t('develop.expose.curveGone')
  const key = film.value?.kind.endsWith('reversal') ? 'curveNoteReversal' : 'curveNote'
  return t(`develop.expose.${key}`, { from: formatStops(Math.floor(from + shift.value)), to: formatStops(Math.ceil(to + shift.value)) })
})

const changed = computed(() => {
  const e = exposure.value
  if (!e) return false
  return Math.abs(e.ev - meter.value) > 0.01 || (darkroom.suggestedLamps !== undefined && Math.abs(lamps.value - darkroom.suggestedLamps) > 0.01) || !!e.filterId || !!e.warmth || !!e.tint || !!e.vignetteStops || e.white !== 'corrected'
    || (cameraTime.value !== undefined && e.shutterS !== cameraTime.value)
})
</script>

<template>
  <div v-if="recipe && film && exposure" ref="root" class="expose">
    <UiPanel :title="t('develop.expose.title')">
      <template #actions>
        <UiButton v-if="changed" kind="quiet" icon="reset" :title="t('develop.expose.resetAll')" @click="resetAll">
          {{ t('develop.expose.reset') }}
        </UiButton>
      </template>
      <!-- What the filter swallows and what a long exposure loses is light the film does not record. -->
      <RatedSpeed
        :film="film.name"
        :iso="ratedIso(film.iso, -missing)"
        :over="-missing"
        :filter-stops="lost"
        :time-stops="slow"
        :at-box="Math.abs(meter) < 0.09"
        :blind="blind"
      />
      <UiSlider
        class="main"
        :label="t('develop.expose.slider')"
        :model-value="exposure.ev"
        :min="Math.min(-5, Math.floor(exposure.ev))"
        :max="Math.max(5, Math.ceil(exposure.ev))"
        :step="1 / 3"
        :default="meter"
        :format="formatStops"
        :unit="stopsUnit"
        :marks="[{ value: meter, label: t('develop.expose.meter') }]"
        @preview="ev => set({ ev }, 'exposure', false)"
        @update:model-value="ev => set({ ev }, 'exposure')"
      />
      <div class="graph">
        <h3 class="graph-title">{{ t('develop.expose.curveTitle') }}</h3>
        <ToneCurve :curves="darkroom.curves" :tones="tones" :shift="shift" />
        <PanelNote v-if="curveNote">{{ curveNote }}</PanelNote>
      </div>
    </UiPanel>

    <!-- A camera file has measured its lights; only a finished picture needs this. -->
    <UiPanel v-if="darkroom.suggestedLamps !== undefined" :title="t('develop.lamps.title')">
      <UiSlider
        :label="t('develop.lamps.slider')"
        :model-value="lamps"
        :min="lampFloor"
        :max="10"
        :step="0.5"
        :default="darkroom.suggestedLamps"
        :format="lampStops"
        :unit="t('develop.corners.stops')"
        :marks="lampMarks"
        @preview="lamps => set({ lamps }, 'lamps', false)"
        @update:model-value="lamps => set({ lamps }, 'lamps')"
      />
      <PanelNote>{{ darkroom.heldStops === undefined ? t('develop.lamps.note') : t('develop.lamps.own', { stops: lampStops(darkroom.heldStops) }) }}</PanelNote>
    </UiPanel>

    <UiPanel :title="t('develop.light.title')">
      <div class="group">
        <UiSegments :label="t('develop.light.label')" :options="whites" :model-value="exposure.white" @update:model-value="white => set({ white }, 'light')" />
        <PanelNote live>{{ lightNote }}</PanelNote>
      </div>
      <template v-if="exposure.white === 'corrected'">
        <UiSlider
          :label="t('develop.light.warmth')"
          :help="t('develop.light.warmthHelp')"
          :model-value="exposure.warmth ?? 0"
          :min="-100"
          :max="100"
          :step="1"
          :default="0"
          :format="signed"
          @preview="warmth => set({ warmth }, 'light', false)"
          @update:model-value="warmth => set({ warmth }, 'light')"
        />
        <UiSlider
          :label="t('develop.light.tint')"
          :help="t('develop.light.tintHelp')"
          :model-value="exposure.tint ?? 0"
          :min="-60"
          :max="60"
          :step="1"
          :default="0"
          :format="signed"
          @preview="tint => set({ tint }, 'light', false)"
          @update:model-value="tint => set({ tint }, 'light')"
        />
      </template>
    </UiPanel>

    <UiPanel :title="t('develop.filter.title')">
      <FilterDiscs class="filters" :filters="filters" :model-value="exposure.filterId" :describedby="filterNoteId" @update:model-value="filterId => set({ filterId }, 'filter')" />
      <div>
        <UiButton kind="quiet" :icon="allFilters ? 'chevron-up' : 'chevron-down'" :aria-expanded="allFilters" @click="allFilters = !allFilters">
          {{ t(allFilters ? 'develop.filter.fewer' : 'develop.filter.all') }}
        </UiButton>
      </div>
      <PanelNote :id="filterNoteId" live :action="filterRemedy?.label" @action="addForFilter">{{ filterText }}</PanelNote>
      <PanelNote v-if="doubled" kind="warning" :action="t('develop.filter.keepLight')" @action="keepLight">
        {{ t('develop.filter.doubled') }}
      </PanelNote>
    </UiPanel>

    <UiPanel :title="t('develop.time.title')">
      <UiStepper class="time" :label="t('develop.time.label')" :options="times" :model-value="shutter" @update:model-value="shutterS => set({ shutterS }, 'time')" />
      <!-- Without this one would expect a longer time to brighten the picture. -->
      <PanelNote>{{ cameraTime ? t('develop.time.camera', { time: formatShutter(cameraTime) }) : '' }} {{ t('develop.time.same') }}</PanelNote>
      <PanelNote live :kind="fails && !timeMadeUp ? 'warning' : 'quiet'" :action="timeRemedy?.label" @action="addForTime">
        {{ timeText }}
      </PanelNote>
    </UiPanel>

    <UiPanel :title="t('develop.corners.title')">
      <UiSlider
        :label="t('develop.corners.vignette')"
        :help="t('develop.corners.vignetteHelp')"
        :model-value="exposure.vignetteStops ?? 0"
        :min="0"
        :max="3"
        :step="0.1"
        :default="0"
        :unit="t('develop.corners.stops')"
        @preview="vignetteStops => set({ vignetteStops }, 'vignette', false)"
        @update:model-value="vignetteStops => set({ vignetteStops }, 'vignette')"
      />
    </UiPanel>
  </div>
  <!-- a photo is open, but the film of its recipe was deleted -->
  <MissingFilm v-else-if="recipe && !film" @loaded="focus('.main [role=&quot;slider&quot;]')" />
  <p v-else class="empty">{{ t('develop.noPhoto') }}</p>
</template>

<style scoped>
.group {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.graph {
  margin-top: var(--s2);
}
.graph-title {
  margin-bottom: var(--s2);
  font-size: var(--text-14);
  font-stretch: var(--condensed);
  font-weight: 500;
}
.empty {
  padding: var(--s4);
}
</style>
