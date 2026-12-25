<script setup lang="ts">
/** A bench for the stores: everything visible here comes from them or from the engine. */
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import { UiButton, UiProgress, UiSegments, UiSelect, UiSlider } from '../src/components/ui/index.ts'
import { setLanguage } from '../src/i18n.ts'
import { engine } from '../src/engine/client.ts'
import { paintScene } from '../src/engine/fake.ts'
import { useDarkroom } from '../src/stores/darkroom.ts'
import { useLibrary } from '../src/stores/library.ts'
import { useRoll } from '../src/stores/roll.ts'
import { useSettings } from '../src/stores/settings.ts'

const roll = useRoll()
const darkroom = useDarkroom()
const library = useLibrary()
const settings = useSettings()

const query = new URLSearchParams(location.search)
if (query.get('lang')) settings.language = query.get('lang') === 'de' ? 'de' : 'en'
if (query.get('theme')) settings.theme = query.get('theme') === 'safelight' ? 'safelight' : 'grey-card'
watch(() => settings.language, setLanguage, { immediate: true })

const screen = useTemplateRef('screen')
const renderError = ref('')
const adapter = ref('…')
engine.ready.then(r => (adapter.value = r.adapter), error => (adapter.value = error.message))

async function draw() {
  const canvas = screen.value
  if (!canvas || !darkroom.recipe) return
  try {
    const side = Math.round(Math.min(900, canvas.parentElement!.clientWidth) * Math.min(2, devicePixelRatio))
    const result = await engine.preview({ maxWidth: side, maxHeight: side })
    if (!result) return
    canvas.width = result.bitmap.width
    canvas.height = result.bitmap.height
    canvas.getContext('2d')!.drawImage(result.bitmap, 0, 0)
    canvas.dataset.drawn = String(Number(canvas.dataset.drawn ?? 0) + 1)
    result.bitmap.close()
    renderError.value = ''
  } catch (error) {
    renderError.value = (error as Error).message
  }
}
watch(() => darkroom.recipe, draw, { flush: 'post' })
// Another photo: never leave the picture of the last one standing under its name.
watch(() => roll.currentId, () => screen.value?.getContext('2d')?.clearRect(0, 0, screen.value.width, screen.value.height))
onMounted(draw)

async function addScenes() {
  const files: File[] = []
  for (const scene of ['landscape', 'portrait', 'night'] as const) {
    const blob = await new Promise<Blob>(resolve => paintScene(scene).toBlob(b => resolve(b!), 'image/jpeg', 0.92))
    files.push(new File([blob], `${scene}.jpg`, { type: 'image/jpeg' }))
  }
  const [first] = await roll.add(files)
  await roll.open(first)
}

async function addPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const [first] = await roll.add([...(input.files ?? [])])
  input.value = ''
  if (first) await roll.open(first)
}

const films = computed(() => library.films.map(f => ({ value: f.id, label: f.name })))
const histogramPath = computed(() => {
  const bins = darkroom.histogram?.bins
  if (!bins) return ''
  const top = Math.max(...bins.slice(1, -1), 1)
  return `M0 40 ${bins.map((n, i) => `L${i} ${40 - Math.min(1, n / top) * 38}`).join(' ')} L255 40 Z`
})
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`
const jpeg = { format: 'jpeg', bits: 8, colorSpace: 'srgb', quality: 0.9, maxSide: 2000 } as const
</script>

<template>
  <main>
    <header>
      <label class="add">
        <span>Add files</span>
        <input id="files" type="file" multiple @change="addPicked" />
      </label>
      <UiButton @click="addScenes">Add test pictures</UiButton>
      <UiButton :disabled="!roll.photos.length" @click="roll.queue(roll.photos.map(p => p.id), jpeg)">Develop all</UiButton>
      <UiButton @click="roll.queuePaused ? roll.resumeQueue() : roll.pauseQueue()">{{ roll.queuePaused ? 'Resume queue' : 'Pause queue' }}</UiButton>
      <p>{{ adapter }}, {{ megabytes(roll.storage.usedBytes) }} of {{ megabytes(roll.storage.quotaBytes) }}</p>
    </header>

    <p v-if="!roll.photos.length" class="empty">The roll is empty.</p>
    <ul v-else class="strip">
      <li v-for="photo in roll.photos" :key="photo.id">
        <button :aria-current="photo.id === roll.currentId" @click="roll.open(photo.id)">
          <img v-if="photo.thumbnailUrl" :src="photo.thumbnailUrl" alt="" />
          <span>{{ photo.frame }} {{ photo.fileName }}</span>
          <span class="status">{{ photo.status }}{{ photo.developed ? ', developed' : '' }}</span>
        </button>
        <UiProgress v-if="photo.status === 'developing'" :value="photo.progress ?? 0" :label="photo.fileName" />
        <p v-if="photo.error" role="alert">{{ photo.error }}</p>
      </li>
    </ul>

    <div v-if="darkroom.recipe" class="bench">
      <figure>
        <canvas ref="screen" />
        <figcaption>
          {{ darkroom.rendering ? 'rendering' : 'idle' }}, {{ darkroom.stats ? `${darkroom.stats.milliseconds.toFixed(0)} ms,` : '' }}
          suggested {{ darkroom.suggestedEv.toFixed(2) }} EV, {{ darkroom.recipe.output.mode }}
          {{ darkroom.paper?.name ?? darkroom.scanner?.name ?? '' }}
        </figcaption>
        <svg viewBox="0 0 255 40" preserveAspectRatio="none" role="img" aria-label="Histogram"><path :d="histogramPath" /></svg>
        <p v-if="darkroom.engineError || renderError" role="alert">{{ darkroom.engineError || renderError }}</p>
      </figure>
      <section>
        <UiSelect label="Film" :model-value="darkroom.recipe.filmId" :options="films" @update:model-value="(id: string) => darkroom.change({ filmId: id })" />
        <UiSlider
          label="Exposure" :model-value="darkroom.recipe.exposure.ev" :min="-3" :max="3" :step="1 / 6" unit="stops" :default="darkroom.suggestedEv"
          @preview="ev => darkroom.change({ exposure: { ev } }, { commit: false })" @update:model-value="ev => darkroom.change({ exposure: { ev } })"
        />
        <UiSlider
          label="Push" :model-value="darkroom.recipe.development.pushStops" :min="-2" :max="3" :step="1 / 3" unit="stops" :default="0"
          @preview="pushStops => darkroom.change({ development: { pushStops } }, { commit: false })"
          @update:model-value="pushStops => darkroom.change({ development: { pushStops } })"
        />
        <div class="row">
          <UiButton :disabled="!darkroom.canUndo" @click="darkroom.undo()">Undo</UiButton>
          <UiButton :disabled="!darkroom.canRedo" @click="darkroom.redo()">Redo</UiButton>
          <UiButton @click="darkroom.reset()">Reset</UiButton>
          <UiButton @click="darkroom.copyRecipe()">Copy recipe</UiButton>
          <UiButton @click="darkroom.pasteRecipe(roll.photos.map(p => p.id))">Paste to all</UiButton>
          <UiButton @click="roll.duplicate(roll.currentId!)">Duplicate</UiButton>
          <UiButton kind="quiet" @click="roll.remove([roll.currentId!])">Remove</UiButton>
        </div>
        <UiSegments v-model="settings.language" label="Language" :options="[{ value: 'en', label: 'English' }, { value: 'de', label: 'Deutsch' }]" />
        <UiSegments v-model="settings.theme" label="Theme" :options="[{ value: 'grey-card', label: 'Grey card' }, { value: 'safelight', label: 'Safelight' }]" />
        <p class="numbers">{{ darkroom.curves ? `ISO ${darkroom.curves.speedIso.toFixed(0)} measured` : '' }}</p>
      </section>
    </div>
  </main>
</template>

<style scoped>
main {
  display: grid;
  gap: var(--s4);
  padding: var(--s4);
  height: 100dvh;
  overflow: auto;
  align-content: start;
  grid-auto-rows: max-content;
}
header,
.row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  align-items: center;
}
.add {
  display: flex;
  gap: var(--s2);
  align-items: center;
  max-width: 100%;
}
.strip {
  display: flex;
  gap: var(--s2);
  overflow-x: auto;
  margin: 0;
  padding: var(--s1);
  list-style: none;
}
.strip li {
  flex: 0 0 148px;
}
.strip button {
  display: grid;
  gap: var(--s1);
  width: 100%;
  padding: var(--s1);
  border: 2px solid transparent;
  background: var(--panel);
  color: var(--ink);
  text-align: left;
  font: inherit;
  font-size: var(--text-12);
  cursor: pointer;
  overflow-wrap: anywhere;
}
.strip button[aria-current='true'] {
  border-color: var(--ink);
}
.strip img {
  width: 100%;
  aspect-ratio: 3 / 2;
  object-fit: contain;
}
.status {
  color: var(--ink-soft);
}
.bench {
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--panel-width);
  gap: var(--s4);
  align-items: start;
}
figure {
  margin: 0;
  display: grid;
  gap: var(--s2);
  justify-items: start;
}
canvas {
  max-width: 100%;
  max-height: 60dvh;
}
figcaption {
  font-size: var(--text-14);
}
svg {
  width: 100%;
  height: 40px;
  fill: var(--ink);
}
section {
  display: grid;
  gap: var(--s3);
  padding: var(--s3);
  background: var(--panel);
}
[role='alert'] {
  padding: var(--s2);
  background: var(--panel-raised);
  font-size: var(--text-14);
}
@media (max-width: 959px) {
  .bench {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
