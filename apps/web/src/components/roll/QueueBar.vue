<script setup lang="ts">
/** The darkroom working through a pile: how far, how long still, pause and cancel; afterwards where the pictures went. */
import { computed, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoll } from '../../stores/roll.ts'
import UiButton from '../ui/UiButton.vue'
import UiProgress from '../ui/UiProgress.vue'
import { useDeveloping } from './developing.ts'
import { roughly } from './estimate.ts'

const emit = defineEmits<{ showFailed: [ids: string[]]; dismissed: [] }>()

const { t } = useI18n()
const roll = useRoll()
const developing = useDeveloping()

const eta = computed(() => {
  if (roll.queuePaused) return t('roll.queue.paused')
  if (developing.left === undefined) return t('roll.queue.measuring')
  const { unit, value } = roughly(developing.left)
  return t(`roll.queue.left.${unit}`, { n: value })
})

const label = computed(() => {
  const frame = developing.current
  return frame
    ? t('roll.queue.current', { n: Math.min(developing.done + 1, developing.total), total: developing.total, file: frame.fileName })
    : t('roll.queue.waiting', { done: developing.done, total: developing.total })
})

const succeeded = computed(() => developing.done - developing.failed.length)
const headline = computed(() => (succeeded.value ? t('roll.queue.done', succeeded.value) : t('roll.queue.nothing')))
const where = computed(() => {
  if (!succeeded.value) return ''
  if (developing.where === 'toShare') return t('roll.queue.toShare', developing.outbox.length)
  return t(`roll.queue.${developing.where}`, { folder: developing.saved?.folder ?? '' })
})

/** For screen readers: the start, a pause and the end of a round, not every step of it. */
const announcement = computed(() => {
  if (!developing.total) return ''
  if (!developing.running) return [headline.value, where.value].filter(Boolean).join('. ')
  return roll.queuePaused ? t('roll.queue.paused') : t('roll.queue.started', developing.total)
})

async function dismiss(): Promise<void> {
  developing.dismiss()
  await nextTick()
  emit('dismissed')
}

async function cancel(ids: string[]): Promise<void> {
  developing.cancel(ids)
  await nextTick()
  // The button may have left the page with the keyboard focus on it.
  if (document.activeElement === document.body) emit('dismissed')
}
</script>

<template>
  <!-- Always in the page: a live region that appears together with its words is often not read. -->
  <p class="visually-hidden" role="status">{{ announcement }}</p>
  <section v-if="developing.total" class="queue" :aria-label="t('roll.queue.label')">
    <template v-if="developing.running">
      <UiProgress class="progress" :value="developing.progress" :label="label" />
      <p class="eta">{{ eta }}</p>
      <!-- One button for both, so that it keeps the keyboard focus. -->
      <UiButton :icon="roll.queuePaused ? 'play' : 'pause'" @click="roll.queuePaused ? roll.resumeQueue() : roll.pauseQueue()">
        {{ t(roll.queuePaused ? 'roll.queue.resume' : 'roll.queue.pause') }}
      </UiButton>
      <UiButton v-if="developing.current && developing.remaining.length > 1" @click="cancel([developing.current.id])">{{ t('roll.queue.skip') }}</UiButton>
      <UiButton icon="close" @click="cancel(developing.remaining)">{{ t(developing.remaining.length > 1 ? 'roll.queue.cancelAll' : 'roll.action.cancel') }}</UiButton>
    </template>
    <template v-else>
      <p class="summary">
        <b>{{ headline }}</b>
        <span v-if="where">{{ where }}</span>
        <span v-if="developing.failed.length" class="why">{{ developing.failed[0].error }}</span>
      </p>
      <UiButton v-if="developing.failed.length" icon="warning" @click="emit('showFailed', developing.failed.map(p => p.id))">
        {{ t('roll.queue.failed', developing.failed.length) }}
      </UiButton>
      <!-- While files still wait to be shared, closing would lose them: offer the other way out instead. -->
      <UiButton v-if="developing.outbox.length" @click="developing.downloadWaiting()">{{ t('roll.queue.downloadInstead') }}</UiButton>
      <UiButton v-else kind="quiet" icon="close" :aria-label="t('roll.queue.dismiss')" :title="t('roll.queue.dismiss')" @click="dismiss" />
    </template>
    <UiButton v-if="developing.ready.length" class="share" kind="primary" icon="share" @click="developing.share()">
      {{ developing.ready.length < developing.outbox.length ? t('roll.queue.shareSome', { n: developing.ready.length, total: developing.outbox.length }) : t('roll.queue.share', developing.ready.length) }}
    </UiButton>
  </section>
</template>

<style scoped>
.queue {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s4);
  padding: var(--s2) max(var(--s3), env(safe-area-inset-right)) max(var(--s2), env(safe-area-inset-bottom)) max(var(--s3), env(safe-area-inset-left));
  background: var(--panel-raised);
  border-top: 1px solid var(--groove);
}
.queue :deep(.button.plain) {
  box-shadow: inset 0 0 0 1px var(--groove);
}
.progress {
  flex: 1 1 240px;
}
.progress :deep(.head > span:first-child) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.eta {
  min-width: 14ch;
  font-stretch: var(--condensed);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.summary {
  display: flex;
  flex-direction: column;
  flex: 1 1 200px;
  min-width: 0;
  max-width: none;
  overflow-wrap: anywhere;
}
.why {
  font-size: var(--text-12);
}
.share {
  order: 3;
}
@media (max-width: 599px) {
  .progress {
    flex-basis: 100%;
  }
  .eta {
    margin-right: auto;
  }
  .share {
    flex: 1 1 100%;
  }
}
</style>
