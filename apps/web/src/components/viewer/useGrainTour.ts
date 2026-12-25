/**
 * The guided zoom for newcomers: from the whole frame to single crystals in three steps with a caption each. It flies by itself
 * and ends as soon as the person takes over; with reduced motion the reader goes from step to step instead.
 */
import { computed, onScopeDispose, ref } from 'vue'
import { fitZoom, grainZoom, MICRO_OPEN, microThreshold, type Frame } from './geometry.ts'
import { easeInOut, reducedMotion, type Viewport } from './useViewport.ts'

export type TourStep = 0 | 1 | 2

const STORED = 'bromsilber.grainTour'
/** Flight to each step, ms. */
const FLIGHT_MS = [700, 2600, 3600]
/** Time to read a caption before flying on, ms. */
const READ_MS = 2200
/** The flight waits this long at most for the engine to draw what is in view. */
const PATIENCE_MS = 6000

const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

function wasTaken(): boolean {
  try {
    return localStorage.getItem(STORED) !== null
  } catch {
    return false
  }
}

export function useGrainTour(input: {
  viewport: Viewport
  frame(): Frame | undefined
  /** Size of the grain the eye sees, µm: where the microscope opens. */
  crystalUm(): number | undefined
  /** Median crystal by count, µm: how close to go at the end. */
  medianUm(): number | undefined
  /** The engine is still drawing. */
  rendering(): boolean
  /** Put the viewer into the state the captions describe. */
  prepare(): void
}) {
  const { viewport } = input
  const step = ref<TourStep>()
  const automatic = ref(true)
  /** Offered on the picture until it has been started once or the crystals have been reached by hand. */
  const offered = ref(!wasTaken())
  let run = 0
  let flying = false

  function zoomOf(at: TourStep): number | undefined {
    const frame = input.frame()
    const crystal = input.crystalUm()
    if (!frame || crystal === undefined) return undefined
    const stage = viewport.stage.value
    if (at === 0) return fitZoom(frame, stage)
    // Just short of where the microscope field opens: the picture is only pixels and grain here.
    if (at === 1) return microThreshold(frame, stage, crystal) * 0.75
    // Single crystals: as close as the menu's entry of that name goes, and never short of the fully opened field.
    return Math.max(grainZoom(frame, stage, input.medianUm() ?? crystal), microThreshold(frame, stage, crystal) * MICRO_OPEN)
  }

  /** Not offered again: it has been taken, or the person found the crystals without it. */
  function retire() {
    offered.value = false
    try {
      localStorage.setItem(STORED, '1')
    } catch {
      // A private window: it is offered again next time.
    }
  }

  /** Forget the tour and leave the picture as it is. */
  function close() {
    run++
    step.value = undefined
  }
  function stop() {
    close()
    viewport.stop()
  }

  async function goTo(at: TourStep): Promise<boolean> {
    const zoom = zoomOf(at)
    if (zoom === undefined) return false
    step.value = at
    flying = true
    const arrived = await viewport.zoomTo(zoom, undefined, FLIGHT_MS[at], easeInOut)
    flying = false
    return arrived
  }

  async function start() {
    const mine = ++run
    input.prepare()
    retire()
    automatic.value = !reducedMotion()
    for (const at of [0, 1, 2] as const) {
      const arrived = await goTo(at)
      if (mine !== run) return
      if (!arrived) return close()
      if (!automatic.value || at === 2) return
      await pause(READ_MS)
      for (let waited = 0; waited < PATIENCE_MS && input.rendering() && mine === run; waited += 100) await pause(100)
      if (mine !== run) return
    }
  }

  /** With reduced motion: the reader asks for the next step. */
  function next() {
    if (step.value !== undefined && step.value < 2) void goTo((step.value + 1) as TourStep)
  }

  /** The person did something with the picture. Once the crystals are reached the last caption stays, to look around with. */
  function interrupt() {
    if (step.value !== undefined && (step.value < 2 || flying)) stop()
  }

  onScopeDispose(close)

  return { step, automatic, offered, active: computed(() => step.value !== undefined), start, next, stop, close, interrupt, retire }
}
