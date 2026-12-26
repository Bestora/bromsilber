import { describe, expect, it } from 'vitest'
import { drawShare, type ShareText } from './draw.ts'
import { planShare, SHARE_SIZE, STORY_COVERED, type ShareFormat, type ShareLook } from './layout.ts'

interface Line { text: string; left: number; right: number; y: number; size: number }

/** A canvas that only remembers the sharp text. Letters are 0.7 em wide, about as wide as expanded Archivo. */
function paper(): { ctx: CanvasRenderingContext2D; lines: Line[] } {
  const lines: Line[] = []
  const state = { font: '', textAlign: 'left', shadowColor: 'transparent' }
  const size = () => Number(/([\d.]+)px/.exec(state.font)![1])
  const own: Record<string, unknown> = {
    measureText: (text: string) => ({ width: text.length * size() * 0.7 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    fillText(text: string, x: number, y: number) {
      if (state.shadowColor !== 'transparent') return
      const wide = text.length * size() * 0.7
      const left = state.textAlign === 'right' ? x - wide : x
      lines.push({ text, left, right: left + wide, y, size: size() })
    },
  }
  const ctx = new Proxy(state, { get: (target, key: string) => own[key] ?? (key in target ? target[key as keyof typeof target] : () => {}) })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, lines }
}

const text: ShareText = { film: 'Kodak Professional Portra 400', crystals: '24 Milliarden Kristalle', negative: 'Negativ', crystalsLabel: 'Kristalle', detail: '0,04 mm dieses Fotos', frame: 12 }
const cases = (Object.keys(SHARE_SIZE) as ShareFormat[]).flatMap(format => (['strip', 'print', 'full'] as ShareLook[]).flatMap(look => [16 / 9, 3 / 2, 1, 2 / 3, 9 / 16].map(aspect => [format, look, aspect] as const)))

function write(format: ShareFormat, look: ShareLook, aspect: number, watermark: boolean): Line[] {
  const { ctx, lines } = paper()
  drawShare(ctx, planShare(format, look, aspect, watermark), {}, text, { base: '#e0873f', monochrome: false, watermark })
  return lines
}

describe('watermark and edge print', () => {
  it.each(cases)('%s, %s, aspect %f: the watermark can be read, and is gone when switched off', (format, look, aspect) => {
    const mark = write(format, look, aspect, true).filter(line => /bromsilber|milliarden/i.test(line.text))
    expect(mark.some(line => /bromsilber/i.test(line.text))).toBe(true)
    expect(mark.some(line => /milliarden/i.test(line.text))).toBe(true)
    for (const line of mark) expect(line.size, line.text).toBeGreaterThanOrEqual(20)
    expect(write(format, look, aspect, false).filter(line => /bromsilber|milliarden/i.test(line.text))).toEqual([])
  })

  it.each(cases)('%s, %s, aspect %f: no text is cut off, covered by Instagram or runs into other text', (format, look, aspect) => {
    const [width, height] = SHARE_SIZE[format]
    const [top, bottom] = format === 'story' ? [STORY_COVERED.top, height - STORY_COVERED.bottom] : [0, height]
    const lines = write(format, look, aspect, true)
    for (const line of lines) {
      expect(line.left, line.text).toBeGreaterThanOrEqual(0)
      expect(line.right, line.text).toBeLessThanOrEqual(width + 0.01)
      expect(line.y, line.text).toBeLessThanOrEqual(height)
      // What belongs to the photo itself; the neighbouring pieces of film may lie below Instagram's controls.
      if (/bromsilber|milliarden|kodak/i.test(line.text)) {
        expect(line.y - line.size * 0.69, line.text).toBeGreaterThanOrEqual(top)
        expect(line.y, line.text).toBeLessThanOrEqual(bottom)
      }
      for (const other of lines) if (other !== line && Math.abs(other.y - line.y) < 0.6 * Math.max(line.size, other.size)) expect(other.left >= line.right || other.right <= line.left, `${line.text} / ${other.text}`).toBe(true)
    }
  })
})
