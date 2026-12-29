export interface Arrangement {
  /** One above the other instead of side by side. */
  stacked: boolean
  /** Size of each picture in CSS pixels. */
  width: number
  height: number
}

/** Two pictures of one shape, as large as they get in this space. `label`: height of the words above each of them. */
export function arrange(width: number, height: number, aspect: number, { gap = 16, label = 36 } = {}): Arrangement {
  const fit = (w: number, h: number) => Math.max(0, Math.min(w, h * aspect))
  const beside = fit((width - gap) / 2, height - label)
  const above = fit(width, (height - gap) / 2 - label)
  // The eye compares more easily from left to right: one above the other has to be worth it.
  const stacked = above > 1.15 * beside
  const size = Math.floor(stacked ? above : beside)
  return { stacked, width: size, height: Math.floor(size / aspect) }
}

/** Pixels to render for it: sharp on the screen, not more than the engine keeps of a photo for test pictures, and not anew for every step of a resize. */
export function pixelsFor({ width, height }: Arrangement, density: number, most = 1024): { width: number; height: number } {
  if (!width || !height) return { width: 0, height: 0 }
  const long = Math.max(width, height)
  const pixels = Math.min(most, Math.ceil((long * Math.min(2, density)) / 64) * 64)
  return { width: Math.round((width * pixels) / long), height: Math.round((height * pixels) / long) }
}
