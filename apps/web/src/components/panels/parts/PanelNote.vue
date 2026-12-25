<script setup lang="ts">
/** One or two sentences under a control that say what the choice does, sometimes with the remedy as a button. */
import UiButton from '../../ui/UiButton.vue'
import UiIcon from '../../ui/UiIcon.vue'

/** `live`: read out when a choice changes the sentence. Not for notes under a slider, which would talk all through a drag. */
defineProps<{ kind?: 'quiet' | 'warning'; action?: string; live?: boolean }>()
defineEmits<{ action: [] }>()
</script>

<template>
  <div class="note" :class="kind ?? 'quiet'">
    <UiIcon v-if="kind === 'warning'" name="warning" />
    <div class="words">
      <p :aria-live="live ? 'polite' : undefined"><slot /></p>
      <UiButton v-if="action" class="remedy" @click="$emit('action')">{{ action }}</UiButton>
    </div>
  </div>
</template>

<style scoped>
.note {
  display: flex;
  gap: var(--s2);
  color: var(--ink-soft);
  font-size: var(--text-12);
  line-height: 1.45;
}
.warning {
  padding: var(--s3);
  border-radius: var(--radius);
  background: var(--panel-raised);
  color: var(--ink);
}
.warning .icon {
  flex: none;
}
.words {
  min-width: 0;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.remedy {
  margin-top: var(--s2);
  font-size: var(--text-14);
}
/* On the raised box the button needs its own ground. */
.warning .remedy {
  background: var(--ink);
  color: var(--ink-inverse);
}
</style>
