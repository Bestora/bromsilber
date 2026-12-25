<script setup lang="ts">
/** A photo is open, but the film of its recipe is gone from this device: say so and offer others to load. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDarkroom } from '../../../stores/darkroom.ts'
import { useLibrary } from '../../../stores/library.ts'
import { useSettings } from '../../../stores/settings.ts'
import { plainName } from '../../film/boxText.ts'
import FilmBox from '../../film/FilmBox.vue'
import { recentFilms } from '../../film/recent.ts'
import { tryOns } from '../../film/shelf.ts'
import { useFilmChoice } from '../../film/useFilmChoice.ts'
import UiButton from '../../ui/UiButton.vue'
import UiIcon from '../../ui/UiIcon.vue'

const emit = defineEmits<{ loaded: [] }>()
const { t } = useI18n()
const darkroom = useDarkroom()
const library = useLibrary()
const settings = useSettings()
const choice = useFilmChoice()

/** The usual film of new photos first, then the ones this person likes and used. */
const offered = computed(() => {
  const usual = library.film(settings.defaultFilmId)
  const others = tryOns(library.films, usual?.id, library.favourites, recentFilms.value, library.isOwn, 4)
  return [...(usual ? [usual] : []), ...others].slice(0, 4)
})

function load(id: string) {
  choice.load(id)
  emit('loaded')
}
</script>

<template>
  <div class="missing-film">
    <p class="what" role="alert"><UiIcon name="warning" /><span>{{ t('develop.missingFilm.what') }}</span></p>
    <p>{{ t('develop.missingFilm.next') }}</p>
    <ul class="offers" role="list">
      <li v-for="film in offered" :key="film.id">
        <button type="button" class="offer" :aria-label="t('film.box.load', { name: film.name, iso: film.iso })" @click="load(film.id)">
          <FilmBox :film="film" :width="56" label="" />
          <span class="t-tight">{{ plainName(film.name) }}</span>
        </button>
      </li>
    </ul>
    <div>
      <UiButton icon="film" @click="darkroom.station = 'film'">{{ t('film.panel.allFilms') }}</UiButton>
    </div>
  </div>
</template>

<style scoped>
.missing-film {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s4);
}
.what {
  --icon-size: 16px;
  display: flex;
  gap: var(--s2);
  font-weight: 700;
}
.offers {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(68px, 1fr));
  gap: var(--s2);
}
.offer {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--s1);
  width: 100%;
  height: 100%;
  padding: var(--s2) 2px;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  font-size: var(--text-12);
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.offer:hover {
  background: var(--panel-raised);
}
</style>
