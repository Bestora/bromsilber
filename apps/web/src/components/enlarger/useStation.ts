/**
 * Everything the print station talks to. The app gets the real stores and engine; a playground or test can provide its own.
 */
import { inject, type InjectionKey } from 'vue'
import type { DarkroomStore, EngineClient, LibraryStore, RollStore } from '../../contracts.ts'
import { engine } from '../../engine/client.ts'
import { useDarkroom } from '../../stores/darkroom.ts'
import { useLibrary } from '../../stores/library.ts'
import { useRoll } from '../../stores/roll.ts'

/** Stores with their refs unwrapped, as Pinia hands them out. */
type Unwrapped<T> = { [K in keyof T]: T[K] extends { value: infer V } ? V : T[K] }

export interface Station {
  darkroom: Unwrapped<DarkroomStore>
  library: Unwrapped<LibraryStore>
  roll: Unwrapped<RollStore>
  engine: Pick<EngineClient, 'sample'>
}

export const STATION: InjectionKey<Station> = Symbol('print-station')

export function useStation(): Station {
  return inject(STATION, () => ({
    darkroom: useDarkroom() as unknown as Station['darkroom'],
    library: useLibrary() as unknown as Station['library'],
    roll: useRoll() as unknown as Station['roll'],
    engine,
  }), true)
}
