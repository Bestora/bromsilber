import { describe, expect, it } from 'vitest'
import { edgeNumbers, edgeText, FILM, GATE, perforations, SEGMENT_MM, segmentPath, stripColours, stripStep } from './filmStrip.ts'

describe('35 mm strip', () => {
  it('has eight KS perforations per frame on each side, 4.75 mm apart', () => {
    const holes = perforations()
    expect(holes).toHaveLength(16)
    expect(holes[1]!.x - holes[0]!.x).toBeCloseTo(4.75)
    expect(SEGMENT_MM).toBe(38)
  })
  it('keeps the pitch across the joint of two frames', () => {
    const holes = perforations()
    expect(holes[0]!.x + SEGMENT_MM - holes[7]!.x).toBeCloseTo(FILM.perforation.pitch)
  })
  it('places the 36 × 24 gate between the two rows without touching them', () => {
    expect(GATE).toEqual({ x: 1, y: 5.5, width: 36, height: 24 })
    expect(FILM.perforationInset + FILM.perforation.across).toBeLessThan(GATE.y)
    expect(FILM.width - FILM.perforationInset - FILM.perforation.across).toBeGreaterThan(GATE.y + GATE.height)
  })
  it('draws base and holes as one path', () => {
    expect(segmentPath().match(/z/g)).toHaveLength(17)
  })
  it('prints the film’s own edge text, else its name', () => {
    expect(edgeText({ name: 'Tri-X 400', packaging: { edgeText: 'Kodak 400TX' } })).toBe('KODAK 400TX')
    expect(edgeText({ name: 'Night owl' })).toBe('NIGHT OWL')
    expect(edgeText(undefined)).toBe('')
    expect(edgeNumbers(12)).toEqual(['12', '12A'])
  })
  it('colours lettering by film kind', () => {
    expect(stripColours('bw-negative').print).not.toBe(stripColours('color-negative').print)
  })
  it('steps through frames and stops at the ends', () => {
    expect(stripStep('ArrowLeft', 0, 3)).toBe(0)
    expect(stripStep('ArrowRight', 1, 3)).toBe(2)
    expect(stripStep('End', 0, 3)).toBe(2)
    expect(stripStep('a', 0, 3)).toBeUndefined()
  })
})
