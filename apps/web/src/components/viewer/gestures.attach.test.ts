// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { fitView, panBy, toImage, zoomAt, type Frame, type Point, type Stage } from './geometry.ts'
import { attachGestures, flingVelocity } from './gestures.ts'

const frame: Frame = { width: 6000, height: 4000, umPerPixel: 6 }
const stage: Stage = { width: 400, height: 400, dpr: 2 }

/** The stage with the real geometry behind it, driven by made-up pointer events. */
function setup() {
  const el = document.createElement('div')
  const state = { view: zoomAt(fitView(frame, stage), frame, stage, 8, { x: 200, y: 200 }), toggled: 0, flung: [] as number[][], moving: false }
  attachGestures(el, {
    pan: (dx, dy) => (state.view = panBy(state.view, frame, stage, dx, dy)),
    zoom: (factor, at) => (state.view = zoomAt(state.view, frame, stage, factor, at)),
    toggle: () => state.toggled++,
    dragging: () => {},
    touch: () => state.moving,
    release: (vx, vy) => state.flung.push([vx, vy]),
  })
  const send = (type: string, pointerId: number, at: Point, time: number, pointerType = 'touch') => {
    const event = new PointerEvent(type, { pointerId, pointerType, clientX: at.x, clientY: at.y, button: 0, bubbles: true })
    Object.defineProperty(event, 'timeStamp', { value: time })
    el.dispatchEvent(event)
  }
  return { el, state, send }
}

describe('two fingers', () => {
  it('pan and zoom at once: the film between the fingers stays between them', () => {
    const { state, send } = setup()
    send('pointerdown', 1, { x: 150, y: 200 }, 0)
    send('pointerdown', 2, { x: 250, y: 200 }, 10)
    const under = toImage(state.view, stage, { x: 200, y: 200 })
    const zoom = state.view.zoom
    // Apart by a factor of two, and together 40 px to the right and 30 px down.
    for (let i = 1; i <= 10; i++) {
      send('pointermove', 1, { x: 150 - 5 * i + 4 * i, y: 200 + 3 * i }, 10 + i * 16)
      send('pointermove', 2, { x: 250 + 5 * i + 4 * i, y: 200 + 3 * i }, 18 + i * 16)
    }
    expect(state.view.zoom / zoom).toBeCloseTo(2)
    const now = toImage(state.view, stage, { x: 240, y: 230 })
    expect(Math.abs(now.x - under.x) * state.view.zoom / stage.dpr).toBeLessThan(6)
    expect(Math.abs(now.y - under.y) * state.view.zoom / stage.dpr).toBeLessThan(6)
  })

  it('fling nothing and are not a double tap', () => {
    const { state, send } = setup()
    send('pointerdown', 1, { x: 150, y: 200 }, 0)
    send('pointerdown', 2, { x: 250, y: 200 }, 0)
    send('pointermove', 2, { x: 300, y: 200 }, 16)
    send('pointerup', 2, { x: 300, y: 200 }, 20)
    send('pointerup', 1, { x: 150, y: 200 }, 24)
    expect(state.flung).toEqual([])
    expect(state.toggled).toBe(0)
  })
})

describe('letting go', () => {
  const swipe = (send: ReturnType<typeof setup>['send'], pointerType: string, rest = 0) => {
    send('pointerdown', 1, { x: 100, y: 200 }, 0, pointerType)
    for (let i = 1; i <= 5; i++) send('pointermove', 1, { x: 100 + 16 * i, y: 200 }, 16 * i, pointerType)
    send('pointerup', 1, { x: 180, y: 200 }, 80 + rest, pointerType)
  }

  it('flings with a finger at the speed it had', () => {
    const { state, send } = setup()
    swipe(send, 'touch')
    expect(state.flung).toHaveLength(1)
    expect(state.flung[0][0]).toBeCloseTo(1)
    expect(state.flung[0][1]).toBe(0)
  })

  it('does not fling with a mouse, or after the finger has rested', () => {
    const { state, send } = setup()
    swipe(send, 'mouse')
    swipe(send, 'touch', 200)
    expect(state.flung).toEqual([])
    expect(flingVelocity([{ x: 0, y: 0, time: 0 }, { x: 2, y: 0, time: 80 }], 90)).toBeUndefined()
  })

  it('takes a tap that stops a glide as just that', () => {
    const { state, send } = setup()
    state.moving = true
    send('pointerdown', 1, { x: 100, y: 100 }, 0)
    send('pointerup', 1, { x: 100, y: 100 }, 20)
    state.moving = false
    send('pointerdown', 1, { x: 100, y: 100 }, 100)
    send('pointerup', 1, { x: 100, y: 100 }, 120)
    expect(state.toggled).toBe(0)
    send('pointerdown', 1, { x: 100, y: 100 }, 200)
    send('pointerup', 1, { x: 100, y: 100 }, 220)
    expect(state.toggled).toBe(1)
  })
})
