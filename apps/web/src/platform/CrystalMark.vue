<script setup lang="ts">
/** The app's sign in the colour of the text, so that it stays dark and red under the safelight. */
</script>

<template>
  <svg class="mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <path d="M8.5 6.5 21 4.5 29.5 14 24.5 23 9.5 25 3.5 17.5Z" />
    <path d="M3.5 17.5V20.5L9.5 28 24.5 26 29.5 17V14M9.5 25V28M24.5 23V26" />
    <circle cx="20" cy="10" r="1.6" />
    <circle cx="23" cy="10" r="1.4" />
    <circle cx="21.6" cy="12.7" r="1.4" />
  </svg>
</template>

<style scoped>
.mark {
  width: var(--s8);
  height: var(--s8);
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linejoin: round;
}
circle {
  fill: currentColor;
  stroke: none;
}
</style>
