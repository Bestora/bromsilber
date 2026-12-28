<script setup lang="ts">
/**
 * Three strips of film on the light table of the first visit. The pictures are made by the app itself (tools/render/start.ts), so they show
 * what a new photo will look like.
 */
import { useLibrary } from '../../stores/library.ts'
import FilmBase from './FilmBase.vue'

const files = import.meta.glob<string>('./start/*.webp', { eager: true, import: 'default', query: '?url' })
const library = useLibrary()

/** One frame of 35 mm film in CSS pixels; the page scales the whole strip. */
const FRAME = { width: 300, height: 200, margin: 46, gap: 16.7 }
const pitch = FRAME.width + FRAME.gap
const strips = [
  { filmId: 'fuji-velvia-50', name: 'velvia', first: 21 },
  { filmId: 'cinestill-800t', name: 'cinestill', first: 8 },
  { filmId: 'kodak-tri-x-400', name: 'trix', first: 33 },
].map(strip => {
  const film = library.film(strip.filmId)
  const frames = [1, 2, 3, 4].map((n, i) => ({ x: FRAME.gap + i * pitch, width: FRAME.width, src: files[`./start/${strip.name}-${n}.webp`]! }))
  return { ...strip, frames, numbers: frames.map((_, i) => String(strip.first + i)), edgeText: film?.packaging?.edgeText ?? film?.name ?? '' }
})
const size = { width: 4 * pitch + FRAME.gap, height: FRAME.height + 2 * FRAME.margin }
</script>

<template>
  <div class="strips" aria-hidden="true">
    <div class="lay">
      <div v-for="(strip, i) in strips" :key="strip.filmId" class="strip" :style="{ width: `${size.width}px`, height: `${size.height}px`, '--i': i }">
        <FilmBase :width="size.width" :height="size.height" :margin="FRAME.margin" :gap="FRAME.gap" :frames="strip.frames" :numbers="strip.numbers" :edge-text="strip.edgeText" perforated />
        <img v-for="frame in strip.frames" :key="frame.src" :src="frame.src" alt="" :width="FRAME.width" :height="FRAME.height" decoding="async" :style="{ left: `${frame.x}px`, top: `${FRAME.margin}px` }" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.strips {
  position: relative;
  pointer-events: none;
}
/* The strips lie across the table as someone put them down: their cut ends next to the words, the rest running off its edge. */
.lay {
  position: absolute;
  top: 50%;
  left: 0;
  display: grid;
  gap: 34px;
  transform: translateY(-50%) rotate(-9deg) scale(var(--zoom, 1));
  transform-origin: 0 50%;
}
/* A narrow screen shows them from edge to edge. */
@media (max-width: 899px) {
  .strips {
    overflow: hidden;
  }
  .lay {
    left: 50%;
    transform: translate(-50%, -50%) rotate(-9deg) scale(var(--zoom, 1));
    transform-origin: 50% 50%;
  }
}
.strip {
  position: relative;
  box-shadow: var(--print-shadow);
  animation: put 520ms var(--ease) calc(var(--i) * 90ms) backwards;
}
.strip:nth-child(1) { translate: 26px 0; }
.strip:nth-child(2) { translate: -34px 0; }
.strip:nth-child(3) { translate: 58px 0; }
img {
  position: absolute;
  display: block;
  max-width: none;
}
/* The one thing that moves on this page: the strips are laid on the table. */
@keyframes put {
  from {
    opacity: 0;
    transform: translateX(90px) rotate(2deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .strip { animation: none; }
}
/* Under the safelight nothing may light up the room. */
:global([data-theme='safelight'] .strips) {
  filter: brightness(0.4) sepia(1) hue-rotate(-50deg) saturate(4);
}
</style>
