<script setup lang="ts">
/**
 * The way to a film without knowing any: the open photo on two films, and the question an optician asks. The better one stays, the
 * other makes way for a new one, and after a handful of answers the film is found (duel.ts). Names are only told at the end.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { FORMAT_MM, mainFormat } from '@bromsilber/engine/types/recipe'
import { useDataText } from '../../data-text.ts'
import { engine } from '../../engine/client.ts'
import { useDarkroom } from '../../stores/darkroom.ts'
import { useLibrary } from '../../stores/library.ts'
import { mergeRecipe } from '../../stores/recipe.ts'
import { useRoll } from '../../stores/roll.ts'
import { plainName, shortName } from '../film/boxText.ts'
import FilmBox from '../film/FilmBox.vue'
import SampleCanvas from '../film/SampleCanvas.vue'
import { kindOf } from '../film/traits.ts'
import { useFilmChoice } from '../film/useFilmChoice.ts'
import { useSamples } from '../film/useSamples.ts'
import { pixelsOf } from '../print/pixels.ts'
import { aspectOf } from '../roll/layout.ts'
import UiButton from '../ui/UiButton.vue'
import UiSegments from '../ui/UiSegments.vue'
import { arrange, pixelsFor } from './arrange.ts'
import { createDuel, type Answer } from './duel.ts'
import { contenders, groupOf, shares, STARTS, type Group } from './looks.ts'

const emit = defineEmits<{
  /** The film was loaded: the finder has done its work. */
  loaded: [id: string]
}>()

const { t } = useI18n()
const { describe } = useDataText()
const darkroom = useDarkroom()
const library = useLibrary()
const roll = useRoll()
const choice = useFilmChoice()

/* ---------------------------------------------------------------- the test */
interface Round {
  /** Film ids in their places; whoever was better stays where it is. */
  places: [string, string]
  champion: string
}
/** How many more questions "keep comparing" asks at least. */
const MORE = 3

const loadedFilm = library.film(choice.loadedId.value)
const group = ref<Group>(loadedFilm ? groupOf(loadedFilm) : 'colour')
const groups = computed(() => (['colour', 'bw'] as const).map(value => ({ value, label: t(`finder.group.${value}`) })))
/** Which colours the photo is made of: two films may differ in greens that a street at night does not have. */
const weight = shallowRef<Float64Array>()
const duel = computed(() => createDuel(contenders(library.films, group.value, library.isOwn, weight.value)))

const answers = ref<Answer[]>([])
/** The round for every question asked so far, the open one last. None: nothing is left to ask. */
const rounds = ref<(Round | undefined)[]>([])
const champion = ref('')
/** No result before this many answers. */
const goal = ref(0)
/** The photo is being looked at; there is no question yet. */
const looking = ref(true)

let run = 0
async function begin() {
  const ticket = ++run
  const loaded = choice.loadedId.value
  const start = duel.value.has(loaded) ? loaded : STARTS[group.value]
  answers.value = []
  rounds.value = []
  goal.value = 0
  champion.value = start
  looking.value = true
  const found = await colours(start)
  if (ticket !== run) return
  weight.value = found
  const other = duel.value.challenger(start, [])
  rounds.value = [other === undefined ? undefined : { places: [start, other], champion: start }]
  looking.value = false
}

/** Side of the picture whose colours are counted. */
const GLANCE = 96
async function colours(id: string): Promise<Float64Array | undefined> {
  const film = library.film(id)
  if (!film) return undefined
  try {
    const picture = await engine.sample(film, { scene: scene.value, width: GLANCE, height: GLANCE, recipe: recipeOn(film) })
    if (!picture) return undefined
    const { data } = pixelsOf(picture)
    picture.close()
    return shares(data, id)
  } catch {
    // Then all colours count the same.
    return undefined
  }
}

/** The question that follows an answer. */
function next(round: Round, given: readonly Answer[]): Round | undefined {
  const best = given.at(-1)?.better ?? round.champion
  const other = duel.value.challenger(best, given)
  if (other === undefined) return undefined
  return { places: best === round.places[0] ? [best, other] : [other, best], champion: best }
}

const round = computed(() => rounds.value.at(-1))
const done = computed(() => !looking.value && (!round.value || (answers.value.length >= goal.value && duel.value.settled(champion.value, answers.value))))

function give(answer: Answer) {
  const now = round.value
  if (!now || !ready.value) return
  answers.value = [...answers.value, answer]
  if (answer.better !== undefined) champion.value = answer.better
  rounds.value = [...rounds.value, next(now, answers.value)]
}
const other = (id: string) => round.value!.places.find(place => place !== id)!
const choose = (id: string) => round.value && give({ better: id, worse: other(id) })
const same = () => round.value && give({ same: [...round.value.places] })

function back() {
  if (!answers.value.length) return
  answers.value = answers.value.slice(0, -1)
  rounds.value = rounds.value.slice(0, -1)
  champion.value = round.value!.champion
  // Otherwise the result would come straight back.
  goal.value = Math.max(goal.value, answers.value.length + 1)
}
const more = () => (goal.value = answers.value.length + MORE)

/* ---------------------------------------------------------------- the result: the film that stayed, and what comes close to it */
const finalists = (best: string, given: readonly Answer[]) => [best, ...duel.value.favourites(given, 3, best)]
const found = computed(() => (done.value ? finalists(champion.value, answers.value) : []))
const picked = ref<string>()
watch(done, () => (picked.value = undefined))
const shown = computed(() => library.film(picked.value ?? champion.value))
/** Under a small picture: without the maker, whose name everybody has read above. */
const nameOf = (id: string) => { const film = library.film(id); return film ? plainName(shortName(film.name, film.maker)) : '' }
const isLoaded = computed(() => shown.value?.id === choice.loadedId.value)

function load() {
  if (!shown.value) return
  choice.load(shown.value.id, { announce: true })
  emit('loaded', shown.value.id)
}

/* ---------------------------------------------------------------- the pictures */
const arena = ref<HTMLElement>()
const space = ref({ width: 0, height: 0 })
let watcher: ResizeObserver | undefined
onMounted(() => {
  watcher = new ResizeObserver(([entry]) => {
    // On a phone the result is as long as it needs to be: its height says nothing about the room for pictures.
    if (flows.value) return
    const { width, height } = entry!.contentRect
    space.value = { width, height }
  })
  watch(arena, (element, before) => {
    if (before) watcher?.unobserve(before)
    if (element) watcher?.observe(element)
  }, { immediate: true, flush: 'post' })
})
onBeforeUnmount(() => watcher?.disconnect())

const aspect = computed(() => {
  const photo = roll.current
  if (!photo || !darkroom.recipe) return 3 / 2
  return Math.min(2, Math.max(0.5, aspectOf({ width: photo.width, height: photo.height, developed: true, recipe: darkroom.recipe })))
})
const layout = computed(() => arrange(space.value.width, space.value.height, aspect.value))
const flows = computed(() => done.value && layout.value.stacked)
/** The photo is in the engine; before that there is nothing to develop. */
const photoReady = computed(() => !roll.current || !['new', 'decoding', 'error'].includes(roll.current.status))

/** What the photo will look like once this film is loaded. A square film would show another part of it: it keeps the frame of the others. */
function recipeOn(film: FilmStock) {
  const recipe = darkroom.recipe
  if (!recipe) return {}
  const onFilm = mergeRecipe(recipe, { filmId: film.id }, { film: library.film, papers: library.papers })
  const [long, short] = FORMAT_MM[mainFormat(film)]
  return long / short < 1.2 ? { ...onFilm, frame: recipe.frame } : onFilm
}

const scene = computed(() => (roll.current ? 'current' : 'portrait'))
watch([group, photoReady], begin, { immediate: true })

/** The pictures on screen, then those of the next question, whichever way this one is answered. */
const wanted = computed(() => {
  const now = round.value, given = answers.value
  if (looking.value) return [champion.value]
  if (done.value || !now) return found.value
  const ids: string[] = [...now.places]
  for (const better of now.places) {
    const all = [...given, { better, worse: other(better) }]
    ids.push(...(all.length >= goal.value && duel.value.settled(better, all) ? finalists(better, all) : (next(now, all)?.places ?? [])))
  }
  return [...new Set(ids)]
})
const samples = useSamples(() => {
  const { width, height } = pixelsFor(layout.value, globalThis.devicePixelRatio ?? 1)
  return {
    films: photoReady.value && width ? wanted.value.flatMap(id => library.film(id) ?? []) : [],
    scene: scene.value,
    width,
    height,
    recipe: recipeOn,
    key: JSON.stringify([photoReady.value, roll.currentId, width, height, darkroom.recipe, wanted.value]),
  }
})
/** Nobody can compare what is not there yet. */
const ready = computed(() => round.value?.places.every(id => samples.has(id)) ?? false)

/* ---------------------------------------------------------------- keys, wherever in the window the focus is: a button that was just switched off has lost it */
const pictures = ref<HTMLElement>()
function onKey(event: KeyboardEvent) {
  if (done.value || !round.value || event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement).closest?.('input')) return
  const [first, second] = round.value.places
  if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') choose(first)
  else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') choose(second)
  else if (event.key === 'Backspace') back()
  else return
  event.preventDefault()
}
/* The result takes the place of the pictures: whoever answered with the keys goes on there. */
const result = ref<HTMLElement>()
/* The window opened before this part of the app had arrived, so it could not give the pictures the focus. */
onMounted(() => {
  document.addEventListener('keydown', onKey)
  pictures.value?.querySelector<HTMLElement>('button')?.focus()
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
watch(done, async is => {
  await nextTick()
  if (is) result.value?.focus()
  else pictures.value?.querySelector<HTMLElement>('button')?.focus()
}, { flush: 'post' })
</script>

<template>
  <div class="finder" :class="{ flows }" :style="{ '--w': `${layout.width}px`, '--h': `${layout.height}px` }">
    <div class="top">
      <UiSegments v-model="group" class="group" :label="t('finder.group.label')" :options="groups" />
      <p v-if="!done" class="count t-tight" role="status">{{ t('finder.question', { n: answers.length + 1 }) }}</p>
    </div>

    <div ref="arena" class="arena">
      <div v-if="!done" ref="pictures" class="pair" :class="{ stacked: layout.stacked }">
        <!-- keyed by place: the better picture stays, and so does the focus -->
        <button
          v-for="(id, place) in round?.places ?? [champion, '']"
          :key="place"
          type="button"
          class="choice"
          :aria-label="t(place ? 'finder.chooseSecond' : 'finder.chooseFirst')"
          :aria-disabled="!ready || undefined"
          @click="choose(id)"
        >
          <span class="words t-box">{{ t(place ? 'finder.second' : 'finder.first') }}</span>
          <SampleCanvas :key="id" class="picture" :sample="samples.get(id)" />
        </button>
      </div>

      <div v-else-if="shown" ref="result" class="result" :class="{ stacked: layout.stacked }" tabindex="-1">
        <div class="choice">
          <h3 class="words t-box">{{ t('finder.result') }}</h3>
          <SampleCanvas :key="shown.id" class="picture" :sample="samples.get(shown.id)" />
        </div>
        <div class="about">
          <div class="box"><FilmBox :key="shown.id" :film="shown" label="" /></div>
          <div class="facts">
            <p class="name t-box">{{ plainName(shown.name) }}</p>
            <p>{{ t('film.details.kindAt', { kind: t(`film.kind.${kindOf(shown)}`), iso: shown.iso }) }}</p>
          </div>
          <p class="soft">{{ describe('films', shown) }}</p>
          <div class="buttons">
            <UiButton kind="primary" icon="film" :disabled="isLoaded" @click="load">{{ t(isLoaded ? 'finder.loaded' : 'finder.load') }}</UiButton>
            <UiButton v-if="round" @click="more">{{ t('finder.more') }}</UiButton>
          </div>
        </div>
      </div>
    </div>

    <div v-if="!done" class="below">
      <UiButton icon="undo" :disabled="!answers.length" @click="back">{{ t('finder.back') }}</UiButton>
      <UiButton @click="same">{{ t('finder.same') }}</UiButton>
      <p class="soft hint">{{ t('finder.blind') }} <span class="keys">{{ t('finder.keys') }}</span></p>
      <p v-if="!roll.current" class="soft hint">{{ t('finder.sample') }}</p>
    </div>
    <div v-else class="below">
      <section class="others" :aria-label="t('finder.finalists')">
        <h4>{{ t('finder.finalists') }}</h4>
        <ul role="list">
          <li v-for="id in found" :key="id">
            <button type="button" class="small" :aria-pressed="id === shown?.id" :aria-label="t('finder.show', { name: library.film(id)?.name })" @click="picked = id">
              <SampleCanvas class="thumb" :sample="samples.get(id)" />
              <span class="t-tight">{{ nameOf(id) }}</span>
            </button>
          </li>
        </ul>
      </section>
      <div class="buttons">
        <UiButton icon="undo" :disabled="!answers.length" @click="back">{{ t('finder.back') }}</UiButton>
        <UiButton icon="reset" @click="begin">{{ t('finder.again') }}</UiButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.finder {
  --gap: var(--s4);
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: var(--s4);
  height: 100%;
  padding: var(--s4);
}

.top {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  justify-content: space-between;
  gap: var(--s2) var(--s4);
}

.group {
  flex: 0 1 280px;
}

/* The words above the pictures already ask the question; the name of the control would only be in the way. */
.group :deep(legend) {
  position: absolute;
  clip-path: inset(50%);
}

.count {
  font-size: var(--text-14);
}

.arena {
  min-width: 0;
  min-height: 0;
}

.pair,
.result {
  display: grid;
  grid-template-columns: repeat(2, var(--w));
  align-content: center;
  justify-content: center;
  gap: var(--gap);
  height: 100%;
  outline: none;
}

.stacked {
  grid-template-columns: var(--w);
}

.choice {
  display: block;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  text-align: left;
}

.words {
  display: block;
  height: 36px;
  padding-top: var(--s1);
  font-size: var(--text-20);
  line-height: 1.2;
}

.picture {
  width: var(--w);
  height: var(--h);
  outline: 0 solid var(--ink);
  transition: outline-width var(--dur) var(--ease);
}

.picture :deep(canvas) {
  animation: appear calc(var(--dur) * 2) var(--ease);
}

@keyframes appear {
  from {
    opacity: 0;
  }
}

button.choice:active .picture {
  outline-width: 4px;
}

@media (hover: hover) {
  button.choice:hover .picture {
    outline-width: 3px;
  }
}

.choice[aria-disabled] {
  cursor: progress;
}

.below {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s3);
}

.soft {
  color: var(--ink-soft);
}

.hint {
  font-size: var(--text-14);
}

@media (hover: none) {
  .keys {
    display: none;
  }
}

/* ---- the result: the box takes the place of the picture that lost ---- */
.about {
  display: grid;
  grid-template-columns: minmax(96px, 34%) minmax(0, 1fr);
  align-content: end;
  gap: var(--s4) var(--s5);
  padding-top: 36px;
}

.box {
  animation: rise calc(var(--dur) * 3) var(--ease);
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}

.facts {
  align-self: end;
  min-width: 0;
}

.name {
  margin-bottom: var(--s2);
  font-size: var(--text-28);
  line-height: 1.05;
  overflow-wrap: anywhere;
  text-wrap: balance;
}

.about > .soft,
.about > .buttons {
  grid-column: 1 / -1;
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}

.others {
  flex: 1 1 320px;
  min-width: 0;
}

.others ul {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 132px));
  gap: var(--s2);
  margin-top: var(--s2);
}

.small {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font-size: var(--text-12);
  line-height: 1.2;
  text-align: left;
  overflow-wrap: anywhere;
}

.thumb {
  width: 100%;
  aspect-ratio: v-bind(aspect);
  margin-bottom: var(--s1);
  outline: 0 solid var(--ink);
}

.small[aria-pressed='true'] .thumb {
  outline-width: 2px;
}

/* ---- one above the other, the result is longer than the window: it scrolls ---- */
.flows {
  grid-template-rows: auto;
  height: auto;
}

.flows .result {
  grid-template-columns: minmax(0, 1fr);
  height: auto;
}

.flows .picture {
  width: 100%;
  height: auto;
  aspect-ratio: v-bind(aspect);
}

.flows .about {
  grid-template-columns: 92px minmax(0, 1fr);
  padding-top: 0;
}

.flows .others {
  flex-basis: 100%;
}

@media (max-width: 719px) {
  .finder {
    gap: var(--s2);
    padding: var(--s3) var(--s3) calc(var(--s3) + env(safe-area-inset-bottom));
  }

  .words {
    font-size: var(--text-16);
  }

  .name {
    font-size: var(--text-20);
  }
}
</style>
