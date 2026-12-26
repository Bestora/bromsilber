import { describe, expect, it } from 'vitest'
import { cropped, planShare, SHARE_SIZE, STORY_COVERED, type Place, type Rect, type ShareFormat, type SharePlan } from './layout.ts'
import { restore } from './state.ts'

const formats = Object.keys(SHARE_SIZE) as ShareFormat[]
const looks = ['film', 'frame', 'print', 'full'] as const
const aspects = [2.4, 16 / 9, 3 / 2, 4 / 3, 1, 3 / 4, 2 / 3, 9 / 16]
const cases = formats.flatMap(format => aspects.map(aspect => [format, aspect] as const))
const signed = { title: 'Hamburg bei Nacht', watermark: true }
const everyWords = [signed, { title: '', watermark: true }, { title: 'Hamburg bei Nacht', watermark: false }, { title: '', watermark: false }]
const inside = (r: Rect, w: number, h: number) => r.x >= -0.01 && r.y >= -0.01 && r.x + r.width <= w + 0.01 && r.y + r.height <= h + 0.01
const apart = (a: Rect, b: Rect) => a.x + a.width <= b.x + 0.01 || b.x + b.width <= a.x + 0.01 || a.y + a.height <= b.y + 0.01 || b.y + b.height <= a.y + 0.01
/** Everything that is written, apart from what the maker of the film prints. */
const places = (plan: SharePlan): Place[] => [plan.title, plan.filmName, plan.address].filter(p => p !== undefined)

describe('film over the photo', () => {
  it.each(cases)('%s, aspect %f: the photo fills the format, and at most 22 %% of it lie below the film', (format, aspect) => {
    for (const shift of [-1, -0.3, 0, 1]) {
      const { image, width, height, film } = planShare(format, 'film', aspect, signed, shift)
      expect(image.width / image.height).toBeCloseTo(aspect, 5)
      expect(image.x <= 0.01 && image.y <= 0.01 && image.x + image.width >= width - 0.01 && image.y + image.height >= height - 0.01).toBe(true)
      expect((2 * film!.band) / (film!.upright ? width : height)).toBeLessThan(0.22)
      // Nothing of the film anywhere else.
      for (const hole of film!.holes) {
        const [at, end, side] = film!.upright ? [hole.x, hole.x + hole.width, width] : [hole.y, hole.y + hole.height, height]
        expect(end <= film!.band || at >= side - film!.band).toBe(true)
      }
    }
  })

  it('moves the photo from one end to the other', () => {
    const at = (shift: number) => planShare('story', 'film', 1.5, signed, shift).image
    expect(at(-1).x).toBeCloseTo(0)
    expect(at(1).x + at(1).width).toBeCloseTo(1080)
    expect(at(0).x + at(0).width / 2).toBeCloseTo(540)
    expect(planShare('square', 'full', 0.75, signed, 1).image.y).toBeCloseTo(1080 - 1440)
    expect([cropped('story', 'film', 1.5), cropped('story', 'film', 9 / 16), cropped('story', 'frame', 1.5), cropped('post', 'full', 0.8)]).toEqual([true, false, false, false])
  })
})

describe('one frame of film', () => {
  it.each(cases)('%s, aspect %f: the whole photo, clear of the perforations', (format, aspect) => {
    for (const words of everyWords) {
      const plan = planShare(format, 'frame', aspect, words)
      expect(plan.image.width / plan.image.height).toBeCloseTo(aspect, 5)
      expect(inside(plan.image, plan.width, plan.height)).toBe(true)
      for (const hole of plan.film!.holes) expect(apart(hole, plan.image)).toBe(true)
    }
  })

  it('fills the format with an upright photo, and its width with a landscape one', () => {
    for (const format of formats) expect(planShare(format, 'frame', 0.75, signed).film!.body.height / SHARE_SIZE[format][1]).toBeGreaterThan(0.94)
    for (const format of formats) expect(planShare(format, 'frame', 1.5, signed).image.width).toBeGreaterThan(1035)
  })

  it('has perforations to scale: 4.75 mm apart, 8 per frame of 36 mm', () => {
    const { film, image } = planShare('story', 'frame', 1.5, signed)
    const row = film!.holes.filter(h => h.y === film!.holes[0]!.y).map(h => h.x)
    expect((row[1]! - row[0]!) / film!.scale).toBeCloseTo(4.75, 5)
    expect(row.filter(x => x > image.x && x < image.x + image.width)).toHaveLength(8)
  })
})

describe('title and address', () => {
  it.each(formats.flatMap(format => looks.map(look => [format, look] as const)))('%s, %s: have places of their own where they can be read, exactly when there is something to write', (format, look) => {
    const [top, bottom] = format === 'story' ? [STORY_COVERED.top, SHARE_SIZE.story[1] - STORY_COVERED.bottom] : [0, SHARE_SIZE[format][1]]
    for (const aspect of aspects) for (const words of everyWords) {
      const plan = planShare(format, look, aspect, words)
      const written = places(plan)
      const marks = plan.film?.marks.map(mark => mark.place) ?? []
      expect(Boolean(plan.address)).toBe(words.watermark)
      // Without a title a print shows the name of the film in its place.
      expect(Boolean(plan.title)).toBe(Boolean(words.title) || (look === 'print' && words.watermark))
      for (const place of written) {
        expect(place.y).toBeGreaterThanOrEqual(top - 0.01)
        expect(place.y + place.height).toBeLessThanOrEqual(bottom + 0.01)
        expect(inside(place, plan.width, plan.height)).toBe(true)
        if (look === 'frame' || look === 'print') expect(apart(place, plan.image)).toBe(true)
        for (const other of [...(plan.film?.holes ?? []), ...marks, ...written]) expect(other === place || apart(place, other)).toBe(true)
      }
    }
  })
})

it('starts with a story, the film and the watermark, whatever is in the storage', () => {
  for (const stored of [null, '', '{', '{"format":"reel","look":"strip","watermark":"no"}']) expect(restore(stored)).toEqual({ format: 'story', look: 'film', watermark: true })
  expect(restore('{"format":"post","look":"print","watermark":false}')).toEqual({ format: 'post', look: 'print', watermark: false })
})
