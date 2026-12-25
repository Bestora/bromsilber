<script setup lang="ts" generic="T extends string | number">
/** Two to four exclusive choices. Native radios underneath, so arrow keys work as everywhere. */
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

const props = defineProps<{ label: string; options: { value: T; label: string }[] }>()
const model = defineModel<T>({ required: true })
const id = useId()

/* When the words do not fit in one line: four choices become two pairs, three a column. Never three and a lone one. */
const row = ref<HTMLElement>()
let width = 0
function arrange() {
  const element = row.value
  const choices = element?.children
  if (!element || !choices?.length) return
  element.classList.remove('pairs', 'stacked')
  const wrapped = (choices[choices.length - 1] as HTMLElement).offsetTop > (choices[0] as HTMLElement).offsetTop
  if (wrapped) element.classList.add(choices.length === 4 ? 'pairs' : 'stacked')
}
let watcher: ResizeObserver | undefined
onMounted(() => {
  watcher = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === width) return
    width = entry.contentRect.width
    arrange()
  })
  watcher.observe(row.value!)
  document.fonts?.ready.then(arrange)
})
onBeforeUnmount(() => watcher?.disconnect())
watch(() => props.options.map(option => option.label).join('\n'), () => nextTick(arrange))
</script>

<template>
  <fieldset class="segments">
    <legend class="name">{{ label }}</legend>
    <div ref="row" class="row">
      <label v-for="option in options" :key="option.value" class="segment">
        <input v-model="model" class="visually-hidden" type="radio" :name="id" :value="option.value" />
        <span>{{ option.label }}</span>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.segments {
  min-width: 0;
  padding: 0;
  border: 0;
}
.name {
  padding: 0;
  margin-bottom: var(--s1);
  font-stretch: var(--condensed);
  font-weight: 500;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 2px;
  border-radius: var(--radius);
  background: var(--groove);
}
/* the class before .segment is always .row, so that no page around the control can switch these on */
.row.pairs,
.row.stacked {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.row.stacked {
  grid-template-columns: minmax(0, 1fr);
}
.row.pairs .segment,
.row.stacked .segment {
  min-width: 0;
  overflow-wrap: anywhere;
  hyphens: auto;
}
/* Every choice keeps its words whole. */
.segment {
  position: relative;
  display: flex;
  flex: 1 1 0;
  min-width: max-content;
  cursor: pointer;
}
.segment span {
  display: grid;
  place-items: center;
  flex: 1;
  min-height: var(--target);
  padding: var(--s1) var(--s3);
  border-radius: 1px;
  background: var(--panel-raised);
  font-stretch: var(--condensed);
  font-weight: 500;
  line-height: 1.2;
  text-align: center;
  user-select: none;
}
@media (hover: hover) {
  .segment:hover span {
    background: color-mix(in srgb, var(--panel-raised) 78%, var(--paper));
  }
}
.segment input:checked + span {
  background: var(--ink);
  color: var(--ink-inverse);
  font-weight: 700;
}
.segment input:focus-visible + span {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--focus-ring);
  z-index: 1;
}
.segment input:disabled + span {
  opacity: 0.45;
}
</style>
