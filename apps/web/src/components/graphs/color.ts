import type { LayerColor } from './types.ts'

const NAMED = new Set(['ink', 'red', 'green', 'blue', 'cyan', 'magenta', 'yellow'])

/** Class, style and dash index of a line, for `graphs.css`. */
export function paint(color: LayerColor | undefined, index = 0): { class: string[]; style?: { '--c': string } } {
  const name = color ?? 'ink'
  const dash = `g-d${index % 4}`
  return NAMED.has(name) ? { class: [`g-c-${name}`, dash] } : { class: [dash], style: { '--c': name } }
}
