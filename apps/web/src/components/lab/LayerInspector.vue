<script setup lang="ts">
/** Everything inside one layer: its crystals, the colours it sees and what it turns into. */
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmIssue } from '@bromsilber/engine/contracts'
import type { CrystalHabit, CrystalPopulation, Emulsion, FilmStock } from '@bromsilber/engine/types/film'
import type { Points } from '@bromsilber/engine/types/common'
import { vCommitted } from '@/components/ui/committed.ts'
import UiButton from '@/components/ui/UiButton.vue'
import UiIcon from '@/components/ui/UiIcon.vue'
import UiSegments from '@/components/ui/UiSegments.vue'
import UiSlider from '@/components/ui/UiSlider.vue'
import UiToggle from '@/components/ui/UiToggle.vue'
import GrainGraph from '@/components/graphs/GrainGraph.vue'
import SpectrumGraph from '@/components/graphs/SpectrumGraph.vue'
import { formatNumber, formatUm } from '@/i18n.ts'
import LogSlider from './LogSlider.vue'
import { MAX_LAYERS, MAX_POPULATIONS, population, RANGES, THICKNESS } from './film.ts'
import { dyeName, layerName } from './names.ts'
import { css, dyeById, DYES, matchDye, SENSITISATIONS, sensitisation, transmittedRgb, type Sensitisation } from './spectra.ts'

const props = defineProps<{ film: FilmStock; index: number; issues: FilmIssue[]; packed: boolean }>()
const emit = defineEmits<{
  /** `commit: false` while a control is being dragged. */
  change: [film: FilmStock, commit: boolean]
  thickness: [index: number, um: number, commit: boolean]
  'update:packed': [value: boolean]
  move: [from: number, to: number]
  add: [at: number]
  remove: [index: number]
}>()
const { t } = useI18n()

const layer = computed(() => props.film.emulsions[props.index])
const tab = ref<'crystals' | 'colour' | 'dye'>('crystals')

function patch(change: Partial<Emulsion>, commit = true) {
  emit('change', { ...props.film, emulsions: props.film.emulsions.map((e, i) => (i === props.index ? { ...e, ...change } : e)) }, commit)
}

/* ------------------------------------------------------------------ crystals */

const which = ref(0)
watch(() => [props.index, layer.value?.crystals.length], () => (which.value = Math.min(which.value, layer.value.crystals.length - 1)))
const crystal = computed(() => layer.value.crystals[which.value] ?? layer.value.crystals[0])

function set(change: Partial<CrystalPopulation>, commit = true) {
  patch({ crystals: layer.value.crystals.map((c, i) => (i === which.value ? { ...c, ...change } : c)) }, commit)
}
/** Both events of a slider: preview while it moves, one undo step at the end. */
const bind = <K extends keyof CrystalPopulation>(key: K, scale = 1) => ({
  onPreview: (v: number) => set({ [key]: +(v / scale).toPrecision(4) }, false),
  'onUpdate:modelValue': (v: number) => set({ [key]: +(v / scale).toPrecision(4) }),
})

const HABITS: CrystalHabit[] = ['cubic', 'octahedral', 'tabular', 'irregular']
function setHabit(habit: CrystalHabit) {
  const flat = habit === 'tabular' ? Math.max(6, crystal.value.aspectRatio) : habit === 'irregular' ? Math.min(2, Math.max(1.4, crystal.value.aspectRatio)) : 1
  set({ habit, aspectRatio: flat })
}

function addPopulation() {
  const smallest = layer.value.crystals.reduce((a, b) => (b.diameterUm < a.diameterUm ? b : a))
  const next = population('Extra', {
    diameter: +(smallest.diameterUm * 0.6).toPrecision(3),
    coverage: smallest.coveragePerUm2,
    density: +(smallest.densityPerCrystal * 0.36).toPrecision(3),
    spread: smallest.sizeSpread,
    habit: smallest.habit,
    aspect: smallest.aspectRatio,
    qe: smallest.quantumEfficiency,
    threshold: smallest.threshold,
  })
  patch({ crystals: [...layer.value.crystals, next] })
  which.value = layer.value.crystals.length
}
function removePopulation() {
  patch({ crystals: layer.value.crystals.filter((_, i) => i !== which.value) })
  which.value = 0
}

/* ------------------------------------------------------------------ colour it sees */

const preset = computed(() => SENSITISATIONS.find(s => JSON.stringify(s.log) === JSON.stringify(layer.value.sensitivity))?.id)
const see = (id: Sensitisation['id']) => patch({ sensitivity: sensitisation(id) })
const swatchOfLight = (id: Sensitisation['id']) => `lab-light-${id}`

/* ------------------------------------------------------------------ dye */

const dyeId = computed(() => matchDye(layer.value.image.density))
const silver = computed(() => layer.value.image.type === 'silver')
const families = [
  { id: 'invented', dyes: DYES.filter(d => d.family === 'invented') },
  { id: 'silver', dyes: DYES.filter(d => d.family === 'silver') },
] as const
/** Measured dyes come in threes, one set per film. */
const stocks = ['vision3', 'ektachrome', 'velvia', 'kodachrome', 'aerochrome'].map(id => ({ id, dyes: DYES.filter(d => d.id.startsWith(`${id}-`)) }))
function choose(id: string) {
  const dye = dyeById(id)
  const { cloudUm, couplerRatio } = layer.value.image
  const own: Emulsion['image'] = { type: dye.type, name: dye.name, density: dye.density.map((p): [number, number] => [p[0], p[1]]), cloudUm: dye.type === 'silver' ? 0 : cloudUm || 1.2 }
  patch({ image: dye.type === 'dye' && couplerRatio ? { ...own, couplerRatio } : own })
}
function scarcity(ratio: number, commit: boolean) {
  const { couplerRatio: _, ...image } = layer.value.image
  patch({ image: ratio > 0 ? { ...image, couplerRatio: ratio } : image }, commit)
}
const scarcityText = (v: number) => (v > 0 ? t('lab.dye.couplerValue', { n: formatNumber(v, 1) }) : t('lab.dye.couplerNone'))
const draw = (density: Points, commit: boolean) => patch({ image: { ...layer.value.image, name: 'Own dye', density } }, commit)
const chip = (density: Points) => css(transmittedRgb(density, 1.2))

const rename = (event: Event) => patch({ label: (event.target as HTMLInputElement).value.trim() || layer.value.label })
</script>

<template>
  <div class="inspector">
    <header class="head">
      <input class="title" type="text" v-committed="layerName(layer, t)" :aria-label="t('lab.layer.name')" maxlength="40" @change="rename" />
      <div class="actions">
        <UiButton kind="quiet" icon="chevron-up" :aria-label="t('lab.layer.up')" :title="t('lab.layer.up')" :disabled="index === 0" @click="emit('move', index, index - 1)" />
        <UiButton kind="quiet" icon="chevron-down" :aria-label="t('lab.layer.down')" :title="t('lab.layer.down')" :disabled="index === film.emulsions.length - 1" @click="emit('move', index, index + 1)" />
        <UiButton kind="quiet" icon="plus" :aria-label="t('lab.layer.add')" :title="t('lab.layer.add')" :disabled="film.emulsions.length >= MAX_LAYERS" @click="emit('add', index + 1)" />
        <UiButton kind="quiet" icon="trash" :aria-label="t('lab.layer.remove')" :title="t('lab.layer.remove')" :disabled="film.emulsions.length <= 1" @click="emit('remove', index)" />
      </div>
    </header>

    <ul v-if="issues.length" class="issues" role="list">
      <li v-for="(issue, i) in issues" :key="i" :class="issue.severity"><UiIcon name="warning" /><span>{{ issue.message }}</span></li>
    </ul>

    <UiSlider
      :label="t('lab.layer.thickness')"
      unit="µm"
      :min="THICKNESS.min"
      :max="THICKNESS.max"
      :step="0.1"
      :model-value="layer.thicknessUm"
      @preview="v => emit('thickness', index, v, false)"
      @update:model-value="v => emit('thickness', index, v, true)"
    />
    <UiToggle :label="t('lab.layer.packed')" :help="t('lab.layer.packedHelp')" :model-value="packed" @update:model-value="v => emit('update:packed', v)" />

    <UiSegments
      v-model="tab"
      class="tabs"
      :label="t('lab.layer.part')"
      :options="[
        { value: 'crystals', label: t('lab.layer.crystals') },
        { value: 'colour', label: t('lab.layer.sees') },
        { value: 'dye', label: t('lab.layer.makes') },
      ]"
    />

    <!-- crystals -->
    <section v-if="tab === 'crystals'" class="part" :aria-label="t('lab.layer.crystals')">
      <div class="populations" role="group" :aria-label="t('lab.crystal.sizes')">
        <button v-for="(c, i) in layer.crystals" :key="i" type="button" class="pop" :aria-pressed="which === i" :aria-label="t('lab.crystal.sizeNumber', { n: i + 1, um: formatUm(c.diameterUm) })" @click="which = i">
          <span class="dot" :style="{ '--d': `${Math.min(30, 6 + c.diameterUm * 16)}px` }" :class="c.habit" />
          <span>{{ formatUm(c.diameterUm) }}</span>
        </button>
        <button v-if="layer.crystals.length < MAX_POPULATIONS" type="button" class="pop add" :aria-label="t('lab.crystal.add')" :title="t('lab.crystal.add')" @click="addPopulation">
          <UiIcon name="plus" />
        </button>
      </div>

      <LogSlider :label="t('lab.crystal.size')" unit="µm" :min="0.05" :max="5" :model-value="crystal.diameterUm" v-bind="bind('diameterUm')" />
      <LogSlider :label="t('lab.crystal.coverage')" unit="/µm²" :min="0.02" :max="200" :model-value="crystal.coveragePerUm2" v-bind="bind('coveragePerUm2')" />
      <UiSlider :label="t('lab.crystal.spread')" :help="t('lab.crystal.spreadHelp')" :min="0.05" :max="0.7" :step="0.01" :model-value="crystal.sizeSpread" v-bind="bind('sizeSpread')" />
      <UiSegments :label="t('lab.crystal.shape')" :model-value="crystal.habit" :options="HABITS.map(h => ({ value: h, label: t(`lab.habit.${h}`) }))" @update:model-value="setHabit" />
      <UiSlider
        v-if="crystal.habit === 'tabular' || crystal.habit === 'irregular'"
        :label="t('lab.crystal.aspect')"
        :help="t('lab.crystal.aspectHelp')"
        :min="RANGES.aspect.min"
        :max="RANGES.aspect.max"
        :step="0.5"
        :model-value="crystal.aspectRatio"
        v-bind="bind('aspectRatio')"
      />
      <UiSlider
        :label="t('lab.crystal.efficiency')"
        :help="t('lab.crystal.efficiencyHelp')"
        unit="%"
        :min="RANGES.efficiencyPercent.min"
        :max="RANGES.efficiencyPercent.max"
        :step="0.1"
        :model-value="+(crystal.quantumEfficiency * 100).toFixed(1)"
        v-bind="bind('quantumEfficiency', 100)"
      />
      <UiSlider :label="t('lab.crystal.threshold')" :help="t('lab.crystal.thresholdHelp')" :min="1" :max="8" :step="0.1" :model-value="crystal.threshold" v-bind="bind('threshold')" />

      <details class="more">
        <summary>{{ t('lab.more') }}</summary>
        <LogSlider :label="t('lab.crystal.density')" unit="µm²" :min="0.001" :max="20" :model-value="crystal.densityPerCrystal" v-bind="bind('densityPerCrystal')" />
        <LogSlider :label="t('lab.crystal.lifetime')" unit="s" :min="0.001" :max="1000" :model-value="crystal.stateLifetimeS" v-bind="bind('stateLifetimeS')" />
        <p class="hint">{{ t('lab.crystal.lifetimeHelp') }}</p>
        <UiButton v-if="layer.crystals.length > 1" kind="plain" icon="trash" @click="removePopulation">{{ t('lab.crystal.remove') }}</UiButton>
      </details>

      <GrainGraph :populations="layer.crystals" :label="t('lab.crystal.graph')" />
    </section>

    <!-- colour it sees -->
    <section v-else-if="tab === 'colour'" class="part" :aria-label="t('lab.layer.sees')">
      <div class="chips" role="group" :aria-label="t('lab.sense.presets')">
        <button v-for="s in SENSITISATIONS" :key="s.id" type="button" class="chip" :aria-pressed="preset === s.id" @click="see(s.id)">
          <i :class="swatchOfLight(s.id)" aria-hidden="true" />{{ t(`lab.sense.${s.id}`) }}
        </button>
      </div>
      <SpectrumGraph
        unit="log"
        edit="shape"
        :model-value="layer.sensitivity"
        :edit-label="layerName(layer, t)"
        :label="t('lab.sense.graph')"
        @preview="p => patch({ sensitivity: p }, false)"
        @commit="p => patch({ sensitivity: p })"
      />
      <p class="hint">{{ t('lab.sense.help') }}</p>
      <details class="more">
        <summary>{{ t('lab.sense.scatter') }}</summary>
        <UiSlider
          :label="t('lab.sense.core')" unit="µm" :min="0" :max="20" :step="0.1" :model-value="layer.scatter.coreUm"
          @preview="v => patch({ scatter: { ...layer.scatter, coreUm: v } }, false)" @update:model-value="v => patch({ scatter: { ...layer.scatter, coreUm: v } })"
        />
        <UiSlider
          :label="t('lab.sense.wide')" unit="µm" :min="0" :max="60" :step="0.5" :model-value="layer.scatter.wideUm"
          @preview="v => patch({ scatter: { ...layer.scatter, wideUm: v } }, false)" @update:model-value="v => patch({ scatter: { ...layer.scatter, wideUm: v } })"
        />
        <UiSlider
          :label="t('lab.sense.wideShare')" unit="%" :min="0" :max="100" :step="1" :model-value="Math.round(layer.scatter.wideWeight * 100)"
          @preview="v => patch({ scatter: { ...layer.scatter, wideWeight: v / 100 } }, false)" @update:model-value="v => patch({ scatter: { ...layer.scatter, wideWeight: v / 100 } })"
        />
      </details>
    </section>

    <!-- dye or silver -->
    <section v-else class="part" :aria-label="t('lab.layer.makes')">
      <!-- how the dye sits around the crystals comes first: it is what one changes most, the colour is below -->
      <template v-if="!silver">
        <UiSlider
          :label="t('lab.dye.coupler')"
          :min="0"
          :max="6"
          :step="0.5"
          :default="0"
          :format="scarcityText"
          :model-value="layer.image.couplerRatio ?? 0"
          @preview="v => scarcity(v, false)"
          @update:model-value="v => scarcity(v, true)"
        />
        <p class="hint">{{ t('lab.dye.couplerHelp') }}</p>
        <UiSlider
          :label="t('lab.dye.cloud')"
          unit="µm"
          :min="0"
          :max="8"
          :step="0.1"
          :format="v => formatNumber(v, 1)"
          :model-value="layer.image.cloudUm"
          @preview="v => patch({ image: { ...layer.image, cloudUm: v } }, false)"
          @update:model-value="v => patch({ image: { ...layer.image, cloudUm: v } })"
        />
        <p class="hint">{{ t('lab.dye.cloudHelp') }}</p>
      </template>
      <div v-for="family in families" :key="family.id" class="family">
        <h4>{{ t(`lab.dye.family.${family.id}`) }}</h4>
        <div class="swatches" role="group" :aria-label="t(`lab.dye.family.${family.id}`)">
          <button
            v-for="d in family.dyes"
            :key="d.id"
            type="button"
            class="swatch"
            :aria-pressed="dyeId === d.id"
            :aria-label="dyeName(d.id, t)"
            :title="dyeName(d.id, t)"
            :style="{ '--dye': chip(d.density) }"
            @click="choose(d.id)"
          />
        </div>
      </div>
      <div class="family">
        <h4>{{ t('lab.dye.family.measured') }}</h4>
        <div v-for="stock in stocks" :key="stock.id" class="stock" role="group" :aria-label="t(`lab.stock.${stock.id}`)">
          <span>{{ t(`lab.stock.${stock.id}`) }}</span>
          <button
            v-for="d in stock.dyes"
            :key="d.id"
            type="button"
            class="swatch"
            :aria-pressed="dyeId === d.id"
            :aria-label="dyeName(d.id, t)"
            :title="dyeName(d.id, t)"
            :style="{ '--dye': chip(d.density) }"
            @click="choose(d.id)"
          />
        </div>
      </div>
      <p class="current">{{ dyeId ? dyeName(dyeId, t) : t('lab.dye.own') }}</p>
      <SpectrumGraph
        unit="density"
        edit="points"
        :model-value="layer.image.density"
        :edit-label="t('lab.dye.curve')"
        :label="t('lab.dye.draw')"
        :y-domain="[0, 1.2]"
        @preview="p => draw(p, false)"
        @commit="p => draw(p, true)"
      />
      <p class="hint">{{ t('lab.dye.drawHelp') }}</p>
    </section>
  </div>
</template>

<style scoped src="./inspector.css"></style>
<style scoped>
.title {
  min-width: 0;
  width: 100%;
  min-height: var(--target);
  padding: 0 var(--s2);
  margin-left: calc(var(--s2) * -1);
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  font-size: var(--text-20);
  font-weight: 700;
  text-overflow: ellipsis;
}
.title:hover,
.title:focus {
  background: var(--panel-raised);
}
.actions {
  display: flex;
  flex: none;
}
.head {
  flex-direction: column;
  align-items: stretch;
  gap: 0;
}
.actions {
  margin-left: calc(var(--s2) * -1);
}
.populations {
  display: flex;
  gap: 2px;
}
.pop {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  gap: var(--s1);
  flex: 1;
  min-width: 0;
  min-height: 64px;
  padding: var(--s2) var(--s1);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
  font-stretch: var(--condensed);
  font-variant-numeric: tabular-nums;
}
.pop[aria-pressed='true'] {
  background: var(--ink);
  color: var(--ink-inverse);
  font-weight: 700;
}
.pop.add {
  flex: 0 0 var(--target);
  justify-content: center;
  background: transparent;
  outline: 1px dashed var(--ink);
  outline-offset: -1px;
}
.dot {
  width: var(--d);
  height: var(--d);
  background: currentColor;
}
.dot.octahedral {
  clip-path: polygon(50% 0, 100% 27%, 100% 73%, 50% 100%, 0 73%, 0 27%);
}
.dot.tabular {
  height: calc(var(--d) / 4);
  border-radius: 40%;
}
.dot.irregular {
  clip-path: polygon(30% 4%, 78% 0, 100% 42%, 84% 96%, 36% 100%, 0 66%, 6% 22%);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1);
}
.chip {
  display: flex;
  align-items: center;
  gap: var(--s1);
  min-height: var(--target);
  padding: 0 var(--s2);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
  font-stretch: var(--condensed);
}
.chip[aria-pressed='true'] {
  background: var(--ink);
  color: var(--ink-inverse);
  font-weight: 700;
}
.chip i {
  width: 10px;
  height: 10px;
  outline: 1px solid currentColor;
}
/* The colour of the light each sensitisation catches: a property of light, not of the interface. */
.lab-light-blue { background: rgb(40 80 255); }
.lab-light-green { background: rgb(40 210 60); }
.lab-light-red { background: rgb(235 40 30); }
.lab-light-panchromatic { background: rgb(255 255 255); }
.lab-light-orthochromatic { background: rgb(60 220 220); }
.lab-light-deep-red { background: rgb(120 0 0); }
.lab-light-ultraviolet { background: rgb(90 20 140); }
.lab-light-cyan { background: rgb(0 200 230); }
.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1);
}
.swatch {
  width: var(--target);
  height: var(--target);
  border: 3px solid var(--panel);
  border-radius: var(--radius-perf);
  background: var(--dye);
}
.swatch[aria-pressed='true'] {
  border-color: var(--ink);
  outline: 2px solid var(--paper);
  outline-offset: -5px;
}
.stock {
  display: flex;
  align-items: center;
  gap: var(--s1);
}
.stock span {
  flex: 1;
  font-stretch: var(--condensed);
}
h4 {
  margin-bottom: var(--s1);
  font-stretch: var(--condensed);
  font-weight: 500;
}
.current {
  font-weight: 700;
}
</style>
