// Types of the generated module; decode() is defined in wrapper.cpp.
import type { RawFile } from '../src/libraw.ts'

export interface LibRawModule {
  /** Refreshed by the runtime when the memory grows, so read it anew after every allocation. */
  HEAPU8: Uint8Array
  _malloc(size: number): number
  _free(pointer: number): void
  decode(pointer: number, length: number): RawFile | { error: string }
}

export default function createModule(): Promise<LibRawModule>
