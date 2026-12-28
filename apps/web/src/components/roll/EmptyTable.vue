<script setup lang="ts">
/** The first visit: film with pictures on it lies on the lit table, and next to it what to do and how to get good photos. */
import { useI18n } from 'vue-i18n'
import UiButton from '../ui/UiButton.vue'
import StartStrips from './StartStrips.vue'

defineProps<{
  /** A sample scene can be loaded. */
  sample: boolean
  busy: boolean
}>()
const emit = defineEmits<{ add: []; folder: []; sample: [] }>()

const { t } = useI18n()
const DEVICES = ['pixel', 'samsung', 'iphone', 'camera'] as const
</script>

<template>
  <div class="empty">
    <StartStrips class="strips" />
    <div class="column">
      <h2>{{ t('roll.empty.headline') }}</h2>

      <p class="next">{{ t('roll.empty.next') }}</p>
      <div class="buttons">
        <UiButton kind="primary" icon="plus" @click="emit('add')">{{ t('roll.action.add') }}</UiButton>
        <UiButton v-if="sample" :busy="busy" @click="emit('sample')">{{ t('roll.empty.sample') }}</UiButton>
        <UiButton class="folder" kind="quiet" @click="emit('folder')">{{ t('roll.action.folderLong') }}</UiButton>
      </div>
      <p class="hint">{{ t('roll.empty.drop') }}</p>

      <section class="raw" aria-labelledby="roll-raw">
        <h3 id="roll-raw">{{ t('roll.empty.raw') }}</h3>
        <dl>
          <template v-for="device in DEVICES" :key="device">
            <dt>{{ t(`roll.empty.${device}.name`) }}</dt>
            <dd>{{ t(`roll.empty.${device}.how`) }}</dd>
          </template>
        </dl>
      </section>
    </div>
  </div>
</template>

<style scoped>
.empty {
  position: relative;
  display: grid;
  grid-template-columns: minmax(380px, 9fr) 11fr;
  min-height: 0;
  overflow: hidden auto;
  background: var(--table);
  color: var(--on-table);
}
.column {
  align-self: center;
  grid-row: 1;
  max-width: 600px;
  padding: var(--s10) var(--s8) var(--s10) clamp(var(--s8), 5vw, 88px);
}
.strips {
  --zoom: clamp(0.72, 0.1 + 0.055 * (100vw / 100px), 1.15);
  position: sticky;
  top: 0;
  grid-row: 1;
  grid-column: 2;
  height: 100%;
  max-height: calc(100dvh - var(--s10));
  min-height: 420px;
}
h2 {
  max-width: 24ch;
  font-size: clamp(1.9rem, 0.9rem + 1.7vw, var(--text-44));
  font-stretch: var(--wide);
  font-weight: 800;
  line-height: 1.06;
  letter-spacing: -0.01em;
  hyphens: manual;
  text-wrap: balance;
}
.next {
  max-width: 62ch;
  margin-top: var(--s4);
  font-size: var(--text-16);
  text-wrap: pretty;
}
.hint {
  margin-top: var(--s3);
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  margin-top: var(--s4);
}
.buttons :deep(.button:not(.primary):not(.quiet)) {
  background: transparent;
  color: var(--on-table);
  box-shadow: inset 0 0 0 1.5px var(--on-table);
}
.buttons :deep(.button.quiet) {
  color: var(--on-table);
}
.buttons :deep(.button.primary) {
  background: var(--on-table);
  color: var(--paper);
}
.raw {
  margin-top: var(--s10);
  max-width: 62ch;
}
h3 {
  max-width: none;
  font-size: var(--text-14);
}
dl {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: var(--s2) var(--s5);
  margin-top: var(--s3);
}
dt {
  font-weight: 700;
}
dd {
  margin: 0;
}
/* Folders and dragging are for computers. */
@media (pointer: coarse) {
  .folder,
  .hint {
    display: none;
  }
}
@media (max-width: 899px) {
  .empty {
    display: block;
  }
  .strips {
    --zoom: 0.62;
    position: relative;
    height: clamp(230px, 40svh, 420px);
    min-height: 0;
  }
  .column {
    max-width: 640px;
    padding: var(--s6) var(--s4) var(--s8);
  }
}
@media (max-width: 599px) {
  .strips {
    --zoom: 0.5;
  }
  h2 {
    font-size: var(--text-28);
  }
  .buttons :deep(.button) {
    flex: 1 1 auto;
  }
  .raw {
    margin-top: var(--s8);
  }
}
</style>
