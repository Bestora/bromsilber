// Types of the generated module; the exported functions are defined in wrapper.cpp.

export interface JxlModule {
  /** Both views are refreshed by the runtime when the memory grows, so read them anew after every call. */
  HEAPU8: Uint8Array
  HEAPU32: Uint32Array
  /** Where _jxlDecode writes the samples. */
  out?: Uint16Array
  _malloc(size: number): number
  _free(pointer: number): void
  /** Reads the header and writes width, height, channels and bits per sample to `info`. Returns 0 or an error code. */
  _jxlOpen(data: number, size: number, info: number): number
  /** Decodes the codestream of the last successful _jxlOpen into `out`. Returns 0 or an error code. */
  _jxlDecode(): number
}

export default function createModule(): Promise<JxlModule>
