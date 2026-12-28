/**
 * Light sources in finished pictures. A camera file knows how bright a lamp was, at least up to the point where the sensor is full. In a
 * JPEG the camera has pressed everything bright into the last bit below white: a lamp 10 stops above mid grey comes out only 2.5 stops
 * above it. Film would record next to nothing of it beyond a white patch; above all there would be no halation, which is nothing but the
 * few per cent of a very bright light that come back from the film base.
 *
 * So the light has to be put back. How much of a pixel is light source is read from how close it is to white:
 *
 *     x = 0.8·Y + 0.2·max(R, G, B),      s = clamp((x − 0.6) / 0.4)⁶,      light' = light · (1 + s·(2^stops − 1))
 *
 * Luminance counts most, because lamps burn out to white in all channels while a floodlit wall keeps its colour. The high power leaves
 * light walls, skin and clouds alone: at 80 % the factor is 2 where white gets 64.
 *
 * It works on linear light, so means of s·light over blocks of pixels stay exact: every pixel of a camera field carries s·(R + G + B)
 * in its fourth channel, and the exposure stage applies the factor.
 *
 * HDR photos of phones bring a gain map with the light above white, up to the file's `headroom` h (2 to 3 stops on a Pixel). There
 * the map is believed, and only what it could not hold is estimated: the same rule with h in the place of white (x / h instead of x),
 * so only pixels near the ceiling of the file count as light sources, and the factor gives them the stops beyond log2 h.
 */
import type { SourceImage } from '../types/image.ts'

export const LAMP_FROM = 0.6
/** Most stops the estimate adds. */
const LAMP_STOPS = 6

/** Share of light source in a pixel of a finished picture, 0..1. Linear RGB, 1 = the brightest the file holds. */
export function lampShare(r: number, g: number, b: number): number {
  const x = 0.8 * (0.2126 * r + 0.7152 * g + 0.0722 * b) + 0.2 * Math.max(r, g, b)
  if (x <= LAMP_FROM) return 0
  const t = Math.min(1, (x - LAMP_FROM) / (1 - LAMP_FROM))
  return t ** 6
}

export const LAMP_WGSL = /* wgsl */ `
fn lamp_share(v: vec3f) -> f32 {
  let x = 0.8 * dot(v, vec3f(0.2126, 0.7152, 0.0722)) + 0.2 * max(v.r, max(v.g, v.b));
  let t = clamp((x - ${LAMP_FROM}) / (1.0 - ${LAMP_FROM}), 0.0, 1.0);
  let t2 = t * t;
  return t2 * t2 * t2;
}
`

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

/** Stops above white that the file itself holds: 0 without a gain map. */
export const heldStops = (source: Pick<SourceImage, 'headroom'>): number => Math.log2(Math.max(1, source.headroom ?? 1))

/**
 * How many stops brighter than white the light sources of a finished picture probably were; undefined for camera files, which have
 * measured it. Two things speak for lamps: the rest of the picture is dark, and what is white is small. A white sky or a snowfield is
 * no lamp. Looks at about 40 000 pixels of the whole picture, whatever part of it will be used. With a gain map the picture is
 * judged as it was shown, without the map (`lampsAsShown`), and the answer is never less than the file holds itself.
 */
export function suggestLamps(source: Pick<SourceImage, 'data' | 'width' | 'height' | 'black' | 'white' | 'finished' | 'headroom' | 'lampsAsShown'>): number | undefined {
  if (!source.finished) return undefined
  if (source.lampsAsShown !== undefined) return Math.max(heldStops(source), source.lampsAsShown)
  const { data, width, height, black, white } = source
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 40_000)))
  const luminances: number[] = []
  let bright = 0
  for (let y = step >> 1; y < height; y += step) {
    for (let x = step >> 1; x < width; x += step) {
      const i = 3 * (y * width + x)
      const [r, g, b] = [0, 1, 2].map(k => (data[i + k] - black[k]) / (white[k] - black[k]))
      const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
      luminances.push(Y)
      if (Y > 0.8) bright++
    }
  }
  luminances.sort((a, b) => a - b)
  const median = Math.max(1e-4, luminances[luminances.length >> 1] ?? 1)
  const night = clamp01(Math.log2(0.16 / median) / 3)
  const small = clamp01((0.12 - bright / luminances.length) / 0.09)
  return Math.max(heldStops(source), Math.round(2 * LAMP_STOPS * night * small) / 2)
}
