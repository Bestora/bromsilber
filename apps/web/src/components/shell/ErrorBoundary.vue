<script setup lang="ts">
/** Catches what goes wrong below it. A broken view is replaced; a failed action only says so. */
import { onErrorCaptured, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import UiButton from '../ui/UiButton.vue'
import { useToasts } from '../ui/useToasts.ts'
import { breaksTheView, describeError, isCancelled, reasonOf } from './errors.ts'

/** Leaving the broken view (a new key) tries again. */
const props = defineProps<{ resetKey?: string }>()
const emit = defineEmits<{ home: [] }>()
const { t } = useI18n()
const toasts = useToasts()
const broken = ref<string>()

onErrorCaptured((error, _instance, info) => {
  if (isCancelled(error)) return false
  console.error(error)
  if (breaksTheView(info)) broken.value = describeError(error)
  else toasts.show({ text: t('shell.error.action', { detail: reasonOf(error) }) })
  return false
})
watch(() => props.resetKey, () => (broken.value = undefined))

const reload = () => location.reload()
async function copy() {
  await navigator.clipboard.writeText(broken.value ?? '')
  toasts.show({ text: t('shell.error.copied') })
}
function home() {
  broken.value = undefined
  emit('home')
}
</script>

<template>
  <div v-if="broken !== undefined" class="broken" role="alert">
    <h1>{{ t('shell.error.title') }}</h1>
    <p>{{ t('shell.error.safe') }}</p>
    <div class="buttons">
      <UiButton kind="primary" icon="reset" @click="reload">{{ t('shell.error.reload') }}</UiButton>
      <UiButton icon="roll" @click="home">{{ t('shell.error.toRoll') }}</UiButton>
    </div>
    <details>
      <summary>{{ t('shell.error.details') }}</summary>
      <pre tabindex="0">{{ broken }}</pre>
      <UiButton kind="quiet" @click="copy">{{ t('shell.error.copy') }}</UiButton>
    </details>
  </div>
  <slot v-else />
</template>

<style scoped>
.broken {
  display: grid;
  align-content: start;
  justify-items: start;
  gap: var(--s3);
  width: 100%;
  height: 100%;
  overflow: auto;
  padding: var(--s8) max(var(--s5), env(safe-area-inset-left));
}
h1,
p {
  max-width: 34rem;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  margin-top: var(--s3);
}
details {
  max-width: 100%;
  min-width: 0;
  margin-top: var(--s4);
}
summary {
  display: flex;
  align-items: center;
  min-height: var(--target);
  cursor: pointer;
}
pre {
  max-width: min(100%, 80ch);
  max-height: 40vh;
  overflow: auto;
  padding: var(--s3);
  border-radius: var(--radius);
  background: var(--panel-raised);
  font: inherit;
  font-size: var(--text-12);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
