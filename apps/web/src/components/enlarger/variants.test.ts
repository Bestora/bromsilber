import { describe, expect, it } from 'vitest'
import type { PrintSettings } from '@bromsilber/engine/types/recipe'
import { FILTER_RANGE, gradeName, ringVariants, RING_ROWS, stripVariants, withFilter } from './variants.ts'

const output: PrintSettings = { mode: 'print', paperId: 'p', exposure: 0, filters: [0, 5, -10], grade: 2 }

describe('test strip', () => {
  it('steps the exposure around the current one', () => {
    const strip = stripVariants(output, 'exposure', 0.5, 5)
    expect(strip.map(v => v.value)).toEqual([-1, -0.5, 0, 0.5, 1])
    expect(strip.filter(v => v.current).map(v => v.value)).toEqual([0])
    expect(strip[0].output.exposure).toBe(-1)
    expect(strip[0].output.filters).toEqual(output.filters)
  })
  it('steps one filter and leaves the others', () => {
    const strip = stripVariants(output, 'yellow', 10, 5)
    expect(strip.map(v => v.value)).toEqual([-30, -20, -10, 0, 10])
    expect(strip[4].output.filters).toEqual([0, 5, 10])
  })
  it('slides the window inwards at the end of the dial', () => {
    const strip = stripVariants({ ...output, filters: [FILTER_RANGE, 0, 0] }, 'cyan', 10, 5)
    expect(strip.map(v => v.value)).toEqual([40, 50, 60, 70, 80])
    expect(strip[4].current).toBe(true)
  })
  it('never offers a cyan filter below nothing', () => {
    expect(stripVariants(output, 'cyan', 10, 5).map(v => v.value)).toEqual([0, 10, 20, 30, 40])
    expect(withFilter([0, 0, 0], 'cyan', -30)).toEqual([0, 0, 0])
  })
  it('walks through the grade settings', () => {
    expect(stripVariants(output, 'grade', 1, 5).map(v => v.value)).toEqual([1, 1.5, 2, 2.5, 3])
    expect(stripVariants({ ...output, grade: 0 }, 'grade', 1, 5).map(v => v.value)).toEqual([-1, 0, 0.5, 1, 1.5])
    expect([-1, 0, 0.5, 2.5].map(gradeName)).toEqual(['00', '0', '½', '2½'])
  })
})

describe('ring-around', () => {
  const ring = ringVariants(output, 10)
  const by = (shift: string) => ring.find(v => v.shift === shift)!
  it('has the print in the middle and six neighbours', () => {
    expect(ring).toHaveLength(7)
    expect(RING_ROWS[1][1]).toBe('current')
    expect(by('current').output).toBe(output)
  })
  it('moves the filter that gives the named colour', () => {
    expect(by('bluer').output.filters).toEqual([0, 5, 0])
    expect(by('yellower').output.filters).toEqual([0, 5, -20])
    expect(by('greener').output.filters).toEqual([0, 15, -10])
    expect(by('magentier').output.filters).toEqual([0, -5, -10])
    expect(by('redder').output.filters).toEqual([10, 5, -10])
  })
  it('makes cyan with yellow and magenta while the cyan filter is out', () => {
    expect(by('cyaner').output.filters).toEqual([0, 15, 0])
    expect(by('cyaner').changes).toEqual([{ channel: 'yellow', delta: 10 }, { channel: 'magenta', delta: 10 }])
  })
  it('takes the cyan filter out first', () => {
    const cyaner = (cyan: number) => ringVariants({ ...output, filters: [cyan, 5, -10] }, 10).find(v => v.shift === 'cyaner')!
    expect(cyaner(25).output.filters).toEqual([15, 5, -10])
    expect(cyaner(4).output.filters).toEqual([0, 11, -4])
    expect(cyaner(4).changes.map(c => [c.channel, c.delta])).toEqual([['cyan', -4], ['yellow', 6], ['magenta', 6]])
  })
  it('gives every neighbour a print of its own', () => {
    expect(new Set(ring.map(v => v.output.filters.join())).size).toBe(7)
  })
  it('says what was really changed at the end of a dial', () => {
    const at = ringVariants({ ...output, filters: [0, 0, 75] }, 10).find(v => v.shift === 'bluer')!
    expect(at.changes).toEqual([{ channel: 'yellow', delta: 5 }])
  })
  it('does not leave the dial', () => {
    expect(withFilter([0, 0, 0], 'yellow', 200)).toEqual([0, 0, FILTER_RANGE])
  })
})
