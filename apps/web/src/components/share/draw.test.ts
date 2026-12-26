import { describe, expect, it } from 'vitest'
import { ADDRESS, drawShare } from './draw.ts'
import { planShare, SHARE_SIZE, STORY_COVERED, type ShareFormat, type ShareLook } from './layout.ts'

interface Line { text: string; left: number; right: number; y: number; size: number }

/** Mean width of a letter of Archivo in em, a little more than it really is. */
const WIDTHS: Record<string, number> = { expanded: 0.72, normal: 0.58, condensed: 0.44 }

/** A canvas that only remembers the sharp text. */
function paper(): { ctx: CanvasRenderingContext2D; lines: Line[] } {
  const lines: Line[] = []
  const state = { font: '', textAlign: 'left', shadowColor: 'transparent' }
  const size = () => Number(/([\d.]+)px/.exec(state.font)![1])
  const wide = (text: string) => text.length * size() * WIDTHS[/(expanded|condensed|normal)/.exec(state.font)![1]!]!
  const own: Record<string, unknown> = {
    measureText: (text: string) => ({ width: wide(text) }),
    createLinearGradient: () => ({ addColorStop() {} }),
    fillText(text: string, x: number, y: number) {
      if (state.shadowColor !== 'transparent') return
      const left = state.textAlign === 'right' ? x - wide(text) : x
      lines.push({ text, left, right: left + wide(text), y, size: size() })
    },
  }
  const ctx = new Proxy(state, { get: (target, key: string) => own[key] ?? (key in target ? target[key as keyof typeof target] : () => {}) })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, lines }
}

const FILM = 'Kodak Vision3 500T'
const cases = (Object.keys(SHARE_SIZE) as ShareFormat[]).flatMap(format => (['strip', 'print', 'full'] as ShareLook[]).flatMap(look => [16 / 9, 3 / 2, 1, 3 / 4, 2 / 3, 9 / 16].map(aspect => [format, look, aspect] as const)))

function write(format: ShareFormat, look: ShareLook, aspect: number, title: string, watermark: boolean): Line[] {
  const { ctx, lines } = paper()
  drawShare(ctx, planShare(format, look, aspect, { title: Boolean(title), watermark }), {}, { title, film: FILM, frame: 12 }, { base: '#e0873f', monochrome: false, watermark })
  return lines
}

describe.each(['', 'Hamburg bei Nacht', 'Ein ziemlich langer Titel für einen stillen Abend am Wasser'])('with the title "%s"', title => {
  it.each(cases)('%s, %s, aspect %f: the full address can be read, and is gone when switched off', (format, look, aspect) => {
    const lines = write(format, look, aspect, title, true)
    const [host, name] = [ADDRESS.host, ADDRESS.name].map(part => lines.filter(line => line.text === part))
    expect([host!.length, name!.length]).toEqual([1, 1])
    // One line without a gap: this is what people type.
    expect(name![0]!.left).toBeCloseTo(host![0]!.right, 5)
    expect(name![0]!.y).toBe(host![0]!.y)
    expect(host![0]!.size).toBeGreaterThanOrEqual(24)
    expect(write(format, look, aspect, title, false).some(line => /bestora|bromsilber/i.test(line.text))).toBe(false)
  })

  it.each(cases)('%s, %s, aspect %f: the title is written as typed, and nothing is cut off, covered or on top of each other', (format, look, aspect) => {
    const [width, height] = SHARE_SIZE[format]
    const [top, bottom] = format === 'story' ? [STORY_COVERED.top, height - STORY_COVERED.bottom] : [0, height]
    for (const watermark of [true, false]) {
      const lines = write(format, look, aspect, title, watermark)
      if (title) expect(lines.filter(line => line.text === title)).toHaveLength(1)
      if (look !== 'strip' && !title && !watermark) expect(lines).toEqual([])
      for (const line of lines) {
        expect(line.left >= 0 && line.right <= width + 0.01, line.text).toBe(true)
        expect(line.y - line.size * 0.69, line.text).toBeGreaterThanOrEqual(top)
        expect(line.y, line.text).toBeLessThanOrEqual(bottom)
        for (const other of lines) if (other !== line && Math.abs(other.y - line.y) < 0.6 * Math.max(line.size, other.size)) expect(other.left >= line.right - 0.01 || other.right <= line.left + 0.01, `${line.text} / ${other.text}`).toBe(true)
      }
    }
  })
})
