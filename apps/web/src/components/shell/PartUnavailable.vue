<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import UiButton from '../ui/UiButton.vue'

const { t } = useI18n()
const reload = () => location.reload()
</script>

<template>
  <div class="unavailable" role="alert">
    <p>{{ t('shell.error.part') }}</p>
    <UiButton icon="reset" @click="reload">{{ t('shell.error.reload') }}</UiButton>
  </div>
</template>

<style scoped>
.unavailable {
  display: grid;
  justify-items: start;
  align-content: start;
  gap: var(--s3);
  padding: var(--s4);
}
</style>
