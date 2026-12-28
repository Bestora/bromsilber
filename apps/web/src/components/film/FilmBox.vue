<script setup lang="ts">
/**
 * A film box, drawn from the film itself (see box.ts), seen a little from above and from the right. Fills the width it is given, from 40 px
 * to 400 px: below 88 px only the front with the speed and the bands stays, from 240 px on the edge print of the film appears as well.
 * Where the size is known in advance (`width`, `size`) no container query is needed: with a whole shelf of boxes that
 * makes the browser's layout several times faster.
 */
import { computed } from 'vue'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { boxDesign } from './box.ts'
import { boxText } from './boxText.ts'

const props = defineProps<{
  film: FilmStock
  /** Width in CSS pixels; default is the width of the parent. */
  width?: number
  /** What to print, if the place decides it: 'icon' below 88 px, 'front' below 240 px, 'large' from there on. */
  size?: 'icon' | 'front' | 'large'
  /** Spoken name; default: film name and speed. Pass '' when the surrounding control already says it. */
  label?: string
}>()

const variant = computed(() => props.size ?? (props.width ? (props.width < 88 ? 'icon' : props.width < 240 ? 'front' : 'large') : undefined))
const design = computed(() => boxDesign(props.film))
const text = computed(() => boxText(props.film))
const spoken = computed(() => props.label ?? `${props.film.name}, ISO ${props.film.iso}`)

/** How far the box goes back, in box units: to the right and up. An icon is the front alone. */
const DEEP = { x: 11, y: 8 }
const flat = computed(() => variant.value === 'icon')
/** A stretch of the front's right edge, continued on the side of the box. */
const side = (from: number, to: number) => `M100 ${from}l${DEEP.x} ${-DEEP.y}V${to - DEEP.y}l${-DEEP.x} ${DEEP.y}z`

/** Rectangles of the bands in box units. */
const bands = computed(() => {
  const { arrangement, bandHeight, bands } = design.value
  const top = 140 - bandHeight
  let at = 0
  return bands.map(band => {
    const from = at
    at += band.share
    return arrangement === 'wedge'
      ? { x: from * 100, y: top, width: band.share * 100, height: bandHeight, color: band.color }
      : { x: 0, y: top + from * bandHeight, width: 100, height: band.share * bandHeight, color: band.color }
  })
})
/** Bands of layers run on around the corner; of a step wedge only the last step does. */
const sideBands = computed(() => (design.value.arrangement === 'wedge' ? bands.value.slice(-1) : bands.value))
</script>

<template>
  <span class="film-box" :class="variant" :style="width ? { width: `${width}px` } : undefined">
    <svg
      :viewBox="flat ? '0 0 100 140' : `0 ${-DEEP.y} ${100 + DEEP.x} ${140 + DEEP.y}`"
      :role="spoken ? 'img' : undefined"
      :aria-label="spoken || undefined"
      :aria-hidden="spoken ? undefined : true"
      focusable="false"
    >
      <!-- light comes from above: the lid catches it, the side lies in the shade -->
      <g v-if="!flat" :style="{ '--face': design.main }">
        <path class="lid" :class="{ black: design.black }" :d="`M0 0l${DEEP.x} ${-DEEP.y}h100L100 0z`" />
        <path class="side" :class="{ black: design.black }" :d="side(0, 140)" />
        <path v-for="(band, i) in sideBands" :key="i" class="side" :style="{ '--face': band.color }" :d="side(band.y, band.y + band.height)" />
      </g>
      <rect width="100" height="140" :fill="design.main" />
      <g :fill="design.ink">
        <g class="detail">
          <text v-if="text.maker" class="maker" x="7" y="13" :style="{ fontStretch: `${text.makerStretch}%` }">{{ text.maker }}</text>
          <text v-if="text.code" class="code" x="93" y="13" text-anchor="end">{{ text.code }}</text>
          <text class="iso" x="5" :y="text.isoBaseline" :font-size="text.isoSize">{{ film.iso }}</text>
          <text v-for="(line, i) in text.lines" :key="i" class="name" x="7" :y="text.isoBaseline + 14 + i * text.nameSize * 1.08" :font-size="text.nameSize">{{ line }}</text>
        </g>
        <text class="iso iso-small" x="50" y="62" text-anchor="middle" :font-size="text.iconSize">{{ film.iso }}</text>
      </g>
      <rect v-for="(band, i) in bands" :key="i" :x="band.x" :y="band.y" :width="band.width + 0.2" :height="band.height + 0.2" :fill="band.color" />
      <!-- only where it can be read: the light the film is balanced for, and the edge print the film itself carries -->
      <text class="large balance" :fill="design.ink" x="7" :y="140 - design.bandHeight - 5">{{ film.balanceKelvin }} K</text>
      <text class="detail code" :fill="design.ink" x="93" :y="140 - design.bandHeight - 5" text-anchor="end">{{ text.size }}</text>
      <path v-if="!flat" class="edges" d="M0 0H100V140" />
      <text v-if="film.packaging?.edgeText" class="large edge" :fill="design.ink" transform="translate(95.5 20) rotate(90)">{{ film.packaging.edgeText }}</text>
    </svg>
  </span>
</template>

<style scoped>
.film-box {
  display: block;
  width: 100%;
  container-type: inline-size;
  line-height: 0;
}

svg {
  display: block;
  width: 100%;
  height: auto;
  font-family: var(--font, 'Archivo Variable', sans-serif);
  font-variant-numeric: lining-nums;
}

/* The shade is mixed from the colour itself; on a black box only a lighter face can be seen. */
.lid {
  fill: color-mix(in srgb, var(--face) 74%, white);
}

.side {
  fill: color-mix(in srgb, var(--face) 62%, black);
}

.lid.black {
  fill: color-mix(in srgb, var(--face) 72%, white);
}

.side.black {
  fill: color-mix(in srgb, var(--face) 86%, white);
}

/* The folds of the cardboard. */
.edges {
  fill: none;
  stroke: #ffffff;
  stroke-opacity: 0.28;
  stroke-width: 0.7;
}

.maker {
  font-size: 7.5px;
  font-weight: 600;
}

.code {
  font-size: 6px;
  font-weight: 600;
  font-stretch: 80%;
  letter-spacing: 0.04em;
}

.iso {
  font-weight: 800;
  font-stretch: 125%;
  letter-spacing: -0.02em;
}

.name {
  font-weight: 700;
  font-stretch: 100%;
}

.large {
  display: none;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.balance {
  font-size: 4.5px;
}

.edge {
  font-size: 3.2px;
}

.iso-small {
  display: none;
}

/* A bright box would light up the room that the safelight keeps dark. */
:global([data-theme='safelight'] .film-box svg) {
  filter: brightness(0.5);
}

@container (max-width: 87px) {
  .detail {
    display: none;
  }

  .iso-small {
    display: inline;
  }
}

@container (min-width: 240px) {
  .large {
    display: inline;
  }
}

/* A known size: no container of its own, and no rules of a container further out either. */
.film-box.icon,
.film-box.front,
.film-box.large {
  container-type: normal;
}

.film-box.icon .detail {
  display: none;
}

.film-box.icon .iso-small {
  display: inline;
}

.film-box.front .detail {
  display: inline;
}

.film-box.front .iso-small,
.film-box.front .large,
.film-box.icon .large {
  display: none;
}

.film-box.large .iso-small {
  display: none;
}

.film-box.large .detail,
.film-box.large .large {
  display: inline;
}
</style>
