<script setup lang="ts">
/** A section of the control panel. Slot `actions` sits at the right of the title. */
import { ref, useId } from 'vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ title: string; collapsible?: boolean }>()
const id = useId()
const open = ref(true)
</script>

<template>
  <section class="panel" :aria-labelledby="`${id}-title`">
    <header class="head">
      <h2 :id="`${id}-title`" class="title">
        <button v-if="props.collapsible" type="button" class="fold" :aria-expanded="open" :aria-controls="`${id}-body`" @click="open = !open">
          <span class="words">{{ title }}</span>
          <UiIcon :name="open ? 'chevron-up' : 'chevron-down'" />
        </button>
        <span v-else class="words">{{ title }}</span>
      </h2>
      <slot name="actions" />
    </header>
    <div v-show="open" :id="`${id}-body`" class="body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.panel {
  padding: var(--s2) var(--s4) var(--s4);
}
.panel + .panel {
  border-top: 1px solid var(--groove);
}
.head {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-height: var(--target);
}
.title {
  flex: 1;
  min-width: 0;
  font-size: var(--text-14);
  font-stretch: 112%;
  font-weight: 750;
}
.fold {
  --icon-size: 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
  width: 100%;
  min-height: var(--target);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  font-weight: inherit;
  font-stretch: inherit;
  text-align: left;
}
.words {
  min-width: 0;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.body {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
</style>
