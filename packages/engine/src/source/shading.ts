/**
 * Lens shading of the file (DNG GainMaps) as one grid with a gain per plane: CFA position of the sensor (Bayer) or RGB channel.
 * The CPU proxy and the GPU tiles sample the same grid, so they agree.
 */
import type { GainMap, SourceImage } from '../types/image.ts'

export interface Shading {
  columns: number
  rows: number
  /** Position of the first node and distance between nodes, relative to the image size; position of pixel x is (x + 0.5) / width. */
  originX: number
  originY: number
  spacingX: number
  spacingY: number
  /** Four gains per node, one per plane, row by row. */
  gains: Float32Array
}

/** Along one axis of a grid: the node at or before a relative position and the weight of the node after it, clamped to the ends. */
export function gridPosition(nodes: number, origin: number, spacing: number, position: number): [node: number, weight: number] {
  if (nodes < 2) return [0, 0]
  const g = Math.min(nodes - 1, Math.max(0, (position - origin) / spacing))
  const node = Math.min(Math.floor(g), nodes - 2)
  return [node, g - node]
}

/** Bilinear gain of one plane at a relative position. `stride` is the number of gains per node: 4, or 1 for a single GainMap. */
export function gainAt(s: Shading | GainMap, u: number, v: number, plane: number, stride = 4): number {
  const [x, fx] = gridPosition(s.columns, s.originX, s.spacingX, u)
  const [y, fy] = gridPosition(s.rows, s.originY, s.spacingY, v)
  const right = s.columns > 1 ? stride : 0
  const down = s.rows > 1 ? s.columns * stride : 0
  const at = (y * s.columns + x) * stride + (stride === 1 ? 0 : plane)
  const g = s.gains
  return (g[at] * (1 - fx) + g[at + right] * fx) * (1 - fy) + (g[at + down] * (1 - fx) + g[at + down + right] * fx) * fy
}

/**
 * Gains at a lattice of positions, as the proxy needs them: the grid is interpolated down once per line and only across per
 * position. `line(v)` selects the line, `at(i, gain)` writes the four plane gains at position `us[i]`.
 */
export function shadingLines(s: Shading, us: ArrayLike<number>): { line(v: number): void; at(i: number, gain: Float64Array): void } {
  const left = new Int32Array(us.length)
  const weight = new Float64Array(us.length)
  for (let i = 0; i < us.length; i++) [left[i], weight[i]] = gridPosition(s.columns, s.originX, s.spacingX, us[i])
  const across = new Float64Array(s.columns * 4)
  const right = s.columns > 1 ? 4 : 0
  return {
    line(v) {
      const [y, f] = gridPosition(s.rows, s.originY, s.spacingY, v)
      const above = y * s.columns * 4
      const below = above + (s.rows > 1 ? s.columns * 4 : 0)
      for (let k = 0; k < across.length; k++) across[k] = s.gains[above + k] * (1 - f) + s.gains[below + k] * f
    },
    at(i, gain) {
      const j = left[i] * 4
      const f = weight[i]
      for (let k = 0; k < 4; k++) gain[k] = across[j + k] * (1 - f) + across[j + right + k] * f
    },
  }
}

/** Nodes of the common grid when the maps of a file do not share one. */
const FINE = 65

/** All gain maps of a file, multiplied per plane. Without maps: a single node with gain 1. */
export function shadingOf(source: Pick<SourceImage, 'gainMaps'>): Shading {
  const maps = source.gainMaps ?? []
  if (maps.length === 0) return { columns: 1, rows: 1, originX: 0, originY: 0, spacingX: 1, spacingY: 1, gains: new Float32Array([1, 1, 1, 1]) }
  const first = maps[0]
  const shared = maps.every(m => (['columns', 'rows', 'originX', 'originY', 'spacingX', 'spacingY'] as const).every(k => m[k] === first[k]))
  const grid = shared ? first : { columns: FINE, rows: FINE, originX: 0, originY: 0, spacingX: 1 / (FINE - 1), spacingY: 1 / (FINE - 1) }
  const { columns, rows, originX, originY } = grid
  // A DNG map with a single node along an axis states a spacing of 0; the shader divides by it.
  const spacingX = columns > 1 ? grid.spacingX : 1
  const spacingY = rows > 1 ? grid.spacingY : 1
  const gains = new Float32Array(columns * rows * 4).fill(1)
  for (const map of maps) {
    for (const plane of map.planes) {
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < columns; i++) {
          gains[(j * columns + i) * 4 + plane] *= shared ? map.gains[j * columns + i] : gainAt(map, originX + i * spacingX, originY + j * spacingY, 0, 1)
        }
      }
    }
  }
  return { columns, rows, originX, originY, spacingX, spacingY, gains }
}

/**
 * WGSL: `gain_at(uv)` returns the four plane gains. Expects `grid: array<vec4f>` and a uniform `p` with
 * `gridSize: vec2u`, `gridOrigin: vec2f`, `gridSpacing: vec2f`.
 */
export const SHADING_WGSL = /* wgsl */ `
fn gain_at(uv: vec2f) -> vec4f {
  let last = vec2f(p.gridSize - 1u);
  let g = clamp((uv - p.gridOrigin) / p.gridSpacing, vec2f(0.0), last);
  let i = vec2u(min(floor(g), max(last - 1.0, vec2f(0.0))));
  let f = g - vec2f(i);
  let j = min(i + 1u, p.gridSize - 1u);
  let top = mix(grid[i.y * p.gridSize.x + i.x], grid[i.y * p.gridSize.x + j.x], f.x);
  let bottom = mix(grid[j.y * p.gridSize.x + i.x], grid[j.y * p.gridSize.x + j.x], f.x);
  return mix(top, bottom, f.y);
}
`
