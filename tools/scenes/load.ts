/**
 * The sample scenes of the app (apps/web/public/scenes, format in its README) as engine input. Runs in browsers, workers and
 * Node: it needs only `fetch` and `DecompressionStream`.
 */
import type { SourceImage } from '../../packages/engine/src/types/image.ts'

export const SCENE_IDS = ['night', 'landscape', 'interior', 'portrait', 'chart', 'wedge'] as const
export type SceneId = (typeof SCENE_IDS)[number]

/** Scenes that also exist in 1536 × 1024, as `<id>-large.bin`. */
export const LARGE_SCENES: readonly SceneId[] = ['night']

/** The log curve of the samples: `value = 0.18 · 2^((code − mid) / perStop)`, code 0 is black. */
export const CURVE = { mid: 32768, perStop: 2048 } as const

export const codeToValue = (code: number): number => (code === 0 ? 0 : 0.18 * 2 ** ((code - CURVE.mid) / CURVE.perStop))
export const valueToCode = (value: number): number =>
  value > 0 ? Math.min(65535, Math.max(0, Math.round(CURVE.mid + CURVE.perStop * Math.log2(value / 0.18)))) : 0

/** What the JSON header of a scene file says. */
export interface SceneHeader {
  width: number
  height: number
  /** Chromaticity of the light in the scene; R = G = B in the samples is this white. */
  whiteXy: [number, number]
  /** Linear Rec.2020 samples → XYZ as seen in the scene (under `whiteXy`, not adapted), row-major. */
  toXyz: [number, number, number, number, number, number, number, number, number]
  /** Largest decoded sample value (0.18 = mid grey). */
  peak: number
  focalLengthMm?: number
}

const MAGIC = 'BSCN'

/** Larger sides than any sample will ever have: a damaged header must not ask for gigabytes. */
const MAX_SIDE = 8192

const isSide = (n: unknown): boolean => Number.isInteger(n) && (n as number) > 0 && (n as number) <= MAX_SIDE
const areNumbers = (a: unknown, length: number): boolean => Array.isArray(a) && a.length === length && a.every(Number.isFinite)

/** Header and the still compressed samples of a scene file. */
export function readContainer(bytes: ArrayBuffer | Uint8Array): { header: SceneHeader; body: Uint8Array } {
  const file = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const fail = (): never => { throw new Error('not a bromsilber scene file') }
  if (file.length < 8 || String.fromCharCode(...file.subarray(0, 4)) !== MAGIC) fail()
  const length = new DataView(file.buffer, file.byteOffset).getUint32(4, true)
  if (8 + length > file.length) fail()
  let header: SceneHeader
  try {
    header = JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + length))) as SceneHeader
  } catch {
    return fail()
  }
  if (!isSide(header?.width) || !isSide(header.height) || !areNumbers(header.whiteXy, 2) || !areNumbers(header.toXyz, 9) || !(header.peak >= 0 && header.peak < Infinity)) fail()
  return { header, body: file.subarray(8 + length) }
}

/**
 * Undoes the packing: bytes split into a high and a low plane, three colour planes (G, R − G, B − G), each sample stored as
 * the difference to `left + up − upleft`. All arithmetic modulo 65536. Returns interleaved RGB codes.
 */
export function unpack(packed: Uint8Array, width: number, height: number): Uint16Array {
  const pixels = width * height
  if (packed.length !== pixels * 6) throw new Error(`scene data has ${packed.length} bytes, expected ${pixels * 6}`)
  const planes = new Uint16Array(pixels * 3)
  for (let p = 0; p < 3; p++) {
    for (let y = 0; y < height; y++) {
      let left = 0, upLeft = 0
      for (let x = 0; x < width; x++) {
        const i = p * pixels + y * width + x
        const up = y ? planes[i - width]! : 0
        left = (((packed[i]! << 8) | packed[3 * pixels + i]!) + left + up - upLeft) & 0xffff
        planes[i] = left
        upLeft = up
      }
    }
  }
  const codes = new Uint16Array(pixels * 3)
  for (let i = 0; i < pixels; i++) {
    const g = planes[i]!
    codes[3 * i] = (g + planes[pixels + i]!) & 0xffff
    codes[3 * i + 1] = g
    codes[3 * i + 2] = (g + planes[2 * pixels + i]!) & 0xffff
  }
  return codes
}

/** A scene file as the engine takes it: linear Rec.2020, floating point, upright. */
export async function decodeScene(bytes: ArrayBuffer | Uint8Array): Promise<SourceImage> {
  const { header, body } = readContainer(bytes)
  const inflated = new Blob([body as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate'))
  const packed = await new Response(inflated).arrayBuffer().catch((cause: unknown) => {
    throw new Error('damaged bromsilber scene file', { cause })
  })
  const codes = unpack(new Uint8Array(packed), header.width, header.height)

  const table = new Float32Array(65536)
  for (let code = 1; code < 65536; code++) table[code] = codeToValue(code)
  const data = new Float32Array(codes.length)
  for (let i = 0; i < codes.length; i++) data[i] = table[codes[i]!]!

  // Well above the brightest sample: the engine must not take a scene lamp for a clipped sensor.
  const white = Math.max(1, header.peak * 1.25)
  return {
    width: header.width,
    height: header.height,
    layout: 'rgb',
    data,
    black: [0, 0, 0, 0],
    white: [white, white, white, white],
    color: { toXyz: header.toXyz, whiteXy: header.whiteXy, neutral: [1, 1, 1] },
    midGrey: 0.18 / white,
    orientation: 1,
    exif: { focalLengthMm: header.focalLengthMm },
  }
}

/** Where a scene lies on the server. `base` is the base URL of the app (`import.meta.env.BASE_URL` with Vite). */
export function sceneUrl(id: SceneId, { base = '/', large = false }: { base?: string; large?: boolean } = {}): string {
  return `${base.replace(/\/?$/, '/')}scenes/${id}${large && LARGE_SCENES.includes(id) ? '-large' : ''}.bin`
}

/** Fetches and decodes a sample scene. */
export async function loadScene(id: SceneId, options: { base?: string; large?: boolean; signal?: AbortSignal } = {}): Promise<SourceImage> {
  const url = sceneUrl(id, options)
  const response = await fetch(url, { signal: options.signal })
  if (!response.ok) throw new Error(`sample scene ${url}: ${response.status}`)
  return decodeScene(await response.arrayBuffer())
}
