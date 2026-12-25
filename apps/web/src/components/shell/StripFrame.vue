<script setup lang="ts">
/** One 38 mm piece of film: base with perforations, the frame, and what the edge says beside it. All units are mm. */
import { computed, ref, watch } from 'vue'
import { edgeNumbers, FILM, GATE, SEGMENT_MM, SEGMENT_PATH } from './filmStrip.ts'

const props = defineProps<{
  /** Missing on the unexposed pieces at the end of the strip. */
  frame?: number
  image?: string
  /** Edge lettering above this frame, empty on the frames in between. */
  lettering?: string
  developed?: boolean
  busy?: boolean
  /** 0..1 */
  progress?: number
  failed?: boolean
}>()

const numbers = computed(() => (props.frame === undefined ? undefined : edgeNumbers(props.frame)))

/* A camera held upright leaves a sideways picture on the film, as on any contact sheet. */
const upright = ref(false)
watch(
  () => props.image,
  url => {
    upright.value = false
    if (!url || typeof Image === 'undefined') return
    const probe = new Image()
    probe.onload = () => {
      // A newer picture may have taken its place meanwhile.
      if (props.image === url) upright.value = probe.naturalHeight > probe.naturalWidth
    }
    probe.src = url
  },
  { immediate: true },
)
const centre = { x: GATE.x + GATE.width / 2, y: GATE.y + GATE.height / 2 }
const placed = computed(() =>
  upright.value
    ? { x: centre.x - GATE.height / 2, y: centre.y - GATE.width / 2, width: GATE.height, height: GATE.width, transform: `rotate(-90 ${centre.x} ${centre.y})` }
    : { x: GATE.x, y: GATE.y, width: GATE.width, height: GATE.height },
)
</script>

<template>
  <svg class="segment" :viewBox="`0 0 ${SEGMENT_MM} ${FILM.width}`" aria-hidden="true" focusable="false">
    <path class="base" :d="SEGMENT_PATH" fill-rule="evenodd" />
    <rect class="gate" :x="GATE.x" :y="GATE.y" :width="GATE.width" :height="GATE.height" />
    <image v-if="image" v-bind="placed" :href="image" preserveAspectRatio="xMidYMid slice" />
    <!-- not developed yet: darker, without taking on the colour of the base -->
    <rect v-if="image && !developed" class="latent" :x="GATE.x" :y="GATE.y" :width="GATE.width" :height="GATE.height" />
    <g class="print">
      <text v-if="lettering" x="7" y="1.86">{{ lettering }}</text>
      <template v-if="numbers">
        <path d="M1.2 33.25l1.7 0.8l-1.7 0.8z M20.2 33.25l1.7 0.8l-1.7 0.8z" />
        <text x="3.7" y="34.88">{{ numbers[0] }}</text>
        <text x="22.7" y="34.88">{{ numbers[1] }}</text>
      </template>
    </g>
    <g v-if="busy" class="wind">
      <rect :x="GATE.x + 2" :y="GATE.y + GATE.height - 4" :width="GATE.width - 4" height="2" rx="0.5" class="track" />
      <rect :x="GATE.x + 2" :y="GATE.y + GATE.height - 4" :width="(GATE.width - 4) * Math.min(1, Math.max(0, progress ?? 0))" height="2" rx="0.5" class="fill" />
    </g>
    <g v-if="failed" class="fault" :transform="`translate(${centre.x - 6} ${centre.y - 6}) scale(0.6)`">
      <rect width="20" height="20" rx="4" class="plate" />
      <path d="M10 3.5l7 12.5H3zM10 8.5v3.5M10 13.8v.4" />
    </g>
  </svg>
</template>

<style scoped>
.segment {
  display: block;
  height: 100%;
  width: auto;
  max-width: none;
  overflow: visible;
}
.base {
  fill: var(--strip-base);
}
/* Unexposed film is a touch lighter than the rebate, so empty frames stay visible. */
.gate {
  fill: color-mix(in srgb, var(--strip-print) 9%, var(--strip-base));
}
.latent {
  fill: rgb(0 0 0 / 0.36);
}
.print {
  fill: var(--strip-print);
  /* As large as the 2 mm between the perforations and the edge allow. */
  font-size: 2.5px;
  font-weight: 700;
  font-stretch: var(--condensed);
  letter-spacing: 0.12px;
  font-variant-numeric: tabular-nums;
}
.track {
  fill: rgb(0 0 0 / 0.65);
}
.fill {
  fill: #ffffff;
}
.fault .plate {
  fill: rgb(0 0 0 / 0.75);
}
.fault path {
  fill: none;
  stroke: #ffffff;
  stroke-width: 1.5;
}
</style>
