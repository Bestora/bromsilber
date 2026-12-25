/** How a large rectangle is cut into pieces that are computed one after the other without visible joins. */
import type { CompiledFilm } from '../contracts.ts'
import type { Rect } from '../source/geometry.ts'

export interface Tile {
  /** Part of the negative this tile delivers, full-resolution pixels. */
  inner: Rect
  /** Part that is computed: the same size for all tiles of a cut, so that they can share memory. It contains `inner` plus the apron. */
  outer: Rect
}

/** Cut `rect` into tiles of at most `size` pixels a side; every tile gets at least `apron` pixels of surroundings. */
export function cut(rect: Rect, size: number, apron: number): Tile[] {
  const width = Math.min(size, rect.width)
  const height = Math.min(size, rect.height)
  const tiles: Tile[] = []
  for (let y = 0; y < rect.height; y += size) {
    for (let x = 0; x < rect.width; x += size) {
      tiles.push({
        inner: { x: rect.x + x, y: rect.y + y, width: Math.min(size, rect.width - x), height: Math.min(size, rect.height - y) },
        // The last tile of a row or column is moved inwards instead of being made smaller.
        outer: {
          x: rect.x + Math.min(x, rect.width - width) - apron,
          y: rect.y + Math.min(y, rect.height - height) - apron,
          width: width + 2 * apron,
          height: height + 2 * apron,
        },
      })
    }
  }
  return tiles
}

/** Radius of a Gaussian of this sigma in pixels as stages/blur.ts cuts it. */
const reach = (sigmaPx: number): number => (sigmaPx >= 0.05 ? Math.ceil(4.5 * sigmaPx) : 0)

/**
 * Pixels around a result that can still change it: the sum of everything that spreads sideways after the exposure, at `pitchUm`
 * µm per pixel. Halation and the developer bath are computed from the whole frame and need nothing here.
 */
export function apronFor(film: CompiledFilm, pitchUm: number, scannerBlurUm: number): number {
  const { scatter, cloudUm, development } = film
  const wide = scatter.wideUm.map((sigma, lane) => (scatter.wideWeight[lane] > 0 ? sigma : 0))
  const emulsion = reach(Math.max(...scatter.coreUm, ...wide) / pitchUm)
  // The inhibitor diffuses as long as development lasts. Four sigmas of the total leave less than 1e-4 of it outside, and two more
  // pixels cover the long tail a discrete kernel has when it is narrower than a pixel.
  const inhibits = development.inhibition.some(row => row.some(v => v > 0))
  const inhibitor = inhibits ? Math.ceil((4 * development.inhibitorUm * Math.sqrt(development.time)) / pitchUm) + 2 : 0
  return emulsion + inhibitor + reach(Math.max(...cloudUm) / pitchUm) + reach(scannerBlurUm / pitchUm) + 1
}
