<script setup lang="ts">
/** The recipe as one would pencil it on the lab's envelope: "C-41, 3:50 min at 37.8 °C, push 1". */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  film: string
  /** "C-41", "E-6" or the developer's name. */
  process: string
  /** "3:50" */
  time: string
  /** Already formatted, without unit. */
  celsius: string
  /** Further words in their order: push 1, agitation, bleach. */
  extras: string[]
}>()
const { t } = useI18n()

const where = computed(() => [t('develop.process.at', { celsius: props.celsius }), ...props.extras].join(', '))
const sentence = computed(() =>
  [t('develop.process.note', { process: props.process, time: props.time, celsius: props.celsius }), ...props.extras].join(', '),
)
</script>

<template>
  <div class="card">
    <p class="visually-hidden" role="status">{{ sentence }}</p>
    <div class="note" aria-hidden="true">
      <p class="film">{{ film }}</p>
      <p class="process" :class="{ long: process.length > 12 }">
        <!-- names like "ID-11" never break at their hyphen -->
        <template v-for="(word, i) in process.split(' ')" :key="i"><span class="word">{{ word }}</span>{{ ' ' }}</template>
      </p>
      <p class="time">{{ time }} <span class="unit">min</span></p>
      <p class="where">{{ where }}</p>
    </div>
  </div>
</template>

<style scoped>
/* The only colour of the card: the edge of the film box it belongs to. */
.card {
  padding: var(--s3) var(--s4) var(--s3);
  border-top: 6px solid var(--film);
  background: var(--panel-raised);
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.film {
  color: var(--ink-soft);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  font-weight: 500;
}
.process {
  margin-top: var(--s2);
  font-size: var(--text-20);
  font-stretch: var(--wide);
  font-weight: 800;
  line-height: 1.1;
}
.process.long {
  font-size: var(--text-16);
}
.word {
  white-space: nowrap;
}
.time {
  font-size: var(--text-44);
  font-stretch: var(--wide);
  font-weight: 800;
  line-height: 1.1;
}
.unit {
  font-size: var(--text-16);
}
.where {
  font-size: var(--text-16);
  font-stretch: var(--condensed);
  font-weight: 500;
}
/* Short screens: film and process left, the time beside them, so that push and pull stay in reach. */
@media (max-width: 959px) and (max-height: 720px) {
  .note {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: var(--s3);
    align-items: end;
  }
  .film,
  .process {
    grid-column: 1;
  }
  .time {
    grid-column: 2;
    grid-row: 1 / span 2;
    font-size: var(--text-28);
  }
  .process {
    margin-top: 0;
  }
  .where {
    grid-column: 1 / -1;
    font-size: var(--text-14);
  }
}
</style>
