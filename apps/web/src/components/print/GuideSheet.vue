<script setup lang="ts">
/** Step by step for this printer and the operating system in use. */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { printGuide, type Os } from '@bromsilber/printing/guides'
import { UiIcon, UiSelect, UiSheet } from '../ui/index.ts'
import { detectOs } from './platform.ts'
import { printer } from './station.ts'

defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
const { t, locale } = useI18n()

const os = ref<Os>(detectOs())
const systems: { value: Os; label: string }[] = [
  { value: 'android', label: 'Android' },
  { value: 'ios', label: 'iPhone / iPad' },
  { value: 'windows', label: 'Windows' },
  { value: 'macos', label: 'macOS' },
  { value: 'linux', label: 'Linux' },
]
const guide = computed(() => printGuide(printer.value.id, os.value, locale.value === 'de' ? 'de' : 'en'))
</script>

<template>
  <UiSheet :open="open" :title="t('paper-station.guide.title')" @update:open="emit('update:open', $event)">
    <div class="guide">
      <UiSelect v-model="os" :label="t('paper-station.guide.system')" :options="systems" />
      <template v-if="guide">
        <h3>{{ guide.title }}</h3>
        <p v-if="!guide.supported" class="unsupported"><UiIcon name="info" /><span>{{ t('paper-station.guide.unsupported') }}</span></p>
        <ol>
          <li v-for="step in guide.steps" :key="step">{{ step }}</li>
        </ol>
        <p class="caveat">{{ guide.caveat }}</p>
      </template>
      <p v-else>{{ t('paper-station.guide.other') }}</p>
    </div>
  </UiSheet>
</template>

<style scoped>
.guide {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}
ol {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding-left: var(--s5);
}
li {
  overflow-wrap: anywhere;
}
li::marker {
  font-weight: 800;
  font-stretch: var(--wide);
}
.unsupported {
  display: flex;
  gap: var(--s2);
  font-weight: 700;
}
.caveat {
  padding-top: var(--s3);
  border-top: 1px solid var(--groove);
  color: var(--ink-soft);
  font-size: var(--text-12);
}
</style>
