<script setup lang="ts">
/** One tap, a clearly different film. Undo is next door. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { MOVES, type Move } from './moves.ts'

const props = defineProps<{ film: FilmStock }>()
const emit = defineEmits<{ move: [move: Move] }>()
const { t } = useI18n()
const moves = computed(() => MOVES.map(move => ({ move, label: t(`lab.moves.${move.label(props.film)}`), possible: move.possible(props.film) })))
</script>

<template>
  <div class="moves" role="group" :aria-label="t('lab.moves.title')">
    <button v-for="m in moves" :key="m.move.id" type="button" :disabled="!m.possible" :title="t(`lab.moves.why.${m.move.id}`)" @click="emit('move', m.move)">
      {{ m.label }}
    </button>
  </div>
</template>

<style scoped>
.moves {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1);
}
button {
  min-height: var(--target);
  padding: 0 var(--s3);
  border: 0;
  border-radius: var(--radius-perf);
  --h: var(--target);
  background: var(--panel-raised);
  font-stretch: var(--condensed);
  font-weight: 700;
}
button:active:not(:disabled) {
  transform: translateY(1px);
}
@media (hover: hover) {
  button:hover:not(:disabled) {
    background: var(--ink);
    color: var(--ink-inverse);
  }
}
button:disabled {
  opacity: 0.4;
}
/* The narrow desktop column: smaller keys, so the film keeps its height. */
@media (min-width: 960px) and (max-width: 1140px) {
  button {
    padding: 0 var(--s2);
    font-size: var(--text-12);
  }
}
@media (max-width: 959px) {
  .moves {
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    padding-bottom: 2px;
  }
  button {
    flex: none;
  }
}
</style>
