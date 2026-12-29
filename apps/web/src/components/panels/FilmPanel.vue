<script setup lang="ts">
/** The Film station: what is in the camera, how large the film is, and the open photo on a few other films. */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { FORMAT_MM, mainFormat, type FilmFormat } from '@bromsilber/engine/types/recipe'
import { formatNumber } from '../../i18n.ts'
import { useDarkroom } from '../../stores/darkroom.ts'
import { useLibrary } from '../../stores/library.ts'
import { useRoll } from '../../stores/roll.ts'
import { bigCount } from '../film/facts.ts'
import { plainName } from '../film/boxText.ts'
import FilmBox from '../film/FilmBox.vue'
import FilmDetails from '../film/FilmDetails.vue'
import FilmShelf from '../film/FilmShelf.vue'
import { recentFilms } from '../film/recent.ts'
import SampleCanvas from '../film/SampleCanvas.vue'
import { tryOns } from '../film/shelf.ts'
import { boxDesign } from '../film/box.ts'
import { crystalsOnFrame, grainGain, grainOf, kindOf, traitsOf } from '../film/traits.ts'
import { useFilmChoice } from '../film/useFilmChoice.ts'
import { useSamples } from '../film/useSamples.ts'
import UiButton from '../ui/UiButton.vue'
import UiIcon from '../ui/UiIcon.vue'
import UiPanel from '../ui/UiPanel.vue'
import UiSelect from '../ui/UiSelect.vue'
import UiSheet from '../ui/UiSheet.vue'
import { part } from '../shell/part.ts'
import { useModal } from '../ui/useModal.ts'

/** Only fetched by whoever looks for a film. */
const FilmFinder = part(import.meta.glob('../finder/FilmFinder.vue'), 'FilmFinder')

const { t } = useI18n()
const darkroom = useDarkroom()
const library = useLibrary()
const roll = useRoll()
const choice = useFilmChoice()
const id = useId()

const film = computed(() => library.film(choice.loadedId.value))

/* ---------------------------------------------------------------- shelf, finder and data sheet */
/** What fills the window: all films, or two pictures to choose between. */
const room = ref<'shelf' | 'finder'>()
const shelf = ref<HTMLDialogElement>()
const modal = useModal(shelf, () => room.value !== undefined, () => (room.value = undefined))
const detailsOpen = ref(false)

/* ---------------------------------------------------------------- format */
const FORMAT_GROUPS: { key: string; formats: FilmFormat[] }[] = [
  { key: 'small', formats: ['35mm', 'half-frame', '110'] },
  { key: 'medium', formats: ['645', '6x6', '6x7', '6x9'] },
  { key: 'large', formats: ['4x5', '8x10'] },
  { key: 'cine', formats: ['super-35', 'super-16', 'super-8'] },
  { key: 'instant', formats: ['polaroid', 'pack-film', 'instax-mini'] },
]
const usual = computed(() => (film.value ? mainFormat(film.value) : '35mm'))
const formatGroups = computed(() =>
  FORMAT_GROUPS.map(g => ({
    label: t(`film.formatGroup.${g.key}`),
    options: g.formats.map(value => ({ value, label: value === usual.value ? t('film.panel.usual', { format: t(`film.format.${value}`) }) : t(`film.format.${value}`) })),
  })))

const format = computed<FilmFormat>({
  get: () => darkroom.recipe?.frame.format ?? '35mm',
  set: value => darkroom.change({ frame: { format: value } }, { label: t('film.panel.format') }),
})

const onFilm = computed(() => {
  const [width, height] = FORMAT_MM[format.value]
  const big = bigCount(film.value ? crystalsOnFrame(film.value, format.value) : 0)
  return t(`film.panel.onFilm.${big.unit}`, { width: formatNumber(width, 1), height: formatNumber(height, 1), count: formatNumber(big.value, big.digits) })
})

const grain = computed(() => {
  const gain = grainGain(format.value)
  if (gain > 1.05) return t('film.panel.finer', { times: formatNumber(gain, 1) })
  if (gain < 0.95) return t('film.panel.coarser', { times: formatNumber(1 / gain, 1) })
  return t('film.panel.sameGrain')
})

/* ---------------------------------------------------------------- the picture on other films */
const tiles = shallowRef<string[]>([])
/** Set while a tile is tapped: the film it replaces takes its place, so one more tap brings it back. */
let swapping = false

watch(
  [() => choice.loadedId.value, () => library.films.length, () => roll.currentId, () => library.favourites.join()],
  () => {
    if (swapping) return void (swapping = false)
    tiles.value = tryOns(library.films, choice.loadedId.value, library.favourites, recentFilms.value, library.isOwn).map(f => f.id)
  },
  { immediate: true, flush: 'post' },
)
const tileFilms = computed(() => tiles.value.flatMap(tile => library.film(tile) ?? []))

/** Said aloud: for someone who cannot see the picture change. */
const said = ref('')
function tryFilm(filmId: string) {
  const before = choice.loadedId.value
  if (library.film(before)) {
    swapping = true
    tiles.value = tiles.value.map(tile => (tile === filmId ? before : tile))
  }
  choice.load(filmId)
  const name = library.film(filmId)?.name
  if (name) said.value = t('film.toast.loaded', { name })
}

const scene = computed(() => (roll.current ? 'current' : 'portrait'))
/** The photo is in the engine; before that there is nothing to render it from. */
const photoReady = computed(() => !roll.current || !['new', 'decoding', 'error'].includes(roll.current.status))
const aspect = computed(() => {
  const { width, height } = roll.current ?? {}
  if (!width || !height) return 3 / 2
  const turned = (darkroom.recipe?.frame.turns ?? 0) % 2 === 1
  return Math.min(1.8, Math.max(0.66, turned ? height / width : width / height))
})

const samples = useSamples(() => {
  const long = 320
  const width = Math.round(aspect.value >= 1 ? long : long * aspect.value)
  const height = Math.round(aspect.value >= 1 ? long / aspect.value : long)
  // Every film in its usual size, as it will be when it is loaded, unless another size was chosen.
  const { format: size, ...uncut } = darkroom.recipe?.frame ?? { format: '35mm' }
  const frame = darkroom.recipe && (size === usual.value ? uncut : darkroom.recipe.frame)
  const ev = darkroom.recipe?.exposure.ev
  return {
    films: photoReady.value ? tileFilms.value : [],
    scene: scene.value,
    width,
    height,
    recipe: frame ? { frame, exposure: { ev } } : undefined,
    key: JSON.stringify([photoReady.value, roll.currentId, width, height, frame, ev, tileFilms.value.map(f => f.id)]),
  }
})

/* The boxes and characters of all films are computed from their physics. Do that a few at a time while nothing else
   happens, so that the shelf does not have to when it is opened. The grain of every film comes first: what counts as
   fine or coarse is judged against all of them. */
let warming: ReturnType<typeof setTimeout> | undefined
function warm(jobs: (() => void)[]) {
  for (const job of jobs.slice(0, 3)) job()
  if (jobs.length > 3) warming = setTimeout(warm, 40, jobs.slice(3))
}
const warmAll = () => warm([
  ...library.films.map(stock => () => void grainOf(stock)),
  ...library.films.map(stock => () => (boxDesign(stock), void traitsOf(stock))),
])
onMounted(() => (warming = setTimeout(warmAll, 600)))
onBeforeUnmount(() => clearTimeout(warming))

const recent = computed(() =>
  recentFilms.value.filter(f => f !== choice.loadedId.value && !tiles.value.includes(f)).flatMap(f => library.film(f) ?? []))
</script>

<template>
  <div class="film-panel">
    <UiPanel :title="t('film.panel.loaded')">
      <div v-if="film" class="camera">
        <button type="button" class="box" tabindex="-1" aria-hidden="true" @click="detailsOpen = true">
          <FilmBox :film="film" label="" />
        </button>
        <div class="words">
          <p class="name t-box">{{ plainName(film.name) }}</p>
          <p>{{ t('film.details.kindAt', { kind: t(`film.kind.${kindOf(film)}`), iso: film.iso }) }}</p>
          <p class="soft">{{ t(film.balanceKelvin >= 4500 ? 'film.details.daylight' : 'film.details.tungsten', { kelvin: film.balanceKelvin }) }}</p>
          <p v-if="!darkroom.recipe" class="soft">{{ t('film.panel.forNewPhotos') }}</p>
        </div>
      </div>
      <p v-else class="missing" role="alert"><UiIcon name="warning" /><span>{{ t('film.panel.missing') }}</span></p>
      <div class="buttons">
        <UiButton kind="primary" icon="film" @click="room = 'shelf'">{{ t('film.panel.allFilms') }}</UiButton>
        <UiButton icon="compare" @click="room = 'finder'">{{ t('finder.open') }}</UiButton>
        <UiButton v-if="film" icon="info" @click="detailsOpen = true">{{ t('film.panel.about') }}</UiButton>
      </div>
    </UiPanel>

    <UiPanel v-if="film" :title="t('film.panel.format')">
      <UiSelect v-if="darkroom.recipe" v-model="format" :label="t('film.panel.formatLabel')" :options="[]" :groups="formatGroups" />
      <p v-else class="soft">{{ t('film.panel.formatNeedsPhoto') }}</p>
      <div>
        <p class="t-tight">{{ onFilm }}</p>
        <p class="soft">{{ grain }}</p>
      </div>
    </UiPanel>

    <UiPanel v-if="tileFilms.length" :title="t('film.try.title')">
      <p class="soft">{{ t(roll.current ? 'film.try.yours' : 'film.try.sample') }}</p>
      <p class="visually-hidden" role="status">{{ said }}</p>
      <ul class="tiles" role="list">
        <!-- keyed by place: the film you had moves into the tile you tapped, and the focus stays there -->
        <li v-for="(other, place) in tileFilms" :key="place">
          <button type="button" class="tile" :aria-label="t('film.box.load', { name: other.name, iso: other.iso })" @click="tryFilm(other.id)">
            <SampleCanvas class="picture" :style="{ aspectRatio: aspect }" :sample="samples.get(other.id)" />
            <span class="caption">
              <FilmBox :film="other" :width="22" label="" />
              <span class="t-tight">{{ plainName(other.name) }}</span>
            </span>
          </button>
        </li>
      </ul>
    </UiPanel>

    <UiPanel v-if="recent.length" :title="t('film.panel.recent')">
      <ul class="recent" role="list">
        <li v-for="other in recent" :key="other.id">
          <button type="button" :aria-label="t('film.box.load', { name: other.name, iso: other.iso })" :title="other.name" @click="choice.load(other.id)">
            <FilmBox :film="other" :width="44" label="" />
          </button>
        </li>
      </ul>
    </UiPanel>

    <UiPanel v-if="film" :title="t('film.panel.lab')">
      <p class="soft">{{ t('film.panel.labHint') }}</p>
      <div class="buttons">
        <UiButton icon="flask" @click="choice.makeVariation(film)">{{ t('film.details.vary') }}</UiButton>
      </div>
    </UiPanel>

    <dialog
      ref="shelf"
      class="shelf-dialog"
      :class="{ wide: room === 'finder' }"
      :aria-labelledby="`${id}-shelf`"
      @pointerdown="modal.pointerdown"
      @click="modal.click"
      @cancel="modal.cancel"
      @close="modal.closed"
    >
      <div v-if="room" class="shelf-inner">
        <header>
          <h2 :id="`${id}-shelf`">{{ t(room === 'shelf' ? 'film.shelf.title' : 'finder.title') }}</h2>
          <UiButton icon="close" @click="room = undefined">{{ t('film.shelf.close') }}</UiButton>
        </header>
        <div class="scroll">
          <FilmShelf v-if="room === 'shelf'" @loaded="room = undefined" @leave="room = undefined" @find="room = 'finder'" />
          <component :is="FilmFinder" v-else @loaded="room = undefined" />
        </div>
      </div>
    </dialog>

    <UiSheet :open="detailsOpen && !!film" :title="t('film.details.title')" @close="detailsOpen = false">
      <FilmDetails v-if="detailsOpen && film" :key="film.id" :film-id="film.id" @leave="detailsOpen = false" @deleted="detailsOpen = false" />
    </UiSheet>
  </div>
</template>

<style scoped>
.soft {
  color: var(--ink-soft);
}

.camera {
  display: grid;
  grid-template-columns: 104px minmax(0, 1fr);
  align-items: end;
  gap: var(--s4);
}

.box {
  padding: 0;
  border: 0;
  background: transparent;
}

.words {
  min-width: 0;
}

.name {
  margin-bottom: var(--s2);
  font-size: var(--text-20);
  line-height: 1.1;
  overflow-wrap: anywhere;
  text-wrap: balance;
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}

.missing {
  --icon-size: 16px;
  display: flex;
  gap: var(--s2);
  font-weight: 700;
}

.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
  gap: var(--s3) var(--s2);
}

.tile {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: left;
}

.picture {
  width: 100%;
  outline: 0 solid var(--ink);
  transition: outline-width var(--dur) var(--ease);
}

@media (hover: hover) {
  .tile:hover .picture {
    outline-width: 3px;
  }
}

.caption {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr);
  align-items: center;
  gap: var(--s2);
  padding-top: var(--s1);
  font-size: var(--text-12);
  line-height: 1.2;
  overflow-wrap: anywhere;
}

.recent {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}

.recent button {
  display: block;
  padding: 0;
  border: 0;
  background: transparent;
}

/* Under the picture on a phone there is little height: the other films are one row to swipe through. */
@media (max-width: 959px) and (orientation: portrait) {
  .camera {
    grid-template-columns: 92px minmax(0, 1fr);
  }

  .tiles {
    grid-template-columns: none;
    grid-auto-flow: column;
    grid-auto-columns: minmax(128px, 40%);
    overflow-x: auto;
    padding: var(--s1) var(--s4);
    margin-inline: calc(var(--s4) * -1);
    scroll-padding-inline: var(--s4);
  }
}

/* The shelf needs the whole window: it is a room of its own, on the grey card. */
.shelf-dialog {
  width: min(1120px, calc(100% - var(--s8)));
  height: calc(100dvh - var(--s8));
  max-width: none;
  max-height: none;
  margin: auto;
  padding: 0;
  border: 1px solid var(--groove);
  border-radius: 0;
  background: var(--card);
  color: var(--ink);
  overflow: hidden;
}

/* Two pictures side by side are worth all the width there is. */
.shelf-dialog.wide {
  width: min(1800px, calc(100% - var(--s8)));
}

.shelf-dialog::backdrop {
  background: var(--scrim);
}

.shelf-inner {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.shelf-inner header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  padding: var(--s2) var(--s2) var(--s2) var(--s4);
  border-bottom: 1px solid var(--groove);
  background: var(--panel);
}

.shelf-inner h2 {
  font-size: var(--text-20);
  font-stretch: var(--wide);
  font-weight: 800;
}

.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

@media (max-width: 719px), (max-height: 500px) {
  .shelf-dialog,
  .shelf-dialog.wide {
    width: 100%;
    height: 100dvh;
    border: 0;
  }

  .shelf-inner {
    padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);
  }

  .shelf-inner header {
    padding-block: 0;
  }
}
</style>
