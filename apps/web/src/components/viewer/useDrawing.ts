/** Draws the layers on the canvas, at most once per frame. */
import { onScopeDispose, watch, type Ref, type WatchSource } from 'vue'
import { drawPicture, type Picture } from './draw.ts'
import type { Stage, View } from './geometry.ts'

export function useDrawing(input: {
  canvas: Ref<HTMLCanvasElement | undefined>
  stage(): Stage
  view(): View
  picture(): Picture
  displayP3(): boolean | undefined
  /** What, besides stage and view, changes the picture. New bitmaps are announced by calling `requestDraw`. */
  changes: WatchSource[]
}) {
  let request = 0

  function draw() {
    request = 0
    const node = input.canvas.value
    if (!node) return
    const stage = input.stage()
    const width = Math.round(stage.width * stage.dpr)
    const height = Math.round(stage.height * stage.dpr)
    if (node.width !== width || node.height !== height) {
      node.width = width
      node.height = height
    }
    const ctx = node.getContext('2d', { colorSpace: input.displayP3() ? 'display-p3' : 'srgb' })
    if (ctx) drawPicture(ctx, stage, input.view(), input.picture())
  }

  function requestDraw() {
    request ||= requestAnimationFrame(draw)
  }

  watch([input.stage, input.view, () => input.displayP3(), ...input.changes], requestDraw, { flush: 'post' })
  onScopeDispose(() => cancelAnimationFrame(request))

  return { requestDraw }
}
