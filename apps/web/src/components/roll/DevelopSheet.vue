<script setup lang="ts">
/** File type, size and destination for developing many pictures at full size. The choices are remembered. */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ExportOptions, Photo } from '../../contracts.ts'
import { features } from '../../platform/features.ts'
import { local, parse } from '../../stores/services.ts'
import { useToasts } from '../ui/useToasts.ts'
import UiButton from '../ui/UiButton.vue'
import UiSegments from '../ui/UiSegments.vue'
import UiSelect from '../ui/UiSelect.vue'
import UiSheet from '../ui/UiSheet.vue'
import UiSlider from '../ui/UiSlider.vue'
import { useDeveloping, type Destination } from './developing.ts'
import { megapixels, roughly } from './estimate.ts'
import { directoryPicker } from './folders.ts'
import type { Folder } from './saving.ts'

const props = defineProps<{ photos: Photo[] }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ started: [] }>()

const { t } = useI18n()
const developing = useDeveloping()
const toasts = useToasts()

const KEY = 'bromsilber.roll.export'
const saved = parse<Partial<ExportOptions>>(local.get(KEY), {})
const format = ref<ExportOptions['format']>(saved.format ?? 'jpeg')
const bits = ref<ExportOptions['bits']>(saved.bits ?? 16)
const colorSpace = ref<ExportOptions['colorSpace']>(saved.colorSpace ?? 'srgb')
const quality = ref(Math.round((saved.quality ?? 0.92) * 100))
const maxSide = ref(saved.maxSide ?? 0)

/** JPEG has 8 bits and nothing else; PNG stops at 16. */
const depths = computed<ExportOptions['bits'][]>(() => (format.value === 'jpeg' ? [8] : format.value === 'png' ? [8, 16] : [8, 16, 32]))
const depth = computed({
  get: () => (depths.value.includes(bits.value) ? bits.value : depths.value[depths.value.length - 1]),
  set: value => (bits.value = value),
})

/* ---- destination ---- */
const phone = (() => {
  const f = features()
  return (f.system === 'ios' || f.system === 'android') && f.shareFiles
})()
const canPickFolder = !phone && Boolean(directoryPicker())
const target = ref<'share' | 'folder' | 'download'>(phone ? 'share' : canPickFolder ? 'folder' : 'download')

/** The system allows one folder dialog at a time. */
let choosing = false
async function chooseFolder(): Promise<Folder | undefined> {
  if (choosing) return undefined
  choosing = true
  try {
    const chosen = await directoryPicker()!({ id: 'bromsilber-export', mode: 'readwrite' })
    developing.folder = chosen
    return chosen
  } catch (error) {
    if ((error as Error).name !== 'AbortError') toasts.show({ text: t('roll.develop.folderRefused') })
    return undefined
  } finally {
    choosing = false
  }
}

const estimate = computed(() => {
  if (developing.speed === undefined) return t('roll.develop.noEstimate')
  const seconds = props.photos.reduce((sum, p) => sum + megapixels(p, maxSide.value || undefined) * developing.speed!, 0)
  const { unit, value } = roughly(seconds)
  return t(`roll.develop.estimate.${unit}`, { n: value })
})

async function start() {
  let destination: Destination = { kind: target.value === 'share' ? 'share' : 'download' }
  if (target.value === 'folder') {
    const chosen = developing.folder ?? (await chooseFolder())
    if (!chosen) return
    destination = { kind: 'folder', folder: chosen }
  }
  const options: ExportOptions = {
    format: format.value,
    bits: depth.value,
    colorSpace: colorSpace.value,
    ...(format.value === 'jpeg' ? { quality: quality.value / 100 } : {}),
    ...(maxSide.value ? { maxSide: maxSide.value } : {}),
  }
  local.set(KEY, JSON.stringify({ ...options, bits: bits.value, quality: quality.value / 100 }))
  developing.start(props.photos.map(p => p.id), options, destination)
  open.value = false
  emit('started')
}
</script>

<template>
  <UiSheet v-model:open="open" :title="t('roll.develop.title', photos.length)">
    <div class="form">
      <UiSegments
        v-model="format"
        :label="t('roll.develop.format')"
        :options="[{ value: 'jpeg', label: 'JPEG' }, { value: 'tiff', label: 'TIFF' }, { value: 'png', label: 'PNG' }]"
      />
      <UiSlider v-if="format === 'jpeg'" v-model="quality" :label="t('roll.develop.quality')" :min="60" :max="100" :step="1" :default="92" unit="%" />
      <UiSegments v-else v-model="depth" :label="t('roll.develop.depth')" :options="depths.map(d => ({ value: d, label: t('roll.develop.bits', { n: d }) }))" />
      <UiSelect
        v-model="maxSide"
        :label="t('roll.develop.size')"
        :options="[
          { value: 0, label: t('roll.develop.full') },
          { value: 4096, label: t('roll.develop.side', { n: 4096 }) },
          { value: 2048, label: t('roll.develop.side', { n: 2048 }) },
        ]"
      />
      <UiSelect
        v-model="colorSpace"
        :label="t('roll.develop.space')"
        :options="(['srgb', 'display-p3', 'adobe-rgb', 'prophoto', 'rec2020'] as const).map(value => ({ value, label: t(`roll.develop.spaces.${value}`) }))"
      />

      <div class="destination">
        <template v-if="canPickFolder">
          <UiSegments
            v-model="target"
            :label="t('roll.develop.saveTo')"
            :options="[{ value: 'folder', label: t('roll.develop.folder') }, { value: 'download', label: t('roll.develop.downloads') }]"
          />
          <div v-if="target === 'folder'" class="folder">
            <p>{{ developing.folder ? developing.folder.name : t('roll.develop.folderLater') }}</p>
            <UiButton @click="chooseFolder">{{ t(developing.folder ? 'roll.develop.folderChange' : 'roll.develop.folderChoose') }}</UiButton>
          </div>
        </template>
        <p v-else>{{ t(phone ? 'roll.develop.byShare' : 'roll.develop.byDownload') }}</p>
      </div>

      <p class="estimate">{{ estimate }}</p>
    </div>
    <template #actions>
      <UiButton kind="quiet" @click="open = false">{{ t('roll.action.cancel') }}</UiButton>
      <UiButton kind="primary" :disabled="!photos.length" @click="start">{{ t('roll.develop.start', photos.length) }}</UiButton>
    </template>
  </UiSheet>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
}
.destination {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding-top: var(--s5);
  border-top: 1px solid var(--groove);
}
.folder {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
}
.folder p {
  min-width: 0;
  overflow-wrap: anywhere;
}
.estimate {
  font-weight: 600;
}
</style>
