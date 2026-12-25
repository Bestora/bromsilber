<script setup lang="ts">
/** The filters in the camera bag: native radios, each drawn as the glass itself. */
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import type { LensFilter } from './exposure.ts'
import { filterColor } from './filterColor.ts'
import FilterGlass from './FilterGlass.vue'

const props = defineProps<{ filters: LensFilter[]; modelValue?: string; describedby?: string }>()
const emit = defineEmits<{ 'update:modelValue': [id: string | undefined] }>()
const { t } = useI18n()
const id = useId()

const choices = computed(() => [
  { id: undefined as string | undefined, name: t('develop.filter.none'), code: '', color: undefined as string | undefined },
  ...props.filters.map(f => ({ id: f.id as string | undefined, name: f.key ? t(`develop.filter.${f.key}`) : f.code, code: f.code, color: filterColor(f.id) })),
])
</script>

<template>
  <fieldset class="discs">
    <legend class="visually-hidden">{{ t('develop.filter.label') }}</legend>
    <label v-for="choice in choices" :key="choice.code" class="choice">
      <input
        class="visually-hidden"
        type="radio"
        :name="id"
        :value="choice.id ?? ''"
        :checked="choice.id === modelValue"
        :aria-describedby="choice.id === modelValue ? describedby : undefined"
        @change="emit('update:modelValue', choice.id)"
      />
      <span class="face">
        <FilterGlass :color="choice.color" />
        <span class="name">{{ choice.name }}</span>
      </span>
    </label>
  </fieldset>
</template>

<style scoped>
.discs {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(56px, 1fr));
  gap: var(--s1);
  min-width: 0;
  padding: 0;
  border: 0;
}
.choice {
  position: relative;
  cursor: pointer;
}
.face {
  --h: 80px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--s1);
  height: 100%;
  padding: var(--s2) 2px var(--s1);
  /* the rounded corners of a perforation mark the chosen frame */
  border-radius: 10px;
  text-align: center;
}
.name {
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  font-weight: 500;
  line-height: 1.15;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.choice:hover .face {
  background: color-mix(in srgb, var(--panel-raised) 55%, transparent);
}
.choice input:checked + .face {
  background: var(--panel-raised);
}
.choice input:checked + .face .name {
  font-weight: 800;
}
.choice input:checked + .face {
  box-shadow: inset 0 0 0 2px var(--ink);
}
.choice input:focus-visible + .face {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
</style>
