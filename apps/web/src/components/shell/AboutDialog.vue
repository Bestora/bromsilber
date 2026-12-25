<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import UiDialog from '../ui/UiDialog.vue'

const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()

/* Names, licences and links are facts and stay untranslated; what each one is used for is in the locale files. */
const CREDITS = [
  { id: 'libraw', name: 'LibRaw', licence: 'LGPL 2.1 / CDDL 1.0', url: 'https://www.libraw.org/' },
  // Part of the LibRaw build. The licence of libjpeg asks for the sentence about the group further down.
  { id: 'jpeg', name: 'libjpeg, zlib', licence: 'IJG, zlib', url: 'https://www.ijg.org/' },
  { id: 'jxl', name: 'jxl-oxide', licence: 'MIT / Apache 2.0', url: 'https://github.com/tirr-c/jxl-oxide' },
  { id: 'print', name: 'Little CMS (lcms-wasm), pdf-lib', licence: 'MIT', url: undefined },
  { id: 'archivo', name: 'Archivo, Omnibus-Type', licence: 'SIL Open Font License 1.1', url: 'https://github.com/Omnibus-Type/Archivo' },
  { id: 'cie', name: '© International Commission on Illumination (CIE)', licence: 'CC BY-SA 4.0', url: 'https://cie.co.at/data-tables' },
  { id: 'datasheets', name: 'Kodak, Fujifilm, Ilford, Foma, Adox, …', licence: undefined, url: undefined },
  { id: 'spectral', name: 'spectral_film_lut, © 2026 Jan Lohse', licence: 'MIT', url: 'https://github.com/JanLohse/spectral_film_lut' },
  { id: 'interface', name: 'Vue, Pinia, vue-i18n, idb', licence: 'MIT, ISC', url: undefined },
] as const
</script>

<template>
  <UiDialog v-model:open="open" :title="t('shell.about.title')">
    <p class="lead">{{ t('shell.about.what') }}</p>
    <p>{{ t('shell.about.private') }}</p>
    <p>{{ t('shell.about.licence') }}</p>

    <h3>{{ t('shell.about.builtWith') }}</h3>
    <dl>
      <div v-for="credit in CREDITS" :key="credit.id" class="credit">
        <dt>{{ t(`shell.about.credit.${credit.id}`) }}</dt>
        <dd>
          <a v-if="credit.url" :href="credit.url" target="_blank" rel="noreferrer">{{ credit.name }}</a>
          <span v-else>{{ credit.name }}</span>
          <span v-if="credit.licence" class="terms">{{ credit.licence }}</span>
        </dd>
      </div>
    </dl>
    <p class="marks">{{ t('shell.about.jpegGroup') }}</p>
    <p class="marks">{{ t('shell.about.trademarks') }}</p>
  </UiDialog>
</template>

<style scoped>
p {
  margin-bottom: var(--s3);
}
.lead {
  font-size: var(--text-16);
  font-weight: 600;
}
h3 {
  margin: var(--s5) 0 var(--s2);
}
.credit {
  padding-block: var(--s2);
  border-top: 1px solid var(--groove);
}
dt {
  font-weight: 700;
}
dd {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 var(--s3);
  margin: 0;
  overflow-wrap: anywhere;
}
.terms {
  color: var(--ink-soft);
  font-stretch: var(--condensed);
}
.marks {
  margin: var(--s3) 0 0;
  color: var(--ink-soft);
  font-size: var(--text-12);
}
</style>
