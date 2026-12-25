<script setup lang="ts">
/** What the stage says about itself: nothing open, something wrong, still reading, still working. */
import { onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import UiProgress from '../ui/UiProgress.vue'
import type { ViewerPhoto } from './types.ts'
import ViewerNotice from './ViewerNotice.vue'

const props = defineProps<{
  photo?: ViewerPhoto
  /** What the engine could not do. */
  problem?: string
  hasPicture: boolean
  busy: boolean
}>()
defineEmits<{ roll: []; retry: [] }>()
const { t } = useI18n()

/* Show that something is happening only when it takes a while. */
const slow = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(() => props.busy, busy => {
  clearTimeout(timer)
  if (busy) timer = setTimeout(() => (slow.value = true), 400)
  else slow.value = false
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <ViewerNotice v-if="!photo" :title="t('viewer.empty.title')" :text="t('viewer.empty.text')" :action="t('viewer.empty.action')" @action="$emit('roll')" />
  <ViewerNotice v-else-if="photo.status === 'error'" error :title="t('viewer.fileError.title')" :text="photo.error" :action="t('viewer.fileError.action')" @action="$emit('retry')" />
  <ViewerNotice v-else-if="problem" error :aside="hasPicture" :title="t('viewer.renderError.title')" :text="problem" :action="t('viewer.renderError.action')" @action="$emit('retry')" />
  <div v-else-if="!hasPicture || photo.status === 'decoding'" class="loading">
    <UiProgress :value="photo.progress ?? -1" :label="t('viewer.loading')" />
  </div>
  <div v-if="slow && hasPicture" class="working" aria-hidden="true"><i /><i /><i /></div>
</template>

<style scoped>
.loading {
  position: absolute;
  left: 50%;
  bottom: var(--s4);
  transform: translateX(-50%);
  width: min(260px, calc(100% - 2 * var(--s4)));
  padding: var(--s3);
  border-radius: var(--radius);
  background: var(--panel-raised);
}
/* Film winding on: the same sign buttons use while they work. */
.working {
  position: absolute;
  right: var(--s3);
  bottom: var(--s3);
  display: flex;
  gap: 3px;
  padding: var(--s2);
  border-radius: var(--radius);
  background: var(--panel-raised);
  pointer-events: none;
}
.working i {
  width: 4px;
  height: 8px;
  border-radius: 1px;
  background: var(--ink);
  animation: wind 0.9s steps(1) infinite;
}
.working i:nth-child(2) { animation-delay: 0.3s; }
.working i:nth-child(3) { animation-delay: 0.6s; }
@keyframes wind {
  0% { opacity: 1; }
  33%, 100% { opacity: 0.3; }
}
</style>
