/** Double-precision reference of views.ts. */
import { apply3 } from '../math/linalg.ts'
import { SRGB_TO_XYZ_D50, TIME_STOPS, type LayerView } from './views.ts'

export function layersToXyzReference(value: ArrayLike<number>, view: LayerView): Float64Array {
  const out = new Float64Array(value.length)
  for (let i = 0; i < value.length; i += 4) {
    const v = [value[i], value[i + (view.monochrome ? 0 : 1)], value[i + (view.monochrome ? 0 : 2)]]
    const linear = v.map(x => (view.kind === 'time' ? 0.18 * 2 ** (TIME_STOPS * (x - 1)) : x * view.scale))
    out.set([...apply3(SRGB_TO_XYZ_D50, linear), 1], i)
  }
  return out
}
