<script setup lang="ts">
/** The emulsion lab, connected to the app: the shelf, the engine and the photo on the bench. */
import LabWorkbench from '@/components/lab/LabWorkbench.vue'
import type { LabServices } from '@/components/lab/services.ts'
import { engine } from '@/engine/client.ts'
import { useDarkroom } from '@/stores/darkroom.ts'
import { useLibrary } from '@/stores/library.ts'
import { useRoll } from '@/stores/roll.ts'

const library = useLibrary()
const darkroom = useDarkroom()
const roll = useRoll()

const services: LabServices = {
  films: () => library.films,
  isOwn: id => library.isOwn(id),
  validate: film => library.validate(film),
  curves: film => engine.curves(film),
  sample: (film, options) => engine.sample(film, options),
  save: film => library.saveFilm(film),
  async open(file) {
    const id = await library.importFilm(file)
    return library.film(id)!
  },
  hasPhoto: () => roll.current !== undefined,
  useOnPhoto(id) {
    darkroom.change({ filmId: id })
    darkroom.station = 'film'
    darkroom.view = 'darkroom'
  },
  close() {
    darkroom.view = roll.current ? 'darkroom' : 'roll'
  },
}
</script>

<template>
  <LabWorkbench :services="services" />
</template>
