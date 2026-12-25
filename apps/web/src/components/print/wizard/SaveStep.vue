<script setup lang="ts">
/** Step 4: what the correction is expected to do, and a name to keep it under. */
import { useI18n } from 'vue-i18n'
import { UiField, UiIcon, UiProgress } from '../../ui/index.ts'
import { formatNumber } from '../../../i18n.ts'
import type { Calibration } from './session.ts'
import { useWarnings } from './warnings.ts'

const props = defineProps<{ calibration: Calibration }>()
defineEmits<{ keep: [] }>()
const c = props.calibration
const { t } = useI18n()
const translate = useWarnings()
</script>

<template>
  <section class="save">
    <UiProgress v-if="c.busy" :value="-1" :label="c.busy" />
    <template v-else-if="c.result">
      <h3>{{ t('paper-station.wizard.difference') }}</h3>
      <dl class="numbers">
        <div>
          <dt>{{ t('paper-station.wizard.uncorrected') }}</dt>
          <dd>{{ formatNumber(c.result.calibration.quality.predictedUncorrected, 1) }}</dd>
        </div>
        <div>
          <dt>{{ t('paper-station.wizard.corrected') }}</dt>
          <dd>{{ formatNumber(c.result.calibration.quality.predictedCorrected, 1) }}</dd>
        </div>
      </dl>
      <p>{{ t('paper-station.wizard.scale') }}</p>
      <p>{{ t('paper-station.wizard.honest', {
        fit: formatNumber(c.result.calibration.quality.crossValidation.mean, 1),
        worst: formatNumber(c.result.calibration.quality.crossValidation.p95, 1),
        gamut: formatNumber(c.result.calibration.quality.gamutShare * 100, 0),
      }) }}</p>
      <p class="hint">{{ t(`paper-station.wizard.limit.${c.method}`) }}</p>
      <ul v-if="c.result.calibration.quality.warnings.length" class="warnings" role="list">
        <li v-for="w in translate(c.result.calibration.quality.warnings)" :key="w"><UiIcon name="warning" /><span>{{ w }}</span></li>
      </ul>
      <UiField v-slot="field" :label="t('paper-station.wizard.name')">
        <input v-bind="field" v-model="c.name" type="text" maxlength="80" @keydown.enter="$emit('keep')" />
      </UiField>
    </template>
  </section>
</template>

<style scoped src="./wizard.css"></style>
<style scoped>
.save {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  max-width: 560px;
}
.numbers {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}
.numbers div {
  flex: 1 1 160px;
  display: flex;
  flex-direction: column-reverse;
  padding: var(--s3);
  background: var(--panel-raised);
}
dt {
  font-stretch: var(--condensed);
  font-weight: 500;
}
dd {
  font-size: var(--text-44);
  font-stretch: var(--wide);
  font-weight: 800;
  line-height: 1.1;
}
</style>
