<script setup lang="ts">
/** The exposure said the way a photographer thinks of it: which ISO the film is rated at. Set like the number on a film box. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { spokenStops, stopsAmount, stopsPlural } from './stops.ts'

const props = defineProps<{
  film: string
  iso: number
  /** Stops beyond a normal exposure, as the film records it. */
  over: number
  /** Stops a filter takes away, already part of `over`. */
  filterStops: number
  /** Stops a long exposure loses, already part of `over`. */
  timeStops: number
  /** The meter's proposal is the camera's own reading. */
  atBox: boolean
  /** The glass in front of the lens lets almost nothing through: there is no speed to name. */
  blind?: boolean
}>()
const { t } = useI18n()

const reason = computed(() => {
  if (props.blind) return t('develop.expose.blind')
  const words = (key: string, stops: number) => t(`develop.expose.${key}`, { stops: stopsAmount(stops) }, stopsPlural(spokenStops(stops)))
  const main = Math.abs(props.over) < 0.09
    ? t(props.atBox ? 'develop.expose.atBox' : 'develop.expose.atMeter')
    : words(props.over > 0 ? 'over' : 'under', props.over)
  const filter = props.filterStops >= 0.09
  const time = props.timeStops >= 0.09
  if (filter && time) return `${main} ${t('develop.expose.bothCounted')}`
  if (filter) return `${main} ${words('filterCounted', props.filterStops)}`
  return time ? `${main} ${words('timeCounted', props.timeStops)}` : main
})
</script>

<template>
  <div class="rated">
    <p class="who">{{ t('develop.expose.ratedAs', { film }) }}</p>
    <p class="speed"><span class="iso">ISO</span> <output class="number">{{ blind ? '–' : iso }}</output></p>
    <p class="why">{{ reason }}</p>
  </div>
</template>

<style scoped>
.who {
  font-stretch: var(--condensed);
  font-weight: 500;
  overflow-wrap: anywhere;
}
.speed {
  display: flex;
  align-items: baseline;
  gap: var(--s2);
  margin-block: var(--s1);
  font-stretch: var(--wide);
  font-weight: 800;
  line-height: 1;
}
.iso {
  font-size: var(--text-16);
}
.number {
  font-size: var(--text-44);
  font-variant-numeric: tabular-nums;
}
.why {
  /* two lines are kept free, so that the slider below does not jump while it is dragged */
  min-height: 2.9em;
  color: var(--ink-soft);
  font-size: var(--text-12);
  line-height: 1.45;
}
/* Short screens (small phone, phone held sideways): number beside the words, so that the slider stays in reach. */
@media (max-width: 959px) and (max-height: 720px) {
  .rated {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: var(--s3);
    align-items: center;
  }
  .who,
  .why {
    grid-column: 1;
  }
  .speed {
    grid-column: 2;
    grid-row: 1 / span 2;
    margin: 0;
  }
  .number {
    font-size: var(--text-28);
  }
}
</style>
