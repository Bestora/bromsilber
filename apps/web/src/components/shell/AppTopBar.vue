<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmKind } from '@bromsilber/engine/types/film'
import type { Station, ViewName } from '../../contracts.ts'
import UiButton from '../ui/UiButton.vue'
import UiIcon from '../ui/UiIcon.vue'
import FrameCounter from './FrameCounter.vue'
import StationNav from './StationNav.vue'

const props = defineProps<{
  view: ViewName
  station: Station
  canUndo: boolean
  canRedo: boolean
  /** Number of the open frame; without one there is nothing to export. */
  frame?: number
  /** Kind of the loaded film, for the colour of the frame counter. */
  filmKind?: FilmKind
}>()
/** Phones have no room for the strip at all times; the frame number opens it. */
const stripOpen = defineModel<boolean>('stripOpen', { required: true })
const emit = defineEmits<{ roll: []; station: [station: Station]; undo: []; redo: []; export: []; settings: []; shortcuts: [] }>()
const { t } = useI18n()
const darkroom = computed(() => props.view === 'darkroom')
</script>

<template>
  <header class="topbar" :class="`on-${view}`">
    <!-- On the roll a phone has no tabs; the bar then carries the name of the app. -->
    <span class="wordmark t-box" aria-hidden="true">bromsilber</span>
    <button type="button" class="roll" :aria-current="view === 'roll' ? 'page' : undefined" aria-keyshortcuts="R" @click="emit('roll')">
      <span class="chip">
        <UiIcon name="roll" class="icon-roll" />
        <UiIcon name="chevron-left" class="icon-back" />
        <span class="label">{{ t('shell.nav.roll') }}</span>
      </span>
    </button>
    <StationNav class="nav" layout="bar" :current="darkroom ? station : undefined" @select="emit('station', $event)" />

    <div class="actions">
      <button v-if="darkroom && frame !== undefined" type="button" class="frame" :aria-expanded="stripOpen" aria-controls="film-strip" :aria-label="t('shell.strip.toggle', { frame })" @click="stripOpen = !stripOpen">
        <FrameCounter :frame="frame" :kind="filmKind" />
      </button>
      <template v-if="darkroom">
        <UiButton kind="quiet" icon="undo" :disabled="!canUndo" :aria-label="t('shell.action.undo')" :title="t('shell.action.undo')" @click="emit('undo')" />
        <UiButton kind="quiet" icon="redo" :disabled="!canRedo" :aria-label="t('shell.action.redo')" :title="t('shell.action.redo')" @click="emit('redo')" />
        <UiButton class="export" icon="download" :disabled="frame === undefined" :aria-label="t('shell.action.export')" @click="emit('export')">
          <span class="export-label">{{ t('shell.action.export') }}</span>
        </UiButton>
      </template>
      <UiButton class="keys" kind="quiet" :aria-label="t('shell.shortcuts.title')" :title="t('shell.shortcuts.title')" aria-keyshortcuts="?" @click="emit('shortcuts')">
        <span aria-hidden="true">?</span>
      </UiButton>
      <UiButton kind="quiet" icon="settings" :aria-label="t('shell.settings.title')" :title="t('shell.settings.title')" @click="emit('settings')" />
    </div>
  </header>
</template>

<style scoped>
.topbar {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-height: 48px;
  padding: env(safe-area-inset-top) max(var(--s2), env(safe-area-inset-right)) 0 max(var(--s2), env(safe-area-inset-left));
  background: var(--panel);
  border-bottom: 1px solid var(--groove);
}
.roll {
  display: grid;
  place-items: center;
  flex: none;
  min-height: var(--target);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
}
.chip {
  --h: 32px;
  display: flex;
  align-items: center;
  gap: var(--s2);
  height: var(--h);
  padding: 0 var(--s3) 0 var(--s2);
  border-radius: var(--radius-perf);
  font-weight: 600;
}
.roll:hover .chip {
  background: color-mix(in srgb, var(--ink) 12%, transparent);
}
.roll[aria-current='page'] .chip {
  background: var(--ink);
  color: var(--ink-inverse);
}
.icon-back,
.wordmark {
  display: none;
}
.nav {
  margin-left: var(--s4);
  align-self: stretch;
  display: flex;
  align-items: center;
}
.actions {
  display: flex;
  align-items: center;
  gap: var(--s1);
  margin-left: auto;
  min-width: 0;
}
.export {
  margin-inline: var(--s2);
}
.frame {
  display: none;
  min-width: var(--target);
  min-height: var(--target);
  padding: 0 var(--s1);
  border: 0;
  border-radius: var(--radius);
  background: transparent;
}
.frame .counter {
  --h: 36px;
  border-radius: var(--radius-perf);
}
/* Open: the same ring the current frame wears on the strip. */
.frame[aria-expanded='true'] .counter {
  box-shadow: 0 0 0 2px var(--panel), 0 0 0 4px var(--ink);
}

@media (max-width: 959px) {
  .nav {
    display: none;
  }
  .on-roll .roll {
    display: none;
  }
  .on-roll .wordmark {
    display: block;
    padding-left: var(--s2);
    font-size: var(--text-20);
  }
  .frame {
    display: grid;
    place-items: center;
  }
  .export {
    margin-inline: 0;
    width: var(--target);
    padding: 0;
    background: transparent;
  }
  .export-label,
  .keys {
    display: none;
  }
  .actions .export:disabled {
    box-shadow: none;
  }
  /* In the darkroom the way back reads "‹ Roll". */
  .on-darkroom .icon-roll {
    display: none;
  }
  .on-darkroom .icon-back {
    display: block;
  }
  .on-darkroom .chip {
    gap: var(--s1);
    padding: 0 var(--s2) 0 0;
  }
}

/* A small phone, or large text: the arrow alone leads back, or the last button leaves the screen. */
@media (max-width: 339px) {
  .topbar.on-darkroom {
    gap: 0;
    padding-inline: 0;
  }
  .on-darkroom .roll {
    min-width: var(--target);
  }
  .on-darkroom .label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .on-darkroom .chip {
    padding: 0;
  }
  .on-darkroom .actions {
    gap: 0;
  }
}
</style>
