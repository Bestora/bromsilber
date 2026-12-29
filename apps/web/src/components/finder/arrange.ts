export interface Arrangement {
  /** One above the other instead of side by side. */
  stacked: boolean
  /** Size of each picture in CSS pixels. */
  width: number
  height: number
  /** Height of the words above each picture. */
  label: number
}

/** The question and what to look for stand on one line above a picture of at least this width, below each other above a narrower one. */
export const WIDE = 330
const ONE_LINE = 36
const TWO_LINES = 56

/** Two pictures of one shape, as large as they get in this space. */
export function arrange(width: number, height: number, aspect: number, gap = 16): Arrangement {
  const fit = (w: number, h: number) => {
    const size = (label: number) => Math.max(0, Math.min(w, (h - label) * aspect))
    const label = size(ONE_LINE) < WIDE ? TWO_LINES : ONE_LINE
    return { label, size: size(label) }
  }
  const beside = fit((width - gap) / 2, height)
  const above = fit(width, (height - gap) / 2)
  // The eye compares more easily from left to right: one above the other has to be worth it.
  const stacked = above.size > 1.15 * beside.size
  const { size, label } = stacked ? above : beside
  return { stacked, width: Math.floor(size), height: Math.floor(Math.floor(size) / aspect), label }
}

/** Pixels to render for it: sharp on the screen, not more than the engine keeps of a photo for test pictures, and not anew for every step of a resize. */
export function pixelsFor({ width, height }: Pick<Arrangement, 'width' | 'height'>, density: number, most = 1024): { width: number; height: number } {
  if (!width || !height) return { width: 0, height: 0 }
  const long = Math.max(width, height)
  const pixels = Math.min(most, Math.ceil((long * Math.min(2, density)) / 64) * 64)
  return { width: Math.round((width * pixels) / long), height: Math.round((height * pixels) / long) }
}
