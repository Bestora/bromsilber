/**
 * Two things made from a decoded source: a small copy for test pictures, and the picture without film for comparison. No canvas
 * here; pixels come in and go out as arrays.
 */
import { D50_XY, encodeTransfer, SPACES } from '@bromsilber/engine/color/spaces'
import { exposeMatrix } from '@bromsilber/engine/color/camera'
import { adaptationMatrix, BRADFORD } from '@bromsilber/engine/color/cat'
import { xyzToDisplay } from '@bromsilber/engine/color/gamut'
import { apply3, mul3 } from '@bromsilber/engine/math/linalg'
import { paperCurve } from '@bromsilber/engine/scan/tone'
import { frameGeometry } from '@bromsilber/engine/source/geometry'
import { buildProxy, type Proxy } from '@bromsilber/engine/source/proxy'
import type { SourceImage } from '@bromsilber/engine/types/image'
import type { FrameSettings } from '@bromsilber/engine/types/recipe'

const WHOLE: FrameSettings = { format: '35mm' }

/** A sample scene file of `public/scenes`: scene light in floating point, no camera file (format in its README). */
export const isScene = (file: Blob): Promise<boolean> =>
  file.slice(0, 4).text().then(
    (magic) => magic === 'BSCN',
    // A file that cannot be read: the decoder is asked next and says so.
    () => false,
  )

/** The source itself, small: camera RGB averaged over blocks, upright and cropped. */
export function shrinkSource(source: SourceImage, maxSide: number, frame: FrameSettings = WHOLE): SourceImage {
  const { data, width, height } = buildProxy(source, frameGeometry(source, frame), maxSide)
  const rgb = new Float32Array(width * height * 3)
  for (let i = 0; i < width * height; i++) rgb.set(data.subarray(i * 4, i * 4 + 3), i * 3)
  return {
    width, height, layout: 'rgb', data: rgb,
    black: [0, 0, 0, 0], white: [1, 1, 1, 1],
    color: source.color, midGrey: source.midGrey, orientation: 1, exif: source.exif,
    // Still a finished picture whose lamps have to be put back (source/lamps.ts), and already restored by the averaging.
    finished: source.finished, headroom: source.headroom, lampsAsShown: source.lampsAsShown, highlightsRestored: true,
  }
}

/** A neutral rendering of camera RGB: white balanced, metered, with the tone curve of a print. RGBA in `space`. */
export function renderNeutral(proxy: Pick<Proxy, 'data' | 'width' | 'height'>, source: Pick<SourceImage, 'color' | 'midGrey'>, ev: number, space: 'srgb' | 'display-p3'): Uint8ClampedArray {
  const scene = exposeMatrix(source, { ev: 0, white: 'corrected' }, 6500)
  const matrix = mul3(adaptationMatrix(SPACES.srgb.white, D50_XY, BRADFORD), scene)
  const gain = 2 ** ev
  // The transfer curve once, not per pixel.
  const steps = 4096
  const trc = Uint8ClampedArray.from({ length: steps + 1 }, (_, i) => Math.round(encodeTransfer(SPACES[space].trc, i / steps) * 255))
  const out = new Uint8ClampedArray(proxy.width * proxy.height * 4)
  for (let i = 0; i < out.length; i += 4) {
    const [X, Y, Z] = apply3(matrix, proxy.data.subarray(i, i + 3))
    const lit = Math.max(Y * gain, 1e-6)
    // Luminance takes the curve; the colour keeps its ratios and leaves the gamut softly.
    const toned = 10 ** paperCurve(Math.log10(lit / 0.18))
    const k = (toned / lit) * gain
    const rgb = xyzToDisplay([X * k, Y > 0 ? toned : 0, Z * k], space)
    for (let c = 0; c < 3; c++) out[i + c] = trc[Math.round(rgb[c] * steps)]
    out[i + 3] = 255
  }
  return out
}
