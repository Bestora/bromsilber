/** Where the frame is on screen, and everything that is measured from that: overlay tools, scale bar, locator, zoom. */
import { computed, type ComputedRef, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatUm } from '../../i18n.ts'
import { formatZoom, isFit, locator, MICRO_ZOOM, onStage, scaleBar, screenBox, viewWidthUm, type Frame, type Stage, type View } from './geometry.ts'
import type { OverlayApi } from './types.ts'

export function useScreenGeometry(input: {
  frame: ComputedRef<Frame | undefined>
  stage: Ref<Stage>
  view: Ref<View>
  /** There is a frame and a stage to put it on. */
  ready: ComputedRef<boolean>
  narrow: ComputedRef<boolean>
  compact: ComputedRef<boolean>
}) {
  const { frame, stage, view, ready, narrow, compact } = input
  const { t, locale } = useI18n()

  const frameOnScreen = computed(() => {
    const f = frame.value
    return f && stage.value.width ? screenBox(view.value, stage.value, { x: 0, y: 0, width: f.width, height: f.height }) : undefined
  })

  /** The part of the frame that is on the stage, CSS px. */
  const pictureOnScreen = computed(() => frameOnScreen.value && onStage(frameOnScreen.value, stage.value))

  const overlay = computed<OverlayApi | undefined>(() => {
    const box = frameOnScreen.value
    if (!box) return undefined
    return {
      toScreen: (x, y) => ({ x: box.x + x * box.width, y: box.y + y * box.height }),
      toImage: (x, y) => ({ x: (x - box.x) / box.width, y: (y - box.y) / box.height }),
      scale: Math.max(box.width, box.height),
    }
  })

  /** A percentage up to 400 %, beyond that the width of film in view. */
  const zoomText = computed(() => {
    if (!ready.value) return '–'
    if (view.value.zoom <= MICRO_ZOOM * 1.001) return formatZoom(view.value.zoom, locale.value)
    const width = Number(viewWidthUm(view.value, frame.value!, stage.value).toPrecision(2))
    return t('viewer.zoom.wide', { width: (void locale.value, formatUm(width)) })
  })

  const scale = computed(() => (ready.value ? scaleBar(view.value, frame.value!, stage.value, narrow.value ? 64 : 120) : undefined))
  const where = computed(() => (ready.value && !isFit(view.value, frame.value!, stage.value) ? locator(view.value, frame.value!, stage.value, compact.value ? 40 : 56) : undefined))

  return { frameOnScreen, pictureOnScreen, overlay, zoomText, scale, where }
}
