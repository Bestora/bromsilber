/** Measures the tones of the open photo once, from its picture without film. */
import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { engine } from '../../../engine/client.ts'
import { useDarkroom } from '../../../stores/darkroom.ts'
import { useRoll } from '../../../stores/roll.ts'
import { sceneTones } from './tones.ts'

const SIZE = 256
/** The last photo measured, so that the hill is there at once when one comes back to the station. */
let last: { photo: string; tones: number[] } | undefined

export function useSceneTones() {
  const darkroom = useDarkroom()
  const roll = useRoll()
  const remembered = () => (last && last.photo === roll.currentId ? last.tones : undefined)
  const tones = shallowRef<number[] | undefined>(remembered())
  const measuring = ref(false)
  let alive = true
  onScopeDispose(() => (alive = false))

  async function measure() {
    const photo = roll.currentId
    if (tones.value || measuring.value || !photo) return
    measuring.value = true
    try {
      const bitmap = await engine.original(SIZE, SIZE)
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (context) {
        context.drawImage(bitmap, 0, 0)
        if (alive && roll.currentId === photo) {
          last = { photo, tones: sceneTones(context.getImageData(0, 0, bitmap.width, bitmap.height).data) }
          tones.value = last.tones
        }
      }
      bitmap.close()
    } catch {
      // Without the hill the curve still says what it says; engine errors are reported by the darkroom.
    } finally {
      measuring.value = false
      // Another photo was opened meanwhile and its first histogram went by: measure that one now.
      if (alive && roll.currentId !== photo && darkroom.histogram) void measure()
    }
  }

  watch(() => roll.currentId, () => (tones.value = remembered()))
  // The first histogram of a photo arrives once the engine has loaded and rendered it.
  watch(() => darkroom.histogram, histogram => histogram && void measure(), { immediate: true })

  return tones
}
