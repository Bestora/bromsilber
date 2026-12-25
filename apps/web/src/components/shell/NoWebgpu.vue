<script setup lang="ts">
/** The whole screen when the browser cannot compute on the graphics processor. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import UiButton from '../ui/UiButton.vue'
import StripFrame from './StripFrame.vue'
import { stripColours } from './filmStrip.ts'
import { adviceFor, type Advice } from './webgpu.ts'

const props = defineProps<{
  /** What the engine reported. */
  detail?: string
  /** Overrides the detection, for tests and the playground. */
  advice?: Advice
}>()
const { t } = useI18n()
const which = computed(() => props.advice ?? adviceFor({ userAgent: navigator.userAgent, secureContext: window.isSecureContext, maxTouchPoints: navigator.maxTouchPoints }))
const colours = stripColours('color-negative')
const reload = () => location.reload()
</script>

<template>
  <main class="nogpu">
    <!-- film that has not been exposed yet: nothing to see without the graphics processor -->
    <div class="blank" aria-hidden="true" :style="{ '--strip-base': colours.base, '--strip-print': colours.print }">
      <StripFrame v-for="i in 14" :key="i" :lettering="i % 2 ? 'BROMSILBER' : ''" />
    </div>
    <div class="words">
      <h1>{{ t('shell.gpu.title') }}</h1>
      <p>{{ t('shell.gpu.why') }}</p>
      <h2>{{ t('shell.gpu.do') }}</h2>
      <p class="advice">{{ t(`shell.gpu.advice.${which}`) }}</p>
      <UiButton kind="primary" icon="reset" @click="reload">{{ t('shell.gpu.retry') }}</UiButton>
      <details v-if="detail">
        <summary>{{ t('shell.error.details') }}</summary>
        <p class="detail">{{ detail }}</p>
      </details>
    </div>
  </main>
</template>

<style scoped>
.nogpu {
  height: 100%;
  overflow: auto;
  padding-bottom: max(var(--s6), env(safe-area-inset-bottom));
}
.blank {
  display: flex;
  height: 124px;
  margin-top: env(safe-area-inset-top);
  overflow: hidden;
}
.blank > * {
  flex: none;
}
.words {
  display: grid;
  justify-items: start;
  gap: var(--s3);
  max-width: 34rem;
  padding: var(--s8) max(var(--s5), env(safe-area-inset-left));
}
@media (min-width: 720px) {
  .words {
    margin-left: clamp(0px, 8vw, 120px);
  }
}
h1 {
  font-size: var(--text-28);
}
h2 {
  margin-top: var(--s4);
  font-size: var(--text-16);
}
.advice {
  font-size: var(--text-16);
  margin-bottom: var(--s2);
}
details {
  margin-top: var(--s4);
  max-width: 100%;
}
summary {
  display: flex;
  align-items: center;
  min-height: var(--target);
  cursor: pointer;
}
.detail {
  overflow-wrap: anywhere;
}
[data-theme='safelight'] .blank {
  --strip-base: var(--groove) !important;
  --strip-print: var(--ink) !important;
}
@media (max-width: 599px) {
  .blank {
    height: 88px;
  }
}
@media (max-height: 500px) {
  .blank {
    height: 72px;
  }
  .words {
    padding-block: var(--s4);
  }
}
</style>
