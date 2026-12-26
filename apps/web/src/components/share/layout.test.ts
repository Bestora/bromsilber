import { describe, expect, it } from 'vitest'
import { planShare, SHARE_SIZE, STORY_COVERED, visible, type Rect, type ShareFormat } from './layout.ts'
import { restore } from './state.ts'

const formats = Object.keys(SHARE_SIZE) as ShareFormat[]
const aspects = [2.4, 16 / 9, 3 / 2, 4 / 3, 1, 3 / 4, 2 / 3, 9 / 16]
const cases = formats.flatMap(format => aspects.map(aspect => [format, aspect] as const))
const words = { title: true, watermark: true }
const inside = (r: Rect, w: number, h: number) => r.x >= -0.01 && r.y >= -0.01 && r.x + r.width <= w + 0.01 && r.y + r.height <= h + 0.01
const apart = (a: Rect, b: Rect) => a.x + a.width <= b.x + 0.01 || b.x + b.width <= a.x + 0.01 || a.y + a.height <= b.y + 0.01 || b.y + b.height <= a.y + 0.01

describe('film strip for Instagram', () => {
  it.each(cases)('%s, aspect %f: the whole photo in its true shape, clear of perforations and print', (format, aspect) => {
    const plan = planShare(format, 'strip', aspect, words)
    expect(plan.image.width / plan.image.height).toBeCloseTo(aspect, 5)
    expect(inside(plan.image, plan.width, plan.height)).toBe(true)
    const [photo, negative] = plan.pieces
    expect(apart(photo!.body, negative!.body)).toBe(true)
    for (const { image, holes, edges } of plan.pieces) {
      for (const hole of holes) expect([image, ...edges].every(r => apart(hole, r))).toBe(true)
      for (const edge of edges) expect(apart(edge, image)).toBe(true)
    }
  })

  it.each(cases)('%s, aspect %f: at least half of the negative', (format, aspect) => {
    const plan = planShare(format, 'strip', aspect, words)
    const { image } = plan.pieces[1]!
    const seen = visible(image, plan)
    expect((seen.width * seen.height) / (image.width * image.height)).toBeGreaterThan(0.499)
    // The same picture in the same size.
    expect([image.width, image.height]).toEqual([plan.image.width, plan.image.height])
  })

  it('shows all of the negative in a landscape story and next to an upright photo', () => {
    for (const plan of [planShare('story', 'strip', 1.5, words), planShare('post', 'strip', 0.75, words), planShare('square', 'strip', 2 / 3, words)]) expect(inside(plan.pieces[1]!.image, plan.width, plan.height)).toBe(true)
    expect(planShare('story', 'strip', 1.5, words).image.width).toBeGreaterThan(1035)
  })

  it('draws the perforations to scale: 4.75 mm apart, 8 per frame of 36 mm', () => {
    const [photo] = planShare('story', 'strip', 1.5, words).pieces
    const row = photo!.holes.filter(h => h.y === photo!.holes[0]!.y).map(h => h.x)
    expect((row[1]! - row[0]!) / (photo!.image.width / 36)).toBeCloseTo(4.75, 5)
    expect(row.filter(x => x > photo!.image.x && x < photo!.image.x + photo!.image.width)).toHaveLength(8)
  })
})

describe('print and full picture', () => {
  it.each(cases)('%s, aspect %f: text stays where it can be read', (format, aspect) => {
    const [top, bottom] = format === 'story' ? [STORY_COVERED.top, SHARE_SIZE.story[1] - STORY_COVERED.bottom] : [0, SHARE_SIZE[format][1]]
    for (const look of ['print', 'full'] as const) for (const title of [true, false]) for (const watermark of [true, false]) {
      const { lines, image, width } = planShare(format, look, aspect, { title, watermark })
      expect(lines.length > 0).toBe(title || watermark)
      for (const line of lines) {
        expect(line.y).toBeGreaterThanOrEqual(top)
        expect(line.y + line.height).toBeLessThanOrEqual(bottom + 0.01)
        expect(line.x >= 0 && line.x + line.width <= width).toBe(true)
        if (look === 'print') expect(apart(line, image)).toBe(true)
      }
    }
  })
})

it('starts with a story, the film strip and the watermark, whatever is in the storage', () => {
  for (const stored of [null, '', '{', '{"format":"reel","watermark":"no"}']) expect(restore(stored)).toEqual({ format: 'story', look: 'strip', watermark: true })
  expect(restore('{"format":"post","look":"print","watermark":false}')).toEqual({ format: 'post', look: 'print', watermark: false })
})
