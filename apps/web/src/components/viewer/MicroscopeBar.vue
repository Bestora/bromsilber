<script setup lang="ts">
/** What is under the microscope: which picture of the film, which layers, how many crystals and how big. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { formatUm } from '../../i18n.ts'
import UiSegments from '../ui/UiSegments.vue'
import { dyeName, formatCount, imageSwatch, isSilver, layerKey, sensitivitySwatch, toggleLane, type Lanes } from './crystals.ts'

const props = defineProps<{
  film: FilmStock
  count: number
  medianUm?: number
  drawing: boolean
  /** A small stage: one row, no headings or explanations on screen. */
  compact?: boolean
}>()
const show = defineModel<'crystals' | 'clouds'>('show', { required: true })
const lanes = defineModel<Lanes>('lanes', { required: true })
const { t, locale } = useI18n()

const options = computed(() => [
  { value: 'crystals' as const, label: t('viewer.micro.crystals') },
  { value: 'clouds' as const, label: t(isSilver(props.film) ? 'viewer.micro.silver' : 'viewer.micro.clouds') },
])

/**
 * Top of the film first, as the layers lie on the base. Before development a layer is known by the light it sees, afterwards by
 * the dye it formed: name and colour follow what is in the picture.
 */
const layers = computed(() => props.film.emulsions.map(emulsion => {
  const key = layerKey(emulsion)
  const dye = emulsion.image.type === 'dye' ? dyeName(emulsion.image.density) : undefined
  const sees = key ? t(`viewer.micro.layer.${key}`) : emulsion.label
  const about = key ? t(`viewer.micro.layerAbout.${key}`) : emulsion.label
  const clouds = show.value === 'clouds'
  return {
    lane: emulsion.lane,
    name: clouds && dye ? t(`viewer.micro.dye.${dye}`) : sees,
    about: dye && key ? t(`viewer.micro.forms.${dye}`, { layer: about }) : about,
    swatch: clouds ? imageSwatch(emulsion.image.density) : sensitivitySwatch(emulsion.sensitivity),
  }
}))

const heading = computed(() => t(show.value === 'clouds' && !isSilver(props.film) ? 'viewer.micro.dyeLayers' : 'viewer.micro.layers'))

const line = computed(() => t('viewer.micro.line', {
  count: formatCount(props.count, locale.value),
  size: props.medianUm === undefined ? '–' : (void locale.value, formatUm(props.medianUm)),
}))

const toggle = (lane: number) => (lanes.value = toggleLane(lanes.value, lane, layers.value.map(l => l.lane)))
</script>

<template>
  <section class="micro" :class="{ compact }" :aria-label="t('viewer.micro.title')">
    <UiSegments v-model="show" class="show" :label="t('viewer.micro.show')" :options="options" />
    <div v-if="layers.length > 1" class="layers" role="group" :aria-label="heading">
      <span class="heading" aria-hidden="true">{{ heading }}</span>
      <button v-for="layer in layers" :key="layer.lane" type="button" class="layer" :aria-pressed="lanes[layer.lane]" :aria-label="layer.about" :title="layer.about" @click="toggle(layer.lane)">
        <i :style="{ '--dye': layer.swatch }" aria-hidden="true" />
        <span>{{ layer.name }}</span>
      </button>
    </div>
    <p class="count">{{ line }}</p>
    <p class="about" aria-live="polite">{{ drawing ? t('viewer.micro.drawing') : t(show === 'crystals' ? 'viewer.micro.crystalsAbout' : 'viewer.micro.cloudsAbout') }}</p>
  </section>
</template>

<style scoped>
.micro {
  display: grid;
  gap: var(--s2);
  width: 272px;
  max-width: 100%;
  padding: var(--s3);
  border-radius: var(--radius);
  background: var(--panel-raised);
}
/* The group is named for screen readers; on screen the two choices speak for themselves. */
.show :deep(legend) {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.layers {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1);
}
.heading {
  flex-basis: 100%;
  font-stretch: var(--condensed);
  font-weight: 500;
}
.layer {
  --h: var(--target);
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  min-height: var(--target);
  flex: 1 1 auto;
  justify-content: center;
  padding: 0 var(--s2);
  border: 1px solid color-mix(in srgb, var(--ink) 50%, transparent);
  border-radius: var(--radius);
  background: transparent;
  font-stretch: var(--condensed);
  font-weight: 500;
}
.layer i {
  --h: 16px;
  flex: none;
  width: 12px;
  height: 16px;
  border-radius: var(--radius-perf);
  background: var(--dye);
  box-shadow: inset 0 0 0 1px var(--ink);
}
.layer[aria-pressed='false'] {
  border-style: dashed;
}
.layer[aria-pressed='false'] i {
  background: transparent;
}
.layer[aria-pressed='false'] span {
  text-decoration: line-through;
}
.count {
  font-stretch: var(--condensed);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.about {
  font-size: var(--text-12);
}

/* One row under the thumb: the choice at the left, the layers as small keys with their names below the colour. */
.compact {
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas:
    'count count'
    'show layers';
  align-items: center;
  gap: var(--s1);
  width: auto;
  max-width: 440px;
  padding: var(--s1);
}
.compact .count {
  grid-area: count;
  padding: 0 var(--s1);
  font-size: var(--text-12);
}
.compact .show {
  grid-area: show;
}
.compact .show :deep(.segment span) {
  padding-inline: var(--s1);
}
.compact .layers {
  grid-area: layers;
  flex-wrap: nowrap;
}
.compact .layer {
  flex: none;
  flex-direction: column;
  gap: 2px;
  min-width: 44px;
  padding: var(--s1);
  font-size: var(--text-12);
  line-height: 1.1;
}
.compact .layer i {
  --h: 10px;
  width: 24px;
  height: 10px;
}
.compact .heading,
.compact .about {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
</style>
