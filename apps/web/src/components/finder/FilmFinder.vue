<script setup lang="ts">
/**
 * The way to a film without knowing any: the open photo on two films, and the question an optician asks. The better one stays, the
 * other makes way for a new one, and after a handful of answers the film is found (duel.ts). A word or two say what sets the pictures
 * apart (difference.ts); names are only told at the end.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDataText } from '../../data-text.ts'
import { engine } from '../../engine/client.ts'
import { useLibrary } from '../../stores/library.ts'
import { useRoll } from '../../stores/roll.ts'
import { plainName, shortName } from '../film/boxText.ts'
import FilmBox from '../film/FilmBox.vue'
import { usePhotoOnFilm } from '../film/photoOnFilm.ts'
import SampleCanvas from '../film/SampleCanvas.vue'
import { kindOf } from '../film/traits.ts'
import { useFilmChoice } from '../film/useFilmChoice.ts'
import { useSamples } from '../film/useSamples.ts'
import { pixelsOf } from '../print/pixels.ts'
import UiButton from '../ui/UiButton.vue'
import UiSegments from '../ui/UiSegments.vue'
import { arrange, pixelsFor, WIDE } from './arrange.ts'
import { difference, impression, opposite, type Impression, type Trait } from './difference.ts'
import { createDuel, type Answer } from './duel.ts'
import { contenders, GLANCE_FILM, groupOf, shares, WISH, type Group } from './looks.ts'

const emit = defineEmits<{
  /** The film was loaded: the finder has done its work. */
  loaded: [id: string]
}>()

const { t } = useI18n()
const { describe } = useDataText()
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
const duel = computed(() => createDuel(contenders(library.films, group.value, library.isOwn, weight.value), WISH[group.value]))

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
  answers.value = []
  rounds.value = []
  goal.value = 0
  looking.value = true
  const found = await colours()
  if (ticket !== run) return
  weight.value = found
  const places = duel.value.opening()
  champion.value = places?.[0] ?? duel.value.favourites([], 1)[0]!
  rounds.value = [places && { places, champion: champion.value }]
  looking.value = false
}

/** Side of the small pictures whose colours are counted. */
const GLANCE = 96
async function colours(): Promise<Float64Array | undefined> {
  const film = library.film(GLANCE_FILM)
  if (!film) return undefined
  try {
    const picture = await engine.sample(film, { scene: scene.value, width: GLANCE, height: GLANCE, recipe: recipeOn(film) })
    if (!picture) return undefined
    const { data } = pixelsOf(picture)
    picture.close()
    return shares(data, GLANCE_FILM)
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
const FINALISTS = 6
const finalists = (best: string, given: readonly Answer[]) => [best, ...duel.value.favourites(given, FINALISTS - 1, best)]
const found = computed(() => (done.value ? finalists(champion.value, answers.value) : []))
const picked = ref<string>()
watch(done, () => (picked.value = undefined))
const shown = computed(() => library.film(picked.value ?? champion.value))
/** Under a small picture: without the maker, unless only a number would be left. */
function nameOf(id: string): string {
  const film = library.film(id)
  if (!film) return ''
  const short = plainName(shortName(film.name, film.maker))
  return /\D/.test(short) ? short : plainName(film.name)
}
const isLoaded = computed(() => shown.value?.id === choice.loadedId.value)

function load() {
  if (!shown.value) return
  choice.load(shown.value.id, { announce: true })
  emit('loaded', shown.value.id)
}

/* ---------------------------------------------------------------- the pictures */
const { scene, ready: photoReady, aspect, recipeOn, key: photoKey } = usePhotoOnFilm()
const arena = ref<HTMLElement>()
const space = ref({ width: 0, height: 0 })
/** The picture in the result, and its size: where the result scrolls it is larger than those of the questions were. */
const winner = ref<{ $el: HTMLElement }>()
const large = ref({ width: 0, height: 0 })
let watcher: ResizeObserver | undefined
onMounted(() => {
  watcher = new ResizeObserver(entries => {
    for (const { target, contentRect: { width, height } } of entries) {
      if (target !== arena.value) large.value = { width, height }
      // A result that scrolls says nothing about the room for pictures.
      else if (!flows.value) space.value = { width, height }
    }
  })
  watch([arena, () => winner.value?.$el], (elements, before) => {
    for (const element of before) if (element && !elements.includes(element)) watcher?.unobserve(element)
    for (const element of elements) if (element && !before.includes(element)) watcher?.observe(element)
  }, { immediate: true, flush: 'post' })
})
onBeforeUnmount(() => watcher?.disconnect())

const layout = computed(() => arrange(space.value.width, space.value.height, aspect.value))
/** Beside a narrow picture, or in a low window, there is no room for a film and what is known of it: then the result is as long as it needs to be. */
const flows = computed(() => done.value && (layout.value.stacked || layout.value.width < WIDE || space.value.height < 420))
watch([group, photoReady], begin, { immediate: true })

/** The pictures on screen, then those of the next question, whichever way this one is answered. */
const wanted = computed(() => {
  const now = round.value, given = answers.value
  if (looking.value) return []
  if (done.value || !now) return found.value
  const ids: string[] = [...now.places]
  for (const better of now.places) {
    const all = [...given, { better, worse: other(better) }]
    ids.push(...(all.length >= goal.value && duel.value.settled(better, all) ? finalists(better, all) : (next(now, all)?.places ?? [])))
  }
  return [...new Set(ids)]
})
const samples = useSamples(() => {
  // The small pictures stay until the large ones are there.
  const { width, height } = pixelsFor(done.value && large.value.width ? large.value : layout.value, globalThis.devicePixelRatio ?? 1)
  return {
    films: photoReady.value && width ? wanted.value.flatMap(id => library.film(id) ?? []) : [],
    scene: scene.value,
    width,
    height,
    recipe: recipeOn,
    key: JSON.stringify([photoKey.value, width, height, wanted.value]),
  }
})
/** Nobody can compare what is not there yet. */
const ready = computed(() => round.value?.places.every(id => samples.has(id)) ?? false)

/* ---------------------------------------------------------------- where to look: what sets the pictures apart */
const impressions = new WeakMap<ImageBitmap, Impression>()
function impressionOf(id: string): Impression | undefined {
  const picture = samples.get(id)
  if (!picture || picture === 'failed') return undefined
  let found = impressions.get(picture)
  if (!found) {
    const scale = GLANCE / Math.max(picture.width, picture.height)
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(picture.width * scale)), Math.max(1, Math.round(picture.height * scale)))
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(picture, 0, 0, canvas.width, canvas.height)
    found = impression(context.getImageData(0, 0, canvas.width, canvas.height).data)
    impressions.set(picture, found)
  }
  return found
}
const inWords = (traits: Trait[]) => traits.map(trait => t(`finder.trait.${trait}`)).join(', ')
/** For the two pictures of the question, in their places. */
const apart = computed<[string, string]>(() => {
  const [first, second] = round.value?.places.map(impressionOf) ?? []
  if (!first || !second) return ['', '']
  const traits = difference(first, second)
  return [inWords(traits), inWords(traits.map(opposite))]
})
/** For a finalist, beside the film that won. */
function besideWinner(id: string): string {
  const [own, best] = [impressionOf(id), impressionOf(champion.value)]
  return own && best && id !== champion.value ? inWords(difference(own, best)) : ''
}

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
  <div class="finder" :class="{ flows }" :style="{ '--w': `${layout.width}px`, '--h': `${layout.height}px`, '--label': `${layout.label}px` }">
    <div class="top">
      <UiSegments v-model="group" class="group" :label="t('finder.group.label')" :options="groups" />
      <p v-if="!done" class="count t-tight" role="status">{{ t('finder.question', { n: answers.length + 1 }) }}</p>
    </div>

    <div ref="arena" class="arena">
      <div v-if="!done" ref="pictures" class="pair" :class="{ stacked: layout.stacked, narrow: layout.width < WIDE }">
        <!-- keyed by place: the better picture stays, and so does the focus -->
        <button
          v-for="(id, place) in round?.places ?? ['', '']"
          :key="place"
          type="button"
          class="choice"
          :aria-label="t(place ? 'finder.chooseSecond' : 'finder.chooseFirst')"
          :aria-disabled="!ready || undefined"
          @click="choose(id)"
        >
          <span class="words">
            <span class="ask t-box">{{ t(place ? 'finder.second' : 'finder.first') }}</span>
            <span class="apart t-tight">{{ apart[place] }}</span>
          </span>
          <SampleCanvas :key="id" class="picture" :sample="samples.get(id)" />
        </button>
      </div>

      <div v-else-if="shown" ref="result" class="result" :class="{ stacked: layout.stacked }" tabindex="-1">
        <div class="choice">
          <h3 class="words t-box">{{ t('finder.result') }}</h3>
          <SampleCanvas :key="shown.id" ref="winner" class="picture" :sample="samples.get(shown.id)" />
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
              <span class="t-tight soft">{{ besideWinner(id) }}</span>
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

/* The words need more room than a very small picture. */
.narrow:not(.stacked) {
  grid-template-columns: repeat(2, min(50% - var(--gap) / 2, max(var(--w), 165px)));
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

/* The question on the left, on the same line on the right what to look for; above a narrow picture it stands below the question. */
.words {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  align-content: start;
  justify-content: space-between;
  column-gap: var(--s3);
  height: var(--label);
  padding-top: var(--s1);
  font-size: var(--text-20);
  line-height: 1.2;
}

/* A question that breaks into two lines reads as two. */
.ask {
  white-space: nowrap;
}

.apart {
  overflow: hidden;
  color: var(--ink-soft);
  font-size: var(--text-14);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.narrow .apart {
  flex: 0 0 100%;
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
  padding-top: var(--label);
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
  grid-template-columns: repeat(6, minmax(0, 132px));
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

.small > span:not(.thumb) {
  display: block;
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

/* ---- the result is longer than the window: it scrolls ---- */
.flows {
  grid-template-rows: auto;
  height: auto;
}

/* What is known of the film stands beside the picture if there is room for it, else below. */
.flows .result {
  display: flex;
  flex-wrap: wrap;
  justify-content: start;
  height: auto;
}

/* Never higher than the window: the whole picture is what counts. */
.flows .choice {
  width: min(100%, 80vh * v-bind(aspect));
}

@media (min-width: 720px) {
  .flows .result:not(.stacked) .choice {
    width: min(50% - var(--gap) / 2, 80vh * v-bind(aspect));
  }
}

.flows .words {
  height: 36px;
}

.flows .picture {
  width: 100%;
  height: auto;
  aspect-ratio: v-bind(aspect);
}

.flows .about {
  flex: 1 1 330px;
  grid-template-columns: 92px minmax(0, 1fr);
  max-width: 640px;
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

  .others ul {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .name {
    font-size: var(--text-20);
  }
}
</style>
