// DNG opcode lists. They are always big-endian, whatever the byte order of the file.
import type { GainMap } from '../../../engine/src/types/image.ts'
import type { DngLayout, WarpRectilinear } from './types.ts'

interface Opcode {
  id: number
  optional: boolean
  data: DataView
}

const NAMES = [
  '', 'WarpRectilinear', 'WarpFisheye', 'FixVignetteRadial', 'FixBadPixelsConstant', 'FixBadPixelsList', 'TrimBounds', 'MapTable',
  'MapPolynomial', 'GainMap', 'DeltaPerRow', 'DeltaPerColumn', 'ScalePerRow', 'ScalePerColumn', 'WarpRectilinear2',
]
const WARP_RECTILINEAR = 1
const GAIN_MAP = 9
const MAX_GAIN_POINTS = 1 << 22

function parseOpcodes(list: Uint8Array): Opcode[] {
  const view = new DataView(list.buffer, list.byteOffset, list.byteLength)
  const out: Opcode[] = []
  if (list.length < 4) return out
  const count = view.getUint32(0)
  for (let i = 0, at = 4; i < count && at + 16 <= list.length; i++) {
    const length = view.getUint32(at + 12)
    if (at + 16 + length > list.length) break
    out.push({
      id: view.getUint32(at),
      optional: (view.getUint32(at + 8) & 1) !== 0,
      data: new DataView(list.buffer, list.byteOffset + at + 16, length),
    })
    at += 16 + length
  }
  return out
}

function unused(listName: string, op: Opcode): string {
  return `${listName}: opcode ${op.id} (${NAMES[op.id] ?? 'unknown'}${op.optional ? ', optional' : ''}) is not applied`
}

/** Warnings for a list of which nothing is applied. */
export function ignoredOpcodes(listName: string, list: Uint8Array | undefined): string[] {
  return list ? parseOpcodes(list).map((op) => unused(listName, op)) : []
}

export interface GainTarget {
  layout: DngLayout
  /** ActiveArea size: the coordinate system of OpcodeList2. */
  width: number
  height: number
}

export function gainMapsOf(list: Uint8Array | undefined, target: GainTarget, warnings: string[]): GainMap[] {
  const out: GainMap[] = []
  for (const op of list ? parseOpcodes(list) : []) {
    if (op.id === GAIN_MAP) out.push(...convertGainMap(op.data, target, warnings))
    else warnings.push(unused('OpcodeList2', op))
  }
  return out
}

/**
 * One GainMap opcode gains the pixels of a rectangle, every RowPitch-th row and ColPitch-th column, of `Planes` planes.
 * The map itself is positioned relative to the whole image (pixel centres at (i + 0.5) / size), which is exactly the
 * `GainMap` convention, so only the choice of pixels has to be translated into CFA positions or channels.
 */
function convertGainMap(data: DataView, target: GainTarget, warnings: string[]): GainMap[] {
  const skip = (why: string): GainMap[] => {
    warnings.push(`OpcodeList2: GainMap skipped (${why})`)
    return []
  }
  if (data.byteLength < 76) return skip('truncated')
  const u = (i: number) => data.getUint32(i * 4)
  const [top, left, bottom, right, plane, planes, rowPitch, colPitch, rows, columns] = Array.from({ length: 10 }, (_, i) => u(i))
  const [spacingY, spacingX, originY, originX] = [40, 48, 56, 64].map((at) => data.getFloat64(at))
  const mapPlanes = data.getUint32(72)
  const points = rows * columns * mapPlanes
  if (points === 0 || points > MAX_GAIN_POINTS || data.byteLength < 76 + points * 4) return skip('bad size')
  if (rowPitch === 0 || colPitch === 0) return skip('pitch 0')
  // Between several points the distance must be positive: the engine divides by it.
  const apart = (points: number, spacing: number) => points === 1 || spacing > 0
  if (![spacingX, spacingY, originX, originY].every(Number.isFinite) || !apart(columns, spacingX) || !apart(rows, spacingY)) return skip('bad geometry')

  const all = new Float32Array(points)
  let identity = true
  for (let i = 0; i < points; i++) {
    all[i] = data.getFloat32(76 + i * 4)
    if (!(all[i] > 0 && all[i] < Infinity)) return skip('bad gain')
    if (Math.abs(all[i] - 1) > 1e-6) identity = false
  }
  // Samsung writes four unit maps into every file.
  if (identity) return []

  // A `GainMap` always covers the whole image; at most one missing row or column per pattern period is tolerated.
  const covers = (from: number, to: number, pitch: number, size: number) => from < pitch && to >= size - pitch
  if (!covers(top, bottom, rowPitch, target.height) || !covers(left, right, colPitch, target.width)) return skip('covers only part of the image')

  const layer = (mapPlane: number, targets: number[]): GainMap => {
    const gains = new Float32Array(rows * columns)
    for (let i = 0; i < gains.length; i++) gains[i] = all[i * mapPlanes + mapPlane]
    return { planes: targets, columns, rows, originX, originY, spacingX, spacingY, gains }
  }

  if (target.layout === 'bayer') {
    if (plane !== 0 || planes === 0) return []
    if (rowPitch > 2 || colPitch > 2) return skip('pitch does not fit a 2×2 pattern')
    const positions = [0, 1, 2, 3].filter((p) => (rowPitch === 1 || p >> 1 === top % 2) && (colPitch === 1 || (p & 1) === left % 2))
    return [layer(0, positions)]
  }
  if (rowPitch !== 1 || colPitch !== 1) return skip('pitched map on an image without a colour filter array')
  const channels = target.layout === 'rgb' ? 3 : 1
  const byMapPlane = new Map<number, number[]>()
  for (let p = plane; p < Math.min(plane + planes, channels); p++) {
    const m = Math.min(p, mapPlanes - 1)
    byMapPlane.set(m, [...(byMapPlane.get(m) ?? []), p])
  }
  return [...byMapPlane].map(([m, targets]) => layer(m, targets))
}

export function warpsOf(list: Uint8Array | undefined, warnings: string[]): WarpRectilinear[] {
  const out: WarpRectilinear[] = []
  for (const op of list ? parseOpcodes(list) : []) {
    const planes = op.id === WARP_RECTILINEAR && op.data.byteLength >= 4 ? op.data.getUint32(0) : 0
    if (planes < 1 || planes > 4 || op.data.byteLength < 4 + planes * 48 + 16) {
      warnings.push(unused('OpcodeList3', op))
      continue
    }
    const at = (i: number) => op.data.getFloat64(4 + i * 8)
    out.push({
      coefficients: Array.from({ length: planes }, (_, p) => Array.from({ length: 6 }, (_, i) => at(p * 6 + i))),
      center: [at(planes * 6), at(planes * 6 + 1)],
    })
    warnings.push('OpcodeList3: WarpRectilinear is reported but not applied')
  }
  return out
}
