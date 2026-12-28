/** What will be shared. One for the app: the panel makes the picture, the picture area shows it. */
import { reactive, ref, shallowRef, watch } from 'vue'
import type { ShareFormat, ShareLook } from './layout.ts'

export interface ShareSettings {
  format: ShareFormat
  look: ShareLook
  /** On until the person switches it off. */
  watermark: boolean
}

export interface SharedPicture {
  blob: Blob
  url: string
  name: string
  width: number
  height: number
}

const STORAGE = 'bromsilber.share'

export function restore(stored: string | null): ShareSettings {
  const settings: ShareSettings = { format: 'story', look: 'film', watermark: true }
  try {
    const { format, look, watermark } = JSON.parse(stored ?? '{}') as Partial<ShareSettings>
    if (format === 'post' || format === 'square') settings.format = format
    if (look === 'frame' || look === 'print' || look === 'full') settings.look = look
    if (watermark === false) settings.watermark = false
  } catch {
    // A damaged entry: start with the defaults.
  }
  return settings
}

const read = () => { try { return localStorage.getItem(STORAGE) } catch { return null } }

export const settings = reactive<ShareSettings>(restore(read()))
export const picture = shallowRef<SharedPicture>()
export const failed = ref(false)
/** A photo is being developed: the picture on show, if any, is not yet the one that was asked for. Takes seconds on a phone. */
export const developing = ref(false)

watch(settings, () => {
  try { localStorage.setItem(STORAGE, JSON.stringify(settings)) } catch { /* Storage blocked: the choice lasts until the page is closed. */ }
})

export function show(next: SharedPicture | undefined): void {
  if (picture.value) URL.revokeObjectURL(picture.value.url)
  picture.value = next
}
