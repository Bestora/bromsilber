import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, shallowRef, type EffectScope } from 'vue'
import { latestWins } from '../../engine/latest.ts'
import type { PrintSource } from '../print/source.ts'
import { developing, failed, picture, settings } from './state.ts'
import { useSharePicture, type SharePicture } from './useSharePicture.ts'

vi.mock('./draw.ts', () => ({ drawShare: () => {}, GLOW_REACH: 2.2 }))
vi.mock('./textures.ts', () => ({ grain: () => undefined, glowOf: () => undefined }))

interface Canvas { width: number; height: number }
const canvases: Canvas[] = []
const load = vi.fn(async (_font: string, _text?: string) => [])
/** Developments the engine has been asked for, finished by hand. */
let asked: { width: number; finish: () => void; fail: () => void }[] = []
let scope: EffectScope
/** Encodings held back, as on a slow phone. */
let slow: (() => void)[] | undefined
let share: SharePicture
const title = ref('Łódź')
/** The engine's queue for pictures on screen: one is made, one waits, and a newer one takes the place of the waiting one. */
let queued = false

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(async () => {
  asked = []
  slow = undefined
  const develop = (width: number) => new Promise((resolve, reject) => asked.push({ width, finish: () => resolve({ close() {} }), fail: () => reject(new Error('out of memory')) }))
  const inLine = latestWins(develop)
  canvases.length = 0
  Object.assign(settings, { format: 'story', look: 'film', watermark: true })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('document', {
    fonts: { load },
    createElement: () => {
      const canvas = { width: 0, height: 0, getContext: () => ({}), toBlob: (done: (blob: Blob) => void) => {
        const file = new Blob([`${canvas.width}x${canvas.height}`])
        if (slow) slow.push(() => done(file))
        else done(file)
      } }
      canvases.push(canvas)
      return canvas
    },
  })
  const source = {
    photo: shallowRef({ id: '1', fileName: 'a.dng', frame: 1, get title() { return title.value } }),
    film: computed(() => ({ name: 'Ilford HP5', kind: 'bw-negative' })),
    format: ref('35mm'),
    negative: computed(() => ({ width: 3000, height: 2000 })),
    revision: ref('1'),
    pushStops: ref(0),
    picture: (width: number) => (queued ? inLine(width) : develop(width)),
  } as unknown as PrintSource
  scope = effectScope()
  share = scope.run(() => useSharePicture(source))!
  await tick()
})
afterEach(() => {
  scope.stop()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  queued = false
})

async function change(what: () => void) {
  what()
  await nextTick()
  await tick()
}

it('loads the fonts for the letters that will be written, not only for the basic ones', () => {
  expect(load.mock.lastCall![1]).toContain('Łódź')
  expect(load.mock.lastCall![1]).toContain('ILFORD HP5')
})

it('says that it is developing while the picture on show is still the one for other settings', async () => {
  asked[0]!.finish()
  await tick()
  expect(developing.value).toBe(false)
  const first = picture.value!.url
  await change(() => (settings.format = 'post'))
  expect([developing.value, picture.value!.url]).toEqual([true, first])
  // A title only draws again.
  asked[1]!.finish()
  await tick()
  await change(() => (title.value = 'Łódź 2'))
  expect(developing.value).toBe(false)
  expect(asked).toHaveLength(2)
})

it('is settled only with the latest settings, also when they change while it is waited for', async () => {
  let settled = false
  const waiting = share.settled().then(() => (settled = true))
  await change(() => (settings.format = 'square'))
  asked[0]!.finish()
  await tick()
  expect(settled).toBe(false)
  asked[1]!.finish()
  await waiting
  expect(picture.value!.name).toContain('square')
})

it('takes the old picture down when the new one cannot be made: it must not be shared for it', async () => {
  asked[0]!.finish()
  await tick()
  await change(() => (settings.format = 'post'))
  asked[1]!.fail()
  await tick()
  expect(picture.value).toBeUndefined()
  expect(developing.value).toBe(false)
})

it('gives the memory of its canvas back at once: Safari counts it until then', async () => {
  asked[0]!.finish()
  await tick()
  expect(await picture.value!.blob.text()).toBe('1080x1920')
  expect(canvases.map(canvas => [canvas.width, canvas.height])).toEqual([[0, 0]])
})

it('follows a drag on a slow phone: one picture is encoded at a time, and each one is shown', async () => {
  asked[0]!.finish()
  await tick()
  const shown = () => picture.value!.url
  const first = shown()
  slow = []
  // Three steps of a slider while the first of them is still being encoded.
  for (const next of ['a', 'ab', 'abc']) await change(() => (title.value = next))
  expect(slow).toHaveLength(1)
  slow.shift()!()
  await tick()
  const second = shown()
  expect(second).not.toBe(first)
  // Only the last step is left to do.
  expect(slow).toHaveLength(1)
  slow.shift()!()
  await share.settled()
  expect(shown()).not.toBe(second)
  expect(slow).toHaveLength(0)
})

it('does not bring back an overtaken picture that was still being encoded when the new one failed', async () => {
  asked[0]!.finish()
  await tick()
  slow = []
  await change(() => (title.value = 'slow'))
  await change(() => (settings.format = 'post'))
  asked[1]!.fail()
  await tick()
  slow.shift()!()
  await tick()
  expect(picture.value).toBeUndefined()
})

it('makes the picture asked for last, also after going back and forth while the engine is busy', async () => {
  queued = true
  asked[0]!.finish()
  await tick()
  vi.useFakeTimers()
  const after = async (milliseconds: number, what: () => void) => {
    what()
    await nextTick()
    await vi.advanceTimersByTimeAsync(milliseconds)
  }
  // A development that takes seconds, as on a phone, and more taps while it runs: post, square, its print, and back to the square.
  await after(500, () => (settings.format = 'post'))
  await after(500, () => (settings.format = 'square'))
  await after(500, () => (settings.look = 'print'))
  await after(5000, () => (settings.look = 'film'))
  // The engine gets on with its work, one picture after the other.
  for (let i = 1; i < asked.length && i < 8; i++) await after(1000, asked[i]!.finish)
  expect(failed.value).toBe(false)
  expect([picture.value?.name.includes('square'), developing.value]).toEqual([true, false])
  // Nothing is developed that nobody waits for any more: the one on its way, and the one asked for last.
  expect(asked).toHaveLength(3)
})
