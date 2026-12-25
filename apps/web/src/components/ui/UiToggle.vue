<script setup lang="ts">
import { ref, useId } from 'vue'
import UiHelp from './UiHelp.vue'

/** On/off, shaped like a film perforation. */
defineProps<{ label: string; help?: string }>()
const on = defineModel<boolean>({ required: true })
const id = useId()
const helpOpen = ref(false)
</script>

<template>
  <div class="toggle">
    <div class="row">
      <label :for="id" class="name">{{ label }}</label>
      <UiHelp v-if="help" v-model="helpOpen" :about="label" :controls="`${id}-help`" />
      <span class="gap" />
      <button :id="id" type="button" role="switch" class="switch" :aria-checked="on" :aria-describedby="help ? `${id}-help` : undefined" @click="on = !on">
        <span class="slot"><span class="knob" /></span>
      </button>
    </div>
    <p v-if="help" v-show="helpOpen" :id="`${id}-help`" class="explain">{{ help }}</p>
  </div>
</template>

<style scoped>
.toggle {
  min-width: 0;
}
.row {
  display: flex;
  align-items: center;
  gap: var(--s1);
  min-height: var(--target);
}
.name {
  min-width: 0;
  padding-block: var(--s1);
  font-stretch: var(--condensed);
  font-weight: 500;
  line-height: 1.2;
  overflow-wrap: anywhere;
  hyphens: auto;
  cursor: pointer;
}
.gap {
  flex: 1;
  align-self: stretch;
}
.switch {
  display: grid;
  place-items: center;
  flex: none;
  width: 52px;
  height: var(--target);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
}
.slot {
  --h: 24px;
  width: 44px;
  height: var(--h);
  padding: 3px;
  border-radius: var(--radius-perf);
  background: var(--groove);
  transition: background-color var(--dur) var(--ease);
}
.knob {
  display: block;
  width: 18px;
  height: 18px;
  border-radius: 4.5px;
  background: var(--knob-off);
  transition: transform var(--dur) var(--ease), background-color var(--dur) var(--ease);
}
.switch[aria-checked='true'] .slot {
  background: var(--ink);
}
.switch[aria-checked='true'] .knob {
  transform: translateX(20px);
  background: var(--ink-inverse);
}
.explain {
  margin: 0 0 var(--s2);
  color: var(--ink-soft);
  font-size: var(--text-12);
}
</style>
