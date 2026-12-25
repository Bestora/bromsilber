<script setup lang="ts">
/** Developers for black-and-white film: the times side by side to compare, the character of the chosen one. */
import { useId } from 'vue'
import { useI18n } from 'vue-i18n'

export interface DeveloperChoice {
  /** Empty: the film's own developer. */
  id: string
  name: string
  text: string
  time: string
  estimated: boolean
  reference: boolean
}

defineProps<{ choices: DeveloperChoice[]; modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [id: string] }>()
const { t } = useI18n()
const id = useId()
</script>

<template>
  <fieldset class="developers">
    <legend class="visually-hidden">{{ t('develop.developer.label') }}</legend>
    <label v-for="(choice, i) in choices" :key="choice.id" class="developer">
      <input
        class="visually-hidden"
        type="radio"
        :name="id"
        :value="choice.id"
        :checked="choice.id === modelValue"
        :aria-labelledby="`${id}-${i}-name ${id}-${i}-time`"
        :aria-describedby="`${choice.reference ? `${id}-${i}-standard ` : ''}${id}-${i}-text`"
        @change="emit('update:modelValue', choice.id)"
      />
      <span class="row">
        <span class="mark" aria-hidden="true" />
        <span :id="`${id}-${i}-name`" class="name">{{ choice.name }}</span>
        <span :id="`${id}-${i}-time`" class="time">{{ t(choice.estimated ? 'develop.developer.approx' : 'develop.developer.minutes', { time: choice.time }) }}</span>
        <span v-if="choice.reference" :id="`${id}-${i}-standard`" class="text reference">{{ t('develop.developer.reference') }}</span>
        <span :id="`${id}-${i}-text`" class="text character">{{ choice.text }}</span>
      </span>
    </label>
  </fieldset>
</template>

<style scoped>
.developers {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 0;
  border: 0;
}
.developer {
  position: relative;
  cursor: pointer;
}
.developer + .developer {
  border-top: 1px solid var(--groove);
}
.row {
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  column-gap: var(--s2);
  align-items: baseline;
  min-height: var(--target);
  padding: var(--s2);
  border-radius: var(--radius);
}
.mark {
  --h: 16px;
  align-self: center;
  width: 12px;
  height: var(--h);
  border-radius: var(--radius-perf);
  box-shadow: inset 0 0 0 1.5px var(--ink);
}
.name {
  font-stretch: var(--condensed);
  font-weight: 600;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.time {
  font-stretch: var(--condensed);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.text {
  grid-column: 2 / -1;
  color: var(--ink-soft);
  font-size: var(--text-12);
  line-height: 1.45;
}
.reference {
  font-weight: 700;
}
/* The character of the others is one tap away; hidden text stays readable for screen readers. */
.developer input:not(:checked) + .row .character {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.developer:hover .row {
  background: color-mix(in srgb, var(--panel-raised) 55%, transparent);
}
.developer input:checked + .row {
  background: var(--panel-raised);
}
.developer input:checked + .row .mark {
  background: var(--ink);
}
.developer input:checked + .row .name {
  font-weight: 800;
}
.developer input:focus-visible + .row {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
</style>
