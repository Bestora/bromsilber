import { describe, expect, it } from 'vitest'
import { crystalSpot, planShare, SHARE_SIZE, STORY_COVERED, visible, type Rect, type ShareFormat } from './layout.ts'
import { restore } from './state.ts'

const formats = Object.keys(SHARE_SIZE) as ShareFormat[]
const aspects = [16 / 9, 3 / 2, 4 / 3, 1, 3 / 4, 2 / 3, 9 / 16]
const inside = (r: Rect, w: number, h: number) => r.x >= -0.01 && r.y >= -0.01 && r.x + r.width <= w + 0.01 && r.y + r.height <= h + 0.01

describe('pictures for Instagram', () => {
  it.each(formats.flatMap(format => aspects.map(aspect => [format, aspect] as const)))('film strip, %s, aspect %f: whole photo, true shape, readable print', (format, aspect) => {
    const plan = planShare(format, 'strip', aspect, true)
    const [, main] = plan.pieces
    expect(plan.image.width / plan.image.height).toBeCloseTo(aspect, 5)
    expect(inside(plan.image, plan.width, plan.height)).toBe(true)
    const [top, bottom] = format === 'story' ? [STORY_COVERED.top, plan.height - STORY_COVERED.bottom] : [0, plan.height]
    for (const edge of main!.edges) {
      expect(edge.y).toBeGreaterThanOrEqual(top - 0.01)
      expect(edge.y + edge.height).toBeLessThanOrEqual(bottom + 0.01)
      for (const hole of main!.holes) expect(hole.y + hole.height <= edge.y + 0.01 || hole.y >= edge.y + edge.height - 0.01 || hole.x + hole.width <= edge.x + 0.01 || hole.x >= edge.x + edge.width - 0.01).toBe(true)
    }
    // Perforations never touch the photo.
    for (const { x, y, width, height } of main!.holes)
      expect(x + width <= plan.image.x || x >= plan.image.x + plan.image.width || y + height <= plan.image.y || y >= plan.image.y + plan.image.height).toBe(true)
  })

  it('draws the perforations of a landscape strip to scale: 8 per frame of 36 mm, 4.75 mm apart', () => {
    const [, main] = planShare('story', 'strip', 1.5, true).pieces
    const row = main!.holes.filter(h => h.y === main!.holes[0]!.y).map(h => h.x)
    expect((row[1]! - row[0]!) / (main!.image.width / 36)).toBeCloseTo(4.75, 5)
    expect(row.filter(x => x > main!.image.x && x < main!.image.x + main!.image.width)).toHaveLength(8)
  })

  it('shows negative and crystals in a story, the negative in a post', () => {
    const seen = (format: ShareFormat) => { const plan = planShare(format, 'strip', 1.5, true); return [0, 2].map(i => visible(plan.pieces[i]!.image, plan).height) }
    expect(Math.min(...seen('story'))).toBeGreaterThan(200)
    expect(seen('post')[0]).toBeGreaterThan(100)
    expect(seen('post')[1]).toBe(0)
  })

  it('keeps the watermark of a story clear of the controls of Instagram in every look', () => {
    for (const look of ['strip', 'print', 'full'] as const) for (const aspect of aspects) {
      const { signature, height } = planShare('story', look, aspect, true)
      expect(signature.y + signature.height, `${look} ${aspect}`).toBeLessThanOrEqual(height - STORY_COVERED.bottom + 0.01)
    }
  })

  it('looks at crystals where the picture is colourful and neither black nor white', () => {
    const w = 20, h = 12, rgba = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) rgba.set(i % w < 10 ? [255, 255, 255, 255] : [5, 5, 5, 255], i * 4)
    rgba.set([210, 110, 60, 255], (7 * w + 13) * 4)
    expect(crystalSpot(rgba, w, h)).toEqual({ x: 13.5 / w, y: 7.5 / h })
  })

  it('starts with a story, the film strip and the watermark, whatever is in the storage', () => {
    for (const stored of [null, '', '{', '{"format":"reel","watermark":"no"}']) expect(restore(stored)).toEqual({ format: 'story', look: 'strip', watermark: true })
    expect(restore('{"format":"post","look":"print","watermark":false}')).toEqual({ format: 'post', look: 'print', watermark: false })
  })
})
