import { describe, expect, it } from 'vitest'
import { bars, blankPieces, DX_MODULES, dxCode, edgeNumbers, edgeText, edgeType, FILM, GATE, perforations, SEGMENT_MM, segmentPath, stripColours, stripStep } from './filmStrip.ts'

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
  it('encodes the DX barcode with the DX number, frame, half frame and parity', () => {
    // 79-7 at frame 22A, worked out by hand from the layout: 1001111 0 0111 010110 1 0, twelve ones, so parity 0.
    expect(dxCode('79-7', 22, true)).toEqual({ clock: '1111101010101010101010101010111', data: '1010101001111001110101101000101' })
    expect(dxCode('95-13', 12, false)!.data).toBe(`101010${'1011111'}0${'1101'}${'001100'}001${'0101'}`)
    for (const code of Object.values(dxCode('64-5', 36, false)!)) expect(code).toHaveLength(DX_MODULES)
    for (const [dx, frame] of [[undefined, 1], ['', 1], ['0-1', 1], ['128-1', 1], ['79-16', 1], ['79-7', 64], ['79-7', -1]] as const) expect(dxCode(dx, frame, false)).toBeUndefined()
    expect(bars('1101')).toEqual([[0, 2], [3, 1]])
  })
  it('gives the bars a real film carries', () => {
    // Data tracks read off a photo of a processed Agfa strip (DX 47-1), Wikimedia Commons "Dx-film-edge-barcode.jpg".
    expect(dxCode('47-1', 22, true)!.data).toBe('1010100101111000010101101000101')
    expect(dxCode('47-1', 23, false)!.data).toBe('1010100101111000010101110000101')
  })
  it('letters the edge as each maker does', () => {
    expect(edgeType('KODAK 400TX').stretch).toBe('condensed')
    expect(edgeType('FUJI RVP50').stretch).toBe('expanded')
    expect(edgeType('ILFORD HP5 PLUS').stretch).toBe('normal')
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

describe('unexposed film at the end of the strip', () => {
  const piece = 143 // px, the strip on a desktop
  it('runs on to the end of the window, however wide it is', () => {
    for (const width of [360, 1280, 1920, 3840]) {
      for (const frames of [1, 7, 40]) {
        // the frames, the piece that holds the add button, the blank ones
        expect((frames + 1 + blankPieces(frames, width, piece)) * piece).toBeGreaterThanOrEqual(width)
      }
    }
  })
  it('keeps some pieces to wind along where the window is narrow or not measured yet', () => {
    expect(blankPieces(1, 360, piece)).toBe(7)
    expect(blankPieces(40, 360, piece)).toBe(3)
    expect(blankPieces(1, 0, 0)).toBe(7)
  })
})
