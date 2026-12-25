<script setup lang="ts">
/** The "Develop" station: how long, how warm, how often agitated, in what. */
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmCurves } from '@bromsilber/engine/contracts'
import type { DevelopmentSettings } from '@bromsilber/engine/types/recipe'
import type { DeepPartial } from '../../contracts.ts'
import { useDataText } from '../../data-text.ts'
import { engine } from '../../engine/client.ts'
import { formatNumber, formatPercent } from '../../i18n.ts'
import { useDarkroom } from '../../stores/darkroom.ts'
import { useLibrary } from '../../stores/library.ts'
import UiButton from '../ui/UiButton.vue'
import UiPanel from '../ui/UiPanel.vue'
import UiSegments from '../ui/UiSegments.vue'
import UiSlider from '../ui/UiSlider.vue'
import UiStepper from '../ui/UiStepper.vue'
import { clock, developmentMinutes, isEstimated, pushSteps, temperatureStops } from './parts/development.ts'
import DeveloperList from './parts/DeveloperList.vue'
import { ratedIso } from './parts/exposure.ts'
import MissingFilm from './parts/MissingFilm.vue'
import PanelNote from './parts/PanelNote.vue'
import ProcessCard from './parts/ProcessCard.vue'
import { spokenStops, stopsAmount, stopsPlural } from './parts/stops.ts'
import ToneCurve from './parts/ToneCurve.vue'

const { t } = useI18n()
const { describe, name } = useDataText()
const darkroom = useDarkroom()
const library = useLibrary()

const recipe = computed(() => darkroom.recipe)
const film = computed(() => darkroom.film)
const development = computed(() => recipe.value?.development)
/** The black-and-white process, not the look of the film: chromogenic film like XP2 goes through C-41. */
const bw = computed(() => film.value?.process.id === 'BW')
const reversal = computed(() => !!film.value?.kind.endsWith('reversal'))

type UndoName = 'push' | 'temperature' | 'developer' | 'agitation' | 'bleach'
/** `commit` false while a control is being dragged: the whole gesture becomes one undo step. */
function set(patch: DeepPartial<DevelopmentSettings>, name: UndoName, commit = true) {
  darkroom.change({ development: patch }, { commit, label: t(`develop.undo.${name}`) })
}

/* ------------------------------------------------------------------ developer */
const developerId = computed(() => development.value?.developerId ?? film.value?.process.developer ?? '')
const developer = computed(() => (bw.value ? library.developers.find(d => d.id === developerId.value) : undefined))
const celsius = computed(() => (film.value?.process.celsius ?? 20) + (development.value?.celsiusOffset ?? 0))
const degrees = computed(() => formatNumber(celsius.value, 1))

const developers = computed(() => {
  const stock = film.value
  if (!stock || !development.value) return []
  const own = stock.process.developer
  const push = development.value
  const choices = library.developers.map(d => ({
    id: d.id,
    name: name('developers', d),
    text: describe('developers', d),
    time: clock(developmentMinutes(stock, push, d)),
    estimated: isEstimated(stock, d),
    reference: d.id === own,
  }))
  // A film may name a developer that is not on the shelf: it can still be chosen.
  if (!choices.some(c => c.reference)) {
    choices.unshift({
      id: own ?? '',
      name: t('develop.developer.standardName'),
      text: t('develop.developer.standardText'),
      time: clock(developmentMinutes(stock, push)),
      estimated: false,
      reference: true,
    })
  }
  return choices.sort((a, b) => Number(b.reference) - Number(a.reference))
})

/* ------------------------------------------------------------------ process card */
const usualAgitation = computed(() => (bw.value ? 'normal' : 'continuous'))
const processName = computed(() => {
  if (!film.value) return ''
  if (!bw.value) return film.value.process.id
  if (developer.value) return name('developers', developer.value)
  return film.value.process.developer?.toUpperCase() ?? film.value.process.id
})
const time = computed(() => (film.value && development.value ? clock(developmentMinutes(film.value, development.value, developer.value)) : ''))
const pushWord = (stops: number) => t(stops > 0 ? 'develop.process.push' : 'develop.process.pull', { stops: stopsAmount(stops) })
const extras = computed(() => {
  const d = development.value
  if (!d || !film.value) return []
  const words: string[] = []
  if (d.pushStops) words.push(pushWord(d.pushStops))
  if (d.agitation !== usualAgitation.value) words.push(t(`develop.process.agitation.${d.agitation}`))
  if (!bw.value && d.bleachBypass) words.push(t('develop.process.bypass', { percent: formatPercent(d.bleachBypass) }))
  return words
})
const estimated = computed(() => !!film.value && isEstimated(film.value, developer.value))

/* ------------------------------------------------------------------ push and pull */
// A number of its own: dragging the temperature must not rebuild the dial.
const pushStops = computed(() => development.value?.pushStops ?? 0)
const pushOptions = computed(() =>
  pushSteps(pushStops.value).map(value => ({
    value,
    label: value === 0 ? t('develop.push.normal') : t(value > 0 ? 'develop.push.pushStep' : 'develop.push.pullStep', { stops: stopsAmount(value) }),
  })),
)
const pushNote = computed(() => {
  const push = development.value?.pushStops ?? 0
  if (!push || !film.value) return t('develop.push.normalNote')
  return t(push > 0 ? 'develop.push.pushNote' : 'develop.push.pullNote', { iso: ratedIso(film.value.iso, -push) })
})

/* ------------------------------------------------------------------ temperature */
/** Colour processes are held to a tenth of a degree, black and white to half a degree. */
const step = computed(() => (bw.value ? 0.5 : 0.1))
const offsetOf = (value: number) => Math.round((value - film.value!.process.celsius) * 10) / 10
const temperatureNote = computed(() => {
  const offset = development.value?.celsiusOffset ?? 0
  if (!film.value) return ''
  if (!offset) return t('develop.temperature.standard', { celsius: degrees.value })
  const stops = temperatureStops(film.value, offset)
  const amount = Math.max(0.1, Math.abs(stops))
  // Fractions as photographers say them; a few tenths of a degree stay a decimal.
  const spoken = amount < 0.2 ? formatNumber(amount, 1) : stopsAmount(amount)
  // Decimals take the plural: "0.1 stops".
  return t(offset > 0 ? 'develop.temperature.warmer' : 'develop.temperature.colder', { stops: spoken }, amount < 0.2 ? 2 : stopsPlural(spokenStops(amount)))
})

/* ------------------------------------------------------------------ agitation, bleach */
const agitations = computed(() => (['continuous', 'normal', 'reduced', 'stand'] as const).map(value => ({ value, label: t(`develop.agitation.${value}`) })))
const bleach = computed(() => Math.round((development.value?.bleachBypass ?? 0) * 100))

/* ------------------------------------------------------------------ curves */
const standard = shallowRef<FilmCurves>()
watch(
  film,
  async wanted => {
    standard.value = undefined
    if (!wanted) return
    try {
      const curves = await engine.curves(wanted)
      if (film.value?.id === wanted.id) standard.value = curves
    } catch {
      // The curve of this development is still shown; engine errors are reported by the darkroom.
    }
  },
  { immediate: true },
)

const changed = computed(() => {
  const d = development.value
  if (!d || !film.value) return false
  return !!d.pushStops || !!d.celsiusOffset || !!d.bleachBypass || d.agitation !== usualAgitation.value
    || (bw.value && developerId.value !== (film.value.process.developer ?? ''))
})
/** The thin line and its values only once there is a difference to see. */
const compared = computed(() => (changed.value ? standard.value : undefined))
const curveNote = computed(() => {
  const note = t(changed.value ? 'develop.curve.compare' : 'develop.curve.note')
  return development.value?.agitation === usualAgitation.value ? note : `${note} ${t('develop.curve.agitation')}`
})

/* The reset button goes away with the changes, as does the offer of another film: the focus moves to the first dial. */
const root = ref<HTMLElement>()
const focusDial = () => void nextTick(() => root.value?.querySelector<HTMLElement>('[role="slider"]')?.focus())
function resetAll() {
  darkroom.reset('development')
  focusDial()
}
</script>

<template>
  <div v-if="recipe && film && development" ref="root" class="develop">
    <UiPanel :title="t('develop.process.title')">
      <template #actions>
        <UiButton v-if="changed" kind="quiet" icon="reset" :title="t('develop.process.reset')" @click="resetAll">
          {{ t('develop.expose.reset') }}
        </UiButton>
      </template>
      <ProcessCard :film="film.name" :process="processName" :time="time" :celsius="degrees" :extras="extras" />
      <PanelNote v-if="reversal">{{ t('develop.process.firstDeveloper') }}</PanelNote>
      <PanelNote v-if="estimated">{{ t('develop.process.estimated') }}</PanelNote>
      <div class="group">
        <UiStepper :label="t('develop.push.label')" :options="pushOptions" :model-value="development.pushStops" @update:model-value="pushStops => set({ pushStops }, 'push')" />
        <PanelNote live>{{ pushNote }}</PanelNote>
      </div>
      <div class="group">
        <UiSlider
          :label="t('develop.temperature.label')"
          :model-value="celsius"
          :min="film.process.celsius - 4"
          :max="film.process.celsius + 4"
          :step="step"
          :default="film.process.celsius"
          unit="°C"
          @preview="value => set({ celsiusOffset: offsetOf(value) }, 'temperature', false)"
          @update:model-value="value => set({ celsiusOffset: offsetOf(value) }, 'temperature')"
        />
        <PanelNote>{{ temperatureNote }}</PanelNote>
      </div>
    </UiPanel>

    <UiPanel :title="t('develop.curve.title')">
      <ToneCurve :curves="darkroom.curves" :standard="compared" :compare-label="t('develop.curve.standard')" />
      <PanelNote>{{ curveNote }}</PanelNote>
    </UiPanel>

    <UiPanel v-if="bw" :title="t('develop.developer.title')">
      <PanelNote>{{ t('develop.developer.times', { celsius: degrees }) }}</PanelNote>
      <DeveloperList :choices="developers" :model-value="developerId" @update:model-value="id => set({ developerId: id || undefined }, 'developer')" />
    </UiPanel>

    <UiPanel :title="t('develop.agitation.label')">
      <div class="group">
        <UiSegments :label="t('develop.agitation.how')" :options="agitations" :model-value="development.agitation" @update:model-value="agitation => set({ agitation }, 'agitation')" />
        <PanelNote live>{{ t(`develop.agitation.note.${development.agitation}`) }}</PanelNote>
      </div>
    </UiPanel>

    <UiPanel v-if="!bw" :title="t('develop.bleach.title')">
      <div class="group">
        <UiSlider
          :label="t('develop.bleach.label')"
          :help="t('develop.bleach.help')"
          :model-value="bleach"
          :min="0"
          :max="100"
          :step="5"
          :default="0"
          unit="%"
          :marks="[{ value: 0, label: t('develop.bleach.normal') }, { value: 100, label: t('develop.bleach.skipped') }]"
          @preview="value => set({ bleachBypass: value / 100 }, 'bleach', false)"
          @update:model-value="value => set({ bleachBypass: value / 100 }, 'bleach')"
        />
        <PanelNote>{{ t(bleach ? 'develop.bleach.on' : 'develop.bleach.off') }}</PanelNote>
      </div>
    </UiPanel>
  </div>
  <!-- a photo is open, but the film of its recipe was deleted -->
  <MissingFilm v-else-if="recipe && !film" @loaded="focusDial" />
  <p v-else class="empty">{{ t('develop.noPhoto') }}</p>
</template>

<style scoped>
.group {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.empty {
  padding: var(--s4);
}
</style>
