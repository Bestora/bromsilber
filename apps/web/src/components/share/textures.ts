/** What a drawn film needs to look like one: grain, and light that shines beyond the frame. */

const surface = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height })

let tile: HTMLCanvasElement | undefined

/** Fine noise around middle grey, the same every time. */
export function grain(): HTMLCanvasElement {
  if (tile) return tile
  const side = 300
  tile = surface(side, side)
  const context = tile.getContext('2d')!
  const noise = context.createImageData(side, side)
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < noise.data.length; i += 4) {
    const v = 128 + 62 * (random() + random() + random() - 1.5)
    noise.data.set([v, v, v, 255], i)
  }
  context.putImageData(noise, 0, 0)
  return tile
}

/**
 * The bright lights of a photo as the red-sensitive layer gets them back from the film base, blurred by drawing them tiny.
 * `reach`: how far beyond each border of the photo they shine, as a share of its longer side.
 */
export function glowOf(photo: CanvasImageSource & { width: number; height: number }, reach: number): HTMLCanvasElement {
  const longer = Math.max(photo.width, photo.height)
  const k = 72 / longer
  const pad = reach * longer * k
  const small = surface(Math.round(photo.width * k + 2 * pad), Math.round(photo.height * k + 2 * pad))
  const context = small.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.fillStyle = '#000000'
  context.fillRect(0, 0, small.width, small.height)
  context.drawImage(photo, pad, pad, photo.width * k, photo.height * k)
  // To the fourth power: only the lights are left.
  context.globalCompositeOperation = 'multiply'
  for (let i = 0; i < 2; i++) context.drawImage(small, 0, 0)
  context.fillStyle = '#ff3a10'
  context.fillRect(0, 0, small.width, small.height)
  // Three shifted copies spread them a little further.
  context.globalCompositeOperation = 'lighter'
  context.globalAlpha = 0.45
  for (const [x, y] of [[2, 0], [-2, 0], [0, 2], [0, -2]] as const) context.drawImage(small, x, y)
  return small
}
