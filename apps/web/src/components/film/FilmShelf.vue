<script setup lang="ts">
/**
 * The film shelf: boxes standing on boards, one board per kind of film, or a contact sheet with the open photo on every one of them. A tap
 * loads the film into the open photo.
 * Keyboard: arrows move between boxes, Enter loads, F marks a favourite, I opens the data sheet.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { useDataText } from '../../data-text.ts'
import { useLibrary } from '../../stores/library.ts'
import { useRoll } from '../../stores/roll.ts'
import { useSettings } from '../../stores/settings.ts'
import UiButton from '../ui/UiButton.vue'
import UiIcon from '../ui/UiIcon.vue'
import UiSegments from '../ui/UiSegments.vue'
import UiSheet from '../ui/UiSheet.vue'
import { useToasts } from '../ui/useToasts.ts'
import { plainName } from './boxText.ts'
import FilmBox from './FilmBox.vue'
import FilmDetails from './FilmDetails.vue'
import { usePhotoOnFilm } from './photoOnFilm.ts'
import SampleCanvas from './SampleCanvas.vue'
import { arrange, emptyFilter, firstBoxes, isFiltered, move, type ShelfFilter, type ShelfGroup, type SpeedRange } from './shelf.ts'
import { TRAITS, type ShelfId, type Trait } from './traits.ts'
import { useContactSheet } from './useContactSheet.ts'
import { useFilmChoice } from './useFilmChoice.ts'
import { useInView } from './useInView.ts'

const emit = defineEmits<{
  /** A film was chosen: a parent that covers the picture can get out of the way. */
  loaded: [id: string]
  /** The person left for the emulsion lab. */
  leave: []
  /** Too many boxes to decide: compare pictures instead. */
  find: []
}>()

const { t } = useI18n()
const library = useLibrary()
const roll = useRoll()
const settings = useSettings()
const toasts = useToasts()
const choice = useFilmChoice()
const { describe } = useDataText()
const id = useId()

const filter = ref<ShelfFilter>(emptyFilter())
const groups = computed(() => arrange(library.films, filter.value, library.isOwn, library.favourites, film => describe('films', film)))
const flat = computed(() => groups.value.flatMap(g => g.films))
const sizes = computed(() => groups.value.map(g => g.films.length))

/* A full shelf is a lot of drawing for a phone: the top of it comes at once, the rest in the frames after. */
const PER_FRAME = 18
const shown = ref(PER_FRAME)
const visible = computed(() => firstBoxes(groups.value, shown.value))
let frame = 0
function showMore() {
  if (shown.value >= flat.value.length) return void (shown.value = Infinity)
  shown.value += PER_FRAME
  frame = requestAnimationFrame(() => (frame = requestAnimationFrame(showMore)))
}
onMounted(() => (frame = requestAnimationFrame(() => (frame = requestAnimationFrame(showMore)))))
onBeforeUnmount(() => cancelAnimationFrame(frame))

const speedOptions = computed(() => (['all', 'slow', 'medium', 'fast'] as SpeedRange[]).map(value => ({ value, label: t(`film.speed.${value}`) })))
/** Only the characters some film on this device actually has. */
const traits = computed<Trait[]>(() =>
  TRAITS.filter(trait => arrange(library.films, { ...emptyFilter(), traits: [trait] }, library.isOwn, []).length))

function toggleTrait(trait: Trait) {
  const has = filter.value.traits.includes(trait)
  filter.value = { ...filter.value, traits: has ? filter.value.traits.filter(x => x !== trait) : [...filter.value.traits, trait] }
}
const clearFilter = () => (filter.value = emptyFilter())
/** What the chosen characters mean, in words: tooltips do not exist on a touch screen. */
const hint = computed(() => filter.value.traits.map(trait => t(`film.traitHint.${trait}`)).join('. '))

/* ---------------------------------------------------------------- from board to board: two hundred boxes are a long way down */
const root = ref<HTMLElement>()
const boards = ref<HTMLElement>()
const board = ref<ShelfId>()
let scroller: HTMLElement | undefined
/** Where the last jump ended. The last boards are too short to reach the top, so there the board that was asked for counts. */
let jump: { to: ShelfId; top: number } | undefined

function look() {
  if (!scroller || !root.value) return
  if (jump && Math.abs(scroller.scrollTop - jump.top) < 2) return void (board.value = jump.to)
  jump = undefined
  const line = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.35
  const passed = [...root.value.querySelectorAll<HTMLElement>('.group')].filter(group => group.getBoundingClientRect().top < line)
  board.value = (passed.at(-1)?.dataset.board as ShelfId | undefined) ?? groups.value[0]?.id
}

async function goTo(group: ShelfGroup) {
  shown.value = Infinity
  active.value = group.films[0]!.id
  await nextTick()
  const target = root.value?.querySelector(`[data-board="${group.id}"]`)
  if (!scroller || !target) return
  // Not scrollIntoView: that also pushes the head of the dialog, with its Close button, out of sight.
  const names = boards.value?.offsetHeight ?? 0
  scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - names - 16
  jump = { to: group.id, top: scroller.scrollTop }
  look()
}

onMounted(() => {
  let element = root.value?.parentElement
  while (element && !/auto|scroll/.test(getComputedStyle(element).overflowY)) element = element.parentElement
  scroller = element ?? document.documentElement
  ;(element ?? window).addEventListener('scroll', look, { passive: true })
  onBeforeUnmount(() => (element ?? window).removeEventListener('scroll', look))
  look()
})
watch(groups, () => { jump = undefined; look() }, { flush: 'post' })
/* On a phone the row of names is wider than the screen: the current one stays in sight. */
watch(board, () => {
  const name = boards.value?.querySelector<HTMLElement>('[aria-current]')
  if (name) boards.value!.scrollTo({ left: name.offsetLeft - boards.value!.clientWidth / 3 })
}, { flush: 'post' })

/* ---------------------------------------------------------------- the photo on every film, instead of the boxes */
const asPhoto = computed(() => settings.shelfView === 'photo')
const views = computed(() => [
  { value: 'boxes' as const, label: t('film.shelf.view.boxes') },
  { value: 'photo' as const, label: t(roll.current ? 'film.shelf.view.photo' : 'film.shelf.view.sample') },
])
const { scene, ready: photoReady, aspect, recipeOn, key: photoKey, sized } = usePhotoOnFilm()
const inView = useInView(root)
/** What is on screen comes first, from the top; then what comes next when somebody scrolls. */
const wanted = computed(() => {
  const { seen, near } = inView
  const soon = flat.value.filter(film => near.value.has(film.id))
  return [...soon.filter(film => seen.value.has(film.id)), ...soon.filter(film => !seen.value.has(film.id))]
})
/** Longer side of a picture in pixels: sharp on a phone, too, and still a few hundred kilobytes. */
const LONG = (globalThis.devicePixelRatio ?? 1) >= 1.5 ? 400 : 320
const samples = useContactSheet(() => {
  const size = sized(LONG)
  return {
    films: wanted.value,
    scene: scene.value,
    ...size,
    recipe: recipeOn,
    key: asPhoto.value && photoReady.value ? JSON.stringify([photoKey.value, size]) : undefined,
  }
})
let watching = false
function watchPictures() {
  if (watching && asPhoto.value) return inView.update()
  if (watching === asPhoto.value) return
  watching = asPhoto.value
  if (watching) inView.start(scroller === document.documentElement ? null : (scroller ?? null))
  else inView.stop()
}
onMounted(watchPictures)
watch([asPhoto, visible], watchPictures, { flush: 'post' })

/* ---------------------------------------------------------------- one box is in the tab order, arrows walk the rest */
const active = ref<string>()
const activeId = computed(() =>
  flat.value.some(f => f.id === active.value) ? active.value
    : flat.value.some(f => f.id === choice.loadedId.value) ? choice.loadedId.value
      : flat.value[0]?.id)

function focusBox(filmId: string) {
  active.value = filmId
  shown.value = Infinity
  void nextTick(() => root.value?.querySelector<HTMLElement>(`[data-film="${CSS.escape(filmId)}"]`)?.focus())
}

function onKey(event: KeyboardEvent, film: FilmStock) {
  if (event.altKey || event.metaKey) return
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  if (key === 'f' || key === 'i') {
    if (event.ctrlKey) return
    event.preventDefault()
    if (key === 'f') favourite(film)
    else detailsId.value = film.id
    return
  }
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(key)) return
  event.preventDefault()
  const row = (event.currentTarget as HTMLElement).closest('ul')!
  const columns = getComputedStyle(row).gridTemplateColumns.split(' ').length
  const next = flat.value[move(key, flat.value.indexOf(film), sizes.value, columns, event.ctrlKey)]
  if (next) focusBox(next.id)
}

function favourite(film: FilmStock) {
  const index = flat.value.indexOf(film)
  library.toggleFavourite(film.id)
  // With "favourites only" the box leaves the shelf; the focus moves to its neighbour.
  void nextTick(() => {
    if (flat.value.includes(film)) return
    const neighbour = flat.value[Math.min(index, flat.value.length - 1)]
    if (neighbour) focusBox(neighbour.id)
  })
}

function load(film: FilmStock) {
  active.value = film.id
  choice.load(film.id, { announce: true })
  emit('loaded', film.id)
}

/* ---------------------------------------------------------------- data sheet */
const detailsId = ref<string>()
const detailsFilm = computed(() => (detailsId.value ? library.film(detailsId.value) : undefined))
watch(detailsFilm, film => {
  if (!film) detailsId.value = undefined
})

/* ---------------------------------------------------------------- films from other people */
const picker = ref<HTMLInputElement>()
const importError = ref<string>()
async function importFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  importError.value = undefined
  try {
    const filmId = await library.importFilm(file)
    clearFilter()
    toasts.show({ text: t('film.toast.imported', { name: library.film(filmId)?.name ?? file.name }) })
    await nextTick()
    focusBox(filmId)
  } catch (error) {
    importError.value = error instanceof Error ? error.message : String(error)
  }
}
</script>

<template>
  <div ref="root" class="shelf">
    <div class="invite">
      <p>{{ t('finder.invite') }} <span class="more">{{ t('finder.inviteMore') }}</span></p>
      <UiButton kind="primary" icon="compare" @click="emit('find')">{{ t('finder.open') }}</UiButton>
    </div>
    <div class="tools">
      <label class="search">
        <span class="visually-hidden">{{ t('film.shelf.search') }}</span>
        <input v-model="filter.query" :aria-describedby="`${id}-keys`" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search" :placeholder="t('film.shelf.searchHint')" />
      </label>
      <UiSegments v-model="filter.speed" class="speed" :label="t('film.speed.label')" :options="speedOptions" />
      <div class="chips" role="group" :aria-label="t('film.shelf.character')">
        <button type="button" class="chip" :aria-pressed="filter.favouritesOnly" @click="filter.favouritesOnly = !filter.favouritesOnly">
          <UiIcon :name="filter.favouritesOnly ? 'star-filled' : 'star'" />{{ t('film.shelf.favourites') }}
        </button>
        <button v-for="trait in traits" :key="trait" type="button" class="chip" :aria-pressed="filter.traits.includes(trait)" :title="t(`film.traitHint.${trait}`)" @click="toggleTrait(trait)">
          {{ t(`film.trait.${trait}`) }}
        </button>
      </div>
      <div class="sum">
        <p class="count t-tight" role="status">
          <span>{{ t('film.shelf.count', flat.length) }}</span>
          <span v-if="hint">{{ hint }}.</span>
          <UiButton v-if="isFiltered(filter) && flat.length" kind="quiet" @click="clearFilter">{{ t('film.shelf.showAll') }}</UiButton>
        </p>
        <UiSegments v-model="settings.shelfView" class="view" :label="t('film.shelf.view.label')" :options="views" />
      </div>
    </div>

    <p :id="`${id}-keys`" class="visually-hidden">{{ t('film.shelf.keys') }}</p>

    <div v-if="!flat.length" class="empty">
      <template v-if="library.films.length">
        <p>{{ filter.favouritesOnly && !library.favourites.length ? t('film.shelf.noFavourites') : t('film.shelf.noMatch') }}</p>
        <UiButton kind="primary" @click="clearFilter">{{ t('film.shelf.showAll') }}</UiButton>
      </template>
      <p v-else>{{ t('film.shelf.noFilms') }}</p>
    </div>

    <nav v-if="groups.length > 1" ref="boards" class="boards" :aria-label="t('film.shelf.boards')">
      <button v-for="group in groups" :key="group.id" type="button" :aria-current="group.id === board || undefined" @click="goTo(group)">
        {{ t(`film.shelfName.${group.id}`) }} <span class="many">{{ group.films.length }}</span>
      </button>
    </nav>

    <section v-for="group in visible" :key="group.id" class="group" :data-board="group.id" :aria-labelledby="`${id}-${group.id}`">
      <h3 :id="`${id}-${group.id}`">{{ t(`film.shelfName.${group.id}`) }}</h3>
      <ul class="row" :class="{ photos: asPhoto, upright: aspect < 1 }" role="list" data-own-keys>
        <li v-for="film in group.films" :key="film.id" class="slot" :class="{ loaded: film.id === choice.loadedId.value }" :data-in-view="film.id">
          <button
            type="button"
            class="pick"
            :data-film="film.id"
            :tabindex="film.id === activeId ? 0 : -1"
            :aria-current="film.id === choice.loadedId.value || undefined"
            :aria-label="t(film.id === choice.loadedId.value ? 'film.box.loaded' : 'film.box.load', { name: film.name, iso: film.iso })"
            @click="load(film)"
            @keydown="onKey($event, film)"
            @focus="active = film.id"
          >
            <template v-if="asPhoto">
              <SampleCanvas class="picture" :style="{ aspectRatio: aspect }" :sample="samples.get(film.id)" />
              <span class="caption">
                <FilmBox :film="film" :width="22" label="" />
                <span class="t-tight">{{ plainName(film.name) }}</span>
              </span>
            </template>
            <FilmBox v-else :film="film" size="front" label="" />
            <span v-if="film.id === choice.loadedId.value" class="tag" aria-hidden="true">{{ t('film.box.tag') }}</span>
          </button>
          <span v-if="!asPhoto" class="board" aria-hidden="true" />
          <span class="ledge">
            <button
              type="button"
              class="mark"
              :tabindex="film.id === activeId ? 0 : -1"
              :aria-pressed="library.favourites.includes(film.id)"
              :aria-label="t('film.box.favourite', { name: film.name })"
              @click="active = film.id; favourite(film)"
            >
              <UiIcon :name="library.favourites.includes(film.id) ? 'star-filled' : 'star'" />
            </button>
            <button type="button" class="mark" :tabindex="film.id === activeId ? 0 : -1" :aria-label="t('film.box.details', { name: film.name })" @click="active = film.id; detailsId = film.id">
              <UiIcon name="info" />
            </button>
          </span>
        </li>
      </ul>
    </section>

    <footer class="bring">
      <p>{{ t('film.shelf.importHint') }}</p>
      <UiButton icon="upload" @click="picker?.click()">{{ t('film.shelf.import') }}</UiButton>
      <input ref="picker" class="visually-hidden" type="file" accept=".json,application/json" tabindex="-1" aria-hidden="true" @change="importFile" />
      <p v-if="importError" class="error" role="alert"><UiIcon name="warning" /><span>{{ importError }}</span></p>
    </footer>

    <UiSheet :open="!!detailsFilm" :title="t('film.details.title')" @close="detailsId = undefined">
      <FilmDetails v-if="detailsFilm" :key="detailsFilm.id" :film-id="detailsFilm.id" @loaded="load(detailsFilm); detailsId = undefined" @leave="detailsId = undefined; emit('leave')" @deleted="detailsId = undefined" />
    </UiSheet>
  </div>
</template>

<style scoped>
.shelf {
  --gap: var(--s4);
  container-type: inline-size;
  padding: var(--s4);
  background: var(--card);
}

/* ------------------------------------------------------------ for whoever cannot decide */
.invite {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2) var(--s4);
  margin-bottom: var(--s4);
  padding: var(--s2) var(--s2) var(--s2) var(--s4);
  background: var(--panel);
}

.invite p {
  flex: 1 1 0;
}

/* On a phone every line above the films is one too many. */
@container (max-width: 559px) {
  .more {
    display: none;
  }
}

/* ------------------------------------------------------------ search and filters */
.tools {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: end;
  gap: var(--s3);
  margin-bottom: var(--s4);
}

.search input {
  display: block;
  width: 100%;
  min-height: var(--target);
  padding: var(--s1) var(--s3);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
  font-size: var(--text-16);
}

.search input::placeholder {
  color: var(--ink-soft);
}

/* The browser's clear button is blue; there is no blue in this room. */
.search input::-webkit-search-cancel-button {
  filter: grayscale(1) brightness(0.4);
}

.sum {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2) var(--s4);
}

.view {
  flex: 0 1 240px;
}

.speed :deep(legend),
.view :deep(legend) {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}

/* A toggle shaped like a perforation hole. */
.chip {
  --h: var(--target);
  --icon-size: 16px;
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  min-height: var(--h);
  padding: var(--s1) var(--s3);
  border: 0;
  border-radius: var(--radius-perf);
  background: var(--panel);
  font-stretch: var(--condensed);
  font-weight: 500;
}

.chip[aria-pressed='true'] {
  background: var(--ink);
  color: var(--ink-inverse);
  font-weight: 700;
}

.count {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: var(--s3);
  max-width: none;
}

/* On a phone the characters stay in one row to swipe through, so that the boxes start higher up. */
@container (max-width: 559px) {
  .chips {
    flex-wrap: nowrap;
    overflow-x: auto;
    margin-inline: calc(var(--s4) * -1);
    padding: var(--s1) var(--s4);
    scrollbar-width: none;
  }

  .chip {
    flex: none;
  }
}

@container (min-width: 720px) {
  .tools {
    grid-template-columns: minmax(200px, 1fr) minmax(360px, 1fr);
  }

  .chips,
  .sum {
    grid-column: 1 / -1;
  }
}

/* ------------------------------------------------------------ from board to board */
.boards {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  gap: var(--s5);
  margin: 0 calc(var(--s4) * -1) var(--s5);
  padding-inline: var(--s4);
  overflow-x: auto;
  background: var(--card);
  scrollbar-width: none;
}

.boards button {
  flex: none;
  min-height: var(--target);
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: inset 0 0 0 var(--ink);
  font-stretch: var(--condensed);
  font-weight: 500;
}

.boards button[aria-current] {
  box-shadow: inset 0 -3px 0 var(--ink);
  font-weight: 700;
}

.boards button:focus-visible {
  outline-offset: -4px;
}

.many {
  font-variant-numeric: tabular-nums;
  font-weight: 500;
}

/* ------------------------------------------------------------ boards and boxes */
.group + .group {
  margin-top: var(--s8);
}

h3 {
  margin-bottom: var(--s5);
  font-size: var(--text-20);
  font-stretch: 112%;
  font-weight: 750;
}

.row {
  display: grid;
  /* three boxes side by side even on the narrowest phone, each still large enough to print its name */
  grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  column-gap: var(--gap);
  row-gap: var(--s6);
  /* Cuts the plank at the end of the shelf and leaves room for focus rings and the frame of the loaded box. */
  clip-path: inset(calc(var(--s6) * -1) calc(var(--gap) / -2));
}

@container (min-width: 560px) {
  .row {
    grid-template-columns: repeat(auto-fill, minmax(136px, 1fr));
  }

  .row {
    --gap: var(--s6);
  }
}

.slot {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  min-width: 0;
}

.pick {
  position: relative;
  z-index: 1;
  isolation: isolate;
  display: block;
  width: min(100%, 168px);
  margin-inline: auto;
  padding: 0;
  border: 0;
  background: transparent;
  /* The names of the boards stay on top: a box that gets the focus must not end up under them. */
  scroll-margin: calc(var(--target) + var(--s6)) var(--s10) var(--s10);
  transition: transform var(--dur) var(--ease);
}

/* Taken off the board a little, as a hand would. */
@media (hover: hover) {
  .pick:hover {
    transform: translateY(-4px);
  }
}

/* The frame of a selected picture on a contact sheet: rounded like a perforation. */
.loaded .pick::after {
  content: '';
  position: absolute;
  inset: -7px;
  border: 3px solid var(--ink);
  border-radius: 12px;
  pointer-events: none;
}

.pick:focus-visible {
  outline-offset: 4px;
  box-shadow: 0 0 0 4px var(--focus-ring);
}

/* Outside the frame of the loaded box, so that both stay visible. */
.loaded .pick:focus-visible {
  outline-offset: 10px;
  box-shadow: none;
}

.tag {
  position: absolute;
  top: -16px;
  left: 50%;
  z-index: 1;
  padding: 1px var(--s2);
  border-radius: var(--radius);
  background: var(--ink);
  color: var(--ink-inverse);
  font-size: var(--text-12);
  font-weight: 700;
  line-height: 1.4;
  white-space: nowrap;
  transform: translateX(-50%);
}

/* The board reaches into the gaps, so that a row of boxes stands on one plank, to the end of the shelf even when it is not full. Its top is seen
   from above, as the lids of the boxes are, and its front edge lies in the shade. */
.board {
  --plank: linear-gradient(to bottom, var(--groove) 0 11px, color-mix(in srgb, var(--groove) 55%, black) 11px);
  position: relative;
  height: 17px;
  margin: -9px calc(var(--gap) / -2) 0;
  background: var(--plank);
}

.board::after {
  content: '';
  position: absolute;
  inset: 0 auto 0 100%;
  width: 100cqw;
  background: var(--plank);
}

/* What the box takes from the light behind it. */
.pick::before {
  content: '';
  position: absolute;
  right: -5px;
  bottom: 0;
  left: 14px;
  height: 7px;
  z-index: -1;
  background: rgb(0 0 0 / 0.42);
  transform: skewX(-50deg);
}

.ledge {
  display: flex;
  justify-content: center;
  color: var(--ink-soft);
}

/* With a mouse the marks appear at the box they belong to; a favourite keeps its star. */
@media (hover: hover) and (pointer: fine) {
  .ledge .mark:not([aria-pressed='true']) {
    opacity: 0;
    transition: opacity var(--dur) var(--ease);
  }

  .slot:hover .mark,
  .slot:focus-within .mark {
    opacity: 1 !important;
  }

  .row {
    row-gap: var(--s3);
  }
}

.mark {
  --icon-size: 18px;
  display: grid;
  place-items: center;
  width: var(--target);
  height: var(--target);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
}

.mark:hover {
  background: color-mix(in srgb, var(--ink) 12%, transparent);
}

/* ------------------------------------------------------------ a contact sheet: the photo on every film, two in a row on a phone */
.photos {
  --cell: 148px;
  --gap: var(--s3);
  grid-template-columns: repeat(auto-fill, minmax(var(--cell), 1fr));
  row-gap: var(--s3);
}

.photos.upright {
  --cell: 104px;
}

@container (min-width: 560px) {
  .photos {
    --cell: 200px;
    --gap: var(--s4);
  }

  .photos.upright {
    --cell: 148px;
  }
}

.photos .slot {
  justify-content: flex-start;
}

.photos .pick {
  width: 100%;
  text-align: left;
}

.photos .pick::before {
  display: none;
}

.picture {
  width: 100%;
  outline: 0 solid var(--ink);
  transition: outline-width var(--dur) var(--ease);
}

.photos .ledge {
  justify-content: flex-start;
  /* The star stands under the edge of the picture, not its touch area. */
  margin-left: calc((18px - var(--target)) / 2);
}

.caption {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr);
  align-items: center;
  gap: var(--s2);
  min-height: var(--target);
  padding-top: var(--s1);
  font-size: var(--text-14);
  line-height: 1.15;
  overflow-wrap: anywhere;
}

@media (hover: hover) {
  .photos .pick:hover {
    transform: none;
  }

  .photos .pick:hover .picture {
    outline-width: 3px;
  }
}

/* With a mouse the marks lie at the end of the name instead of taking a row of their own. */
@media (hover: hover) and (pointer: fine) {
  .photos {
    row-gap: var(--s5);
  }

  .photos .ledge {
    position: absolute;
    right: 0;
    bottom: 0;
    z-index: 2;
  }

  .photos .mark {
    background: var(--card);
  }
}

/* A phone held sideways: the boxes matter more than the room around the tools. */
@media (max-height: 500px) {
  .shelf {
    padding-block: var(--s2);
  }

  .tools {
    gap: var(--s2);
    margin-bottom: var(--s4);
  }

  .row:not(.photos) {
    grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  }
}

/* ------------------------------------------------------------ empty and import */
.empty {
  display: grid;
  justify-items: start;
  gap: var(--s3);
  padding-block: var(--s8);
  font-size: var(--text-16);
}

.bring {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3);
  margin-top: var(--s10);
  padding-top: var(--s4);
  border-top: 1px solid var(--groove);
}

.bring p {
  flex: 1 1 240px;
}

.bring .error {
  --icon-size: 16px;
  display: flex;
  flex-basis: 100%;
  gap: var(--s2);
  font-weight: 700;
}
</style>
