import { describe, expect, it } from 'vitest'
import { planShare, SHARE_SIZE, STORY_COVERED, visible, type Rect, type ShareFormat } from './layout.ts'
import { restore } from './state.ts'

const formats = Object.keys(SHARE_SIZE) as ShareFormat[]
const aspects = [2.4, 16 / 9, 3 / 2, 4 / 3, 1, 3 / 4, 2 / 3, 9 / 16]
const cases = formats.flatMap(format => aspects.map(aspect => [format, aspect] as const))
const signed = { title: 'Hamburg bei Nacht', watermark: true }
const everyWords = [signed, { title: '', watermark: true }, { title: 'Hamburg bei Nacht', watermark: false }, { title: '', watermark: false }]
const inside = (r: Rect, w: number, h: number) => r.x >= -0.01 && r.y >= -0.01 && r.x + r.width <= w + 0.01 && r.y + r.height <= h + 0.01
const apart = (a: Rect, b: Rect) => a.x + a.width <= b.x + 0.01 || b.x + b.width <= a.x + 0.01 || a.y + a.height <= b.y + 0.01 || b.y + b.height <= a.y + 0.01

describe('film on the light table', () => {
  it.each(cases)('%s, aspect %f: the whole photo in its true shape, clear of perforations and print', (format, aspect) => {
    for (const words of everyWords) {
      const plan = planShare(format, 'strip', aspect, words)
      expect(plan.image.width / plan.image.height).toBeCloseTo(aspect, 5)
      expect(inside(plan.image, plan.width, plan.height)).toBe(true)
      const [photo, negative] = plan.pieces
      expect(apart(photo!.body, negative!.body)).toBe(true)
      for (const { image, holes, edges } of plan.pieces) {
        for (const hole of holes) expect([image, ...edges].every(r => apart(hole, r))).toBe(true)
        for (const edge of edges) expect(apart(edge, image)).toBe(true)
      }
    }
  })

  it.each(cases)('%s, aspect %f: at least half of the negative, as large as the photo', (format, aspect) => {
    for (const words of everyWords) {
      const plan = planShare(format, 'strip', aspect, words)
      const { image } = plan.pieces[1]!
      const seen = visible(image, plan)
      expect((seen.width * seen.height) / (image.width * image.height)).toBeGreaterThan(0.499)
      expect([image.width, image.height]).toEqual([plan.image.width, plan.image.height])
    }
  })

  it('shows all of the negative next to an upright photo, and most of it in a landscape story with the photo at full width', () => {
    for (const plan of [planShare('post', 'strip', 0.75, signed), planShare('square', 'strip', 2 / 3, signed)]) expect(inside(plan.pieces[1]!.image, plan.width, plan.height)).toBe(true)
    const story = planShare('story', 'strip', 1.5, signed)
    expect(story.image.width).toBeGreaterThan(1035)
    expect(visible(story.pieces[1]!.image, story).height / story.image.height).toBeGreaterThan(0.75)
  })

  it('draws the perforations to scale: 4.75 mm apart, 8 per frame of 36 mm', () => {
    const [photo] = planShare('story', 'strip', 1.5, signed).pieces
    const row = photo!.holes.filter(h => h.y === photo!.holes[0]!.y).map(h => h.x)
    expect((row[1]! - row[0]!) / photo!.scale).toBeCloseTo(4.75, 5)
    expect(row.filter(x => x > photo!.image.x && x < photo!.image.x + photo!.image.width)).toHaveLength(8)
  })
})

describe('title and address', () => {
  it.each(formats.flatMap(format => (['strip', 'print', 'full'] as const).map(look => [format, look] as const)))('%s, %s: have a place of their own where they can be read, exactly when there is something to write', (format, look) => {
    const [top, bottom] = format === 'story' ? [STORY_COVERED.top, SHARE_SIZE.story[1] - STORY_COVERED.bottom] : [0, SHARE_SIZE[format][1]]
    for (const aspect of aspects) for (const words of everyWords) {
      const plan = planShare(format, look, aspect, words)
      const places = [plan.title, plan.film, plan.address].filter(p => p !== undefined)
      expect(Boolean(plan.address)).toBe(words.watermark)
      // Without a title a print shows the name of the film in its place.
      expect(Boolean(plan.title)).toBe(Boolean(words.title) || (look === 'print' && words.watermark))
      for (const place of places) {
        expect(place.y).toBeGreaterThanOrEqual(top)
        expect(place.y + place.height).toBeLessThanOrEqual(bottom + 0.01)
        expect(place.x >= 20 && place.x + place.width <= plan.width - 20).toBe(true)
        if (look !== 'full') expect(apart(place, plan.image)).toBe(true)
        for (const { body } of plan.pieces) expect(apart(place, body)).toBe(true)
        for (const other of places) expect(other === place || apart(place, other)).toBe(true)
      }
    }
  })
})

it('starts with a story, the film strip and the watermark, whatever is in the storage', () => {
  for (const stored of [null, '', '{', '{"format":"reel","watermark":"no"}']) expect(restore(stored)).toEqual({ format: 'story', look: 'strip', watermark: true })
  expect(restore('{"format":"post","look":"print","watermark":false}')).toEqual({ format: 'post', look: 'print', watermark: false })
})
