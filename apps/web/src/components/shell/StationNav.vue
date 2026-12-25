<script setup lang="ts">
/** The five stations in the order a picture passes through them. */
import { useI18n } from 'vue-i18n'
import type { Station } from '../../contracts.ts'
import { STATIONS } from './route.ts'

defineProps<{
  /** Undefined outside the darkroom: no station is current then. */
  current?: Station
  layout: 'bar' | 'dock' | 'rail'
}>()
const emit = defineEmits<{ select: [station: Station] }>()
const { t } = useI18n()
</script>

<template>
  <nav class="stations" :class="layout" :aria-label="t('shell.nav.stations')">
    <ol role="list">
      <li v-for="(station, i) in STATIONS" :key="station">
        <button type="button" :aria-current="station === current ? 'page' : undefined" :aria-keyshortcuts="String(i + 1)" :title="t(`shell.stationHint.${station}`)" @click="emit('select', station)">
          <span class="chip">{{ t(`shell.station.${station}`) }}</span>
        </button>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
ol {
  display: flex;
  gap: 2px;
  height: 100%;
}
li {
  display: flex;
  min-width: 0;
}
button {
  display: grid;
  place-items: center;
  width: 100%;
  min-height: var(--target);
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  border-radius: var(--radius);
}
/* The current station is a punched-out perforation: the one filled shape in the bar. */
.chip {
  --h: 32px;
  display: grid;
  place-items: center;
  height: var(--h);
  max-width: 100%;
  padding: 0 var(--s3);
  border-radius: var(--radius-perf);
  font-weight: 600;
  line-height: 1.1;
  white-space: nowrap;
  transition: background-color var(--dur) var(--ease), color var(--dur) var(--ease);
}
button:hover .chip {
  background: color-mix(in srgb, var(--ink) 12%, transparent);
}
button[aria-current='page'] .chip {
  background: var(--ink);
  color: var(--ink-inverse);
  font-weight: 700;
}

/* Phone: along the bottom edge, within reach of the thumb. */
.dock {
  padding: var(--s1) max(var(--s1), env(safe-area-inset-right)) max(var(--s1), env(safe-area-inset-bottom)) max(var(--s1), env(safe-area-inset-left));
  background: var(--panel);
  border-top: 1px solid var(--groove);
}
.dock ol {
  display: grid;
  grid-template-columns: repeat(5, minmax(max-content, 1fr));
  gap: 0;
}
.dock button {
  min-height: 48px;
}
.dock .chip,
.rail .chip {
  --h: 36px;
  width: 100%;
  padding: 0 2px;
  font-stretch: var(--condensed);
}
@media (max-width: 374px) {
  .dock .chip {
    font-size: var(--text-12);
    letter-spacing: -0.005em;
  }
}

/* Phone held sideways: a column at the right thumb. */
.rail {
  padding: var(--s1) max(var(--s1), env(safe-area-inset-right)) max(var(--s1), env(safe-area-inset-bottom)) var(--s1);
  background: var(--panel);
  border-left: 1px solid var(--groove);
}
.rail ol {
  flex-direction: column;
  width: 88px;
}
.rail li {
  flex: 1;
}
.rail button {
  min-height: 44px;
}
</style>
