<script setup lang="ts" generic="T extends string | number">
/** The native list everywhere: on phones it is the wheel people know. `options` come first, then each group. */
import { computed, useId } from 'vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{
  label: string
  options: { value: T; label: string; disabled?: boolean }[]
  groups?: { label: string; options: { value: T; label: string; disabled?: boolean }[] }[]
}>()
const model = defineModel<T>({ required: true })
const id = useId()

/* <option> values are strings; keep the real ones here. */
const all = computed(() => [...props.options, ...(props.groups ?? []).flatMap(group => group.options)])
function pick(event: Event) {
  const chosen = all.value.find(option => String(option.value) === (event.target as HTMLSelectElement).value)
  if (chosen) model.value = chosen.value
}
</script>

<template>
  <div class="select">
    <label class="name" :for="id">{{ label }}</label>
    <div class="box">
      <select :id="id" :value="String(model)" @change="pick">
        <option v-for="option in options" :key="option.value" :value="String(option.value)" :disabled="option.disabled">{{ option.label }}</option>
        <optgroup v-for="group in groups" :key="group.label" :label="group.label">
          <option v-for="option in group.options" :key="option.value" :value="String(option.value)" :disabled="option.disabled">{{ option.label }}</option>
        </optgroup>
      </select>
      <UiIcon name="chevron-down" />
    </div>
  </div>
</template>

<style scoped>
.select {
  min-width: 0;
}
.name {
  display: block;
  margin-bottom: var(--s1);
  font-stretch: var(--condensed);
  font-weight: 500;
}
.box {
  position: relative;
}
select {
  appearance: none;
  width: 100%;
  min-height: var(--target);
  padding: var(--s1) var(--s10) var(--s1) var(--s3);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
  /* As in UiField: below 16 px iOS zooms into the field and stays there */
  font-size: var(--text-16);
  text-overflow: ellipsis;
  cursor: pointer;
}
option,
optgroup {
  background: var(--panel-raised);
  color: var(--ink);
}
.box .icon {
  position: absolute;
  right: var(--s3);
  top: calc(50% - 10px);
  pointer-events: none;
}
</style>
