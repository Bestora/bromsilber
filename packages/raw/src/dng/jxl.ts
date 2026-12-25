// JPEG XL through libjxl, built as WebAssembly with SIMD (../../wasm-jxl). Used for DNG tiles of compression 52546.
import type { JxlModule } from '../../wasm-jxl/jxl.mjs'
import type { Pixels } from './png.ts'

/**
 * Decodes one codestream, raw or boxed. The samples are those of the file: `depth` is its bit depth (12 bit data
 * is 0..4095), and there is no colour conversion and no rotation.
 */
export type JxlDecoder = (codestream: Uint8Array) => Promise<Pixels>

// The error codes of wrapper.cpp. decode.ts recognises running out of memory by the word "memory".
const ERRORS = [
  '',
  'corrupt data',
  'truncated data',
  'not enough memory',
  'the picture is too large for the memory',
  'floating point and more than 16 bit are not supported',
  'this colour encoding would need colour management',
]

async function load(): Promise<JxlModule> {
  // Loaded on demand: only JPEG XL files need it.
  const { default: createModule } = await import('../../wasm-jxl/jxl.mjs')
  return createModule()
}

function decode(wasm: JxlModule, codestream: Uint8Array): Pixels {
  const check = (status: number) => {
    if (status) throw new Error(ERRORS[status])
  }
  const input = wasm._malloc(codestream.length) >>> 0
  const info = wasm._malloc(4 * 4) >>> 0
  if (!input || !info) {
    wasm._free(input)
    wasm._free(info)
    throw new Error(ERRORS[3])
  }
  try {
    wasm.HEAPU8.set(codestream, input)
    check(wasm._jxlOpen(input, codestream.length, info))
    const [width, height, channels, depth] = wasm.HEAPU32.subarray(info / 4, info / 4 + 4)
    const data = new Uint16Array(width * height * channels)
    wasm.out = data
    check(wasm._jxlDecode())
    return { width, height, channels, depth, data }
  } finally {
    wasm.out = undefined
    wasm._free(input)
    wasm._free(info)
  }
}

// WebAssembly memory never shrinks. Above this size the instance is given up after the tile, so that what one large
// tile needed (about 180 MB for 12 megapixels) is not held for as long as the worker lives. Ordinary tiles stay far below.
const KEPT_MEMORY = 128 * 2 ** 20

/** One WebAssembly instance serves all tiles of a decoder, unless they are so large that its memory is worth freeing. */
export function jxlDecoder(): JxlDecoder {
  let loaded: Promise<JxlModule> | undefined
  return async (codestream) => {
    loaded ??= load()
    const wasm = await loaded.catch((cause: unknown) => {
      // A failed download must not stick.
      loaded = undefined
      throw new Error(`JPEG XL: cannot fetch the decoder: ${cause instanceof Error ? cause.message : cause}`, { cause })
    })
    try {
      const pixels = decode(wasm, codestream)
      if (wasm.HEAPU8.length > KEPT_MEMORY) loaded = undefined
      return pixels
    } catch (cause) {
      // A trap or a stack overflow skips all cleanup, so after any failure the next tile gets a fresh instance.
      loaded = undefined
      // libjxl has no exceptions here: an allocation that fails inside it traps.
      const message = cause instanceof WebAssembly.RuntimeError ? 'the decoder stopped, most likely for lack of memory' : cause instanceof Error ? cause.message : cause
      throw new Error(`JPEG XL: ${message}`, { cause })
    }
  }
}

/** @deprecated The former name, from the time of jxl-oxide. Use jxlDecoder. */
export const jxlOxideDecoder: (load?: () => Promise<JxlOxide>) => JxlDecoder = () => jxlDecoder()

/** @deprecated Only still named by callers of jxlOxideDecoder; its argument is ignored. */
export interface JxlOxide {
  default(input?: { module_or_path: BufferSource }): Promise<unknown>
}
