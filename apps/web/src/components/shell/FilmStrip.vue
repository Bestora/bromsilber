<script setup lang="ts">
/** The roll as a strip of film along the bottom of the darkroom. */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { FilmFormat } from '@bromsilber/engine/types/recipe'
import type { Photo } from '../../contracts.ts'
import { PERFORATED } from '../roll/layout.ts'
import UiIcon from '../ui/UiIcon.vue'
import { blankPieces, edgeText, stripColours, stripStep } from './filmStrip.ts'
import StripFrame from './StripFrame.vue'

const props = defineProps<{ photos: Photo[]; currentId?: string; film?: FilmStock; format?: FilmFormat }>()
const emit = defineEmits<{ open: [id: string]; add: [] }>()
const { t } = useI18n()

const frames = computed(() => [...props.photos].sort((a, b) => a.frame - b.frame || a.addedAt - b.addedAt))
const lettering = computed(() => edgeText(props.film))
const dx = computed(() => props.film?.packaging?.dx)
const colours = computed(() => stripColours(props.film?.kind))
const plain = computed(() => props.format !== undefined && !PERFORATED.has(props.format))
/* Unexposed film runs on to the end of the window: one frame holds the add button, the rest are blank. */
const size = ref({ width: 0, piece: 0 })
const blanks = computed(() => blankPieces(frames.value.length, size.value.width, size.value.piece))

/* One stop in the tab order; arrows move along the strip. */
const focusAt = ref(0)
const currentIndex = computed(() => frames.value.findIndex(p => p.id === props.currentId))
const tabStop = computed(() => Math.min(Math.max(0, focusAt.value), frames.value.length - 1))
const scroller = ref<HTMLElement>()
const buttons = () => [...(scroller.value?.querySelectorAll<HTMLButtonElement>('button.frame') ?? [])]

watch(
  currentIndex,
  async index => {
    if (index < 0) return
    focusAt.value = index
    await nextTick()
    reveal(buttons()[index])
  },
  { immediate: true },
)

/* On phones the strip starts hidden; show the current frame once it has a width. */
let wasHidden = true
const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
  const hidden = !scroller.value?.clientWidth
  // Not offsetWidth: it rounds a piece of 95.53 px up to 96, which over a wide window leaves the last pixels bare.
  size.value = { width: scroller.value?.clientWidth ?? 0, piece: scroller.value?.querySelector('li')?.getBoundingClientRect().width ?? 0 }
  if (wasHidden && !hidden && currentIndex.value >= 0) reveal(buttons()[currentIndex.value])
  wasHidden = hidden
})
onMounted(() => observer?.observe(scroller.value!))
onBeforeUnmount(() => observer?.disconnect())

/* Only the strip moves; scrollIntoView would also scroll the page on phones. */
function reveal(element: HTMLElement | undefined) {
  const box = scroller.value
  if (!box || !element) return
  const item = element.parentElement!
  const before = item.offsetLeft - item.offsetWidth / 2
  const after = item.offsetLeft + item.offsetWidth * 1.5 - box.clientWidth
  if (box.scrollLeft > before) box.scrollLeft = Math.max(0, before)
  else if (box.scrollLeft < after) box.scrollLeft = after
}

function move(event: KeyboardEvent, index: number) {
  const next = stripStep(event.key, index, frames.value.length)
  if (next === undefined) return
  event.preventDefault()
  focusAt.value = next
  buttons()[next]?.focus({ preventScroll: true })
  reveal(buttons()[next])
}

/* A mouse wheel only turns up and down; the strip runs sideways. */
function wheel(event: WheelEvent) {
  const box = scroller.value
  if (!box || Math.abs(event.deltaX) > Math.abs(event.deltaY) || box.scrollWidth <= box.clientWidth) return
  event.preventDefault()
  box.scrollLeft += event.deltaY
}

function name(photo: Photo): string {
  const state = photo.status === 'error' ? 'failed' : photo.status === 'decoding' || photo.status === 'developing' || photo.status === 'queued' ? photo.status : photo.developed ? 'developed' : 'latent'
  return t('shell.strip.frame', { frame: photo.frame, file: photo.fileName, state: t(`shell.strip.state.${state}`) })
}
</script>

<template>
  <div class="strip" :style="{ '--strip-base': colours.base, '--strip-print': colours.print }">
    <div ref="scroller" class="scroller" @wheel="wheel">
      <ul role="list" :aria-label="t('shell.strip.label')" data-own-keys>
        <li v-for="(photo, i) in frames" :key="photo.id">
          <button type="button" class="frame" :class="{ current: photo.id === currentId }" :aria-current="photo.id === currentId ? 'true' : undefined" :aria-label="name(photo)" :title="photo.error ?? photo.fileName" :tabindex="i === tabStop ? 0 : -1" @click="emit('open', photo.id)" @keydown="move($event, i)" @focus="focusAt = i">
            <StripFrame
              :frame="photo.frame"
              :image="photo.thumbnailUrl"
              :lettering="i % 2 === 0 ? lettering : ''"
              :dx="dx"
              :plain="plain"
              :developed="photo.developed"
              :busy="photo.status === 'decoding' || photo.status === 'developing' || photo.status === 'queued'"
              :progress="photo.progress"
              :failed="photo.status === 'error'"
            />
          </button>
        </li>
        <li class="add">
          <button type="button" class="adder" @click="emit('add')">
            <StripFrame :plain="plain" :lettering="frames.length % 2 === 0 ? lettering : ''" />
            <span class="invite"><UiIcon name="plus" /><span>{{ t('shell.strip.add') }}</span></span>
          </button>
        </li>
        <li v-for="i in blanks" :key="`blank-${i}`" aria-hidden="true">
          <StripFrame :plain="plain" :lettering="(frames.length + i) % 2 === 0 ? lettering : ''" />
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.strip {
  --strip-height: 132px;
  min-width: 0;
  padding: var(--s2) 0 0;
  background: var(--card);
}
.scroller {
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
  scrollbar-width: thin;
  padding-bottom: var(--s1);
}
ul {
  display: flex;
  width: max-content;
  padding: 0;
  /* What shows through the perforations. */
  background: var(--behind, var(--card));
}
/* In the dark a dim light lies behind the film, or its holes could not be seen. */
[data-theme='dark'] .strip {
  --behind: #707070;
}
li {
  flex: none;
  height: var(--strip-height);
  /* Width follows from the film: 38 mm of strip per 35 mm of height. */
  width: calc(var(--strip-height) * 38 / 35);
}
button {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
}
/* The chinagraph ring a photographer draws on the contact sheet, in the shape of a perforation. */
.frame::after {
  /* 2 mm of edge print above and below stay free, so the frame number remains readable. */
  --margin: calc(var(--strip-height) * 2 / 35);
  --h: calc(var(--strip-height) - 2 * var(--margin));
  content: '';
  position: absolute;
  inset: var(--margin) 1px;
  border-radius: var(--radius-perf);
  border: 2px solid transparent;
  pointer-events: none;
}
.frame:hover::after {
  border-color: color-mix(in srgb, var(--strip-print) 55%, transparent);
}
.frame.current::after {
  border-color: #ffffff;
  border-width: 3px;
}
.frame:focus-visible {
  outline: none;
  box-shadow: none;
}
.frame:focus-visible::after {
  border-color: #ffffff;
  outline: 3px solid #000000;
}
.adder:focus-visible {
  outline-offset: -3px;
}
.invite {
  position: absolute;
  /* Exactly over the gate of the film. */
  inset: 15.7% 2.6% 15.7%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--s1);
  padding: var(--s1);
  color: var(--strip-print);
  font-weight: 600;
  font-stretch: var(--condensed);
  line-height: 1.15;
  text-align: center;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--strip-print) 45%, transparent);
}
.adder:hover .invite {
  background: color-mix(in srgb, var(--strip-print) 14%, transparent);
}

/* The safelight must stay the only light: red lettering on film that is barely visible. */
[data-theme='safelight'] .strip {
  --strip-base: var(--groove) !important;
  --strip-print: var(--ink) !important;
}
[data-theme='safelight'] .frame.current::after,
[data-theme='safelight'] .frame:focus-visible::after {
  border-color: var(--focus);
}

@media (max-width: 959px) {
  .strip {
    --strip-height: 108px;
  }
}
@media (max-height: 500px) {
  .strip {
    --strip-height: 88px;
    padding-top: var(--s1);
  }
}
</style>
