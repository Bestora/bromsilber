<script setup lang="ts">
/** The captions of the guided zoom, and the way out of it. */
import { onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import UiButton from '../ui/UiButton.vue'
import type { TourStep } from './useGrainTour.ts'

const props = defineProps<{
  step: TourStep
  /** It flies by itself; otherwise the reader steps through. */
  automatic: boolean
  /** Length of the frame's long side on the film, for the first caption. */
  length: string
  /** The crystals in view are still being drawn. */
  drawing: boolean
}>()
const emit = defineEmits<{ close: []; next: []; back: [] }>()
const { t } = useI18n()
const id = useId()
const root = ref<HTMLElement>()

const CAPTIONS = ['frame', 'grain', 'crystals'] as const

/* One button that keeps its place and the focus, whatever it does at the moment. */
function main() {
  if (props.step === 2 || props.automatic) emit('close')
  else emit('next')
}

onMounted(() => root.value?.querySelector<HTMLButtonElement>('.main')?.focus({ preventScroll: true }))
// However the card goes away, the keyboard stays with the picture it lies on.
onBeforeUnmount(() => {
  if (root.value?.contains(document.activeElement)) root.value.parentElement?.focus({ preventScroll: true })
})
</script>

<template>
  <section ref="root" class="tour" :aria-label="t('viewer.tour.title')" data-viewer-own data-viewer-keys @keydown.esc.stop="$emit('close')">
    <div class="words" aria-live="polite">
      <p :id="id" class="caption">{{ t(`viewer.tour.${CAPTIONS[step]}`, { length }) }}</p>
      <!-- A slow device reaches the last caption before the crystals are there. -->
      <p v-if="step === 2 && drawing" class="waiting">{{ t('viewer.micro.drawing') }}</p>
    </div>
    <div class="foot">
      <span class="steps" role="img" :aria-label="t('viewer.tour.step', { step: step + 1 })">
        <i v-for="n in 3" :key="n" :class="{ reached: n <= step + 1 }" />
      </span>
      <UiButton v-if="step === 2" kind="quiet" @click="$emit('back')">{{ t('viewer.tour.back') }}</UiButton>
      <UiButton v-else-if="!automatic" kind="quiet" @click="$emit('close')">{{ t('viewer.tour.stop') }}</UiButton>
      <UiButton kind="primary" class="main" :aria-describedby="id" @click="main">
        {{ step === 2 ? t('viewer.tour.done') : automatic ? t('viewer.tour.stop') : t('viewer.tour.next') }}
      </UiButton>
    </div>
  </section>
</template>

<style scoped>
.tour {
  position: absolute;
  left: 50%;
  bottom: var(--s3);
  transform: translateX(-50%);
  display: grid;
  gap: var(--s2);
  width: min(440px, calc(100% - 2 * var(--s3)));
  padding: var(--s3);
  border-radius: var(--radius);
  background: var(--panel-raised);
  cursor: auto;
}
/* Room for two lines at least, so that the card hardly moves from caption to caption. */
.words {
  min-height: 2lh;
  line-height: 1.4;
}
.caption {
  font-size: var(--text-16);
  text-wrap: pretty;
}
.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: var(--s2);
}
.steps {
  display: flex;
  gap: var(--s1);
  margin-right: auto;
}
.steps i {
  width: 16px;
  height: 12px;
  border-radius: var(--radius-perf);
  box-shadow: inset 0 0 0 1px var(--ink);
}
.steps i.reached {
  background: var(--ink);
}

.waiting {
  font-size: var(--text-12);
}
/* On a phone the card leaves as much of the picture free as it can. */
@container viewer (max-width: 599px) {
  .tour {
    bottom: var(--s2);
    width: calc(100% - 2 * var(--s2));
    gap: var(--s1);
    padding: var(--s2);
  }
  .words {
    padding-inline: var(--s1);
  }
  .caption {
    font-size: var(--text-14);
  }
}
</style>
