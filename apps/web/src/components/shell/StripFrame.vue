<script setup lang="ts">
/** One 38 mm piece of film: base with perforations, the frame, and what the edge says beside it. All units are mm. */
import { computed, ref, watch } from 'vue'
import { bars, DX_MODULE_MM, DX_MODULES, dxCode, edgeNumbers, edgeType, FILM, GATE, PLAIN, SEGMENT_MM, SEGMENT_PATH } from './filmStrip.ts'

const props = defineProps<{
  /** Missing on the unexposed pieces at the end of the strip. */
  frame?: number
  image?: string
  /** Film without perforations. */
  plain?: boolean
  /** Edge lettering above this frame, empty on the frames in between. */
  lettering?: string
  /** DX number of the film: a barcode follows each frame number. */
  dx?: string
  developed?: boolean
  busy?: boolean
  /** 0..1 */
  progress?: number
  failed?: boolean
}>()

const numbers = computed(() => (props.frame === undefined ? undefined : edgeNumbers(props.frame)))
const type = computed(() => edgeType(props.lettering ?? ''))
const gate = computed(() => (props.plain ? PLAIN.gate : GATE))

/* The clock track beside the perforations, the data track along the very edge: one path for both codes of a frame. */
const TRACKS = { clock: 33.1, data: 34, height: 0.9 }
/* Half a frame is 19 mm; the barcode takes the end of it, the number the rest. */
const CODES = [0, 19].map(start => start + 19 - DX_MODULES * DX_MODULE_MM)
const barcode = computed(() =>
  [false, true]
    .flatMap((half, i) => {
      const code = props.frame === undefined || props.plain ? undefined : dxCode(props.dx, props.frame, half)
      if (!code) return []
      return (['clock', 'data'] as const).flatMap(track =>
        bars(code[track]).map(([at, long]) => `M${(CODES[i]! + at * DX_MODULE_MM).toFixed(2)} ${TRACKS[track]}h${(long * DX_MODULE_MM).toFixed(2)}v${TRACKS.height}h${(-long * DX_MODULE_MM).toFixed(2)}z`),
      )
    })
    .join(''),
)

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
const centre = { x: SEGMENT_MM / 2, y: FILM.width / 2 }
const placed = computed(() =>
  upright.value
    ? { x: centre.x - gate.value.height / 2, y: centre.y - gate.value.width / 2, width: gate.value.height, height: gate.value.width, transform: `rotate(-90 ${centre.x} ${centre.y})` }
    : gate.value,
)
</script>

<template>
  <svg class="segment" :viewBox="`0 0 ${SEGMENT_MM} ${FILM.width}`" aria-hidden="true" focusable="false">
    <path class="base" :d="plain ? PLAIN.path : SEGMENT_PATH" fill-rule="evenodd" />
    <rect class="gate" v-bind="gate" />
    <image v-if="image" v-bind="placed" :href="image" preserveAspectRatio="xMidYMid slice" />
    <!-- not developed yet: darker, without taking on the colour of the base -->
    <rect v-if="image && !developed" class="latent" v-bind="gate" />
    <g class="print">
      <text v-if="lettering" x="7" y="1.86" :style="{ fontWeight: type.weight, fontStretch: type.stretch, letterSpacing: `${type.spacing * 2.5}px` }">{{ lettering }}</text>
      <template v-if="numbers">
        <text class="number" x="2.9" y="34.88">{{ numbers[0] }}</text>
        <path d="M19.2 33.5l1.2 0.65l-1.2 0.65z" />
        <text class="half" x="22.8" y="34.8">{{ numbers[1] }}</text>
        <path v-if="barcode" class="dx" :d="barcode" />
      </template>
    </g>
    <g v-if="busy" class="wind">
      <rect :x="gate.x + 2" :y="gate.y + gate.height - 4" :width="gate.width - 4" height="2" rx="0.5" class="track" />
      <rect :x="gate.x + 2" :y="gate.y + gate.height - 4" :width="(gate.width - 4) * Math.min(1, Math.max(0, progress ?? 0))" height="2" rx="0.5" class="fill" />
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
.number,
.half {
  text-anchor: middle;
}
/* Half numbers are printed smaller than full ones. */
.half {
  font-size: 2.1px;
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
