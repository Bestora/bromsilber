<script setup lang="ts">
/** Print a chart, read it back with the scanner or a camera, and keep the correction. Four steps, in that order. */
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { UiButton, UiDialog, UiIcon } from '../ui/index.ts'
import { useLabels } from './labels.ts'
import ChartStep from './wizard/ChartStep.vue'
import CheckStep from './wizard/CheckStep.vue'
import LoadStep from './wizard/LoadStep.vue'
import SaveStep from './wizard/SaveStep.vue'
import { STEPS, useCalibration } from './wizard/session.ts'

const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const labels = useLabels()
const c = useCalibration()

async function keep() {
  if (await c.keep()) close()
}

/* ------------------------------------------------------------------ the dialog */

const dialog = ref<HTMLDialogElement>()
function close() {
  dialog.value?.close()
  emit('close')
}
/** Loaded readings are minutes of work: ask before throwing them away. */
const asking = ref(false)
function cancel(event?: Event) {
  event?.preventDefault()
  if (!c.readings.length) close()
  else asking.value = true
}
/* A new step replaces the buttons that were just pressed; a keyboard and a screen reader move on to what is new. */
const body = ref<HTMLElement>()
watch(() => c.step, () => nextTick(() => body.value?.focus({ preventScroll: true })))
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <Teleport to="body">
    <!-- `.self`: a file picker that is closed again fires `cancel` too, and it bubbles. A second Escape may close past us. -->
    <dialog ref="dialog" class="wizard" aria-labelledby="wizard-title" @cancel.self="cancel" @close.self="emit('close')">
      <header class="head">
        <div class="titles">
          <h2 id="wizard-title">{{ t('paper-station.wizard.title') }}</h2>
          <p>{{ c.machine.name.replace(/\s*\(.*\)$/, '') }}, {{ labels.medium(c.paper) }}</p>
        </div>
        <UiButton kind="quiet" icon="close" :aria-label="t('paper-station.close')" @click="cancel()" />
      </header>

      <ol class="steps" role="list">
        <li v-for="(s, i) in STEPS" :key="s" :aria-current="s === c.step ? 'step' : undefined">
          <span class="count">{{ i + 1 }}</span>
          <span class="word">{{ t(`paper-station.wizard.step.${s}`) }}</span>
        </li>
      </ol>

      <div ref="body" class="body" tabindex="-1" role="group" :aria-label="t(`paper-station.wizard.step.${c.step}`)">
        <p v-if="c.error" class="error" role="alert"><UiIcon name="warning" /><span>{{ c.error }}</span></p>
        <ChartStep v-if="c.step === 'chart'" :calibration="c" />
        <LoadStep v-else-if="c.step === 'load'" :calibration="c" />
        <CheckStep v-else-if="c.step === 'check'" :calibration="c" />
        <SaveStep v-else :calibration="c" @keep="keep" />
      </div>

      <footer class="foot">
        <UiButton v-if="c.step !== 'chart'" kind="quiet" icon="chevron-left" :disabled="Boolean(c.busy)" @click="c.go(STEPS[STEPS.indexOf(c.step) - 1]!)">
          {{ t('paper-station.wizard.back') }}
        </UiButton>
        <span class="gap" />
        <UiButton v-if="c.step === 'chart'" kind="primary" :disabled="c.tooSmall" @click="c.go('load')">{{ t('paper-station.wizard.printed') }}</UiButton>
        <UiButton v-if="c.step === 'load' && c.shown" @click="c.go('check')">{{ t('paper-station.wizard.showReading') }}</UiButton>
        <template v-if="c.step === 'check'">
          <UiButton v-if="c.nextPage !== undefined" kind="primary" @click="c.go('load')">{{ t('paper-station.wizard.nextPage', { page: c.nextPage + 1 }) }}</UiButton>
          <UiButton :kind="c.nextPage === undefined ? 'primary' : 'plain'" @click="c.fit">{{ t('paper-station.wizard.calculate') }}</UiButton>
        </template>
        <UiButton v-if="c.step === 'save'" kind="primary" icon="check" :disabled="!c.result || !c.name.trim()" @click="keep">{{ t('paper-station.wizard.save') }}</UiButton>
      </footer>

      <UiDialog :open="asking" :title="t('paper-station.wizard.discardTitle')" @close="asking = false">
        <p>{{ t('paper-station.wizard.discard') }}</p>
        <template #actions>
          <UiButton autofocus @click="asking = false">{{ t('paper-station.wizard.keepGoing') }}</UiButton>
          <UiButton kind="primary" @click="close">{{ t('paper-station.wizard.discardNow') }}</UiButton>
        </template>
      </UiDialog>
    </dialog>
  </Teleport>
</template>

<style scoped>
.wizard {
  width: min(960px, calc(100% - var(--s8)));
  height: min(720px, calc(100dvh - var(--s8)));
  max-width: none;
  max-height: none;
  margin: auto;
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: var(--panel);
  color: var(--ink);
}
.wizard[open] {
  display: flex;
  flex-direction: column;
}
.wizard::backdrop {
  background: var(--scrim);
}
:global([data-theme='safelight'] .wizard) {
  border: 1px solid var(--groove);
}
.head {
  display: flex;
  align-items: flex-start;
  gap: var(--s3);
  padding: var(--s3) var(--s2) var(--s2) var(--s5);
}
.titles {
  flex: 1;
  min-width: 0;
}
.titles p {
  color: var(--ink-soft);
  overflow-wrap: anywhere;
}
/* The four steps are a strip of film: the frame being worked on is the selected one. */
.steps {
  --h: 32px;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2px;
  padding: 0 var(--s5) var(--s3);
  border-bottom: 1px solid var(--groove);
}
.steps li {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-height: var(--h);
  min-width: 0;
  padding: var(--s1) var(--s2);
  border-radius: var(--radius);
  font-stretch: var(--condensed);
  font-weight: 500;
  line-height: 1.2;
}
.steps [aria-current] {
  background: var(--ink);
  color: var(--ink-inverse);
  font-weight: 700;
}
.count {
  font-stretch: var(--wide);
  font-weight: 800;
}
.word {
  min-width: 0;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.body:focus-visible {
  outline-offset: -2px;
  box-shadow: none;
}
.body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  padding: var(--s4) var(--s5);
}
.error {
  display: flex;
  flex: none;
  gap: var(--s2);
  margin-bottom: var(--s3);
  padding: var(--s3);
  background: var(--panel-raised);
  font-weight: 700;
}
.foot {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  padding: var(--s3) var(--s5) max(var(--s3), env(safe-area-inset-bottom));
  border-top: 1px solid var(--groove);
}
.gap {
  flex: 1;
}

@media (max-width: 719px) {
  .wizard {
    width: 100%;
    height: 100dvh;
    border-radius: 0;
  }
  .head,
  .body,
  .foot {
    padding-inline: var(--s4);
  }
  .steps {
    padding-inline: var(--s4);
  }
  /* Only the current step keeps its word on a narrow screen. */
  .steps {
    display: flex;
  }
  .steps li:not([aria-current]) .word {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .steps li:not([aria-current]) {
    justify-content: center;
    min-width: var(--s10);
  }
  .steps [aria-current] {
    flex: 1;
  }
}
</style>
