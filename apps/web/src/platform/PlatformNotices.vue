<script setup lang="ts">
/**
 * The one thing the system has to say: a new version, or how to install. Stays until answered. It is a bar at the
 * foot of the app that takes its own space, so it never lies on top of a control; without the app shell around it,
 * it floats at the bottom of the window.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import UiButton from '../components/ui/UiButton.vue'
import CrystalMark from './CrystalMark.vue'
import { ANSWERS, NOTICE_TEXT, type Answer, type Notice } from './notice.ts'

const props = defineProps<{ notice?: Notice }>()
const emit = defineEmits<{ accept: []; later: [] }>()
const { t } = useI18n()

const docked = ref(false)
const bar = ref<HTMLElement>()

// Short messages float at the foot of the window; tell them how much of it the bar takes (see the style below).
let observer: ResizeObserver | undefined
onMounted(() => {
  docked.value = Boolean(document.querySelector('.app'))
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(() => document.documentElement.style.setProperty('--platform-bar', `${bar.value?.offsetHeight ?? 0}px`))
  observer.observe(bar.value!)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  document.documentElement.style.removeProperty('--platform-bar')
})

const answers = computed(() => (props.notice ? ANSWERS[props.notice] : []))
const answered = (says: Answer['says']) => (says === 'accept' ? emit('accept') : emit('later'))

// An answered notice takes its buttons with it; without this, keyboard users would start again at the top.
watch(() => props.notice, async notice => {
  if (notice || !bar.value?.contains(document.activeElement)) return
  await nextTick()
  document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true })
}, { flush: 'pre' })
</script>

<template>
  <Teleport defer to=".app" :disabled="!docked">
    <div ref="bar" class="notices" :class="{ docked }">
      <!-- There from the start, so that screen readers hear what appears in it; the buttons stay out of it. -->
      <p class="visually-hidden" role="status">{{ notice ? t(NOTICE_TEXT[notice]) : '' }}</p>
      <Transition name="notice">
        <section v-if="notice" class="notice" :aria-label="t('platform.notice')">
          <CrystalMark />
          <p>{{ t(NOTICE_TEXT[notice]) }}</p>
          <div class="actions">
            <UiButton v-for="answer in answers" :key="answer.text" :kind="answer.kind" @click="answered(answer.says)">
              {{ t(answer.text) }}
            </UiButton>
          </div>
        </section>
      </Transition>
    </div>
  </Teleport>
</template>

<style scoped>
.notices {
  position: fixed;
  inset: auto 0 0;
  z-index: 40;
}
/* The third row of the app's grid, under the views. */
.notices.docked {
  position: static;
  grid-row: 3;
  grid-column: 1;
  min-width: 0;
}
.notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s3);
  padding: var(--s2) max(var(--s3), env(safe-area-inset-right)) max(var(--s2), env(safe-area-inset-bottom)) max(var(--s3), env(safe-area-inset-left));
  border-top: 1px solid var(--groove);
  background: var(--panel-raised);
  color: var(--ink);
}
.notice p {
  flex: 0 1 auto;
  min-width: 0;
  hyphens: auto;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
/* A phone: the sentence beside the sign, the answers under the sentence. */
@media (max-width: 599px) {
  .notice {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
  }
  .actions {
    grid-column: 2;
  }
}
.notice-enter-active {
  transition: opacity var(--dur) var(--ease), transform var(--dur) var(--ease);
}
.notice-enter-from {
  opacity: 0;
  transform: translateY(var(--s2));
}
</style>

<!-- Deliberately unscoped: lifts the short messages (UiToast) above the bar so that neither covers the other. -->
<style>
:root .toasts[popover] {
  margin-bottom: var(--platform-bar, 0px);
}
</style>
