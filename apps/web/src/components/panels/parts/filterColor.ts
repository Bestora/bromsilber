/** The colour of a filter held against white paper in daylight, from its measured transmission. No DOM. */
import { encodeTransfer, SPACES } from '@bromsilber/engine/color/spaces'
import { inv3, apply3 } from '@bromsilber/engine/math/linalg'
import { integrate } from '@bromsilber/engine/spectral/grid'
import { filter as filterTransmittance } from '@bromsilber/engine/spectral/library'
import { illuminant, observer } from '@bromsilber/engine/spectral/tables'

const known = new Map<string, string>()

export function filterColor(id: string): string {
  let color = known.get(id)
  if (!color) known.set(id, (color = measure(id)))
  return color
}

function measure(id: string): string {
  const light = illuminant('D65')
  const transmittance = filterTransmittance(id)
  // The illuminant has Y = 1, so clear glass gives the white of sRGB.
  const xyz: [number, number, number] = [
    integrate(light, transmittance, observer.x),
    integrate(light, transmittance, observer.y),
    integrate(light, transmittance, observer.z),
  ]
  const linear = apply3(inv3(SPACES.srgb.toXyz), xyz)
  const byte = (v: number) => Math.round(255 * Math.min(1, Math.max(0, encodeTransfer(SPACES.srgb.trc, v))))
  return `rgb(${byte(linear[0])} ${byte(linear[1])} ${byte(linear[2])})`
}
