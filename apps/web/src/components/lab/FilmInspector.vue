<script setup lang="ts">
/** Everything that belongs to the film as a whole. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmIssue } from '@bromsilber/engine/contracts'
import type { FilmBase, FilmStock, Halation } from '@bromsilber/engine/types/film'
import type { Vec4 } from '@bromsilber/engine/types/common'
import { vCommitted } from '@/components/ui/committed.ts'
import UiButton from '@/components/ui/UiButton.vue'
import UiField from '@/components/ui/UiField.vue'
import UiIcon from '@/components/ui/UiIcon.vue'
import UiSegments from '@/components/ui/UiSegments.vue'
import UiSelect from '@/components/ui/UiSelect.vue'
import UiSlider from '@/components/ui/UiSlider.vue'
import SpectrumGraph from '@/components/graphs/SpectrumGraph.vue'
import HaloPreview from './HaloPreview.vue'
import InteractionMatrix from './InteractionMatrix.vue'
import { formatNumber } from '@/i18n.ts'
import LogSlider from './LogSlider.vue'
import { interimage, isSilver, PROCESSES, RANGES, tidy, withAntihalation, withProcess, type AntihalationLayer } from './film.ts'
import { layerName } from './names.ts'
import { boxSpeed } from './numbers.ts'
import { pushReach } from './push.ts'
import { BASES, baseTint, css, transmittedRgb, type BaseTint } from './spectra.ts'

export type FilmTab = 'film' | 'halo' | 'chemistry' | 'box'

const props = defineProps<{ film: FilmStock; issues: FilmIssue[]; measuredIso?: number; tab: FilmTab }>()
const emit = defineEmits<{ change: [film: FilmStock, commit: boolean]; 'update:tab': [tab: FilmTab] }>()
const { t } = useI18n()

const patch = (change: Partial<FilmStock>, commit = true) => emit('change', { ...props.film, ...change }, commit)
const tab = computed({ get: () => props.tab, set: v => emit('update:tab', v) })

/* ------------------------------------------------------------------ film */

const name = (event: Event) => patch({ name: (event.target as HTMLInputElement).value.trim() || props.film.name })
const description = (event: Event) => patch({ description: (event.target as HTMLTextAreaElement).value.trim() || undefined })
const suggested = computed(() => (props.measuredIso ? boxSpeed(props.measuredIso) : undefined))
const balance = computed(() => (props.film.balanceKelvin === 5500 ? 'day' : props.film.balanceKelvin === 3200 ? 'tungsten' : 'own'))
const TINTS = Object.keys(BASES) as BaseTint[]
const tint = computed(() => baseTint(props.film.base.dmin))
const base = (change: Partial<FilmBase>, commit = true) => patch({ base: { ...props.film.base, ...change } }, commit)
const MATERIALS: FilmBase['material'][] = ['acetate', 'pet', 'glass', 'paper']
const material = computed({ get: () => props.film.base.material, set: m => base({ material: m }) })

/* ------------------------------------------------------------------ halation */

const KINDS: AntihalationLayer[] = ['remjet', 'undercoat', 'dyed-base', 'none']
const antihalation = computed({
  get: () => props.film.halation.layer,
  set: (kind: Halation['layer']) => emit('change', withAntihalation(props.film, kind), true),
})
const transmittance = (v: number, commit: boolean) => emit('change', withAntihalation(props.film, props.film.halation.layer, v / 100), commit)
function gain(lane: number, v: number, commit: boolean) {
  const next = props.film.halation.gain.map((g, i) => (i === lane ? tidy(v / 100, 3) : g)) as Vec4
  patch({ halation: { ...props.film.halation, gain: next } }, commit)
}

/* ------------------------------------------------------------------ chemistry */

const process = computed({ get: () => props.film.process.id, set: id => emit('change', withProcess(props.film, id), true) })
const processOptions = computed(() => {
  const known = PROCESSES.map(p => ({ value: p.id, label: t(`lab.process.${p.id.replace(' ', '-')}`) }))
  return known.some(o => o.value === props.film.process.id) ? known : [...known, { value: props.film.process.id, label: props.film.process.id }]
})
const chemistry = (change: Partial<FilmStock['process']>, commit = true) => patch({ process: { ...props.film.process, ...change } }, commit)
const all = (v: number): Vec4 => [v, v, v, v]
const inter = (change: Partial<FilmStock['interimage']>, commit = true) => patch({ interimage: { ...props.film.interimage, ...change } }, commit)
const chemistryBind = (key: 'celsius' | 'q10' | 'thresholdGain' | 'exhaustion') => ({
  onPreview: (v: number) => chemistry({ [key]: v }, false),
  'onUpdate:modelValue': (v: number) => chemistry({ [key]: v }),
})

const usualDevelopment = computed(() => (isSilver(props.film) ? 'granular' : 'partial'))
const development = computed({
  get: () => props.film.process.development ?? usualDevelopment.value,
  set: kind => chemistry({ development: kind === usualDevelopment.value ? undefined : kind }),
})
/** Longest wait the engine accepts, in minutes: 80 % of the development time. */
const longestWait = computed(() => Math.floor(props.film.process.minutes * 8) / 10)
/** Lower time than the wait allows takes the wait down with it, so the film stays possible. */
function minutes(v: number, commit: boolean) {
  const wait = props.film.process.inductionMinutes
  chemistry(wait === undefined ? { minutes: v } : { minutes: v, inductionMinutes: Math.min(wait, Math.floor(v * 8) / 10) }, commit)
}
const reach = computed(() => (props.film.process.inductionMinutes ? pushReach(props.film) : undefined))
const usualReach = computed(() => pushReach({ ...props.film, process: { ...props.film.process, inductionMinutes: 0 } }))

/* ------------------------------------------------------------------ box */

const colours = computed(() => props.film.packaging?.colors ?? ['#b4b4b4', '#000000'])
const packaging = (change: Partial<NonNullable<FilmStock['packaging']>>, commit = true) =>
  patch({ packaging: { colors: colours.value, edgeText: props.film.packaging?.edgeText, ...change } }, commit)
const colour = (i: number, event: Event, commit: boolean) => packaging({ colors: colours.value.map((c, k) => (k === i ? (event.target as HTMLInputElement).value : c)) }, commit)
const edge = (event: Event) => packaging({ edgeText: (event.target as HTMLInputElement).value.trim() || undefined })
const maker = (event: Event) => patch({ maker: (event.target as HTMLInputElement).value.trim() || undefined })
</script>

<template>
  <div class="inspector">
    <header class="head">
      <h2>{{ t('lab.film.title') }}</h2>
    </header>

    <ul v-if="issues.length" class="issues" role="list">
      <li v-for="(issue, i) in issues" :key="i" :class="issue.severity"><UiIcon name="warning" /><span>{{ issue.message }}</span></li>
    </ul>

    <UiSegments
      v-model="tab"
      :label="t('lab.film.part')"
      :options="[
        { value: 'film', label: t('lab.film.tabFilm') },
        { value: 'halo', label: t('lab.film.tabHalo') },
        { value: 'chemistry', label: t('lab.film.tabChemistry') },
        { value: 'box', label: t('lab.film.tabBox') },
      ]"
    />

    <section v-if="tab === 'film'" class="part" :aria-label="t('lab.film.tabFilm')">
      <UiField v-slot="field" :label="t('lab.film.name')">
        <input v-bind="field" class="input" type="text" maxlength="40" v-committed="film.name" @change="name" />
      </UiField>
      <LogSlider
        :label="t('lab.film.iso')"
        unit="ISO"
        :min="6"
        :max="12800"
        :digits="0"
        :model-value="film.iso"
        @preview="v => patch({ iso: boxSpeed(v) }, false)"
        @update:model-value="v => patch({ iso: boxSpeed(v) })"
      />
      <p class="hint">{{ t('lab.film.isoHelp') }}</p>
      <UiButton v-if="suggested && suggested !== film.iso" kind="plain" icon="check" @click="patch({ iso: suggested })">
        {{ t('lab.film.useMeasured', { iso: suggested }) }}
      </UiButton>

      <UiSegments
        :label="t('lab.film.balance')"
        :model-value="balance"
        :options="[{ value: 'day', label: t('lab.film.daylight') }, { value: 'tungsten', label: t('lab.film.tungsten') }]"
        @update:model-value="v => patch({ balanceKelvin: v === 'tungsten' ? 3200 : 5500 })"
      />
      <UiSlider
        :label="t('lab.film.kelvin')" unit="K" :min="2000" :max="10000" :step="100" :model-value="film.balanceKelvin"
        @preview="v => patch({ balanceKelvin: v }, false)" @update:model-value="v => patch({ balanceKelvin: v })"
      />

      <div>
        <h4 id="lab-base-colour">{{ t('lab.base.colour') }}</h4>
        <div class="bases" role="group" aria-labelledby="lab-base-colour">
          <button v-for="id in TINTS" :key="id" type="button" class="base" :aria-pressed="tint === id" @click="base({ dmin: BASES[id].map(p => [...p]) })">
            <i :style="{ background: css(transmittedRgb(BASES[id])) }" aria-hidden="true" />{{ t(`lab.base.${id}`) }}
          </button>
        </div>
      </div>
      <details class="more">
        <summary>{{ t('lab.base.more') }}</summary>
        <SpectrumGraph
          unit="density"
          edit="points"
          :model-value="film.base.dmin"
          :edit-label="t('lab.base.curve')"
          :label="t('lab.base.curve')"
          @preview="p => base({ dmin: p }, false)"
          @commit="p => base({ dmin: p })"
        />
        <UiSelect v-model="material" :label="t('lab.base.material')" :options="MATERIALS.map(m => ({ value: m, label: t(`lab.material.${m}`) }))" />
        <LogSlider
          :label="t('lab.base.thickness')" unit="µm" :min="25" :max="1200" :digits="0" :model-value="film.base.thicknessUm"
          @preview="v => base({ thicknessUm: v }, false)" @update:model-value="v => base({ thicknessUm: v })"
        />
        <UiField v-slot="field" :label="t('lab.film.description')">
          <textarea v-bind="field" class="input" rows="3" maxlength="240" v-committed="film.description" @change="description" />
        </UiField>
      </details>
    </section>

    <section v-else-if="tab === 'halo'" class="part" :aria-label="t('lab.film.tabHalo')">
      <UiSegments v-model="antihalation" :label="t('lab.halo.layer')" :options="KINDS.map(k => ({ value: k, label: t(`lab.halo.kind.${k}`) }))" />
      <HaloPreview :film="film" />
      <UiSlider
        :label="t('lab.halo.passes')" :help="t('lab.halo.passesHelp')" unit="%" :min="0" :max="100" :step="1" :model-value="Math.round(film.halation.transmittance * 100)"
        @preview="v => transmittance(v, false)" @update:model-value="v => transmittance(v, true)"
      />
      <details class="more">
        <summary>{{ t('lab.halo.gains') }}</summary>
        <UiSlider
          v-for="e in film.emulsions" :key="e.id" :label="layerName(e, t)" unit="%" :min="0" :max="100" :step="0.1" :model-value="+(film.halation.gain[e.lane] * 100).toFixed(1)"
          @preview="v => gain(e.lane, v, false)" @update:model-value="v => gain(e.lane, v, true)"
        />
      </details>
    </section>

    <section v-else-if="tab === 'chemistry'" class="part" :aria-label="t('lab.film.tabChemistry')">
      <UiSelect v-model="process" :label="t('lab.process.title')" :options="processOptions" />
      <template v-if="film.emulsions.length > 1">
        <h3>{{ t('lab.matrix.title') }}</h3>
        <p class="hint">{{ t('lab.matrix.help') }}</p>
        <div class="presets">
          <UiButton kind="plain" @click="inter({ inhibition: interimage(0, 0) })">{{ t('lab.matrix.none') }}</UiButton>
          <UiButton kind="plain" @click="inter({ inhibition: interimage(0.3) })">{{ t('lab.matrix.normal') }}</UiButton>
          <UiButton kind="plain" @click="inter({ inhibition: interimage(1.1) })">{{ t('lab.matrix.strong') }}</UiButton>
        </div>
        <InteractionMatrix :film="film" @change="(f, c) => emit('change', f, c)" />
      </template>
      <UiSlider
        :label="t('lab.process.diffusion')" :help="t('lab.process.diffusionHelp')" unit="µm" :min="RANGES.diffusionUm.min" :max="RANGES.diffusionUm.max" :step="1" :model-value="film.interimage.diffusionUm"
        @preview="v => inter({ diffusionUm: v }, false)" @update:model-value="v => inter({ diffusionUm: v })"
      />
      <UiSlider
        :label="t('lab.process.fog')" :help="t('lab.process.fogHelp')" unit="%" :min="0" :max="30" :step="0.5" :model-value="+(film.process.fog[0] * 100).toFixed(1)"
        @preview="v => chemistry({ fog: all(v / 100) }, false)" @update:model-value="v => chemistry({ fog: all(v / 100) })"
      />
      <details class="more">
        <summary>{{ t('lab.process.more') }}</summary>
        <UiSegments
          v-model="development"
          :label="t('lab.process.development')"
          :options="[{ value: 'partial', label: t('lab.process.partial') }, { value: 'granular', label: t('lab.process.granular') }]"
        />
        <p class="hint">{{ t(`lab.process.${development}Help`) }}</p>
        <UiSlider
          :label="t('lab.process.induction')" unit="min" :min="0" :max="longestWait" :step="0.1" :default="0" :model-value="film.process.inductionMinutes ?? 0"
          @preview="v => chemistry({ inductionMinutes: v || undefined }, false)" @update:model-value="v => chemistry({ inductionMinutes: v || undefined })"
        />
        <p class="hint">
          {{ t('lab.process.inductionHelp') }}
          <strong v-if="reach">{{ t('lab.process.pushReach', { with: formatNumber(reach, 2), without: formatNumber(usualReach, 2) }) }}</strong>
        </p>
        <UiSlider
          :label="t('lab.process.exposureGain')" :min="0" :max="3" :step="0.1" :default="0" :model-value="film.process.exposureGain ?? 0"
          @preview="v => chemistry({ exposureGain: v || undefined }, false)" @update:model-value="v => chemistry({ exposureGain: v || undefined })"
        />
        <p class="hint">{{ t('lab.process.exposureGainHelp') }}</p>
        <UiSlider
          :label="t('lab.process.completion')" :help="t('lab.process.completionHelp')" :min="RANGES.completion.min" :max="RANGES.completion.max" :step="0.1" :model-value="film.process.completion[0]"
          @preview="v => chemistry({ completion: all(v) }, false)" @update:model-value="v => chemistry({ completion: all(v) })"
        />
        <UiSlider :label="t('lab.process.minutes')" unit="min" :min="RANGES.minutes.min" :max="RANGES.minutes.max" :step="0.25" :model-value="film.process.minutes" @preview="v => minutes(v, false)" @update:model-value="v => minutes(v, true)" />
        <UiSlider :label="t('lab.process.celsius')" unit="°C" :min="15" :max="50" :step="0.1" :model-value="film.process.celsius" v-bind="chemistryBind('celsius')" />
        <UiSlider :label="t('lab.process.q10')" :min="1.5" :max="3.5" :step="0.1" :model-value="film.process.q10" v-bind="chemistryBind('q10')" />
        <UiSlider :label="t('lab.process.gain')" :min="0" :max="2" :step="0.05" :model-value="film.process.thresholdGain" v-bind="chemistryBind('thresholdGain')" />
        <UiSlider :label="t('lab.process.exhaustion')" :min="0" :max="1" :step="0.01" :model-value="film.process.exhaustion" v-bind="chemistryBind('exhaustion')" />
        <UiSlider
          :label="t('lab.process.lifetime')" :min="0.05" :max="2" :step="0.05" :model-value="film.interimage.lifetime"
          @preview="v => inter({ lifetime: v }, false)" @update:model-value="v => inter({ lifetime: v })"
        />
      </details>
    </section>

    <section v-else class="part" :aria-label="t('lab.film.tabBox')">
      <div>
        <h4 id="lab-box-colours">{{ t('lab.box.colours') }}</h4>
        <div class="colours" role="group" aria-labelledby="lab-box-colours">
          <input
            v-for="(c, i) in colours" :key="i" type="color" :value="c" :aria-label="t('lab.box.colour', { number: i + 1 })"
            @input="colour(i, $event, false)" @change="colour(i, $event, true)"
          />
          <UiButton v-if="colours.length < 4" kind="quiet" icon="plus" :aria-label="t('lab.box.addColour')" @click="packaging({ colors: [...colours, '#f7f7f7'] })" />
          <UiButton v-if="colours.length > 2" kind="quiet" icon="minus" :aria-label="t('lab.box.removeColour')" @click="packaging({ colors: colours.slice(0, -1) })" />
        </div>
      </div>
      <UiField v-slot="field" :label="t('lab.box.edge')" :help="t('lab.box.edgeHelp')">
        <input v-bind="field" class="input edge" type="text" maxlength="28" v-committed="film.packaging?.edgeText" @change="edge" />
      </UiField>
      <UiField v-slot="field" :label="t('lab.box.maker')">
        <input v-bind="field" class="input" type="text" maxlength="24" v-committed="film.maker" @change="maker" />
      </UiField>
    </section>
  </div>
</template>

<style scoped src="./inspector.css"></style>
<style scoped>
.input {
  width: 100%;
  min-height: var(--target);
  padding: var(--s1) var(--s2);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
  resize: vertical;
}
.edge {
  font-stretch: var(--condensed);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
h4 {
  margin-bottom: var(--s1);
  font-stretch: var(--condensed);
  font-weight: 500;
}
.bases,
.colours,
.presets {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1);
}
.base {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-height: var(--target);
  padding: 0 var(--s2);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
  font-stretch: var(--condensed);
}
.base[aria-pressed='true'] {
  background: var(--ink);
  color: var(--ink-inverse);
  font-weight: 700;
}
.base i {
  width: 18px;
  height: 18px;
  border-radius: var(--radius-perf);
  outline: 1px solid currentColor;
}
input[type='color'] {
  width: 56px;
  height: var(--target);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  cursor: pointer;
}
</style>
