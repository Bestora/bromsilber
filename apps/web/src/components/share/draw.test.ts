import { describe, expect, it } from 'vitest'
import { ADDRESS, drawShare } from './draw.ts'
import { planShare, SHARE_SIZE, STORY_COVERED, type ShareFormat, type ShareLook } from './layout.ts'

/** A line of text and the rectangle it covers. */
interface Line { text: string; x0: number; y0: number; x1: number; y1: number; size: number; turned: boolean }

/** Mean width of a letter of Archivo in em, a little more than it really is. */
const WIDTHS: Record<string, number> = { expanded: 0.72, normal: 0.58, condensed: 0.44 }

/** A canvas that only remembers its text. */
function paper(): { ctx: CanvasRenderingContext2D; lines: Line[] } {
  const lines: Line[] = []
  const state = { font: '', textAlign: 'left' }
  const size = () => Number(/([\d.]+)px/.exec(state.font)![1])
  const wide = (text: string) => text.length * size() * WIDTHS[/(expanded|condensed|normal)/.exec(state.font)![1]!]!
  let at = { x: 0, y: 0, turned: false }
  const saved: (typeof at)[] = []
  const gradient = () => ({ addColorStop() {} })
  const own: Record<string, unknown> = {
    measureText: (text: string) => ({ width: wide(text) }),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    save: () => void saved.push(at),
    restore: () => void (at = saved.pop()!),
    translate: (x: number, y: number) => void (at = { ...at, x: at.x + x, y: at.y + y }),
    rotate: () => void (at = { ...at, turned: true }),
    fillText(text: string, x: number, y: number) {
      const [from, to, high] = [x, x + wide(text), size() * 0.7]
      lines.push({ text, size: size(), turned: at.turned, ...(at.turned ? { x0: at.x + y - high, x1: at.x + y, y0: at.y - to, y1: at.y - from } : { x0: at.x + from, x1: at.x + to, y0: at.y + y - high, y1: at.y + y }) })
    },
  }
  const ctx = new Proxy(state, { get: (target, key: string) => own[key] ?? (key in target ? target[key as keyof typeof target] : () => {}) })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, lines }
}

const FILM = 'Kodak Vision3 500T'
const cases = (Object.keys(SHARE_SIZE) as ShareFormat[]).flatMap(format => (['film', 'frame', 'print', 'full'] as ShareLook[]).flatMap(look => [16 / 9, 3 / 2, 1, 3 / 4, 2 / 3, 9 / 16].map(aspect => [format, look, aspect] as const)))

function write(format: ShareFormat, look: ShareLook, aspect: number, title: string, watermark: boolean): Line[] {
  const { ctx, lines } = paper()
  drawShare(ctx, planShare(format, look, aspect, { title, watermark }), {}, { title, film: FILM, frame: 12 }, false)
  return lines
}

describe.each(['', 'Hamburg bei Nacht', 'Ein ziemlich langer Titel für einen stillen Abend am Wasser'])('with the title "%s"', title => {
  it.each(cases)('%s, %s, aspect %f: the full address can be read, and is gone when switched off', (format, look, aspect) => {
    const lines = write(format, look, aspect, title, true)
    const [host, name] = [ADDRESS.host, ADDRESS.name].map(part => lines.filter(line => line.text === part))
    expect([host!.length, name!.length]).toEqual([1, 1])
    // One line without a gap: this is what people type.
    const [a, b] = [host![0]!, name![0]!]
    expect(a.turned ? a.y0 - b.y1 : b.x0 - a.x1).toBeCloseTo(0, 5)
    expect(a.size).toBeGreaterThanOrEqual(24)
    expect(write(format, look, aspect, title, false).some(line => /bestora|bromsilber/i.test(line.text))).toBe(false)
  })

  it.each(cases)('%s, %s, aspect %f: the title is written as typed, and nothing is cut off or on top of each other', (format, look, aspect) => {
    const [width, height] = SHARE_SIZE[format]
    for (const watermark of [true, false]) {
      const lines = write(format, look, aspect, title, watermark)
      if (title) {
        const written = lines.filter(line => line.text === title)
        expect(written).toHaveLength(1)
        expect(written[0]!.size).toBeGreaterThanOrEqual(title.length < 20 ? 28 : 17)
      }
      if (!title && !watermark && (look === 'print' || look === 'full')) expect(lines).toEqual([])
      for (const line of lines) {
        expect(line.x0 >= 0 && line.x1 <= width + 0.01 && line.y0 >= 0 && line.y1 <= height + 0.01, line.text).toBe(true)
        for (const other of lines) if (other !== line) expect(line.x1 <= other.x0 + 0.01 || other.x1 <= line.x0 + 0.01 || line.y1 <= other.y0 + 0.01 || other.y1 <= line.y0 + 0.01, `${line.text} / ${other.text}`).toBe(true)
      }
    }
  })
})

it('writes title, film and address on the sides of the film that lies over a story, clear of the controls of Instagram', () => {
  for (const aspect of [1.5, 0.75]) {
    const lines = write('story', 'film', aspect, 'Hamburg bei Nacht', true)
    expect(lines.map(line => line.text).sort()).toEqual(['Hamburg bei Nacht', FILM.toUpperCase(), ADDRESS.host, ADDRESS.name, '▸ 12'].sort())
    for (const line of lines) {
      expect(line.turned).toBe(true)
      expect(line.x1 <= 60 || line.x0 >= 1020, line.text).toBe(true)
      expect(line.y0 >= STORY_COVERED.top - 0.01 && line.y1 <= SHARE_SIZE.story[1] - STORY_COVERED.bottom + 0.01, line.text).toBe(true)
    }
  }
})

it('prints the film on its edge, as its maker does, also without title and address', () => {
  for (const look of ['film', 'frame'] as const) for (const [format, aspect] of [['story', 1.5], ['post', 1.5], ['square', 1.5], ['post', 0.75], ['story', 0.75]] as const) {
    const texts = write(format, look, aspect, '', false).map(line => line.text)
    expect(texts, `${look} ${format} ${aspect}`).toContain(FILM.toUpperCase())
    expect(texts).toContain('▸ 12')
  }
})
