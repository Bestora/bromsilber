<script lang="ts">
export type StartSource = 'template' | 'shelf' | 'file'
</script>

<script setup lang="ts">
/** Where a new film begins: a template, a film from the shelf, or a file somebody sent. */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import FilmBox from '@/components/film/FilmBox.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiSelect from '@/components/ui/UiSelect.vue'
import { TEMPLATE_IDS, TEMPLATES, type TemplateId } from './templates.ts'

const props = defineProps<{ films: FilmStock[] }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ start: [film: FilmStock, source: StartSource]; file: [] }>()
const { t } = useI18n()

const templates = computed(() => TEMPLATE_IDS.map(id => ({ id, film: named(id) })))
/** Templates are born with a name in the user's language. */
function named(id: TemplateId): FilmStock {
  return { ...TEMPLATES[id](), name: t(`lab.template.${id}.film`) }
}
const chosen = ref('')
const shelf = computed(() => [{ value: '', label: t('lab.start.choose') }, ...props.films.map(f => ({ value: f.id, label: f.name }))])
function start(film: FilmStock, source: StartSource) {
  emit('start', film, source)
  open.value = false
}
function fromShelf(id: string) {
  const film = props.films.find(f => f.id === id)
  if (film) start(film, 'shelf')
  chosen.value = ''
}
</script>

<template>
  <UiDialog v-model:open="open" :title="t('lab.start.title')">
    <ul class="templates" role="list">
      <li v-for="item in templates" :key="item.id">
        <button type="button" @click="start(item.film, 'template')">
          <FilmBox class="box" :film="item.film" label="" />
          <span class="text">
            <strong>{{ t(`lab.template.${item.id}.title`) }}</strong>
            <span>{{ t(`lab.template.${item.id}.text`) }}</span>
          </span>
        </button>
      </li>
    </ul>
    <div class="other">
      <UiSelect v-if="films.length" :model-value="chosen" :label="t('lab.start.shelf')" :options="shelf" @update:model-value="fromShelf" />
      <UiButton kind="plain" icon="upload" @click="emit('file')">{{ t('lab.start.file') }}</UiButton>
    </div>
  </UiDialog>
</template>

<style scoped>
.templates {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
}
button {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr);
  align-items: center;
  gap: var(--s3);
  width: 100%;
  padding: var(--s2);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel);
  text-align: left;
}
button:hover {
  outline: 2px solid var(--ink);
  outline-offset: -2px;
}
.text {
  display: flex;
  flex-direction: column;
}
.text strong {
  font-size: var(--text-16);
}
.other {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--s3);
  margin-top: var(--s4);
}
</style>
