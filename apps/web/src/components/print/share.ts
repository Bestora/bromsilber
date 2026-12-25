/** A finished file that could not be handed to the share sheet yet waits here for one more tap. */
import { shallowRef } from 'vue'
import { share, type ShareResult } from './platform.ts'

export interface Ready {
  blob: Blob
  name: string
}

export function useShare(send: (blob: Blob, name: string) => Promise<ShareResult> = share) {
  const ready = shallowRef<Ready>()
  /** True when the file is gone for good: shared, or the person closed the share sheet. */
  async function offer(blob: Blob, name: string): Promise<ShareResult> {
    const first = ready.value?.blob !== blob
    const result = await send(blob, name)
    // Refused twice in a row is not about the tap: give up instead of asking for ever.
    if (result === 'needs-tap' && first) ready.value = { blob, name }
    else ready.value = undefined
    return result === 'needs-tap' && !first ? 'failed' : result
  }
  return { ready, offer, drop: () => (ready.value = undefined) }
}
