<script setup lang="ts">
/** What is in the camera: shown above the controls of every station except the film shelf itself. */
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import FilmBox from '../film/FilmBox.vue'
import { kindOf } from '../film/traits.ts'
import UiIcon from '../ui/UiIcon.vue'

defineProps<{ film: FilmStock }>()
const emit = defineEmits<{ change: [] }>()
const { t } = useI18n()
</script>

<template>
  <button type="button" class="loaded" :aria-label="t('shell.film.change', { name: film.name })" @click="emit('change')">
    <FilmBox class="box" :film="film" :width="40" label="" />
    <span class="words">
      <span class="name t-box">{{ film.name }}</span>
      <span class="kind t-tight">{{ t(`shell.film.kind.${kindOf(film)}`) }}, ISO {{ film.iso }}</span>
    </span>
    <UiIcon name="chevron-right" />
  </button>
</template>

<style scoped>
.loaded {
  display: flex;
  align-items: center;
  gap: var(--s3);
  width: 100%;
  padding: var(--s3) var(--s4);
  border: 0;
  border-bottom: 1px solid var(--groove);
  background: transparent;
  text-align: left;
}
.loaded:hover {
  background: color-mix(in srgb, var(--panel-raised) 55%, transparent);
}
.loaded:focus-visible {
  outline-offset: -4px;
}
.box {
  flex: none;
}
.words {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 2px;
}
.name {
  font-size: var(--text-16);
  line-height: 1.1;
  overflow-wrap: anywhere;
}
.kind {
  color: var(--ink-soft);
  font-size: var(--text-12);
}
@media (max-width: 959px) {
  .loaded {
    padding-block: var(--s2);
  }
}
/* Short screens: one line, the controls need the height. */
@media (max-width: 959px) and (max-height: 700px), (max-height: 500px) {
  .loaded {
    min-height: var(--target);
    padding-block: var(--s1);
  }
  .box {
    width: 28px !important;
  }
  .kind {
    display: none;
  }
}
</style>
