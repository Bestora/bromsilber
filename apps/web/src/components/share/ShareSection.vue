<script setup lang="ts">
/** "Instagram": format, look and watermark, then the share sheet of the device. */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { canShare, download, share } from '../print/platform.ts'
import { usePrintSource } from '../print/source.ts'
import { UiButton, UiField, UiPanel, UiProgress, UiSegments, UiToggle, useToasts } from '../ui/index.ts'
import { failed, picture, settings } from './state.ts'
import { useSharePicture } from './useSharePicture.ts'

const { t } = useI18n()
const toasts = useToasts()
const source = usePrintSource()
const { retry } = useSharePicture(source)

const formats = computed(() => (['story', 'post', 'square'] as const).map(value => ({ value, label: t(`share.format.${value}`) })))
const looks = computed(() => (['strip', 'print', 'full'] as const).map(value => ({ value, label: t(`share.look.${value}`) })))
const title = computed({ get: () => source.photo.value?.title ?? '', set: value => source.setTitle?.(value) })
const sharing = canShare()
const ready = computed(() => picture.value?.complete ?? false)
const refused = ref(false)

function save() {
  if (!picture.value) return
  download(picture.value.blob, picture.value.name)
  toasts.show({ text: t('share.saved', { name: picture.value.name }) })
}

/** The picture is already there when the button is pressed, so the browser still knows about the tap and opens its share sheet. */
async function send() {
  if (!picture.value) return
  const result = await share(picture.value.blob, picture.value.name)
  refused.value = result === 'failed' || result === 'needs-tap'
}
</script>

<template>
  <div>
    <UiPanel :title="t('share.heading')">
      <UiSegments v-model="settings.format" :label="t('share.format.label')" :options="formats" />
      <UiSegments v-model="settings.look" :label="t('share.look.label')" :options="looks" />
      <p class="hint">{{ t(`share.lookHelp.${settings.look}`) }}</p>
      <UiField v-slot="field" :label="t('share.title')">
        <input v-bind="field" v-model="title" type="text" maxlength="60" :placeholder="t('share.noTitle')" :disabled="!source.photo.value" autocomplete="off" enterkeyhint="done" />
      </UiField>
      <UiToggle v-model="settings.watermark" :label="t('share.watermark')" :help="t('share.watermarkHelp')" />
    </UiPanel>
    <div class="result">
      <p v-if="!source.photo.value">{{ t('share.noPhoto') }}</p>
      <template v-else-if="failed">
        <p role="alert">{{ t('share.failed') }}</p>
        <UiButton icon="reset" @click="retry">{{ t('share.retry') }}</UiButton>
      </template>
      <template v-else>
        <UiProgress v-if="!ready" :value="-1" :label="t('share.working')" />
        <div class="buttons">
          <UiButton v-if="sharing" kind="primary" icon="share" :disabled="!ready" @click="send">{{ t('share.share') }}</UiButton>
          <UiButton :kind="sharing ? 'plain' : 'primary'" icon="download" :disabled="!ready" @click="save">{{ t('share.save') }}</UiButton>
        </div>
        <p v-if="refused" role="alert">{{ t('paper-station.output.shareFailed') }}</p>
        <p v-else-if="!sharing" class="hint">{{ t('share.desktop') }}</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.hint {
  color: var(--ink-soft);
  font-size: var(--text-12);
}
.result {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s3) var(--s4) var(--s4);
  border-top: 2px solid var(--groove);
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
</style>
