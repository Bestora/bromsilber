<script setup lang="ts">
/** The viewer between a title bar and a strip, as tall as in the darkroom. `?state=`, `?film=`, `?overlay=1`, `?frame=developed`. */
import { onMounted, ref } from 'vue'
import { useLibrary, libraryReady } from '../src/stores/library.ts'
import { useRoll } from '../src/stores/roll.ts'
import { useDarkroom } from '../src/stores/darkroom.ts'
import PhotoViewer from '../src/components/viewer/PhotoViewer.vue'

const query = new URLSearchParams(location.search)
const roll = useRoll()
const darkroom = useDarkroom()
const library = useLibrary()

const dodge = ref({ x: 0.72, y: 0.47, size: 0.09 })
function drag(e: PointerEvent, toImage: (x: number, y: number) => { x: number; y: number }) {
  const handle = e.currentTarget as HTMLElement
  if (e.type === 'pointerdown') handle.setPointerCapture(e.pointerId)
  else if (!handle.hasPointerCapture(e.pointerId)) return
  const box = handle.parentElement!.getBoundingClientRect()
  dodge.value = { ...dodge.value, ...toImage(e.clientX - box.left, e.clientY - box.top) }
}

onMounted(async () => {
  await libraryReady()
  if (query.get('state') !== 'empty') {
    const [id] = await roll.add([new File(['stand-in'], 'harbour.dng')])
    await roll.open(id)
    const film = query.get('film') ?? 'kodak-portra-400'
    if (library.film(film)) darkroom.change({ filmId: film })
    else console.warn('no such film', film, library.films.map(f => f.id).join(' '))
  }
  Object.assign(window, { demo: { roll, darkroom, library } })
})
</script>

<template>
  <main>
    <PhotoViewer>
      <template v-if="query.has('overlay')" #overlay="{ toScreen, toImage, scale }">
        <div
          class="dodge" data-viewer-own role="button" tabindex="0" aria-label="Dodge area"
          :style="{ left: `${toScreen(dodge.x, dodge.y).x}px`, top: `${toScreen(dodge.x, dodge.y).y}px`, width: `${2 * dodge.size * scale}px`, height: `${2 * dodge.size * scale}px` }"
          @pointerdown="drag($event, toImage)" @pointermove="drag($event, toImage)"
        >−⅓</div>
      </template>
    </PhotoViewer>
  </main>
</template>

<style scoped>
main {
  height: 100%;
}
.dodge {
  position: absolute;
  display: grid;
  place-items: center;
  transform: translate(-50%, -50%);
  border: 2px dashed var(--paper);
  border-radius: 50%;
  color: var(--paper);
  font-weight: 700;
  cursor: move;
  pointer-events: auto;
  touch-action: none;
}
</style>
