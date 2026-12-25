<script setup lang="ts">
/** The papers on the shelf, each shown by a grey wedge computed from its own curves, dyes and base. */
import { computed, onMounted, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PaperStock } from '@bromsilber/engine/types/paper'
import { useDataText } from '../../data-text.ts'
import { i18n } from '../../i18n.ts'
import UiButton from '../ui/UiButton.vue'
import { paperWedge } from './wedge.ts'

const props = defineProps<{ papers: PaperStock[]; modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [id: string] }>()
const { t } = useI18n()
const name = useId()
const { describe } = useDataText()

/** More than a handful of papers would push the exposure off the screen: they stand in one row until asked for. */
const all = ref(false)
const row = ref<HTMLElement>()
/** Brings the chosen paper into sight without moving anything but the row. */
function reveal() {
  const card = row.value?.querySelector<HTMLElement>('input:checked')?.closest('label')
  if (card && row.value) row.value.scrollLeft = card.offsetLeft - (row.value.clientWidth - card.offsetWidth) / 2
}
onMounted(reveal)
watch(() => [props.modelValue, props.papers.length, all.value], reveal, { flush: 'post' })

const cards = computed(() => props.papers.map(paper => ({ paper, wedge: paperWedge(paper) })))
const chosen = computed(() => cards.value.find(card => card.paper.id === props.modelValue))
const oneDecimal = (value: number) => new Intl.NumberFormat(i18n.global.locale.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)
</script>

<template>
  <fieldset class="papers">
    <legend class="visually-hidden">{{ t('print-station.paper.title') }}</legend>
    <div ref="row" class="shelf" :class="{ row: !all && cards.length > 4 }">
      <label v-for="{ paper, wedge } in cards" :key="paper.id" class="card">
        <input class="visually-hidden" type="radio" :name="name" :value="paper.id" :checked="paper.id === modelValue" @change="emit('update:modelValue', paper.id)" />
        <span class="frame">
          <span class="sheet" :style="{ background: wedge.steps[0] }">
            <span class="wedge" aria-hidden="true"><i v-for="(step, i) in wedge.steps.slice(1)" :key="i" :style="{ background: step }" /></span>
          </span>
        </span>
        <span class="name">{{ paper.name }}</span>
        <span class="surface">{{ t(`print-station.paper.surface.${paper.surface}`) }}</span>
      </label>
    </div>
    <UiButton v-if="cards.length > 4" kind="quiet" class="more" :icon="all ? 'chevron-up' : 'chevron-down'" :aria-expanded="all" @click="all = !all">
      {{ all ? t('print-station.paper.fewer') : t('print-station.paper.all', { count: cards.length }) }}
    </UiButton>
    <p v-if="chosen" class="about">
      <span class="black">{{ t('print-station.paper.black', { density: oneDecimal(chosen.wedge.blackDensity) }) }}</span>
      <span>{{ describe('papers', chosen.paper) }}</span>
    </p>
    <p v-if="!cards.length" class="about">{{ t('print-station.paper.none') }}</p>
  </fieldset>
</template>

<style scoped>
.papers {
  min-width: 0;
  padding: 0;
  border: 0;
}
.shelf {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(136px, 1fr));
  gap: var(--s3) var(--s2);
}
.row {
  position: relative;
  grid-template-columns: none;
  grid-auto-columns: 128px;
  grid-auto-flow: column;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scroll-snap-type: x proximity;
  padding-bottom: var(--s2);
}
.row .card {
  scroll-snap-align: center;
}
/* its words begin where everything else does */
.more {
  margin-top: var(--s1);
  margin-left: calc(var(--s4) * -1);
}
.card {
  /* keeps the hidden radio inside its card, so that focusing it scrolls to the right place */
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  cursor: pointer;
}
/* Frame selection has the shape of a film perforation. */
.frame {
  --h: 32px;
  display: block;
  margin-bottom: var(--s1);
  padding: 3px;
  border: 2px solid transparent;
  border-radius: var(--radius-perf);
}
.card:hover .frame {
  border-color: var(--groove);
}
.card input:checked + .frame {
  border-color: var(--ink);
}
.card input:focus-visible + .frame {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--focus-ring);
}
.sheet {
  display: block;
  padding: 6px 6px 12px;
}
.wedge {
  display: flex;
  height: 32px;
}
.wedge i {
  flex: 1;
}
.name {
  padding-inline: 5px;
  font-stretch: var(--condensed);
  font-weight: 700;
  line-height: 1.2;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.surface {
  padding-inline: 5px;
  color: var(--ink-soft);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
}
/* By the safelight white paper is red, and a row of white cards would light up the room. */
:global([data-theme='safelight'] .papers .sheet) {
  position: relative;
  isolation: isolate;
}
:global([data-theme='safelight'] .papers .sheet::after) {
  content: '';
  position: absolute;
  inset: 0;
  background: var(--paper);
  mix-blend-mode: multiply;
}
.black {
  display: block;
  color: var(--ink);
}
.about {
  margin-top: var(--s2);
  color: var(--ink-soft);
  font-size: var(--text-12);
}
</style>
