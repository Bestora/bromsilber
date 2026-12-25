<script setup lang="ts">
/**
 * One tap for the common cases: the SELPHY from an Android phone, and finding the own Xiaomi by its paper.
 * It only sets what the controls below show, so everything stays adjustable.
 */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { UiButton } from '../ui/index.ts'
import PaperSketch from './PaperSketch.vue'
import { familyOf, modelNumber, quickSetup, SELPHY, shortName, XIAOMI, type Family } from './quick.ts'
import { canShare } from './platform.ts'
import { usePrintSource } from './source.ts'
import { outputRequest, page, setup } from './station.ts'

const { t } = useI18n()
const source = usePrintSource()
const sharing = canShare()

const current = computed(() => familyOf(setup.printerId))
const open = ref<Family>()

const families: { id: Family; sheet: { widthMm: number; heightMm: number } }[] = [
  { id: 'selphy', sheet: SELPHY.sheets[0]! },
  { id: 'pocket', sheet: XIAOMI.find((m) => m.family === 'pocket')!.sheets[0]! },
  { id: 'six', sheet: XIAOMI.find((m) => m.family === 'six')!.sheets[0]! },
]
const models = computed(() => XIAOMI.filter((m) => m.family === open.value))

function apply(printerId: string) {
  page.value = 0
  Object.assign(setup, quickSetup(setup, printerId))
}

function choose(family: Family) {
  open.value = open.value === family ? undefined : family
  // There is only one SELPHY: tapping it is the whole choice. A Xiaomi still has to be picked out.
  if (open.value === 'selphy') apply(SELPHY.id)
}

function output(action: 'print' | 'share') {
  apply(SELPHY.id)
  outputRequest.value = { action }
}
</script>

<template>
  <div class="quick">
    <p id="quick-title" class="title">{{ t('paper-station.quick.title') }}</p>
    <div class="families" role="group" aria-labelledby="quick-title">
      <button
        v-for="family in families" :key="family.id" type="button" class="family"
        :class="{ current: current === family.id }" :aria-expanded="open === family.id" :aria-current="current === family.id || undefined"
        @click="choose(family.id)"
      >
        <span class="drawing"><PaperSketch :sheets="[family.sheet]" /></span>
        <span class="name">{{ t(`paper-station.quick.family.${family.id}.name`) }}</span>
        <span class="size">{{ t(`paper-station.quick.family.${family.id}.size`) }}</span>
      </button>
    </div>

    <div v-if="open === 'selphy'" class="more">
      <p>{{ t('paper-station.quick.selphy.set') }}</p>
      <UiButton kind="primary" icon="printer" :disabled="!source.photo.value" @click="output('print')">{{ t('paper-station.quick.selphy.print') }}</UiButton>
      <UiButton v-if="sharing" icon="share" :disabled="!source.photo.value" @click="output('share')">{{ t('paper-station.quick.selphy.share') }}</UiButton>
      <p class="hint">{{ t('paper-station.quick.selphy.once') }}<template v-if="sharing"> {{ t('paper-station.quick.selphy.app') }}</template></p>
    </div>

    <div v-else-if="open" class="more">
      <p>{{ t(`paper-station.quick.${open}`) }}</p>
      <button
        v-for="model in models" :key="model.id" type="button" class="model"
        :aria-pressed="setup.printerId === model.id" @click="apply(model.id)"
      >
        <span class="drawing"><PaperSketch :sheets="model.sheets" :ribbon="model.ribbon" :scale="open === 'pocket' ? 0.6 : 0.36" /></span>
        <span class="words">
          <span class="name">{{ shortName(model.id) }}</span>
          <span>{{ t(`paper-station.quick.model.${model.id}`) }}</span>
          <span v-if="modelNumber(model.id)" class="number">{{ t('paper-station.quick.number', { number: modelNumber(model.id) }) }}</span>
        </span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.quick {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.title {
  font-stretch: var(--condensed);
  font-weight: 500;
}
.families {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2px;
}
.family,
.model {
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  color: var(--ink);
  cursor: pointer;
}
.family {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--s1);
  padding: var(--s2) var(--s1);
  text-align: center;
  line-height: 1.2;
}
.family .drawing {
  display: flex;
  align-items: flex-end;
  height: 56px;
}
.family[aria-expanded='true'] {
  background: var(--panel-raised);
}
/* The family of the printer that is set carries its name in ink, like a chosen segment. */
.family.current .name {
  padding-inline: var(--s1);
  border-radius: var(--radius);
  background: var(--ink);
  color: var(--ink-inverse);
}
.name {
  text-wrap: balance;
  font-weight: 700;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.size {
  font-size: var(--text-12);
  font-stretch: var(--condensed);
}
.more {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s3);
  background: var(--panel-raised);
}
/* A plain button would be grey on grey inside the raised box. */
.more :deep(.button.plain) {
  box-shadow: inset 0 0 0 1px var(--ink);
}
.model {
  display: flex;
  align-items: center;
  gap: var(--s3);
  min-height: var(--target);
  padding: var(--s2);
  text-align: left;
  box-shadow: inset 0 0 0 1px var(--groove);
}
.model .drawing {
  display: flex;
  justify-content: center;
  align-items: flex-end;
  flex: 0 0 80px;
}
.model[aria-pressed='true'] {
  box-shadow: inset 0 0 0 2px var(--ink);
}
.words {
  display: flex;
  flex-direction: column;
  min-width: 0;
  font-size: var(--text-12);
  line-height: 1.35;
}
.words .name {
  font-size: var(--text-14);
}
.number {
  font-stretch: var(--condensed);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.hint {
  font-size: var(--text-12);
}
@media (hover: hover) {
  .family:hover,
  .model:hover {
    background: color-mix(in srgb, var(--ink) 10%, transparent);
  }
}
</style>
