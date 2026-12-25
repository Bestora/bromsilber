<script setup lang="ts">
/**
 * Name, explanation and error around any input. The slot gets what the input needs:
 *   <UiField label="Name" :error="error" v-slot="field"><input v-bind="field" v-model="name" /></UiField>
 */
import { computed, ref, useId } from 'vue'
import UiHelp from './UiHelp.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ label: string; help?: string; error?: string }>()
const id = useId()
const helpOpen = ref(false)
const bind = computed(() => ({
  id,
  'aria-describedby': [props.help && `${id}-help`, props.error && `${id}-error`].filter(Boolean).join(' ') || undefined,
  'aria-invalid': props.error ? (true as const) : undefined,
}))
</script>

<template>
  <div class="field" :class="{ invalid: error }">
    <div class="head">
      <label :for="id" class="name">{{ label }}</label>
      <UiHelp v-if="help" v-model="helpOpen" :about="label" :controls="`${id}-help`" />
    </div>
    <p v-if="help" v-show="helpOpen" :id="`${id}-help`" class="explain">{{ help }}</p>
    <slot v-bind="bind" />
    <p v-if="error" :id="`${id}-error`" class="error" role="alert"><UiIcon name="warning" /><span>{{ error }}</span></p>
  </div>
</template>

<style scoped>
.field {
  min-width: 0;
}
.head {
  display: flex;
  align-items: center;
  gap: var(--s1);
  margin-bottom: var(--s1);
}
.name {
  font-stretch: var(--condensed);
  font-weight: 500;
}
.explain {
  margin-bottom: var(--s2);
  color: var(--ink-soft);
  font-size: var(--text-12);
}
.field :slotted(input:not([type='checkbox'], [type='radio'], [type='range'])),
.field :slotted(select),
.field :slotted(textarea) {
  display: block;
  width: 100%;
  min-height: var(--target);
  padding: var(--s1) var(--s3);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
  color: var(--ink);
  /* 16 px keeps iOS from zooming into the field */
  font-size: var(--text-16);
}
.field :slotted(textarea) {
  padding-block: var(--s2);
  min-height: 88px;
  resize: vertical;
}
.field.invalid :slotted(input),
.field.invalid :slotted(select),
.field.invalid :slotted(textarea) {
  box-shadow: inset 0 0 0 2px var(--ink);
}
.error {
  --icon-size: 16px;
  display: flex;
  gap: var(--s2);
  margin-top: var(--s1);
  font-weight: 700;
}
</style>
