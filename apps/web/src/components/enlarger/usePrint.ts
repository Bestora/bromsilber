/** The open photo's print or scan settings, and the two ways to change them: while dragging and for good. */
import { computed } from 'vue'
import type { DirectSettings, PrintSettings, ScanSettings } from '@bromsilber/engine/types/recipe'
import type { DeepPartial } from '../../contracts.ts'
import { useStation } from './useStation.ts'

export function useOutput<T extends ScanSettings | PrintSettings | DirectSettings>() {
  const station = useStation()
  const output = computed(() => station.darkroom.recipe!.output as T)
  const patch = (values: Partial<T>) => ({ output: values as DeepPartial<ScanSettings> })
  return {
    station,
    output,
    /** While a control moves: render, but no undo step. */
    preview: (values: Partial<T>) => station.darkroom.change(patch(values), { commit: false }),
    /** The gesture is over: one undo step. */
    set: (values: Partial<T>, label?: string) => station.darkroom.change(patch(values), { label }),
  }
}
