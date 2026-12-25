/** Loads a part of the interface when it is first shown; a part that fails leaves the rest of the app working. */
import { defineAsyncComponent, type Component } from 'vue'
import PartUnavailable from './PartUnavailable.vue'

export function part(files: Record<string, () => Promise<unknown>>, name: string): Component {
  const load = Object.entries(files).find(([path]) => path.endsWith(`/${name}.vue`))?.[1]
  if (!load) return PartUnavailable
  return defineAsyncComponent({ loader: load as () => Promise<Component>, errorComponent: PartUnavailable, delay: 100 })
}
