<script setup lang="ts">
/** Everything about one film, in plain words and in numbers, down to how far it can be trusted. */
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmCurves } from '@bromsilber/engine/contracts'
import { mainFormat } from '@bromsilber/engine/types/recipe'
import { useDataText } from '../../data-text.ts'
import { formatFixed, formatNumber } from '../../i18n.ts'
import { engine } from '../../engine/client.ts'
import { useDarkroom } from '../../stores/darkroom.ts'
import { useLibrary } from '../../stores/library.ts'
import { services } from '../../stores/services.ts'
import { useSettings } from '../../stores/settings.ts'
import { CurveGraph, GrainGraph, SpectrumGraph, type SpectrumSeries } from '../graphs/index.ts'
import type { CurveSeries } from '../graphs/types.ts'
import { clock, developmentMinutes } from '../panels/parts/development.ts'
import UiButton from '../ui/UiButton.vue'
import UiDialog from '../ui/UiDialog.vue'
import UiIcon from '../ui/UiIcon.vue'
import { useToasts } from '../ui/useToasts.ts'
import { imageColour, maxDensity } from './box.ts'
import { axisStops, estimatesOf, loadSheets, ownSheet, publishedCurves, trustOf, type Datasheet } from './datasheet.ts'
import { bigCount, fileName, fitLevel, layerColour, relativeSensitivity, replacementFor } from './facts.ts'
import FilmBox from './FilmBox.vue'
import { plainName, shortName } from './boxText.ts'
import { crystalsOnFrame, kindOf, traitsOf } from './traits.ts'
import { useFilmChoice } from './useFilmChoice.ts'

const props = defineProps<{ filmId: string }>()
const emit = defineEmits<{ loaded: []; leave: []; deleted: [] }>()

const { t, te, locale } = useI18n()
const darkroom = useDarkroom()
const library = useLibrary()
const settings = useSettings()
const toasts = useToasts()
const choice = useFilmChoice()
const { describe, name } = useDataText()

const film = computed(() => library.film(props.filmId))
const own = computed(() => library.isOwn(props.filmId))
const story = computed(() => (film.value ? describe('films', film.value) : ''))
/** A built-in film without a translation still speaks English; the words of own films are in whatever language they are. */
const storyLang = computed(() => (!own.value && story.value === film.value?.description ? 'en' : undefined))
const isLoaded = computed(() => choice.loadedId.value === props.filmId)
/** The loaded film in the size it has in the camera, any other one in its own. */
const format = computed(() => (isLoaded.value && darkroom.recipe?.frame.format) || (film.value ? mainFormat(film.value) : '35mm'))

/* ---------------------------------------------------------------- measured on the simulated film */
const curves = shallowRef<FilmCurves>()
const measureError = ref<string>()
let ticket = 0
async function measure() {
  const mine = ++ticket
  curves.value = measureError.value = undefined
  const stock = film.value
  if (!stock) return
  try {
    const found = await engine.curves(stock)
    if (mine === ticket) curves.value = found
  } catch (error) {
    if (mine === ticket) measureError.value = error instanceof Error ? error.message : String(error)
  }
}
watch(film, measure, { immediate: true })
onBeforeUnmount(() => ticket++)

/* ---------------------------------------------------------------- what the manufacturer published */
const sheets = shallowRef<Datasheet[]>([])
const published = shallowRef<CurveSeries[]>()
watch(
  [film, locale],
  async ([stock]) => {
    sheets.value = []
    published.value = undefined
    const found = await loadSheets(stock)
    if (film.value !== stock || !stock) return
    sheets.value = found
    const sheet = ownSheet(stock, found)
    if (!sheet) return
    try {
      const lines = await publishedCurves(stock, sheet, channel => t(`graphs.channel.${channel}`))
      if (film.value === stock) published.value = lines
    } catch (error) {
      // The simulated curves stand on their own.
      console.warn('no published curves:', error)
    }
  },
  { immediate: true },
)
const sheet = computed(() => (film.value ? ownSheet(film.value, sheets.value) : undefined))
const publishedRms = computed(() => sheet.value?.granularity?.rms ?? undefined)
/** Two datasheets can name the same document. */
const sources = computed(() => [...new Map(sheets.value.flatMap(s => s.sources ?? []).map(source => [source.url, source])).values()])

const trust = computed(() => (film.value ? trustOf(film.value) : undefined))
const estimates = computed(() => {
  if (!film.value || !sheet.value) return []
  const words = estimatesOf(sheet.value).map(what => t(`film.estimated.${what}`))
  const stops = axisStops(film.value)
  if (Math.abs(stops) >= 0.1) words.push(t('film.estimated.axis', { stops: formatNumber(Math.abs(stops), 1) }))
  return words
})

/* ---------------------------------------------------------------- words */
const emulsions = computed(() => film.value?.emulsions ?? [])
/** Film files say "cyan", "cyan dye" or name their own substance. */
const dyeName = (name: string) => {
  const key = `film.dye.${name.replace(/ dye$/i, '').toLowerCase()}`
  return te(key) ? t(key) : name
}

const layers = computed(() =>
  emulsions.value.map(e => ({
    id: e.id,
    name: t(`film.layer.${layerColour(e.sensitivity, film.value!.kind)}`),
    dye: dyeName(e.image.name),
    silver: e.image.type === 'silver',
    colour: imageColour(e.image.density),
    thickness: formatNumber(e.thicknessUm, 1),
    sizes: e.crystals.map(c => formatNumber(c.diameterUm, 2)).join(', '),
    density: formatFixed(maxDensity(e), 1),
  })))

const sensitivity = computed<SpectrumSeries[]>(() =>
  emulsions.value.map(e => {
    const colour = layerColour(e.sensitivity, film.value!.kind)
    return { id: e.id, label: t(`film.light.${colour}`), points: relativeSensitivity(e.sensitivity), color: colour === 'pan' ? 'ink' : colour }
  }))

const dyes = computed<SpectrumSeries[]>(() =>
  film.value
    ? [
        ...emulsions.value.map(e => ({ id: e.id, label: dyeName(e.image.name), points: e.image.density, color: e.image.type === 'silver' ? 'ink' : imageColour(e.image.density) })),
        { id: 'base', label: t('film.details.clearFilm'), points: film.value.base.dmin, color: 'ink' },
      ]
    : [])

/** The same judgement as the filter on the shelf, in words before the number. */
const grainWord = computed(() => {
  if (!film.value) return ''
  const traits = traitsOf(film.value)
  return t(`film.grain.${traits.includes('fine') ? 'fine' : traits.includes('coarse') ? 'coarse' : 'medium'}`)
})

/** Who made it, unless the name already says so. */
const madeBy = computed(() => {
  const stock = film.value
  if (!stock?.maker) return undefined
  return shortName(stock.name, stock.maker) === plainName(stock.name) ? stock.maker : undefined
})

const crystals = computed(() => {
  const big = bigCount(film.value ? crystalsOnFrame(film.value, format.value) : 0)
  return t(`film.details.${big.unit}`, { count: formatNumber(big.value, big.digits) })
})

/** What the film is developed in: the developer's name for black and white, the process for colour. */
const processName = computed(() => {
  const process = film.value?.process
  if (!process) return ''
  if (process.id !== 'BW') return process.id
  const developer = library.developers.find(d => d.id === process.developer)
  if (developer) return name('developers', developer)
  return process.developer ?? t('film.kind.bw-negative')
})

/** The time the engine simulates for normal development, as on a darkroom timer. */
const minutes = computed(() => (film.value ? clock(developmentMinutes(film.value, { pushStops: 0, celsiusOffset: 0, agitation: 'normal' })) : ''))

const contrast = computed(() => {
  const gamma = curves.value?.gamma
  return gamma?.length ? formatFixed(gamma[Math.floor(gamma.length / 2)]!, 2) : undefined
})

const glow = computed(() => {
  const gain = film.value?.halation.gain.reduce((a, b) => a + b, 0) ?? 0
  return gain < 0.03 ? 'none' : gain < 0.1 ? 'some' : 'strong'
})

const match = computed(() => {
  const source = film.value?.provenance
  if (!source) return { words: t('film.fit.unknown') }
  if (source.origin === 'designed') return { words: t('film.fit.designed') }
  if (source.origin === 'derived') return { words: t('film.fit.derived') }
  if (source.fitError === undefined) return { words: t('film.fit.unknown') }
  return { words: t(`film.fit.${fitLevel(source.fitError)}`), error: formatFixed(source.fitError, 3) }
})

/* ---------------------------------------------------------------- actions */
function load() {
  choice.load(props.filmId, { announce: true })
  emit('loaded')
}
async function vary() {
  if (!film.value) return
  emit('leave')
  await choice.makeVariation(film.value)
}
async function edit() {
  if (!film.value) return
  emit('leave')
  await choice.openInLab(film.value)
}
function save() {
  if (film.value) services.saveFile(library.exportFilm(props.filmId), fileName(film.value))
}
const confirming = ref(false)
async function remove() {
  confirming.value = false
  const stock = film.value
  if (!stock) return
  // Neither the open photo nor new ones may be left with a film that no longer exists.
  const other = replacementFor(stock.id, library.films, settings.defaultFilmId)
  const wasLoaded = choice.loadedId.value === stock.id
  if (other && wasLoaded) choice.load(other)
  if (other && settings.defaultFilmId === stock.id) settings.defaultFilmId = other
  choice.dropUndo()
  emit('deleted')
  await library.deleteFilm(stock.id)
  // No "undo" here: the film it would go back to is gone.
  const replacement = wasLoaded && other ? library.film(other)?.name : undefined
  toasts.show({ text: replacement ? t('film.toast.deletedLoaded', { name: stock.name, other: replacement }) : t('film.toast.deleted', { name: stock.name }) })
}
</script>

<template>
  <article v-if="film" class="details" :lang="locale">
    <!-- the buttons come before the long text: loading a film must not need scrolling -->
    <header class="head">
      <FilmBox class="box" :film="film" label="" />
      <div class="title">
        <h3 class="t-box">{{ film.name }}</h3>
        <p>{{ t('film.details.kindAt', { kind: t(`film.kind.${kindOf(film)}`), iso: film.iso }) }}</p>
        <p v-if="madeBy" class="soft">{{ t('film.details.by', { maker: madeBy }) }}</p>
      </div>
    </header>
    <div class="actions main">
      <UiButton kind="primary" :icon="isLoaded ? 'check' : 'film'" :disabled="isLoaded" @click="load">{{ isLoaded ? t('film.details.isLoaded') : t('film.details.load') }}</UiButton>
      <UiButton icon="flask" @click="vary">{{ t('film.details.vary') }}</UiButton>
    </div>
    <div v-if="own" class="actions">
      <UiButton kind="quiet" icon="settings" @click="edit">{{ t('film.details.edit') }}</UiButton>
      <UiButton kind="quiet" icon="download" @click="save">{{ t('film.details.saveFile') }}</UiButton>
      <UiButton kind="quiet" icon="trash" @click="confirming = true">{{ t('film.details.delete') }}</UiButton>
    </div>

    <p v-if="story" class="story" :lang="storyLang">{{ story }}</p>

    <dl class="facts">
      <div>
        <dt>{{ t('film.details.speed') }}</dt>
        <dd>
          {{ t('film.details.onBox', { iso: film.iso }) }}
          <span v-if="curves && curves.speedIso > 0" class="soft">{{ t('film.details.measured', { iso: Math.round(curves.speedIso) }) }}</span>
        </dd>
      </div>
      <div>
        <dt>{{ t('film.details.balance') }}</dt>
        <dd>{{ t(film.balanceKelvin >= 4500 ? 'film.details.daylight' : 'film.details.tungsten', { kelvin: film.balanceKelvin }) }}</dd>
      </div>
      <div>
        <dt>{{ t('film.details.sold') }}</dt>
        <dd>{{ t(`film.soldAs.${mainFormat(film)}`) }}</dd>
      </div>
      <div>
        <dt>{{ t('film.details.crystals') }}</dt>
        <dd>{{ crystals }} <span class="soft">{{ t('film.details.onFrame', { format: t(`film.format.${format}`) }) }}</span></dd>
      </div>
      <div>
        <dt>{{ t('film.details.grain') }}</dt>
        <dd>
          {{ grainWord }}
          <span v-if="curves" class="soft">{{ t('film.details.rms', { value: formatNumber(curves.rmsGranularity, 1) }) }}</span>
          <span v-else-if="!measureError" class="soft">{{ t('film.details.measuring') }}</span>
          <span v-if="publishedRms" class="soft">{{ t('film.details.published', { value: formatNumber(publishedRms, 1) }) }}</span>
        </dd>
      </div>
      <div v-if="contrast">
        <dt>{{ t('film.details.contrast') }}</dt>
        <dd>{{ t('film.details.gamma', { value: contrast }) }}</dd>
      </div>
      <div>
        <dt>{{ t('film.details.process') }}</dt>
        <dd>
          {{ t('film.details.processAt', { process: processName, minutes, celsius: formatNumber(film.process.celsius, 1) }) }}
        </dd>
      </div>
      <div>
        <dt>{{ t('film.details.glow') }}</dt>
        <dd>{{ t(`film.glow.${glow}`) }}</dd>
      </div>
      <div>
        <dt>{{ t('film.details.base') }}</dt>
        <dd>{{ t(`film.base.${film.base.material}`, { um: formatNumber(film.base.thicknessUm, 0) }) }}</dd>
      </div>
    </dl>

    <section>
      <h4>{{ t('film.details.curves') }}</h4>
      <p class="explain">{{ t('film.details.curvesHint') }}</p>
      <p v-if="measureError" class="error" role="alert"><UiIcon name="warning" /><span>{{ t('film.details.measureFailed', { reason: measureError }) }}</span></p>
      <CurveGraph v-else :curves="curves" :compare="curves ? published : undefined" :compare-label="t('film.details.publishedCurves')" />
    </section>

    <section>
      <h4>{{ t('film.details.sensitivity') }}</h4>
      <p class="explain">{{ t('film.details.sensitivityHint') }}</p>
      <SpectrumGraph unit="log" :series="sensitivity" />
    </section>

    <section>
      <h4>{{ t(film.kind.startsWith('bw') ? 'film.details.silver' : 'film.details.dyes') }}</h4>
      <p class="explain">{{ t('film.details.layersHint') }}</p>
      <ol class="layers" role="list">
        <li v-for="layer in layers" :key="layer.id">
          <span class="swatch" :style="{ background: layer.colour }" aria-hidden="true" />
          <span>
            <strong>{{ layer.name }}</strong>
            <span class="t-tight">{{ t(layer.silver ? 'film.details.layerSilver' : 'film.details.layerDye', layer) }}</span>
            <span class="t-tight soft">{{ t('film.details.layerCrystals', layer) }}</span>
          </span>
        </li>
      </ol>
      <SpectrumGraph unit="density" :series="dyes" />
    </section>

    <section>
      <h4>{{ t('film.details.sizes') }}</h4>
      <p class="explain">{{ t('film.details.sizesHint') }}</p>
      <GrainGraph :emulsions="film.emulsions" />
    </section>

    <section>
      <h4>{{ t('film.details.truth') }}</h4>
      <p>{{ match.words }}</p>
      <p v-if="match.error" class="explain">{{ t('film.fit.number', { error: match.error }) }}</p>
      <p v-if="trust" class="trust"><strong>{{ t(`film.trust.${trust}.title`) }}</strong> {{ t(`film.trust.${trust}.text`) }}</p>
      <template v-if="estimates.length">
        <h5>{{ t('film.estimated.title') }}</h5>
        <ul class="estimates">
          <li v-for="words in estimates" :key="words">{{ words }}</li>
        </ul>
      </template>
      <template v-if="sources.length">
        <h5>{{ t('film.details.sources') }}</h5>
        <ul class="sources" lang="en">
          <li v-for="source in sources" :key="source.url"><a :href="source.url" target="_blank" rel="noreferrer noopener">{{ source.title }}</a></li>
        </ul>
      </template>
    </section>

    <UiDialog v-model:open="confirming" :title="t('film.delete.title', { name: film.name })">
      <p>{{ t('film.delete.text') }}</p>
      <template #actions>
        <UiButton @click="confirming = false">{{ t('film.delete.keep') }}</UiButton>
        <UiButton kind="primary" icon="trash" @click="remove">{{ t('film.delete.confirm') }}</UiButton>
      </template>
    </UiDialog>
  </article>
</template>

<style scoped>
.details {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
  min-width: 0;
}

.head {
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr);
  align-items: end;
  gap: var(--s4);
}

.title h3 {
  margin-bottom: var(--s2);
  font-size: var(--text-28);
  font-weight: 800;
  overflow-wrap: anywhere;
}

.soft {
  color: var(--ink-soft);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}

/* full width where the two do not fit side by side: easy to hit with a thumb */
.actions.main > * {
  flex: 1 1 176px;
}

.actions + .actions {
  margin-top: calc(var(--s3) * -1);
}

.facts {
  border-top: 1px solid var(--groove);
}

.facts div {
  display: grid;
  grid-template-columns: minmax(88px, 34%) minmax(0, 1fr);
  gap: var(--s3);
  padding-block: var(--s2);
  border-bottom: 1px solid var(--groove);
}

dt {
  font-stretch: var(--condensed);
  font-weight: 500;
  overflow-wrap: anywhere;
  hyphens: auto;
}

dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
}

dd span {
  display: block;
}

h4 {
  font-size: var(--text-16);
}

h5 {
  margin: var(--s3) 0 var(--s1);
  font-size: var(--text-14);
}

.explain {
  margin: var(--s1) 0 var(--s2);
  color: var(--ink-soft);
}

.error {
  --icon-size: 16px;
  display: flex;
  gap: var(--s2);
  font-weight: 700;
}

.layers {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: var(--s4);
}

.layers li {
  display: grid;
  grid-template-columns: var(--s8) minmax(0, 1fr);
  gap: var(--s3);
}

.layers li span > * {
  display: block;
}

.swatch {
  min-height: 100%;
}

.trust {
  margin-top: var(--s2);
}

.estimates,
.sources {
  padding-left: var(--s4);
}

.estimates li + li {
  margin-top: var(--s1);
}

.sources li {
  overflow-wrap: anywhere;
}

.sources a {
  display: flex;
  align-items: center;
  min-height: var(--target);
}
</style>
