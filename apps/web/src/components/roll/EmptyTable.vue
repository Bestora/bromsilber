<script setup lang="ts">
/** The first visit: an empty strip on a lit table, waiting for pictures, and how to get good ones. */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLibrary } from '../../stores/library.ts'
import UiButton from '../ui/UiButton.vue'
import FilmBase from './FilmBase.vue'
import { stripLayout } from './layout.ts'

const props = defineProps<{
  /** Film new pictures will be put on: its name is printed on the waiting strip. */
  filmId: string
  /** A sample scene can be loaded. */
  sample: boolean
  busy: boolean
}>()
const emit = defineEmits<{ add: []; folder: []; sample: [] }>()

const { t } = useI18n()
const library = useLibrary()

const box = ref<HTMLElement>()
const width = ref(0)
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(([entry]) => (width.value = entry.contentRect.width))
  observer.observe(box.value!)
})
onBeforeUnmount(() => observer?.disconnect())

const strip = computed(() => {
  if (!width.value) return undefined
  const frames = Array.from({ length: 6 }, (_, i) => ({ id: String(i), filmId: props.filmId, format: '35mm' as const }))
  return stripLayout(frames, { width: Math.min(width.value, 960), coarse: width.value < 500, space: 0 })[0].strips[0]
})

const edgeText = computed(() => {
  const film = library.film(props.filmId)
  return film?.packaging?.edgeText ?? film?.name ?? ''
})

const DEVICES = ['pixel', 'samsung', 'iphone', 'camera'] as const
</script>

<template>
  <div class="empty">
    <div ref="box" class="column">
      <!-- A second way to the same file dialog as the button below, for the pointer only. -->
      <div v-if="strip" class="strip" aria-hidden="true" :style="{ width: `${strip.width}px`, height: `${strip.height}px` }" @click="emit('add')">
        <FilmBase
          :width="strip.width"
          :height="strip.height"
          :margin="strip.margin"
          :gap="strip.gap"
          :frames="strip.frames"
          :numbers="strip.frames.map((_, i) => String(i + 1))"
          :edge-text="edgeText"
          perforated
        />
        <span
          v-for="(frame, i) in strip.frames"
          :key="i"
          class="window"
          :style="{ left: `${frame.x}px`, top: `${strip.margin}px`, width: `${frame.width}px`, height: `${frame.height}px` }"
        >
          <template v-if="i === 0">+</template>
        </span>
      </div>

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
  min-height: 0;
  overflow: auto;
  padding: var(--s8) var(--s8) var(--s10);
  background: var(--paper);
  color: var(--on-table);
}
.column {
  max-width: 960px;
}
.strip {
  position: relative;
  margin-bottom: var(--s10);
  box-shadow: var(--print-shadow);
  cursor: pointer;
}
.window {
  position: absolute;
  display: grid;
  place-items: center;
  /* Unexposed film: a shade lighter than the developed base around it. */
  background: color-mix(in srgb, var(--paper) 14%, var(--strip));
  color: var(--paper);
  font-size: var(--text-28);
  font-weight: 300;
}
.strip:hover .window:first-of-type {
  background: color-mix(in srgb, var(--paper) 26%, var(--strip));
}
h2 {
  max-width: 27ch;
  font-size: var(--text-28);
  font-stretch: var(--wide);
  font-weight: 800;
  line-height: 1.12;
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
@media (max-width: 599px) {
  .empty {
    padding: var(--s4) var(--s3) var(--s8);
  }
  .strip {
    margin-bottom: var(--s6);
  }
  h2 {
    font-size: var(--text-20);
  }
  .buttons :deep(.button) {
    flex: 1 1 auto;
  }
  .raw {
    margin-top: var(--s8);
  }
}
</style>
