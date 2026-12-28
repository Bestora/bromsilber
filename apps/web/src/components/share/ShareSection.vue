<script setup lang="ts">
/** "Instagram": format, look and watermark, then the share sheet of the device. */
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatNumber } from '../../i18n.ts'
import { canShare, download, share } from '../print/platform.ts'
import { usePrintSource } from '../print/source.ts'
import { UiButton, UiField, UiPanel, UiProgress, UiSegments, UiSlider, UiToggle, useToasts } from '../ui/index.ts'
import { cropped } from './layout.ts'
import { developing, failed, picture, settings } from './state.ts'
import { useSharePicture } from './useSharePicture.ts'

const { t } = useI18n()
const toasts = useToasts()
const source = usePrintSource()
const { retry, settled } = useSharePicture(source)

const formats = computed(() => (['story', 'post', 'square'] as const).map(value => ({ value, label: t(`share.format.${value}`) })))
const looks = computed(() => (['film', 'frame', 'print', 'full'] as const).map(value => ({ value, label: t(`share.look.${value}`) })))
const title = computed({ get: () => source.photo.value?.title ?? '', set: title => source.describe?.({ title }) })
/** Photos that fill the format lose something: this moves what is left. */
const movable = computed(() => {
  const negative = source.negative?.value
  return !!negative && cropped(settings.format, settings.look, negative.width / negative.height)
})
const shift = computed(() => Math.round(100 * (source.photo.value?.shift ?? 0)))
const move = (value: number) => source.describe?.({ shift: value / 100 })
const shiftText = (value: number) => (value === 0 ? t('share.middle') : (value > 0 ? '+' : '−') + formatNumber(Math.abs(value), 0))
const sharing = canShare()
const ready = computed(() => picture.value !== undefined)
const refused = ref(false)
// The message was about the picture that could not be shared, not about the next one.
watch(picture, () => (refused.value = false))

async function save() {
  await settled()
  if (!picture.value) return
  download(picture.value.blob, picture.value.name)
  toasts.show({ text: t('share.saved', { name: picture.value.name }) })
}

/** The picture is already there when the button is pressed, so the browser still knows about the tap and opens its share sheet. */
async function send() {
  // At most a moment, if something was changed just now.
  await settled()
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
      <UiSlider
        v-if="movable"
        :label="t('share.crop')"
        :model-value="shift"
        :min="-100"
        :max="100"
        :step="1"
        :default="0"
        :format="shiftText"
        @preview="move"
        @update:model-value="move"
      />
      <p v-if="movable" class="hint">{{ t('share.drag') }}</p>
      <UiField v-slot="field" :label="t('share.title')">
        <input v-bind="field" v-model="title" type="text" dir="auto" maxlength="60" :placeholder="t('share.noTitle')" :disabled="!source.photo.value" autocomplete="off" enterkeyhint="done" />
      </UiField>
      <UiToggle v-model="settings.watermark" :label="t('share.watermark')" :help="t('share.watermarkHelp')" />
    </UiPanel>
    <div class="result" data-stick>
      <p v-if="!source.photo.value">{{ t('share.noPhoto') }}</p>
      <template v-else-if="failed">
        <p role="alert">{{ t('share.failed') }}</p>
        <UiButton icon="reset" @click="retry">{{ t('share.retry') }}</UiButton>
      </template>
      <template v-else>
        <UiProgress v-if="!ready || developing" :value="-1" :label="t('share.working')" />
        <div class="buttons">
          <UiButton v-if="sharing" kind="primary" icon="share" :disabled="!ready" :busy="developing" @click="send">{{ t('share.share') }}</UiButton>
          <UiButton :kind="sharing ? 'plain' : 'primary'" icon="download" :disabled="!ready" :busy="developing" @click="save">{{ t('share.save') }}</UiButton>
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
/* As on paper: on a tall screen the button that saves stays in reach while the settings scroll. */
@media (min-width: 960px) and (min-height: 640px) {
  .result {
    position: sticky;
    bottom: 0;
    z-index: 1;
    background: var(--panel);
  }
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
</style>
