<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import UiButton from '../ui/UiButton.vue'
import UiDialog from '../ui/UiDialog.vue'
import UiSegments from '../ui/UiSegments.vue'
import UiSelect from '../ui/UiSelect.vue'
import type { SettingsStore } from '@/contracts.ts'

const props = defineProps<{ films: FilmStock[] }>()
const open = defineModel<boolean>('open', { required: true })
const language = defineModel<'en' | 'de'>('language', { required: true })
const theme = defineModel<SettingsStore['theme']['value']>('theme', { required: true })
const dragQuality = defineModel<'fast' | 'full'>('dragQuality', { required: true })
const displayP3 = defineModel<boolean>('displayP3', { required: true })
const defaultFilmId = defineModel<string>('defaultFilmId', { required: true })
const emit = defineEmits<{ shortcuts: []; about: [] }>()
const { t } = useI18n()

/* A saved choice may no longer be on the shelf; the roll then takes an everyday colour negative. */
const filmOptions = computed(() => {
  const options = props.films.map(film => ({ value: film.id, label: film.name }))
  return options.some(o => o.value === defaultFilmId.value) ? options : [{ value: defaultFilmId.value, label: t('shell.settings.everydayFilm') }, ...options]
})
</script>

<template>
  <UiDialog v-model:open="open" :title="t('shell.settings.title')">
    <div class="settings">
      <!-- Language names stay in their own language. -->
      <UiSegments v-model="language" :label="t('shell.settings.language')" :options="[{ value: 'en', label: 'English' }, { value: 'de', label: 'Deutsch' }]" />
      <div>
        <UiSegments v-model="theme" :label="t('shell.settings.theme')" :options="[{ value: 'dark', label: t('shell.settings.dark') }, { value: 'grey-card', label: t('shell.settings.greyCard') }, { value: 'safelight', label: t('shell.settings.safelight') }, { value: 'auto', label: t('shell.settings.auto') }]" />
        <p class="hint">{{ t('shell.settings.themeHint') }}</p>
      </div>
      <div>
        <UiSegments v-model="dragQuality" :label="t('shell.settings.drag')" :options="[{ value: 'fast', label: t('shell.settings.fast') }, { value: 'full', label: t('shell.settings.full') }]" />
        <p class="hint">{{ t('shell.settings.dragHint') }}</p>
      </div>
      <div>
        <UiSegments
          :model-value="displayP3 ? 'p3' : 'srgb'"
          :label="t('shell.settings.colorSpace')"
          :options="[{ value: 'srgb', label: 'sRGB' }, { value: 'p3', label: 'Display P3' }]"
          @update:model-value="displayP3 = $event === 'p3'"
        />
        <p class="hint">{{ t('shell.settings.colorSpaceHint') }}</p>
      </div>
      <UiSelect v-if="films.length" v-model="defaultFilmId" :label="t('shell.settings.defaultFilm')" :options="filmOptions" />
      <div class="more">
        <UiButton kind="quiet" icon="info" @click="emit('about')">{{ t('shell.about.title') }}</UiButton>
        <UiButton class="keys" kind="quiet" @click="emit('shortcuts')">{{ t('shell.shortcuts.title') }}</UiButton>
      </div>
    </div>
    <template #actions>
      <UiButton kind="primary" @click="open = false">{{ t('shell.action.done') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.settings {
  display: grid;
  gap: var(--s4);
}
.hint {
  margin-top: var(--s1);
  color: var(--ink-soft);
  font-size: var(--text-12);
}
.more {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1);
  margin-inline: calc(-1 * var(--s3));
}
/* No keyboard, no list of keys. */
@media (hover: none) and (pointer: coarse) {
  .keys {
    display: none;
  }
}
</style>
