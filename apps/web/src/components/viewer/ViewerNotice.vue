<script setup lang="ts">
/** What is wrong or missing, and what to do about it. */
import UiButton from '../ui/UiButton.vue'
import UiIcon from '../ui/UiIcon.vue'

defineProps<{ title: string; text?: string; action?: string; error?: boolean; /** A picture is on screen: keep out of its middle. */ aside?: boolean }>()
defineEmits<{ action: [] }>()
</script>

<template>
  <div class="notice" :class="{ aside }" :role="error ? 'alert' : 'status'" data-viewer-own>
    <div class="box">
      <UiIcon v-if="error" name="warning" class="mark" />
      <h2>{{ title }}</h2>
      <p v-if="text">{{ text }}</p>
      <UiButton v-if="action" kind="primary" @click="$emit('action')">{{ action }}</UiButton>
    </div>
  </div>
</template>

<style scoped>
.notice {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: end start;
  padding: var(--s6);
  pointer-events: none;
}
.box {
  display: grid;
  justify-items: start;
  gap: var(--s2);
  max-width: 36ch;
  padding: var(--s4);
  border-radius: var(--radius);
  background: var(--panel-raised);
  pointer-events: auto;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.mark {
  --icon-size: 24px;
}
.aside {
  place-content: start center;
  padding: var(--s3);
}
</style>
